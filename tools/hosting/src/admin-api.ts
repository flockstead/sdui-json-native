// 管理の API（Access のログインが要る）。経路の一覧は api.ts の先頭。札 1 つの読み書きは entry-api.ts。

import type { Caller } from "./access.ts";
import { checkScreenTests, checkTheme, checkTranslations, isObject, MAX_SCREEN_TESTS_BYTES, MAX_THEME_BYTES, MAX_TRANSLATIONS_BYTES, sha256Hex } from "./document.ts";
import { APP_CONTENT, COMPONENTS_CONTENT, entryRoute, rolloutRoute, SCREEN_CONTENT, type AdminCall, type EntryKind } from "./entry-api.ts";
import { error, json, noRoute, readJsonObject, readTextLimited, wrongMethod } from "./http.ts";
import { normalizeLocale } from "./locale.ts";
import { parseLocaleName } from "./locale-entry.ts";
import { MAX_META_BYTES, metaView, parseMetaPatches } from "./meta.ts";
import { SCREEN_NAME } from "./names.ts";
import { releaseRoute } from "./release-api.ts";
import { APP_ENTRY_PREFIX, COMPONENTS_ENTRY_PREFIX, localeEntryName, TESTS_ENTRY_PREFIX, THEME_ENTRY, THEMES_ENTRY_PREFIX, TRANSLATIONS_ENTRY_PREFIX, type Screen, type Store } from "./store.ts";

/** プレビュー用トークンの有効期間。 */
export const PREVIEW_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
/** 一度に書ける枠の位置の数。 */
export const MAX_BOARD_POSITIONS = 500;
/** 枠の位置の座標の絶対値の上限（キャンバスの外へ飛ばした値・桁あふれを入れない）。 */
export const MAX_BOARD_COORDINATE = 10_000_000;
/** 枠の位置の本文の大きさの上限。 */
const MAX_BOARD_BYTES = 64 * 1024;
/** 一覧に付ける下書きの中身の合計（Worker のメモリと答えの大きさを抑える。超えた画面は 1 つずつ読む）。 */
const MAX_LISTED_DRAFT_BYTES = 4 * 1024 * 1024;

export interface AdminDeps {
  store: Store;
  now(): number;
  randomBytes(length: number): Uint8Array;
}

/** テーマは 1 つだけ。消す操作は持たない（空のテーマ {} を公開すればよい）。 */
const THEME_KIND: EntryKind = {
  check: checkTheme, limit: MAX_THEME_BYTES, what: "テーマ", missing: "テーマはまだ無い", notPublished: "公開したことのないテーマの版", permanent: true,
};
const SCREEN_KIND: EntryKind = { ...SCREEN_CONTENT, missing: "その画面は無い", notPublished: "この画面で公開したことのない版", rollout: true };

/** 名前で置く札の置き場（`/v1/admin/<head>` で一覧、`/v1/admin/<head>/<名前>` で 1 つ）。 */
interface Shelf {
  prefix: string;
  /** 名前が読めないときの文言の主語。 */
  nameOf: string;
  list(store: Store): Promise<Screen[]>;
  kind(name: string): EntryKind;
}

const SHELVES: ReadonlyMap<string | undefined, Shelf> = new Map<string, Shelf>([
  ["apps", {
    prefix: APP_ENTRY_PREFIX, nameOf: "アプリ名", list: (store) => store.listApps(),
    kind: () => ({ ...APP_CONTENT, missing: "そのアプリは無い", notPublished: "このアプリで公開したことのない版" }),
  }],
  ["components", {
    prefix: COMPONENTS_ENTRY_PREFIX, nameOf: "部品の束の名前", list: (store) => store.listComponentLibraries(),
    kind: () => ({ ...COMPONENTS_CONTENT, missing: "その部品の束は無い", notPublished: "この部品の束で公開したことのない版" }),
  }],
  ["themes", {
    prefix: THEMES_ENTRY_PREFIX, nameOf: "テーマの名前", list: (store) => store.listThemes(),
    kind: () => ({ check: checkTheme, limit: MAX_THEME_BYTES, what: "テーマ", missing: "そのテーマは無い", notPublished: "このテーマで公開したことのない版" }),
  }],
  // 画面のテスト。アプリには配らないので、公開の API（/v1/…）には出さない。
  ["tests", {
    prefix: TESTS_ENTRY_PREFIX, nameOf: "画面名", list: (store) => store.listScreenTests(),
    kind: (name) => ({
      check: (text) => checkScreenTests(text, name), limit: MAX_SCREEN_TESTS_BYTES, what: "画面のテスト",
      missing: "この画面のテストは無い", notPublished: "この画面のテストで公開したことのない版",
    }),
  }],
]);

const invalidName = (nameOf: string): Response => error(400, "invalidName", `${nameOf}は英数字で始まり、英数字・- ・_ の 64 文字まで`);

