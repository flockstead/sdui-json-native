// 配信に下書きを置く道具。

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DRAFT_KINDS, saveDraft, type DraftKind, type HostingConfig } from "./hosting.ts";
import { failure, structured } from "./results.ts";
import type { Json } from "../../editor/src/json.ts";
import { errorText } from "../../editor/src/result.ts";

export function registerHostingTool(server: McpServer, hosting: HostingConfig): void {
  server.registerTool(
    "save_sdui_draft",
    {
      title: "sdui-json-native の配信に下書きを置く",
      description: [
        `組んだ画面・骨格・部品の束・テーマ・画面のテストを、配信（${hosting.baseUrl.origin}）に下書きとして置く。公開はしない：人が中身を見てから公開する。`,
        "kind は screen・app・components・theme・tests。既定ではまだ無い名前にだけ置き、もうあれば断る（人の下書きを消さない）。置き換えるのは replace: true のときだけで、読んだ後に下書きが変わっていたら断る。",
        "置く前に check_sdui・run_sdui_screen_tests を通しておく。tests の document は {screen, tests} の形。",
      ].join("\n"),
      inputSchema: {
        kind: z.enum(Object.keys(DRAFT_KINDS) as [DraftKind, ...DraftKind[]]).describe("置く物の種類"),
        name: z.string().min(1).max(64).describe("名前（画面なら navigate の route と同じ。英数字で始まり、英数字・- ・_）"),
        document: z.unknown().describe("中身の JSON"),
        replace: z.boolean().optional().describe("もうある下書きを置き換えるか（既定 false）"),
      },
      outputSchema: { kind: z.string(), name: z.string(), draftHash: z.string(), created: z.boolean(), editorUrl: z.string() },
      // 配信の下書きを書く（公開中の版は変えない）。置き換えは replace のときだけ。
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args): Promise<CallToolResult> => {
      try {
        const result = await saveDraft(hosting, args.kind, args.name, (args.document ?? null) as Json, args.replace ?? false);
        if (!result.ok) return failure(result.error);
        const draft = result.value;
        return structured(`${draft.name} の下書きを${draft.created ? "置いた" : "置き換えた"}。${draft.editorUrl} で中身を見て公開する`, draft);
      } catch (e) {
        return failure(errorText(e));
      }
    },
  );
}
