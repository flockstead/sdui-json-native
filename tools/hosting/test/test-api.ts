// 管理 API と配信を、テスト用の DB の上に立てて呼ぶ置き場。
import { createApi } from "../src/api.ts";
import { Store } from "../src/store.ts";
import { createTestDatabase } from "./sqlite-d1.ts";

export const ORIGIN = "https://hosting.example";

/** user を省くと me@example.com でログイン済み、null ならログインしていない。 */
export interface CallInit {
  body?: string;
  headers?: Record<string, string>;
  user?: string | null;
}

/** API を 1 つ立てる。options は createApi の設定のうち替えるもの（時刻は、多くのテストが見るので必ず渡す）。 */
export function testApi(options: Pick<Parameters<typeof createApi>[0], "now"> & Partial<Parameters<typeof createApi>[0]>) {
  const db = createTestDatabase();
  const store = new Store(db);
  let seed = 0;
  const api = createApi({
    store,
    // X-Test-User があれば、その人としてログイン済みとみなす。
    authenticate: async (request) => {
      const user = request.headers.get("X-Test-User");
      return user ? { ok: true, email: user } : { ok: false, reason: "Access の署名が無い" };
    },
    randomBytes: (length) => new Uint8Array(length).fill(++seed),
    ...options,
  });
  const call = (method: string, path: string, init: CallInit = {}): Promise<Response> => {
    const headers: Record<string, string> = { ...init.headers };
    if (init.user !== null) headers["X-Test-User"] = init.user ?? "me@example.com";
    if (init.body !== undefined && headers["Content-Type"] === undefined) headers["Content-Type"] = "application/json";
    return api(new Request(`${ORIGIN}${path}`, { method, headers, body: init.body }));
  };
  return { db, store, api, call };
}

/** 本文を JSON で送る呼び方（文字列はそのまま、本文が無くても JSON と名乗る）。 */
export const jsonCall =
  (call: ReturnType<typeof testApi>["call"]) =>
  (method: string, path: string, body?: unknown): Promise<Response> =>
    call(method, path, { headers: { "Content-Type": "application/json" }, body: body === undefined || typeof body === "string" ? body : JSON.stringify(body) });

/** 呼ぶたびに 1 秒進む時計。 */
export function ticking(start: number): () => number {
  let now = start;
  return () => (now += 1000);
}
