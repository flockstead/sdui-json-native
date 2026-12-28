// 配信の Worker（tools/hosting）の管理 API を呼ぶ。エディタと API は同じ場所（オリジン）に置く前提で、
// パスだけで呼ぶ（ログインは Cloudflare Access のクッキーで、ブラウザが付ける）。
// 通信の関数は外から渡せる（テストでは偽物を渡す）。React には触らない。

import { isLate } from "./timed-fetch.ts";
import type { EntryMeta, MetaPatch } from "./organize.ts";
import { isRecord, type Json, type JsonObject } from "./json.ts";

export interface HostingProblem {
  path: string;
  message: string;
}

export type HostingResult<T> = { ok: true; value: T } | { ok: false; status: number; message: string; problems: HostingProblem[]; conflicts?: Array<{ kind: ReleaseKind; name: string | null }> };

export interface HostingEvent {
  kind: "draft" | "publish" | "rollback";
  hash: string;
  actor: string;
  at: string;
  /** 下書きの変更の一部だけを出した公開か（release-part.ts）。 */
  partial?: boolean;
}

export interface HostingScreen {
  name: string;
  draftHash: string | null;
  publishedHash: string | null;
  updatedAt: string;
}

/** 画面の一覧の札。rollout は、一部のお客さんに試している版がある画面だけ true（前の版の配信は付けない）。 */
export interface HostingListedScreen extends HostingScreen {
  rollout?: boolean;
}

export interface HostingScreenDetail extends HostingScreen {
  draft: Json | null;
  history: HostingEvent[];
  /** 試す版（段階的な公開。画面だけ。テーマ・骨格の札には無い）。 */
  rollout?: HostingRollout | null;
  /** 公開中の版の中身（getPublished で頼んだときだけ。公開していなければ null）。 */
  published?: Json | null;
  /** 公開すると、直していなくても新しくなる組み込みの部品の定義（getPublishedWithParts で頼んだときだけ。持つのは、部品を画面に写して届ける埋め込み先だけ）。 */
  parts?: { before: JsonObject; after: JsonObject } | null;
}

/** 試す版を返す OS（tools/hosting の ROLLOUT_PLATFORMS と同じ）。 */
export const ROLLOUT_PLATFORMS = ["ios", "android", "web"] as const;
export type RolloutPlatform = (typeof ROLLOUT_PLATFORMS)[number];

/** 試す版の条件（tools/hosting の RolloutRule と同じ形）。 */
export interface RolloutRule {
  percent: number;
  minAppVersion: string | null;
  platforms: RolloutPlatform[] | null;
}

/** 置いてある試す版。 */
export interface HostingRollout extends RolloutRule {
  hash: string;
  actor: string;
  updatedAt: string;
}

/**
 * リリースに入れる札の種類（tools/hosting の ReleaseKind と同じ）。テーマは 1 つだけなので name が無い。`tests` は画面のテスト（name は画面名）、
 * `locale` は言語の版（name は `<元の札>@<言語タグ>`。元の札は画面名・`_app.<アプリ名>`・`_components.<束の名前>`）。
 */
export type ReleaseKind = "screen" | "theme" | "app" | "components" | "namedTheme" | "tests" | "locale";

/**
 * 言語の版の札（`name` は `<元の札>@<言語タグ>`）。`screen` は元の札（画面名・`_app.<アプリ名>`・`_components.<束の名前>`）、
 * `kind` はその種類、`target` は頭を除いた名前。
 */
export interface HostingLocale extends HostingScreen {
  screen: string;
  kind?: "screen" | "app" | "components";
  target?: string;
  locale: string;
}

/** リリースに入れる札 1 つ。 */
export interface ReleaseEntryInput {
  kind: ReleaseKind;
  /** 画面名・アプリ名（テーマは null）。 */
  name: string | null;
  hash: string;
  /** 下書きのままでない中身を出すとき（画面だけ）。`hash` はこの中身のハッシュ、`from` は中身を作るときに読んだ版（変わっていれば断られる）。 */
  fresh?: { document: Json; from: { draft: string; published: string } };
}

/** リリースで動かした札（`hash`・`previousHash` が null なのは「公開していない」）。 */
export interface HostingReleaseEntry {
  kind: ReleaseKind;
  name: string | null;
  hash: string | null;
  previousHash: string | null;
}

