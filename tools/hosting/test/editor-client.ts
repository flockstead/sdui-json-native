// エディタが使うのと同じ通信の係を、本物の管理 API と配信につなぐ（操作の表のテスト）。
import assert from "node:assert/strict";
import { createHostingClient, type Fetch, type HostingResult } from "../../editor/src/hosting-client.ts";
import { testApi, ticking } from "./test-api.ts";

/** 答えの中身（断られたらテストを落とす）。 */
export async function value<T>(result: Promise<HostingResult<T>>): Promise<T> {
  const got = await result;
  assert.ok(got.ok, got.ok ? "" : got.message);
  return got.value;
}

/** 通信の失敗の形。arrived は、サーバでは済んでいて、答えだけが届かないもの。 */
export const FAILURES: ReadonlyArray<{ name: string; arrived: boolean; fail(): Response }> = [
  { name: "切断", arrived: false, fail: () => { throw new TypeError("Failed to fetch"); } },
  { name: "ログイン切れ", arrived: false, fail: () => new Response(null, { status: 302 }) },
  { name: "500", arrived: false, fail: () => new Response("oops", { status: 500 }) },
  { name: "とても遅い", arrived: false, fail: () => { throw new DOMException("返事が無い", "TimeoutError"); } },
  { name: "済んだのに、答えの前に切断", arrived: true, fail: () => { throw new TypeError("Failed to fetch"); } },
  { name: "済んだのに、とても遅い", arrived: true, fail: () => { throw new DOMException("返事が無い", "TimeoutError"); } },
  { name: "済んだのに、答えが JSON でない", arrived: true, fail: () => new Response("<html>", { status: 200 }) },
];

/** [wrap] で、通信の途中に失敗を挟める。 */
export function editorClient(wrap: (send: Fetch) => Fetch = (send) => send) {
  const { api } = testApi({ now: ticking(Date.UTC(2026, 11, 27)) });
  const sendAs = (user: string) => (path: string, init?: RequestInit) => api(new Request(`https://hosting.example${path}`, { ...init, headers: { ...(init?.headers as Record<string, string>), "X-Test-User": user } }));
  const send = sendAs("me@example.com");
  const client = createHostingClient(wrap(send));
  /** 同じ店を開いている、ほかの人の通信の係。 */
  const other = createHostingClient(sendAs("aoi@example.com"));
  return { client, send, other };
}
