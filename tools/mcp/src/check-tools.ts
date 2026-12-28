// 画面ドキュメントを確かめる道具（公開の前の検査・画面のテスト・状態をたどる検査）。

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { checkScreens } from "./convert.ts";
import type { ExploreOutcome, ExploreRequest } from "./explore.ts";
import { repoSources } from "./reference-sources.ts";
import { checkIssue, failure, schemaProblem, structured } from "./results.ts";
import { MAX_TESTS, runScreenTests, testsOf } from "./screen-tests.ts";
import type { Json } from "../../editor/src/json.ts";
import type { Result } from "../../editor/src/result.ts";

/** check_sdui に渡せる画面の数の上限。 */
export const MAX_SCREENS = 500;

const checkOutput = {
  schemaProblems: z.record(z.string(), z.array(schemaProblem)).describe("画面ごとの JSON Schema に合わない所（問題の無い画面は入れない）"),
  checkIssues: z.array(checkIssue).describe("公開の前の検査で見つかったもの"),
  optionErrors: z.array(z.object({ option: z.string(), path: z.string(), message: z.string() })).describe("渡した capabilities・data・library を読めなかった所"),
  libraries: z
    .record(z.string(), z.object({ version: z.string().describe("画面が要るライブラリの一番古い版"), decidedBy: z.array(z.string()).describe("その版を決めた（その版で入った）能力。5 つまで") }))
    .describe("画面ごとに要るライブラリの版。decidedBy は版を決めた能力だけで、画面が使う部品・アクションの一覧ではない"),
  notes: z.array(z.string()).describe("確かめなかったこと（骨格が無い・開く所が組に無いので、画面に渡す値の渡し忘れを見ていない画面など）"),
};

/** 見本の組のテーマ（tools/editor/samples/<名前>.theme.json）。無ければ null。 */
function sampleTheme(name: string): Json | null {
  const path = join(repoSources().samplesDir, `${name}.theme.json`);
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as Json) : null;
}

const nameList = (what: string) => z.array(z.string().min(1).max(200)).max(1000).optional().describe(what);