/** リリース（いくつかの札をまとめて公開・戻した 1 回）。 */
export interface HostingRelease {
  id: string;
  kind: "publish" | "rollback";
  note: string;
  reverts: string | null;
  revertedBy: string | null;
  actor: string;
  at: string;
  entries: HostingReleaseEntry[];
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

/** 画面名の決まり（tools/hosting の SCREEN_NAME と同じ）。 */
export const SCREEN_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** サーバと同じ方法で、保存される本文の sha256 を出す（保存済みの下書きと同じかを、送らずに確かめる）。 */
export async function documentHash(document: Json): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(document)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 状態コードごとの言葉。応答に理由の文が無いときと、理由の文が使う人に向かないとき（OWN_WORDS）に使う。問い合わせのときに分かるよう、番号も添える。 */
export function statusWords(status: number): string {
  // 読み込み直すと保存していない変更が消えるので、このページは残してもらう（戻ってきたら App が送り直す）。
  if (status === 401) return "ログインが切れました。このページは閉じずに、別のタブでログインし直してから戻ってきてください";
  if (status === 403) return "この操作をする権限がありません（403）";
  if (status === 413) return "大きすぎて保存できません。長い画面は、2 枚に分けてください（413）";
  if (status === 429 || status >= 500) return `サーバが混み合っているか、調子が悪いようです（${status}）`;
  return `うまくいきませんでした（${status}）`;
}

/** サーバの文（「ログインが要る」「1000000 バイトを超えている」など）では次にすることが分からないので、いつも statusWords で言う状態コード。 */
const OWN_WORDS = [401, 403, 413];

/** 待ちきれずにやめた頼みの状態コード（途中のサーバが返す「時間切れ」と同じ扱い）。サーバでは、まだ続いているかもしれない。 */
export const LATE = 504;

/** 答えを最後まで受け取れなかった（届いたかは分からない）。 */
function unanswered(path: string, error: unknown): HostingResult<never> {
  console.warn("配信に届かない", path, error); // 画面には普通の言葉だけを出す。
  if (isLate(error)) return { ok: false, status: LATE, message: "サーバの返事がありません", problems: [] };
  return { ok: false, status: 0, message: "インターネットにつながりません", problems: [] };
}

export function createHostingClient(fetchImpl: Fetch) {
  async function call<T>(method: string, path: string, body?: string, extraHeaders: Record<string, string> = {}): Promise<HostingResult<T>> {
    let response: Response;
    try {
      response = await fetchImpl(path, {
        method,
        headers: body === undefined ? extraHeaders : { "Content-Type": "application/json", ...extraHeaders },
        body,
        credentials: "same-origin",
        // Access のログインが切れていると、ログイン画面へ転送される。追わずに「切れている」と知らせる。
        redirect: "manual",
      });
    } catch (error) {
      return unanswered(path, error);
    }
    if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
      // 転送の応答の status は 0 で「つながらない」と区別できないので、401 にする（待って送り直しても直らない）。
      return { ok: false, status: 401, message: statusWords(401), problems: [] };
    }
    let value: unknown = null;
    try {
      value = await response.json();
    } catch (error) {
      // 答えの途中でつながりが切れた。中身を読めていないので、うまくいったことにしない。
      if (!(error instanceof SyntaxError)) return unanswered(path, error);
      // 本文が JSON でない（Worker の手前で返された）ときは、状態コードだけで知らせる。
    }
    if (!response.ok) {
      const message = isRecord(value) && typeof value.message === "string" && !OWN_WORDS.includes(response.status) ? value.message : statusWords(response.status);
      const problems = isRecord(value) && Array.isArray(value.problems) ? (value.problems as HostingProblem[]) : [];
      // まとめての公開・戻すで合わなかった札（リリース）。
      if (isRecord(value) && Array.isArray(value.conflicts)) return { ok: false, status: response.status, message, problems, conflicts: value.conflicts as Array<{ kind: ReleaseKind; name: string | null }> };
      return { ok: false, status: response.status, message, problems };
    }
    // 管理 API はいつも中身のある答えを返す。別のもの（ログインの画面など）が返ってきたら、済んだかは分からない。
    if (!isRecord(value)) return { ok: false, status: 502, message: "サーバの返事を読めませんでした", problems: [] };
    return { ok: true, value: value as T };
  }