export async function adminRoute(deps: AdminDeps, request: Request, path: string[], { email: actor, place }: Caller): Promise<Response> {
  const { store } = deps;
  const [head, name, action, ...rest] = path;
  const method = request.method;
  const call: AdminCall = { store, request, actor, now: new Date(deps.now()).toISOString() };
  if (rest.length > 0) return noRoute();
  if (head === "me" && name === undefined) return method === "GET" ? json(200, { email: actor, place }) : wrongMethod("GET だけ");
  if (head === "preview-tokens" && name === undefined) return previewToken(deps, call);
  if (head === "releases") {
    const context = { actor, now: call.now, newId: toBase64Url(deps.randomBytes(12)) };
    const result = await releaseRoute(store.releases, method, name, action, () => readJsonObject(request), context);
    return json(result.status, result.body);
  }
  if (head === "board") return boardRoute(call, name, action);
  if (head === "meta") return metaRoute(call, name);
  // テーマは 1 つだけなので、名前の所が操作（/v1/admin/theme/<操作>）。
  if (head === "theme") return action === undefined ? entryRoute(call, THEME_ENTRY, name, THEME_KIND) : noRoute();
  if (head === "locales") return localeRoute(call, name, action);
  if (head === "translations") return translationRoute(call, name, action);
  if (head === "screens") return screenRoute(call, name, action);
  const shelf = SHELVES.get(head);
  if (head === undefined || shelf === undefined) return noRoute();
  if (name === undefined) return method === "GET" ? json(200, { [head]: await shelf.list(store) }) : wrongMethod("GET だけ");
  return SCREEN_NAME.test(name) ? entryRoute(call, shelf.prefix + name, action, shelf.kind(name)) : invalidName(shelf.nameOf);
}

