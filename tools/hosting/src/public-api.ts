// 配信の API（誰でも読める・GET だけ）。経路の一覧は api.ts の先頭。

import { clientHeader, clientHeaderNames, setVariant, VARIANT_NAMES } from "./client-headers.ts";
import { byteRange, demoImage, demoRoute, demoVideo } from "./demo/demo.ts";
import { sha256Hex } from "./document.ts";
import { error, json, noRoute } from "./http.ts";
import { readableVersion, type Version } from "./library-fit.ts";
import { matchLocale, normalizeLocale } from "./locale.ts";
import { parseLocaleName } from "./locale-entry.ts";
import { HASH, SCREEN_NAME } from "./names.ts";
import { inRollout, rolloutClient } from "./rollout.ts";
import { BASE_LIBRARY_VERSION } from "../../editor/src/release-library.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX, localeEntryName, THEME_ENTRY, THEMES_ENTRY_PREFIX, type Screen, type Store } from "./store.ts";

/** 見本の API の応答をキャッシュしてよい秒数（中身は置き直したときだけ変わる）。 */
export const DEMO_MAX_AGE = 300;

/** 公開中の画面と manifest をキャッシュしてよい秒数。公開が端末に届くまでの遅れの上限になる。 */
export const PUBLISHED_MAX_AGE = 30;

export interface PublicDeps {
  store: Store;
  now(): number;
  /**
   * 元の版（言語を付けずに作った画面）の言語。書けば、その言語を望む端末にも元の版を返す（`ja, en` を望む端末に、
   * 日本語で作った元の版があるのに英語の版を返さない）。無ければ元の版は「どの言語の版も合わないとき」だけ返す。
   */
  baseLocale?: string | null;
}

const PUBLIC_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": `Authorization, If-None-Match, X-Sdui-Schema, X-JsonUI-Schema, Range, ${clientHeaderNames("Bucket", "App-Version", "Platform", "Library-Version")}, Accept-Language`,
  "Access-Control-Expose-Headers": `ETag, Accept-Ranges, Content-Range, Content-Length, Content-Language, ${VARIANT_NAMES}`,
};

/**
 * `If-None-Match` が今の版 `etag` に合うか（RFC 9110 13.1.2 の弱い比較）。カンマで並べたどれかが合えばよく、`W/` は外して比べ、
 * `*` は今の版があれば合う（途中の CDN・プロキシが ETag を `W/` に弱めても 304 にする）。
 */
function noneMatch(header: string | null, etag: string): boolean {
  if (header === null) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((value) => value.trim().replace(/^W\//, "") === etag);
}

/** 中身をそのまま返す（保存した本文の文字列を変えない。ハッシュと一致させるため）。 */
function body(text: string, hash: string, cacheControl: string, request: Request, headers: Record<string, string>): Response {
  const etag = `"${hash}"`;
  const common = { ETag: etag, "Cache-Control": cacheControl, ...headers };
  if (noneMatch(request.headers.get("If-None-Match"), etag)) return new Response(null, { status: 304, headers: common });
  return new Response(text, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", ...common } });
}

const notFound = (message: string): Response => error(404, "notFound", message, {}, PUBLIC_CORS);

/** `Vary` に見出しの名前を足す。 */
function addVary(headers: Record<string, string>, names: string): void {
  headers.Vary = headers.Vary === undefined ? names : `${headers.Vary}, ${names}`;
}

/** 名前で配る札の種類。 */
interface Delivery {
  /** 札の名前の頭。 */
  prefix: string;
  missing: string;
  /** 言語の版を持てるか（テーマは持たない）。 */
  locales?: boolean;
  /** 画面か。段階的な公開を持ち、部品の束と版を揃えるのは画面だけ。 */
  screen?: boolean;
}

const THEME_DELIVERY: Delivery = { prefix: "", missing: "テーマは公開されていない" };
const DELIVERIES: ReadonlyMap<string | undefined, Delivery> = new Map([
  ["screens", { prefix: "", missing: "その画面は無い", locales: true, screen: true }],
  ["apps", { prefix: APP_ENTRY_PREFIX, missing: "そのアプリは無い", locales: true }],
  ["components", { prefix: COMPONENTS_ENTRY_PREFIX, missing: "その部品の束は無い", locales: true }],
  ["themes", { prefix: THEMES_ENTRY_PREFIX, missing: "そのテーマは無い" }],
]);

export async function publicRoute(deps: PublicDeps, request: Request, path: string[]): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: PUBLIC_CORS });
  if (request.method !== "GET" && request.method !== "HEAD") {
    return error(405, "methodNotAllowed", "配信 API は読み取り専用", {}, { ...PUBLIC_CORS, Allow: "GET, HEAD, OPTIONS" });
  }
  const [head, name, ...rest] = path;
  if (head === "demo") return demo(request, path.slice(1));
  if (head === "manifest" && name === undefined) return manifest(deps.store, request);
  if (head === "theme" && name === undefined) return deliver(deps, request, THEME_ENTRY, THEME_DELIVERY);
  if (name === undefined || rest.length > 0) return noRoute(PUBLIC_CORS);
  if (head === "blobs") return blobRoute(deps.store, request, name);
  const delivery = DELIVERIES.get(head);
  if (delivery === undefined) return noRoute(PUBLIC_CORS);
  return SCREEN_NAME.test(name) ? deliver(deps, request, delivery.prefix + name, delivery) : notFound(delivery.missing);
}