  /** まとめて公開する（1 つでも下書きが変わっていれば何も公開しない）。 */
  const createRelease = (note: string, entries: readonly ReleaseEntryInput[]) =>
    call<{ release: HostingRelease }>("POST", "/v1/admin/releases", JSON.stringify({ note, entries: entries.map((e) => (e.kind === "theme" ? { kind: e.kind, hash: e.hash } : { kind: e.kind, name: e.name, hash: e.hash, ...e.fresh })) }));
  /** 札 1 つだけのリリースで公開する（画面ごとの公開の操作も、リリースとして残す）。 */
  const publishOne = async (entry: ReleaseEntryInput): Promise<HostingResult<{ publishedHash: string }>> => {
    const result = await createRelease("", [entry]);
    return result.ok ? { ok: true, value: { publishedHash: entry.hash } } : result;
  };
  const screenPath = (name: string) => `/v1/admin/screens/${encodeURIComponent(name)}`;
  const appPath = (name: string) => `/v1/admin/apps/${encodeURIComponent(name)}`;
  const libraryPath = (name: string) => `/v1/admin/components/${encodeURIComponent(name)}`;
  const namedThemePath = (name: string) => `/v1/admin/themes/${encodeURIComponent(name)}`;
  const testsPath = (name: string) => `/v1/admin/tests/${encodeURIComponent(name)}`;
  const localePath = (screen: string, locale: string) => `/v1/admin/locales/${encodeURIComponent(`${screen}@${locale}`)}`;
  const translationsPath = (locale: string) => `/v1/admin/translations/${encodeURIComponent(locale)}`;
  /** 札 [path] の下書きを保存する。`baseHash` は編集の元にした下書き（saveDraft の説明）。 */
  const saveTo = (path: string, document: Json, baseHash?: string) => call<{ draftHash: string }>("PUT", `${path}/draft`, JSON.stringify(document), preconditions(baseHash));

  const publishedPath = (kind: "screen" | "components" | "theme" | "namedTheme" | "app", name: string | null) =>
    kind === "theme" ? "/v1/admin/theme" : kind === "screen" ? screenPath(name ?? "") : kind === "app" ? appPath(name ?? "") : kind === "namedTheme" ? namedThemePath(name ?? "") : libraryPath(name ?? "");

