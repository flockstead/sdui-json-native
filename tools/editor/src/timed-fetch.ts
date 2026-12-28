// 答えが返ってこない頼みを、待ち続けずに終わらせる fetch。つながりが切れかけているとき・サーバが詰まっているときは、
// 頼みが失敗もせずに何分も残り、「読み込み中」「保存中」のまま動かなくなる。React に触れない。

import type { Fetch } from "./hosting-client.ts";

/** 読む頼みで、何も届かないまま待つ時間（少しずつでも届いていれば待つ）。過ぎたら、つなぎ直してもう 1 回だけ頼む。 */
export const READ_MS = 15_000;
/** 書く頼みで、何も届かないまま待つ時間。届いたか分からないので、ここでは送り直さない（送る側が、保存された版を読んで確かめる）。 */
export const WRITE_MS = 45_000;

/** 待ちきれずにやめた印か。 */
export const isLate = (error: unknown): boolean => error instanceof DOMException && error.name === "TimeoutError";

/** 1 回頼み、中身まで受け取ってから返す（読まずに取っておいた答えが、後で読めなくならないように）。 */
async function ask(base: Fetch, input: string, init: RequestInit | undefined, ms: number): Promise<Response> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = () => {
    clearTimeout(timer);
    timer = setTimeout(() => stop.abort(new DOMException("返事が無い", "TimeoutError")), ms);
  };
  wait();
  try {
    const response = await base(input, { ...init, signal: stop.signal });
    // 転送（status 0）と中身の無い答えは、作り直せない・作り直さなくてよい。
    if (response.body === null || response.status < 200) return response;
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body.getReader();
    for (;;) {
      wait();
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    return new Response(new Blob(chunks), { status: response.status, statusText: response.statusText, headers: response.headers });
  } finally {
    clearTimeout(timer);
  }
}

export function timedFetch(base: Fetch, readMs = READ_MS, writeMs = WRITE_MS): Fetch {
  return async (input, init) => {
    if ((init?.method ?? "GET") !== "GET") return ask(base, input, init, writeMs);
    try {
      return await ask(base, input, init, readMs);
    } catch (error) {
      if (!isLate(error)) throw error;
      return ask(base, input, init, readMs);
    }
  };
}