/**
 * 公開中の版のある札の { 名前: { hash, version } }（manifest の apps・components・themes）。`prefix` の札に公開中の言語の版が
 * あれば locales も付ける。
 */
async function publishedOf(store: Store, entries: Screen[], locales: ReadonlyMap<string, string[]> = new Map(), prefix = ""): Promise<Record<string, { hash: string; version: number; locales?: string[] }>> {
  const out: Record<string, { hash: string; version: number; locales?: string[] }> = {};
  for (const entry of entries) {
    const blob = entry.publishedHash === null ? null : await store.getBlob(entry.publishedHash);
    const tags = locales.get(prefix + entry.name);
    if (entry.publishedHash !== null && blob !== null) out[entry.name] = { hash: entry.publishedHash, version: blob.version, ...(tags === undefined ? {} : { locales: tags }) };
  }
  return out;
}

async function manifest(store: Store, request: Request): Promise<Response> {
  // 試す版のある画面は rollout: true（hash は公開中の版で、端末によっては別の版が返る。ハッシュだけで取り直しを省かない）。
  // 公開中の言語の版のある画面は locales（hash は元の版で、端末の言語によっては別の版が返る）。
  const screens: Record<string, { hash: string; version: number; rollout?: true; locales?: string[] }> = {};
  const rollouts = await store.rolloutNames();
  const locales = new Map<string, string[]>();
  for (const entry of await store.listLocales()) {
    const parsed = parseLocaleName(entry.name);
    if (entry.publishedHash === null || parsed === null || parsed.locale === null) continue;
    locales.set(parsed.base, [...(locales.get(parsed.base) ?? []), parsed.locale]);
  }
  for (const row of await store.listPublished()) {
    const tags = locales.get(row.name);
    screens[row.name] = {
      hash: row.hash, version: row.version, ...(rollouts.has(row.name) ? { rollout: true as const } : {}), ...(tags === undefined ? {} : { locales: tags }),
    };
  }
  const theme = (await store.getScreen(THEME_ENTRY))?.publishedHash ?? null;
  // 骨格・部品の束も、公開中の言語の版があれば locales。
  const apps = await publishedOf(store, await store.listApps(), locales, APP_ENTRY_PREFIX);
  const components = await publishedOf(store, await store.listComponentLibraries(), locales, COMPONENTS_ENTRY_PREFIX);
  const themes = await publishedOf(store, await store.listThemes());
  const text = JSON.stringify({
    screens,
    ...(theme === null ? {} : { theme: { hash: theme } }),
    ...(Object.keys(apps).length === 0 ? {} : { apps }),
    ...(Object.keys(components).length === 0 ? {} : { components }),
    ...(Object.keys(themes).length === 0 ? {} : { themes }),
  });
  return body(text, await sha256Hex(text), `public, max-age=${PUBLISHED_MAX_AGE}`, request, PUBLIC_CORS);
}