  return {
    /** 公開中の版の中身（下書きの変更を破棄して戻す先）。公開していなければ published が null。[hash] を渡すと、前に公開したその版（無い版・前の配信では null か無し）。 */
    getPublished: (kind: "screen" | "components" | "theme" | "namedTheme" | "app", name: string | null, hash = "1") => call<HostingScreenDetail>("GET", `${publishedPath(kind, name)}?published=${hash}`),
    /** 公開中の画面・部品の束の中身と、公開すると一緒に新しくなる部品。 */
    getPublishedWithParts: (kind: "screen" | "components", name: string) => call<HostingScreenDetail>("GET", `${publishedPath(kind, name)}?published=1&parts=1`),
    me: () => call<{ email: string; place?: string }>("GET", "/v1/admin/me"),
    list: () => call<{ screens: HostingListedScreen[] }>("GET", "/v1/admin/screens"),
    /** 一覧に下書きの中身も付けて読む（開くとき。付いていない画面は get で読む。前の版の配信は付けない）。 */
    listWithDrafts: () => call<{ screens: Array<HostingListedScreen & { draft?: Json }> }>("GET", "/v1/admin/screens?drafts=1"),
    get: (name: string) => call<HostingScreenDetail>("GET", screenPath(name)),
    /**
     * `baseHash` は編集の元にした下書きのハッシュ。別の保存で変わっていたら 412 で断られる（上書きしない）。
     * 無ければ（まだ無いと確かめた画面）まだ無いときだけ作る。確かめた後に別の人が作っていたら 412。
     */
    saveDraft: (name: string, document: Json, baseHash?: string) => saveTo(screenPath(name), document, baseHash),
    /** 画面を公開する（札 1 つのリリース。`hash` は今の下書きか今の試す版）。 */
    publish: (name: string, hash: string) => publishOne({ kind: "screen", name, hash }),
    /** 前に公開した版に戻す（言語の版も、配信がその頃のものに戻す）。 */
    rollback: (name: string, hash: string) => call<{ publishedHash: string }>("POST", `${screenPath(name)}/rollback`, JSON.stringify({ hash })),
    /** 試す版を置く・条件を変える（`hash` は今の下書きか今の試す版）。全員に広げるのは `publish` に試す版のハッシュを渡す。 */
    setRollout: (name: string, hash: string, rule: RolloutRule) =>
      call<{ rollout: HostingRollout }>("PUT", `${screenPath(name)}/rollout`, JSON.stringify({ hash, ...rule })),
    /** 試す版を止める（全員に公開中の版を返す）。 */
    stopRollout: (name: string) => call<{ rollout: null }>("DELETE", `${screenPath(name)}/rollout`, "{}"),
    /** 試している版の、開いた・押した数（数える埋め込み先の管理 API だけが持つ。読むのは rollout-results.ts）。 */
    rolloutResults: (name: string) => call<Json>("GET", `${screenPath(name)}/rollout/results`),
    /** 画面を消す（`hash` は今の下書きのハッシュ。変わっていれば 409 で消さない）。配信からも消える。 */
    deleteScreen: (name: string, hash: string) => call<{ name: string; deleted: true }>("DELETE", screenPath(name), JSON.stringify({ hash })),
    /** キャンバスの枠の位置。 */
    board: () => call<{ positions: unknown }>("GET", "/v1/admin/board"),
    /** 枠の位置をまとめて書く（書かなかった画面はそのまま）。 */
    saveBoardPositions: (positions: Record<string, { x: number; y: number }>) =>
      call<{ saved: number }>("PUT", "/v1/admin/board/positions", JSON.stringify({ positions })),
    /** 画面・部品の束を整理する情報（タグ・公開期間・アーカイブ。#999）。キーは札の名前（部品の束は `_components.<名前>`）。 */
    meta: () => call<{ meta: Record<string, EntryMeta> }>("GET", "/v1/admin/meta"),
    /** 整理の情報をまとめて書く（書いた項目だけを変える。期間が逆になる札が 1 つでもあれば 409 で何も書かない）。 */
    saveMeta: (meta: Record<string, MetaPatch>) => call<{ saved: number }>("PUT", "/v1/admin/meta", JSON.stringify({ meta })),
    /** テーマ（仕様 15 節の JSON）。まだ無ければ 404。札の name は `_theme`。 */
    getTheme: () => call<HostingScreenDetail>("GET", "/v1/admin/theme"),
    /** テーマの下書きを保存する（`baseHash` は画面と同じく、編集の元にした下書き）。 */
    saveTheme: (theme: Json, baseHash?: string) => saveTo("/v1/admin/theme", theme, baseHash),
    publishTheme: (hash: string) => publishOne({ kind: "theme", name: null, hash }),
    /** アプリの骨格（仕様 18 節）の札の一覧。 */
    listApps: () => call<{ apps: HostingScreen[] }>("GET", "/v1/admin/apps"),
    /** アプリの骨格の札・下書き・履歴。まだ無ければ 404。 */
    getApp: (name: string) => call<HostingScreenDetail>("GET", appPath(name)),
    /** アプリの骨格の下書きを保存する（`baseHash` は画面と同じく、編集の元にした下書き）。 */
    saveApp: (name: string, app: Json, baseHash?: string) => saveTo(appPath(name), app, baseHash),
    publishApp: (name: string, hash: string) => publishOne({ kind: "app", name, hash }),
    /** 部品の束（仕様 1.6 節）の札の一覧。 */
    listComponentLibraries: () => call<{ components: HostingScreen[] }>("GET", "/v1/admin/components"),
    /** 部品の束の札・下書き・履歴。まだ無ければ 404。 */
    getComponentLibrary: (name: string) => call<HostingScreenDetail>("GET", libraryPath(name)),
    /** 部品の束の下書きを保存する（`baseHash` は画面と同じく、編集の元にした下書き）。 */
    saveComponentLibrary: (name: string, library: Json, baseHash?: string) => saveTo(libraryPath(name), library, baseHash),
    publishComponentLibrary: (name: string, hash: string) => publishOne({ kind: "components", name, hash }),
    /** 名前付きのテーマ（骨格の theme が指す）の札の一覧。既定のテーマ（getTheme）は入らない。 */
    listNamedThemes: () => call<{ themes: HostingScreen[] }>("GET", "/v1/admin/themes"),
    /** 名前付きのテーマの札・下書き・履歴。まだ無ければ 404。 */
    getNamedTheme: (name: string) => call<HostingScreenDetail>("GET", namedThemePath(name)),
    /** 名前付きのテーマの下書きを保存する（`baseHash` は画面と同じく、編集の元にした下書き）。 */
    saveNamedTheme: (name: string, theme: Json, baseHash?: string) => saveTo(namedThemePath(name), theme, baseHash),
    publishNamedTheme: (name: string, hash: string) => publishOne({ kind: "namedTheme", name, hash }),
    /** 画面のテスト（本文は sdui-test.jar のファイルの形 `{"screen", "tests"}`）の札の一覧。名前は画面名。 */
    listScreenTests: () => call<{ tests: HostingScreen[] }>("GET", "/v1/admin/tests"),
    /** 画面のテストの札・下書き・履歴。まだ無ければ 404。 */
    getScreenTests: (name: string) => call<HostingScreenDetail>("GET", testsPath(name)),
    /** 画面のテストの下書きを保存する（`baseHash` は画面と同じく、編集の元にした下書き）。 */
    saveScreenTests: (name: string, file: Json, baseHash?: string) => saveTo(testsPath(name), file, baseHash),
    /** 画面の言語の版の札の一覧（全部の画面の分）。 */
    listLocales: () => call<{ locales: HostingLocale[] }>("GET", "/v1/admin/locales"),
    /** 言語の版の札・下書き・履歴。まだ無ければ 404。 */
    getLocale: (screen: string, locale: string) => call<HostingScreenDetail>("GET", localePath(screen, locale)),
    /** 言語の版の下書きを保存する（`baseHash` は画面と同じく、編集の元にした下書き。言語タグは形をそろえたもの）。 */
    saveLocale: (screen: string, locale: string, document: Json, baseHash?: string) => saveTo(localePath(screen, locale), document, baseHash),
    /** 言語の版を公開する（札 1 つのリリース）。 */
    publishLocale: (screen: string, locale: string, hash: string) => publishOne({ kind: "locale", name: `${screen}@${locale}`, hash }),
    /** 言語の版を消す（`hash` は今の下書き）。 */
    deleteLocale: (screen: string, locale: string, hash: string) => call<{ deleted: true }>("DELETE", localePath(screen, locale), JSON.stringify({ hash })),
    /** 訳の表（翻訳の画面が、訳したときの原文を覚える）の札の一覧（名前は言語タグ）。 */
    listTranslations: () => call<{ translations: HostingScreen[] }>("GET", "/v1/admin/translations"),
    /** 1 つの言語の訳の表。まだ無ければ 404。 */
    getTranslations: (locale: string) => call<HostingScreenDetail>("GET", translationsPath(locale)),
    /** 訳の表を保存する（`baseHash` は編集の元にした下書き。公開はしない）。 */
    saveTranslations: (locale: string, table: Json, baseHash?: string) => saveTo(translationsPath(locale), table, baseHash),
    /** リリースの新しい順の一覧（50 件まで）。 */
    releases: () => call<{ releases: HostingRelease[] }>("GET", "/v1/admin/releases"),
    createRelease,
    /** リリースをまとめて戻す（後で公開し直した・消した札があれば何も戻さない）。 */
    rollbackRelease: (id: string, note = "") => call<{ release: HostingRelease }>("POST", `/v1/admin/releases/${encodeURIComponent(id)}/rollback`, JSON.stringify({ note })),
    issuePreviewToken: () => call<{ token: string; expiresAt: string }>("POST", "/v1/admin/preview-tokens", "{}"),
  };
}

export type HostingClient = ReturnType<typeof createHostingClient>;

/**
 * 下書きの保存に付ける条件。編集の元にした版があれば If-Match、無ければ（まだ無い名前の最初の保存）If-None-Match: *
 * （確かめてから保存するまでに別の人が作った下書きを置き換えない）。
 */
function preconditions(baseHash: string | undefined): Record<string, string> {
  return baseHash === undefined ? { "If-None-Match": "*" } : { "If-Match": `"${baseHash}"` };
}
