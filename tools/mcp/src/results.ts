// 道具の結果の形。どの道具もここの関数で返す。

import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/**
 * 要約と結果を返す。結果は structuredContent（outputSchema の形）に入れ、structuredContent を読まない古い客のために
 * 同じ JSON を 2 つ目のテキストにも入れる（MCP の仕様の勧め）。
 */
export function structured(summary: string, result: object): CallToolResult {
  return {
    content: [{ type: "text", text: summary }, { type: "text", text: JSON.stringify(result) }],
    structuredContent: { ...result },
  };
}

export function failure(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

// 結果の形（outputSchema）。structuredContent の形を客に宣言する。SDK は返す前と受けた客の側でこれに照らして検査する。
// 画面ドキュメントはスキーマ（schema/sdui.schema.json）が決めるので、ここでは中身を問わない。
export const schemaProblem = z.object({ path: z.string().describe("問題のある場所（JSON Pointer）"), message: z.string() });
export const checkIssue = z.object({
  screen: z.string().nullable().describe("画面の名前。骨格（app）の報告は null"),
  path: z.string().describe("場所（JSON Pointer）"),
  kind: z.string().describe("種類（state・data・route・result・branch・loading・empty・expression など）"),
  message: z.string(),
});