/** 札の中身を 1 つ配る。言語 → 試す版 → アプリのライブラリで読める版、の順に選ぶ。 */
async function deliver(deps: PublicDeps, request: Request, base: string, kind: Delivery): Promise<Response> {
  const { store } = deps;
  const channel = new URL(request.url).searchParams.get("channel") ?? "published";
  if (channel !== "published" && channel !== "draft") {
    return error(400, "invalidChannel", "channel は published か draft", {}, PUBLIC_CORS);
  }
  const isDraft = channel === "draft";
  if (isDraft && !(await previewAllowed(deps, request))) {
    return error(401, "previewTokenRequired", "下書きを読むにはプレビュー用のトークンが要る", {}, PUBLIC_CORS);
  }
  const headers: Record<string, string> = { ...PUBLIC_CORS };
  const entry = kind.locales === true ? await localizedEntry(deps, request, base, channel, headers) : base;
  const screen = await store.getScreen(entry);
  let hash = isDraft ? screen?.draftHash : screen?.publishedHash;
  let cache = isDraft ? "private, no-store" : `public, max-age=${PUBLISHED_MAX_AGE}`;
  // 公開中の版が無ければ試す版も返さない。言語の版は試す版を持たない。
  if (!isDraft && kind.screen === true && entry === base && hash != null) {
    const rollout = await store.getRollout(entry);
    const chosen = rollout !== null && (await inRollout(entry, rollout, rolloutClient(request.headers)));
    if (chosen) hash = rollout.hash;
    setVariant(headers, chosen ? "rollout" : "published");
    if (rollout !== null) {
      // 端末ごとに中身が変わるので、共有のキャッシュ（CDN・途中のプロキシ）に置かせない。端末のキャッシュは公開中と同じ秒数。
      cache = `private, max-age=${PUBLISHED_MAX_AGE}`;
      addVary(headers, clientHeaderNames("Bucket", "App-Version", "Platform"));
    }
  }
  const blob = hash == null ? null : await store.getBlob(hash);
  if (hash == null || blob === null) return notFound(kind.missing);
  // 下書きは見るためのものなので、読める版を選ばない。
  if (isDraft) return body(blob.body, hash, cache, request, headers);

  // 応答は版ごとに 1 つに決まるので、共有のキャッシュに置いてよい（Vary で分ける）。
  addVary(headers, clientHeaderNames("Library-Version"));
  const library = clientHeader(request.headers, "Library-Version");
  const current: Version = { hash, blob };
  const { version, missing } = await readableVersion(store, entry, current, library, kind.screen === true);
  if (version === null) {
    setVariant(headers, null);
    // 部品が揃わないせいなら、どの部品か（reason: componentsMissing）。minLibrary は画面の今の版が要る版のまま。
    const minLibrary = blob.minLibrary ?? BASE_LIBRARY_VERSION;
    if (missing.length > 0) {
      return error(406, "libraryTooOld", `ライブラリ ${library} のアプリに配る部品の束で、使う部品（${missing.join("・")}）が揃う公開済みの版が無い`, { minLibrary, reason: "componentsMissing", missing }, headers);
    }
    return error(406, "libraryTooOld", `ライブラリ ${library} で読める公開済みの版が無い（今の版はライブラリ ${minLibrary} から）`, { minLibrary }, headers);
  }
  if (version !== current) setVariant(headers, "fallback");
  return body(version.blob.body, version.hash, cache, request, headers);
}

/**
 * 端末の言語に合う札の名前（仕様 16 節）。`?locale=` か `Accept-Language` で選び、合わなければ元の札 `base`。
 * 元の版が無ければ言語の版も選ばない。言語の版があるときは、応答の `Content-Language` と `Vary` を付ける。
 */
