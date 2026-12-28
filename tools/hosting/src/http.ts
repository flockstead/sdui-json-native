// API の応答の形と、要求の読み方。どの経路も同じ形で返すため、ここだけに置く。

import { isObject } from "./document.ts";

export function json(status: number, value: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function error(status: number, code: string, message: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response {
  return json(status, { error: code, message, ...extra }, headers);
}

/** 無い経路の応答。 */
export const noRoute = (headers: Record<string, string> = {}): Response => error(404, "notFound", "その API は無い", {}, headers);

/** そのメソッドは使えないという応答。`allowed` は使えるメソッドの説明（`GET だけ` など）。 */
export const wrongMethod = (allowed: string): Response => error(405, "methodNotAllowed", allowed);

/** 本文を最大 `limit` バイトまで読む。超えたら途中でやめて null（Content-Length の無い要求でも全部は読まない）。 */
export async function readTextLimited(request: Request, limit: number): Promise<string | null> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

export async function readJsonObject(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = await request.json();
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}