/** 下書きを読むトークンを発行する。 */
async function previewToken({ store, now, randomBytes }: AdminDeps, call: AdminCall): Promise<Response> {
  if (call.request.method !== "POST") return wrongMethod("POST だけ");
  const token = toBase64Url(randomBytes(32));
  const expiresAt = new Date(now() + PREVIEW_TOKEN_TTL_MS).toISOString();
  await store.addPreviewToken(await sha256Hex(token), expiresAt, call.actor, call.now);
  return json(201, { token, expiresAt });
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function boardRoute({ store, request, now }: AdminCall, name: string | undefined, action: string | undefined): Promise<Response> {
  const method = request.method;
  if (name === undefined) {
    if (method !== "GET") return wrongMethod("GET だけ");
    const positions: Record<string, { x: number; y: number }> = {};
    for (const row of await store.boardPositions()) positions[row.name] = { x: row.x, y: row.y };
    return json(200, { positions });
  }
  if (name !== "positions" || action !== undefined) return noRoute();
  if (method !== "PUT") return wrongMethod("PUT だけ");
  const text = await readTextLimited(request, MAX_BOARD_BYTES);
  if (text === null) return error(413, "tooLarge", `本文が ${MAX_BOARD_BYTES} バイトを超えている`);
  const parsed = parseBoardPositions(text);
  if (!parsed.ok) return error(400, "invalidPositions", parsed.message);
  const saved = await store.saveBoardPositions(parsed.positions, now);
  return json(200, { saved });
}

async function metaRoute({ store, request, actor, now }: AdminCall, name: string | undefined): Promise<Response> {
  const method = request.method;
  if (name !== undefined) return noRoute();
  if (method === "GET") return json(200, { meta: metaView(await store.meta.all()) });
  if (method !== "PUT") return wrongMethod("GET か PUT だけ");
  const text = await readTextLimited(request, MAX_META_BYTES);
  if (text === null) return error(413, "tooLarge", `本文が ${MAX_META_BYTES} バイトを超えている`);
  const parsed = parseMetaPatches(text);
  if (!parsed.ok) return error(400, "invalidMeta", parsed.message);
  const saved = await store.meta.save(parsed.patches, actor, now);
  if (!saved.ok) return error(409, "invalidPeriod", "公開期間の始まりが、終わりより後になっています。どちらかを直してください");
  return json(200, { saved: saved.saved });
}

const badLocale = (): Response => error(400, "invalidLocale", "言語タグが読めない（ja・en-US・zh-Hant など）");
const unevenLocale = (locale: string): Response => error(400, "invalidLocale", `言語タグは形をそろえて書く（${locale}）`, { locale });

/** 元の札の種類ごとの、言語の版の中身と、元の札が無いときの文言。 */
const LOCALIZED = {
  screen: { content: SCREEN_CONTENT, missingBase: "元の画面が無い（先に画面を作る）" },
  app: { content: APP_CONTENT, missingBase: "元のアプリの設定が無い" },
  components: { content: COMPONENTS_CONTENT, missingBase: "元の部品の束が無い" },
};

/** 言語の版。名前は `<元の札>@<言語タグ>`（locale-entry.ts）。 */
async function localeRoute(call: AdminCall, name: string | undefined, action: string | undefined): Promise<Response> {
  const { store } = call;
  if (name === undefined) {
    if (call.request.method !== "GET") return wrongMethod("GET だけ");
    const locales = (await store.listLocales()).flatMap((entry) => {
      const parsed = parseLocaleName(entry.name);
      return parsed === null || parsed.locale === null ? [] : [{ ...entry, screen: parsed.base, kind: parsed.kind, target: parsed.target, locale: parsed.locale }];
    });
    return json(200, { locales });
  }
  const parsed = parseLocaleName(name);
  if (parsed === null) return error(400, "invalidName", "名前は <元の札>@<言語タグ>（元の札は画面名・_app.<アプリ名>・_components.<束の名前>。名前は英数字で始まり、英数字・- ・_ の 64 文字まで）");
  if (parsed.locale === null) return parsed.normalized === null ? badLocale() : unevenLocale(parsed.normalized);
  const { content, missingBase } = LOCALIZED[parsed.kind];
  // 元の札の無い言語の版は作らない（配信で選ばれない札を残さない）。
  if (action === "draft" && (await store.getScreen(parsed.base)) === null) return error(404, "notFound", missingBase);
  return entryRoute(call, localeEntryName(parsed.base, parsed.locale), action, { ...content, missing: "その言語の版は無い", notPublished: "この言語の版で公開したことのない版" });
}

/** 訳の表（エディタの翻訳の画面だけが使う）。名前は言語タグ。下書きだけを持ち、公開しない・配らない。 */
async function translationRoute(call: AdminCall, name: string | undefined, action: string | undefined): Promise<Response> {
  if (name === undefined) return call.request.method === "GET" ? json(200, { translations: await call.store.listTranslations() }) : wrongMethod("GET だけ");
  const normalized = normalizeLocale(name);
  if (normalized === null) return badLocale();
  if (normalized !== name) return unevenLocale(normalized);
  if (action !== undefined && action !== "draft") return error(404, "notFound", "訳の表は下書きだけ（公開しない）");
  return entryRoute(call, TRANSLATIONS_ENTRY_PREFIX + name, action, {
    check: checkTranslations, limit: MAX_TRANSLATIONS_BYTES, what: "訳の表", missing: "この言語の訳の表は無い", notPublished: "公開しない",
  });
}

async function screenRoute(call: AdminCall, name: string | undefined, action: string | undefined): Promise<Response> {
  const { store, request } = call;
  if (name === undefined) {
    if (request.method !== "GET") return wrongMethod("GET だけ");
    // 一部に試している画面が、画面を 1 つずつ開かなくても分かるように印を付ける。
    // ?drafts=1 で下書きの中身も一緒に返す（エディタが開くとき）。
    const withDrafts = new URL(request.url).searchParams.get("drafts") === "1";
    const [screens, trying] = await Promise.all([withDrafts ? listedDrafts(store) : store.listScreens(), store.rolloutNames()]);
    return json(200, { screens: screens.map((screen) => (trying.has(screen.name) ? { ...screen, rollout: true } : screen)) });
  }
  if (!SCREEN_NAME.test(name)) return invalidName("画面名");
  return action === "rollout" ? rolloutRoute(call, name) : entryRoute(call, name, action, SCREEN_KIND);
}

/** 画面の札と、読めた下書きの中身。読めない中身は付けない（1 つ壊れていても、一覧とほかの画面は返す）。 */
async function listedDrafts(store: Store): Promise<Array<Screen & { draft?: unknown }>> {
  return (await store.listDrafts(MAX_LISTED_DRAFT_BYTES)).map(({ draft, ...screen }) => {
    if (draft === undefined) return screen;
    try {
      return { ...screen, draft: JSON.parse(draft) as unknown };
    } catch (cause) {
      console.warn("下書きの中身を読めない", JSON.stringify({ name: screen.name, cause: String(cause) }));
      return screen;
    }
  });
}

/**
 * `{ "positions": { "<画面名>": { "x": 数, "y": 数 } } }` を読む。1 つでも読めなければ全部断る（一部だけ書かない）。
 */
export function parseBoardPositions(
  text: string,
): { ok: true; positions: Array<{ name: string; x: number; y: number }> } | { ok: false; message: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, message: "JSON として読めない" };
  }
  const positions = isObject(value) ? value.positions : undefined;
  if (!isObject(positions)) return { ok: false, message: "positions（画面名 → { x, y } のオブジェクト）が要る" };
  const names = Object.keys(positions);
  if (names.length > MAX_BOARD_POSITIONS) return { ok: false, message: `一度に書けるのは ${MAX_BOARD_POSITIONS} 画面まで` };
  const result: Array<{ name: string; x: number; y: number }> = [];
  for (const name of names) {
    if (!SCREEN_NAME.test(name)) return { ok: false, message: `画面名が読めない: ${JSON.stringify(name).slice(0, 80)}` };
    const point = positions[name];
    const x = isObject(point) ? point.x : undefined;
    const y = isObject(point) ? point.y : undefined;
    const valid = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_BOARD_COORDINATE;
    if (!valid(x) || !valid(y)) return { ok: false, message: `${name} の位置は絶対値 ${MAX_BOARD_COORDINATE} までの数の x・y` };
    result.push({ name, x, y });
  }
  return { ok: true, positions: result };
}