async function localizedEntry(deps: PublicDeps, request: Request, base: string, channel: "published" | "draft", headers: Record<string, string>): Promise<string> {
  const available = await deps.store.localesOf(base, channel);
  if (available.length === 0) return base;
  const baseLocale = deps.baseLocale == null ? null : normalizeLocale(deps.baseLocale);
  const candidates = baseLocale === null || available.includes(baseLocale) ? available : [...available, baseLocale].sort();
  const chosen = matchLocale(candidates, new URL(request.url).searchParams.get("locale"), request.headers.get("Accept-Language"));
  const screen = await deps.store.getScreen(base);
  const localized = chosen !== null && available.includes(chosen) && (channel === "draft" ? screen?.draftHash : screen?.publishedHash) != null;
  const language = localized ? chosen : baseLocale;
  if (language !== null) headers["Content-Language"] = language;
  // 見出しで中身が変わるので、共有のキャッシュを言語ごとに分ける。
  addVary(headers, "Accept-Language");
  return localized ? localeEntryName(base, chosen) : base;
}

async function previewAllowed(deps: PublicDeps, request: Request): Promise<boolean> {
  const match = /^Bearer ([A-Za-z0-9_-]{16,128})$/.exec(request.headers.get("Authorization") ?? "");
  if (match === null) return false;
  return deps.store.isPreviewTokenValid(await sha256Hex(match[1] as string), new Date(deps.now()).toISOString());
}

async function blobRoute(store: Store, request: Request, name: string): Promise<Response> {
  const hash = name.endsWith(".json") ? name.slice(0, -".json".length) : "";
  // 下書きだけの版は返さない（ハッシュが漏れても、公開前の中身は読めない）。
  const blob = HASH.test(hash) && (await store.wasPublished(hash)) ? await store.getBlob(hash) : null;
  if (blob === null) return notFound("その版は無い");
  return body(blob.body, hash, "public, max-age=31536000, immutable", request, PUBLIC_CORS);
}

/** 見本のアプリが読む架空の商品の API と、見本の画像・動画。 */
function demo(request: Request, path: string[]): Response {
  const file = path.length === 2 ? (path[1] as string) : "";
  if (path[0] === "images") return imageResponse(request, file);
  if (path[0] === "videos") return videoResponse(request, file);
  const result = demoRoute(path);
  if (result.status === 404) return notFound(result.message);
  return json(200, result.value, { ...PUBLIC_CORS, "Cache-Control": `public, max-age=${DEMO_MAX_AGE}` });
}

function imageResponse(request: Request, name: string): Response {
  const image = demoImage(name);
  if (image === null) return notFound("その画像は無い");
  // 中身は版ごとに決まる（生成したファイルを置き直すまで変わらない）ので、見本の API と同じだけ覚えさせる。
  // SVG は文書として開かれてもスクリプトを走らせない（見本の SVG にスクリプトは無いが、CDN の origin で動かさない守り）。
  const headers = {
    ...PUBLIC_CORS, "Content-Type": image.type, "Cache-Control": `public, max-age=${DEMO_MAX_AGE}`,
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  };
  return new Response(request.method === "HEAD" ? null : image.bytes, { status: 200, headers });
}

function videoResponse(request: Request, name: string): Response {
  const video = demoVideo(name);
  if (video === null) return notFound("その動画は無い");
  const size = video.bytes.byteLength;
  const headers: Record<string, string> = {
    ...PUBLIC_CORS, "Content-Type": video.type, "Cache-Control": `public, max-age=${DEMO_MAX_AGE}`, "Accept-Ranges": "bytes",
  };
  const range = byteRange(request.headers.get("Range"), size);
  if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  if (range === null) return new Response(request.method === "HEAD" ? null : video.bytes, { status: 200, headers: { ...headers, "Content-Length": String(size) } });
  const part = video.bytes.slice(range.start, range.end + 1);
  headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
  headers["Content-Length"] = String(part.byteLength);
  return new Response(request.method === "HEAD" ? null : part, { status: 206, headers });
}