export function registerCheckTools(server: McpServer): void {
  server.registerTool(
    "check_sdui",
    {
      title: "sdui-json-native の画面を検査する",
      description: [
        "sdui-json-native の画面ドキュメントの組を、JSON Schema と公開の前の検査（check-screens と同じ）にかける。",
        "組んだ・取り込んだ画面を、公開の前に確かめるのに使う。結果は schemaProblems（画面ごと）と checkIssues（書かれていない state・無いデータソースを読む式、無い画面への遷移、捨てられる結果、visible の出し分けの取りこぼし・矛盾、読み込み中・失敗・空の表示の書き忘れ、読めない式・知らない関数・型の食い違う式、知らない部品・アクション、部品の引数の食い違いなど）と、画面ごとに要るライブラリの版（libraries）の JSON。",
        "アプリに合わせて、登録した関数・カスタムコンポーネント・アクション、届けるアプリのライブラリの版、アプリの能力宣言、データの契約、部品の束を渡せる（渡さないと、組み込みでないものを全部知らせる）。",
      ].join("\n"),
      inputSchema: {
        screens: z.record(z.string().min(1).max(200), z.unknown()).describe("画面の名前（navigate の route と同じ）→ 画面ドキュメント"),
        app: z.unknown().optional().describe("アプリの骨格（タブ・links）。あればタブ・links の行き先も見る"),
        checkRoutes: z.boolean().optional().describe("画面の間の検査（組に無い画面への遷移・結果の受け渡し・開く所が env.route のキーを params に渡すか）をするか（既定 true）。false はそれらを全部止めるので、1 画面だけを見るときに使う。一部の画面だけを渡すときは false でなく otherScreens を渡す"),
        otherScreens: nameList("組に入れていないが、アプリに在る画面の名前（その画面への遷移を報告しない。画面の間のほかの検査は続ける）。一部の画面だけを渡すときに使う"),
        functions: nameList("アプリが登録した式の関数の名前"),
        components: nameList("アプリが登録したカスタムコンポーネントの type"),
        actions: nameList("アプリが受けるアクションの type（custom など）"),
        library: z.string().max(40).optional().describe("届けるアプリの一番古いライブラリの版（x.y.z）。それより新しい能力を使う所を知らせる"),
        capabilities: z.unknown().optional().describe("アプリの能力宣言（書式は describe_sdui の format app-capabilities）。宣言に無い custom・params・props・env を知らせる"),
        data: z.unknown().optional().describe("データの契約（書式は describe_sdui の format data-contract）。見本の応答に無いパスを読む式・型の食い違いを知らせる"),
        componentLibrary: z.unknown().optional().describe("部品の束（{ components }）。画面が使う束の部品の中身も見る"),
        theme: z
          .union([z.string().regex(/^[a-z0-9-]{1,100}$/), z.record(z.string(), z.unknown())])
          .optional()
          .describe("骨格のテーマ（仕様 15 節。colors など）か、見本の組の名前（list_sdui_examples の theme のある組。例: catalog）。テーマに無い名前を指す @color/・@space/・@radius/・@typography/・@style/ を知らせる"),
      },
      outputSchema: checkOutput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args): Promise<CallToolResult> => {
      const names = Object.keys(args.screens);
      if (names.length === 0) return failure("screens に画面を 1 つ以上渡す");
      if (names.length > MAX_SCREENS) return failure(`画面は ${MAX_SCREENS} 個まで`);
      const theme = typeof args.theme === "string" ? sampleTheme(args.theme) : (args.theme as Json | undefined);
      if (theme === null) return failure(`見本の組 ${String(args.theme)} にテーマが無い（list_sdui_examples の theme が true の組を渡すか、テーマのオブジェクトを渡す）`);
      const result = checkScreens(args.screens as Record<string, Json>, (args.app ?? null) as Json | null, {
        checkRoutes: args.checkRoutes ?? true,
        knownRoutes: args.otherScreens,
        functions: args.functions,
        components: args.components,
        actions: args.actions,
        library: args.library,
        capabilities: args.capabilities as Json | undefined,
        data: args.data as Json | undefined,
        componentLibrary: args.componentLibrary as Json | undefined,
        theme,
      });
      const schema = Object.values(result.schemaProblems).reduce((n, list) => n + list.length, 0);
      const optionNote = result.optionErrors.length > 0 ? `・読めない選択肢 ${result.optionErrors.length} 件` : "";
      return structured(`画面 ${names.length} 個・スキーマの問題 ${schema} 件・公開の前の検査 ${result.checkIssues.length} 件${optionNote}${result.notes.length > 0 ? `\n確かめなかったこと: ${result.notes.join(" / ")}` : ""}`, result);
    },
  );

  server.registerTool(
    "run_sdui_screen_tests",
    {
      title: "sdui-json-native の画面のテストを回す",
      description: [
        "画面ドキュメント 1 つに、画面のテスト（仕様 docs/spec/screen-tests.md。read_sdui_spec の file screen-tests で読める）を回す。描かずに、state・data・env とアクションの実行と式の評価だけで「操作 → 状態・アクション・表示」を確かめる。sdui-test.jar・Swift・Kotlin と同じ判定。",
        "tests はテストの配列か {screen, tests} の形。data（データの契約）を渡すと、契約に当たるデータソースを見本の応答から始める（jar の --data と同じ）。結果はテストごとの passed と、失敗の手順・確かめ・先・説明。",
      ].join("\n"),
      inputSchema: {
        screen: z.unknown().describe("画面ドキュメント"),
        tests: z.unknown().describe("テストの配列か {screen, tests}"),
        data: z.unknown().optional().describe("データの契約（書式は describe_sdui の format data-contract）"),
        componentLibrary: z.unknown().optional().describe("画面が使う部品の束（{ components }）"),
      },
      outputSchema: {
        passed: z.number().int(),
        failed: z.number().int(),
        results: z.array(z.object({
          name: z.string(),
          passed: z.boolean(),
          failures: z.array(z.object({ step: z.number().int().describe("手順の番号（テスト全体・given の誤りは -1）"), check: z.string(), target: z.string(), message: z.string() })),
          lines: z.array(z.string()).describe("失敗を 1 行ずつの文にしたもの"),
        })),
        optionErrors: z.array(z.string()).describe("渡したデータの契約を読めなかった所"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args): Promise<CallToolResult> => {
      const tests = testsOf((args.tests ?? null) as Json);
      if (tests === null) return failure("tests はテストの配列か {screen, tests} の形で渡す");
      if (tests.length === 0) return failure("tests にテストを 1 つ以上渡す");
      if (tests.length > MAX_TESTS) return failure(`テストは ${MAX_TESTS} 個まで`);
      const outcome = await runScreenTests((args.screen ?? null) as Json, tests, { data: args.data as Json | undefined, componentLibrary: args.componentLibrary as Json | undefined });
      if (!outcome.ok) return failure(outcome.error);
      return structured(`テスト ${tests.length} 個・通った ${outcome.value.passed}・落ちた ${outcome.value.failed}`, outcome.value);
    },
  );
}

/** 状態をたどる道具（jar があるときだけ出す）。 */
export function registerExploreTool(server: McpServer, explore: (request: ExploreRequest) => Promise<Result<ExploreOutcome>>): void {
  const step = z.object({
    node: z.string().nullable().describe("押したノードの id（無ければ null）"),
    location: z.string().describe("ノードの場所（body.children.0。データの応答なら data.<名前>）"),
    event: z.string().describe("イベントの名前（入力は input、データの応答は data）"),
    outcomes: z.array(z.string()).describe("アプリに渡ったアクションへの返事（success・failure・button:<番号>・dismiss）"),
    value: z.unknown().describe("入れた値・届いた値"),
  });
  const limit = (what: string) => z.number().int().min(0).max(5000).optional().describe(what);
  server.registerTool(
    "explore_sdui_screen",
    {
      title: "sdui-json-native の画面の状態をたどる",
      description: [
        "画面ドキュメント 1 つの状態を、押す・入れる・データの応答・アプリの返事（成功・失敗・ボタン）の組で幅優先にたどり、書いたテストの外で崩れる所を探す（仕様 docs/spec/screen-explore.md。read_sdui_spec の file screen-explore で読める）。sdui-test.jar の explore と同じ判定。",
        "見つけるもの（kind）：issue（実行・評価の報告）・undefinedRead（無いキーを読んだ）・typeMismatch（型の合わない演算）・deadEnd（押せるものが無くなった）・neverOperable（どの状態でも押せないノード）・visibleOverlap（同じ値で出し分けた兄弟が同時に出た）。",
        "それぞれに初めからの一番短い手順と、そのまま run_sdui_screen_tests に渡せる画面のテスト（test。書けなければ null）が付く。data（データの契約）を渡すと、見本の応答をデータソースと request アクションに届く値としてたどる（送った後の完了の表示もたどれる）。given（初めの様子 {state?, data?, env?}）を渡すとそこから始める。env はたどらない（渡さなければ空）ので、env.now・env.route で出し分ける画面は、分かれ目ごとに given.env を変えて呼ぶ。truncated が true なら上限で打ち切った（見つけたものが空でも「上限の中では無い」の意味）。",
      ].join("\n"),
      inputSchema: {
        screen: z.unknown().describe("画面ドキュメント"),
        data: z.unknown().optional().describe("データの契約（書式は describe_sdui の format data-contract）"),
        componentLibrary: z.unknown().optional().describe("画面が使う部品の束（{ components }）"),
        given: z.object({ state: z.record(z.string(), z.unknown()).optional(), data: z.record(z.string(), z.unknown()).optional(), env: z.record(z.string(), z.unknown()).optional() }).strict().optional().describe("初めの様子（画面のテストの given の state・data・env と同じ重ね方）"),
        maxDepth: limit("手数の上限（既定 6）"),
        maxStates: limit("たどる状態の数の上限（既定 500）"),
        maxRuns: limit("1 つの状態の 1 つのイベントを返事を変えて走らせる回数の上限（既定 16）"),
      },
      outputSchema: {
        findings: z.array(z.object({
          kind: z.string(),
          code: z.string().describe("issue は報告の種類、undefinedRead は読んだパス、typeMismatch は演算子、neverOperable はノードの id、visibleOverlap は兄弟の添字"),
          location: z.string(),
          message: z.string(),
          steps: z.array(step),
          test: z.unknown().describe("同じ手順の画面のテスト（{given, steps}）。書けなければ null"),
        })),
        states: z.number().int().describe("たどった状態の数"),
        truncated: z.boolean().describe("上限で打ち切ったか"),
        truncatedBy: z.array(z.string()).describe("当たった上限の名前（maxDepth・maxStates・maxRuns）。打ち切ったら、ここに出た上限を上げて呼び直す"),
        notExplored: z.array(z.object({
          node: z.string().nullable(),
          location: z.string(),
          reason: z.string().describe("range（範囲の slider・calendar）・noBind（bind が無い・読めない）・noValues（選択肢が無い・min・max の無い日付の入力など）"),
        })).describe("値の候補を作れず、値を入れなかった入力部品。その入力の先はたどっていないので、given の state に値を書いて呼び直すか、画面のテストで確かめる"),
        timedOut: z.boolean().describe("時間切れで結果が無いか"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args): Promise<CallToolResult> => {
      const outcome = await explore({
        screen: (args.screen ?? null) as Json,
        data: args.data as Json | undefined,
        componentLibrary: args.componentLibrary as Json | undefined,
        given: args.given as Json | undefined,
        limits: { maxDepth: args.maxDepth, maxStates: args.maxStates, maxRuns: args.maxRuns },
      });
      if (!outcome.ok) return failure(outcome.error);
      const found = outcome.value;
      const by = found.truncatedBy.length > 0 ? `（${found.truncatedBy.join("・")}）` : "";
      const tail = found.timedOut ? "・時間切れ" : found.truncated ? `・上限${by}で打ち切り` : "";
      const skipped = found.notExplored.length > 0 ? `・値を入れていない入力 ${found.notExplored.length} 個` : "";
      return structured(`状態 ${found.states} 個・見つけたもの ${found.findings.length} 件${skipped}${tail}`, found);
    },
  );
}
