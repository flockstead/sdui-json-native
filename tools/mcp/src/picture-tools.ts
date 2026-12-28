// 画面ドキュメントを見本の描画で絵にする道具。

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import type { GuardOptions } from "./browser.ts";
import { MAX_PAGES, type PictureRequest, type PictureResult } from "./picture.ts";
import { readsEnv, withAppearState, withContractSamples, withDataStates, withStateValues } from "./picture-data.ts";
import { failure } from "./results.ts";
import { isObject, type Json, type JsonObject } from "../../editor/src/json.ts";
import { checkThemeTokens } from "../../editor/src/release-theme.ts";
import { errorText } from "../../editor/src/result.ts";

export function registerPictureTool(server: McpServer, picture: (request: Omit<PictureRequest, keyof GuardOptions>) => Promise<PictureResult>): void {
  server.registerTool(
    "render_sdui_screen",
    {
      title: "sdui-json-native の画面を絵にする",
      description: [
        "画面ドキュメントを、見本の描画（ブラウザ）で幅 390・高さ 844 の PNG にする（iOS か Android の見た目、ライトかダーク）。組んだ画面の見た目を目で確かめるのに使う。",
        "theme（骨格のテーマ。@color の色を解く）・componentLibrary（部品の束）・data（データの契約。当たるデータソースを見本の応答で描く）を渡せる。pages を 2 以上にすると、画面の中のいちばん長いスクロールを 1 画面ずつ送って続きも撮る。",
        "dataStates を渡すとデータソースをその取得の様子で描く（async の読み込み中・失敗・404 の表示を撮る）。state を渡すと画面の state の初めの値に重ねて描く（送った後の完了・エラーの表示など、操作の後の様子を撮る）。env を渡すと式の env（env.now・env.route など）をその値で描く（渡さなければ env を読む所は目印）。",
        "見本の描画は仕様の既定に合わせた近似で、見た目の正は実機。データソースは取得せず、取得した値の所には目印を出す。画像は http・https の公開の URL だけ読む。",
      ].join("\n"),
      inputSchema: {
        screen: z.unknown().describe("画面ドキュメント"),
        platform: z.enum(["ios", "android"]).optional().describe("見た目（既定 ios）"),
        scheme: z.enum(["light", "dark"]).optional().describe("ライトかダーク（既定 light）"),
        theme: z.unknown().optional().describe("骨格のテーマ（仕様 15 節。colors など）"),
        componentLibrary: z.unknown().optional().describe("部品の束（{ components }）"),
        data: z.unknown().optional().describe("データの契約。当たるデータソースを見本の応答で描く（無ければ取得した値の所は目印）"),
        state: z.record(z.string(), z.unknown()).optional().describe("画面の state の初めの値に重ねる値（1 段目のキーごと）"),
        env: z.record(z.string(), z.unknown()).optional().describe("式の env に入れる値（例: {\"now\": 1765800000000, \"route\": {\"orderId\": \"A-1\"}}）"),
        dataStates: z.record(z.string(), z.unknown()).optional().describe("データソースの名前 → 取得の様子（画面のテストの given.data と同じ形。例: {\"order\": {\"status\": \"loading\"}}・{\"order\": {\"status\": \"error\", \"error\": {\"message\": \"見つからない\", \"data\": {\"status\": 404}}}}）。async の読み込み中・失敗を撮る"),
        pages: z.number().int().min(1).max(MAX_PAGES).optional().describe(`撮る枚数（既定 1、${MAX_PAGES} まで）`),
      },
      // 画像の読み込みで外の URL を開く。描くだけで手元の物は変えない。
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args): Promise<CallToolResult> => {
      try {
        // データの見本を入れ、onAppear で state に写すものを当て（データか env を渡したときだけ）、最後に渡した state を重ねる。
        const screen = (args.screen ?? null) as Json;
        const filled = args.data === undefined ? null : withContractSamples(screen, args.data as Json);
        // 取得の様子（読み込み中・失敗）は契約の見本の後に重ねる（見本より優先）。
        const loaded = args.dataStates === undefined ? null : withDataStates(filled?.document ?? screen, args.dataStates as JsonObject);
        const withData = loaded?.document ?? filled?.document ?? null;
        const env = (args.env ?? null) as Json | null;
        const appeared = withData === null && env === null ? null : await withAppearState(withData ?? screen, env);
        const beforeState = appeared?.document ?? withData ?? screen;
        const stated = args.state === undefined ? null : withStateValues(beforeState, args.state as JsonObject);
        const result = await picture({
          document: stated?.document ?? beforeState,
          env,
          platform: args.platform ?? "ios",
          scheme: args.scheme ?? "light",
          theme: (args.theme ?? null) as Json | null,
          componentLibrary: (args.componentLibrary ?? null) as Json | null,
          pages: args.pages ?? 1,
        });
        const dataNotes = filled === null ? [] : [filled.filled.length > 0 ? `見本の応答で描いたデータソース: ${filled.filled.join("・")}` : "契約に当たるデータソースが無い", ...filled.errors.map((e) => `データの契約: ${e}`)];
        const stateNotes = stated === null ? [] : [`state に重ねたキー: ${Object.keys(args.state ?? {}).join("・") || "なし"}`, ...(stated.added.length > 0 ? [`画面の state に無いキー（足して描いた）: ${stated.added.join("・")}`] : [])];
        const appearNotes = appeared === null || appeared.written.length === 0 ? [] : [`onAppear で state に書いたキー（見本のデータ・env で当てた）: ${appeared.written.join("・")}`, ...appeared.errors.map((e) => `onAppear: ${e}`)];
        const loadedNotes = loaded === null ? [] : [...(loaded.used.length > 0 ? [`取得の様子で描いたデータソース: ${loaded.used.join("・")}`] : []), ...(loaded.unknown.length > 0 ? [`dataStates の名前が画面の data に無い: ${loaded.unknown.join("・")}`] : []), ...loaded.errors.map((e) => `dataStates: ${e}`)];
        // テーマに無い名前のトークンは、描画では指定なし（色は既定の色）になって気づけないので知らせる。
        const themeNotes = isObject(args.theme) ? checkThemeTokens(screen, args.theme as Json).map((t) => `テーマ: ${t.path} ${t.message}`) : [];
        const envNotes = args.env === undefined && readsEnv(screen) ? ["env を読む式は目印で描いた（env を渡すとその値で描く）"] : [];
        const summary = [`${result.images.length} 枚（幅 390・高さ 844）`, ...dataNotes, ...loadedNotes, ...appearNotes, ...stateNotes, ...themeNotes, ...envNotes, ...result.notes].join("\n");
        return { content: [{ type: "text", text: summary }, ...result.images.map((image) => ({ type: "image" as const, data: image.toString("base64"), mimeType: "image/png" }))] };
      } catch (e) {
        return failure(errorText(e));
      }
    },
  );
}
