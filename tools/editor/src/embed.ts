// エディタを別のページの中（iframe）に埋め込んで、親のページと画面ドキュメントを受け渡す手順。
// React に触れない。受け渡しの配管は embed-bridge.ts。
//
// 決まり:
// - `?embed=1` で開いたときだけ埋め込みとして動く。配信（tools/hosting）は読まず、親から受けた画面の組だけを編集する。保存は親がする。
// - 画面は名前（ボードの画面の名前・遷移の行き先）ごとの組で受け渡す。足した画面・消した画面も、組から分かる。
// - アプリの骨格（下のタブ・最初の画面）も 1 つ受け渡す。エディタの「アプリの骨格」の欄で直す。
// - テーマ（仕様 15 節）も 1 つ受け渡す。親が theme を送ったら、右の欄の「テーマ」で直した分を changed の theme で返す。
//   親が送らなければ、エディタのテーマは手元だけ（changed の theme は null）。
// - 親の origin は `?parent=<origin>` で渡す。無ければエディタと同じ origin。https か、手元（localhost・127.0.0.1）の http だけを許す。
// - `?look=admin` を付けると、外枠（帯・左右の欄・入力欄・ボタン）を埋め込み先の管理画面に寄せた見た目にする（
//   キャンバスの画面のプレビューは変えない）。知らない値は既定の見た目。見た目そのものは admin-look.css。
// - `?translate=menu` は翻訳の画面の入口を親が持つ（ツールバーの「翻訳」を出さない。親のナビの「AI とつなぐ」などと並べる）。
//   `?translate=open` はエディタを出さず、翻訳の画面だけを 1 枚のページで出す（親のナビの「翻訳」のページ。`?hosting=1` のときだけ。TranslatePage.tsx）。
// - 選んでいる画面と部品が変わったら selected で知らせる（親のアシスタントが「ここ」を分かるように）。
// - 受けるのは親の窓から、その origin から来た、形の合う知らせだけ。ほかは捨てる（知らないページから画面を差し替えられない）。
// - 整理の情報（タグ・公開期間・アーカイブ。#999）は親に預ける（#1638）。meta-get で読み、meta-save で書き（1 札分の書いた項目だけ）、
//   親は同じ id の meta で答える（{ok: true, meta} か {ok: true, saved} か {ok: false, message}）。答えない親なら整理のタブは「読めない」。
// - `?launch=<画面の名前>` はその画面をアプリの起動画面、`?failure=<画面の名前>` は読み込めないときの画面、`?keep=<名前,…>` はアプリが名前で使う画面として、印・説明・消すときの
//   知らせを出す（screen-roles.ts）。
// - `?pick=image,product,collection` は、親が選び手を持つ種類。pick（{kind}）で頼むと、親は同じ id の picked（{value}）で答える。商品なら
//   product（{title, image, price, varied}。どれも省ける）を添えると、商品のカードの写真・名前・値段もそろえて変えられる。
//   商品・コレクションには gid（名前を変えても変わらない id）も添えられる。images は写真を何枚かまとめて（picked の values）、video は店の動画（poster に、再生する前に見せる写真の URL を添えられる）。
// - `?query=<endpoint>` は、親がその endpoint の GraphQL のクエリ（params.query・variables）を試しに流せることを言う。右の欄の「データ」で
//   その endpoint のクエリを足せ、query-run（{endpoint, params}）で頼むと、親は同じ id の query-result（{ok: true, data} か {ok: false, message}）で
//   答える。エディタは答えを見せるだけで、画面にも配信にも書かない（graphql-source.ts）。
// - 開いたときに reads-get で、コンポーネントが「何を読むか」の選択肢を聞く。親は同じ id の reads
//   （{reads: [{component, choices: [{label, args, pick?: {kind: "collection", arg}}]}]}）で答える。args はその選択肢で渡す引数、
//   pick は選び手で選んだものの gid を入れる引数（declared-reads.ts）。1 件に replaces: {component, args?, unless?} があれば、component
//   （前の作り）を足す一覧から外し、置いてあるものは 1 回の操作でこの 1 件に替えられる。hidden: true は、一覧に出さないだけ（newer-parts.ts）。
// - `?rollout=0` は、下書きをお客さんの一部にだけ出せない埋め込み（公開した版だけをアプリに写す店など）。「下書きを一部に試す」と、配信の URL（そういう埋め込みには無い）を出さない。
// - `?rollout=percent` は、一部に試せるが、割合だけで選ぶ埋め込み（アプリが版・OS を知らせない店など。配信の URL も無い）。親の管理 API は
//   `GET /v1/admin/screens/<名前>/rollout/results`（{current, trial} のそれぞれに {views, taps}）で、開いた・押した数を答える（rollout-results.ts）。
// - `?login=1` は、アプリがお客さんのログインの様子を式の `env.loggedIn` で渡す埋め込み。ログインしている人・していない人にだけ出すのを選べる。
// - `?bought=1` は、アプリがお客さんが買ったことがあるかを式の `env.bought`（true・false。分からなければ null）で渡す埋め込み。まだ買ったことがない人・
//   買ったことがある人にだけ出すのを選べる。
// - `?library=<x.y.z>` は、お客さんが使っているアプリに入っているライブラリの版。その版がまだ知らない部品は一覧に出さず、使っている画面は
//   「まだ出ません」と知らせる（app-version.ts）。
// - `?hosting=1` で配信にアプリが 1 つだけなら、そのアプリを開いておく（起動画面の欄が「最初の画面」を描けるように。開くだけで保存はしない）。
// - `?hosting=1` を付けると、親が配信と同じ管理 API（/v1/admin。tools/hosting）を持つものとして、配信につながったエディタと同じに動く。
//   画面・骨格・テーマ・部品の束などは管理 API から読み書きし（自動で下書きに保存・公開・リリース・整理…）、親とは token-get / token で
//   管理 API に付けるトークン（Authorization: Bearer）を受け取る。親が画面の組を持たないので、最初の組は親から受けずにエディタが送る
//   （読み込んだ組を changed で送り、以後も直すたびに送る。set で来た組は取り消しの段に積んで下書きに
//   保存する。changed には番号 rev を付けるので、親は最後に受けた番号を set の base に入れて返す（親が直している間に打った分を、古い中身で
//   上書きしないため。embed-received.ts）。骨格・テーマも同じく下書きに保存し、null や名前の違うアプリなど受けなかった所は、今の値を changed で送り返す）。

import { isObject, isRecord, jsonText, type Json, type JsonObject } from "./json.ts";
import type { EntryMeta, MetaPatch } from "./organize.ts";
import { parseLibraryVersion } from "./release-library.ts";
import type { Path } from "./tree.ts";
import { readKeep, readLaunch, type ScreenRoles } from "./screen-roles.ts";
import { selectedPaths, type Docs, type Selection } from "./workspace.ts";

export const READY = "jsonui-editor:ready";
export const CHANGED = "jsonui-editor:changed";
export const SET = "jsonui-editor:set";
export const SELECTED = "jsonui-editor:selected";
export const META_GET = "jsonui-editor:meta-get";
export const META_SAVE = "jsonui-editor:meta-save";
export const META = "jsonui-editor:meta";
export const TOKEN_GET = "jsonui-editor:token-get";
export const TOKEN = "jsonui-editor:token";
export const PICK = "jsonui-editor:pick";
export const PICKED = "jsonui-editor:picked";
export const QUERY_RUN = "jsonui-editor:query-run";
export const QUERY_RESULT = "jsonui-editor:query-result";
/** 「サーバに頼む」で選べる処理（頼みごとの一覧）を親に聞く。親は jobs で答える（答えない親なら、ほかの画面で使っている処理から推す）。 */
export const JOBS_GET = "jsonui-editor:jobs-get";
export const JOBS = "jsonui-editor:jobs";
/** コンポーネントが「何を読むか」の選択肢を親に聞く。親は reads で答える（答えない親なら、選ぶ欄を出さない。declared-reads.ts）。 */
export const READS_GET = "jsonui-editor:reads-get";
export const READS = "jsonui-editor:reads";

/** 親の窓の選び手で選べるもの（店の写真・商品・コレクション）。`?pick=image,product,collection` で親が持つものを言う。 */
export type PickKind = "image" | "images" | "video" | "product" | "collection";
const PICK_KINDS: readonly PickKind[] = ["image", "images", "video", "product", "collection"];
/** 1 回で選べる写真の枚数（並べられる件の上限と同じ）。 */
const MAX_PICKED = 50;

/** 外枠の見た目。default はふつうのエディタ、admin は埋め込み先の管理画面に寄せた見た目。 */
export type EmbedLook = "default" | "admin";

export interface EmbedConfig {
  /** 知らせを受け・送る親の origin。 */
  parentOrigin: string;
  /** 外枠の見た目。 */
  look: EmbedLook;
  /** 親が配信と同じ管理 API を持つか（`?hosting=1`）。 */
  hosting: boolean;
  /** 親の窓の選び手で選べるもの（`?pick=`。無ければ空）。 */
  pick: ReadonlySet<PickKind>;
  /** 店の時間帯（`?tz=Asia/Tokyo` の IANA の名前。読めない・無ければ省く）。公開期間をこの時間帯で選ぶ。 */
  timeZone?: string;
  /**
   * 翻訳の画面の入口を親が持つか（`?translate=menu`。ツールバーの「翻訳」を出さない）と、開いたらすぐ翻訳の画面にするか
   * （`?translate=open`。親のナビの「翻訳」のページで、エディタを出さず翻訳の画面だけを出す）。無ければエディタのツールバーに出す。
   */
  translate?: "menu" | "open";
  /** 親が GraphQL のクエリを試しに流せる endpoint（`?query=`。無ければ省く）。 */
  queryEndpoint?: string;
  /** 下書きを一部のお客さんにだけ出すことができない埋め込みか（`?rollout=0`。無ければ省く）。 */
  wholeOnly?: true;
  /** 一部に試すとき、割合だけで選び、開いた・押した数を見せる埋め込みか（`?rollout=percent`。無ければ省く）。 */
  percentOnly?: true;
  /** アプリがお客さんのログインの様子を式の `env.loggedIn` で渡すか（`?login=1`。無ければ省く）。渡すなら、ログインで出し分けを選べる。 */
  login?: true;
  /** アプリがお客さんが買ったことがあるかを式の `env.bought` で渡すか（`?bought=1`。無ければ省く）。 */
  bought?: true;
  /** お客さんが使っているアプリに入っているライブラリの版（`?library=x.y.z`。読めない・無ければ省く）。 */
  library?: string;
  /** アプリが名前で特別に使う画面（`?launch=<名前>` の起動画面と `?keep=<名前,…>`）。 */
  roles: ScreenRoles;
}

/** アプリの骨格（下のタブ・最初の画面。AppPanel.tsx）と、その名前。 */
export interface EmbedApp {
  name: string;
  document: JsonObject;
}

/** 親から来る知らせ。focus は開いたときに選ぶ画面。app は骨格、theme はテーマ（どちらも null は無い、undefined は今のまま）。 */
export type EmbedInbound = { type: typeof SET; screens: Record<string, JsonObject | null>; focus: string | null; base?: number; app?: EmbedApp | null; theme?: JsonObject | null };

/** 選んでいる画面と部品（paths は画面の根の部品から。最後が最後に押した部品）。 */
export interface EmbedSelection {
  screen: string | null;
  paths: readonly Path[];
}

/** 親へ送る知らせ。 */
export type EmbedOutbound =
  | { type: typeof READY }
  | { type: typeof META_GET; id: number }
  | { type: typeof TOKEN_GET; id: number }
  | { type: typeof META_SAVE; id: number; meta: Record<string, MetaPatch> }
  | { type: typeof QUERY_RUN; id: number; endpoint: string; params: JsonObject }
  | { type: typeof CHANGED; rev: number; screens: Record<string, Json>; app: EmbedApp | null; theme: JsonObject | null }
  | ({ type: typeof SELECTED } & EmbedSelection);

function allowedOrigin(text: string): string | null {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  // origin だけを受ける（パス・問い合わせが付いた値は、書き間違いとして断る）。
  return url.origin === text ? url.origin : null;
}

/** 開いた URL から埋め込みの設定を読む。埋め込みでない・親の origin が読めないなら null。 */
export function embedConfig(href: string): EmbedConfig | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.searchParams.get("embed") !== "1") return null;
  const parent = url.searchParams.get("parent");
  const parentOrigin = parent === null ? url.origin : allowedOrigin(parent);
  const look: EmbedLook = url.searchParams.get("look") === "admin" ? "admin" : "default";
  const pick = new Set((url.searchParams.get("pick") ?? "").split(",").filter((kind): kind is PickKind => (PICK_KINDS as readonly string[]).includes(kind)));
  const timeZone = knownTimeZone(url.searchParams.get("tz"));
  const translate = url.searchParams.get("translate");
  const launch = readLaunch(url.searchParams.get("launch"));
  const failure = readLaunch(url.searchParams.get("failure"));
  const library = url.searchParams.get("library");
  const queryEndpoint = url.searchParams.get("query");
  return parentOrigin === null
    ? null
    : {
        parentOrigin,
        look,
        hosting: url.searchParams.get("hosting") === "1",
        pick,
        roles: { ...(launch === null ? {} : { launch }), ...(failure === null ? {} : { failure }), keep: readKeep(url.searchParams.get("keep")) },
        ...(timeZone === null ? {} : { timeZone }),
        ...(url.searchParams.get("rollout") === "0" ? { wholeOnly: true as const } : {}),
        ...(url.searchParams.get("rollout") === "percent" ? { percentOnly: true as const } : {}),
        ...(url.searchParams.get("login") === "1" ? { login: true as const } : {}),
        ...(url.searchParams.get("bought") === "1" ? { bought: true as const } : {}),
        ...(library !== null && parseLibraryVersion(library) !== null ? { library } : {}),
        ...(translate === "menu" || translate === "open" ? { translate } : {}),
        ...(queryEndpoint !== null && ENDPOINT_NAME.test(queryEndpoint) ? { queryEndpoint } : {}),
      };
}

/** 届いた知らせを読む。親の origin からでない・形が合わない（画面が object でない・名前が空）ものは null。 */
export function readInbound(config: EmbedConfig, origin: string, data: unknown): EmbedInbound | null {
  if (origin !== config.parentOrigin || !isObject(data) || data.type !== SET || !isObject(data.screens)) return null;
  const screens: Record<string, JsonObject | null> = {};
  for (const [name, document] of Object.entries(data.screens)) {
    // エディタが読めていない画面は null で送るので、そのまま返ってくることがある。
    if (name === "" || (document !== null && !isObject(document))) return null;
    screens[name] = document;
  }
  const focus = typeof data.focus === "string" && Object.hasOwn(screens, data.focus) ? data.focus : null;
  const message: EmbedInbound = { type: SET, screens, focus, ...(typeof data.base === "number" ? { base: data.base } : {}) };
  if (Object.hasOwn(data, "app")) {
    const app = data.app;
    const valid = isObject(app) && typeof app.name === "string" && app.name !== "" && isObject(app.document);
    message.app = valid ? { name: app.name as string, document: app.document as JsonObject } : null;
  }
  if (Object.hasOwn(data, "theme")) message.theme = isObject(data.theme) ? data.theme : null;
  return message;
}

/** 受けた画面の組を、エディタの画面の組にする（並びは受けた順）。 */
export function docsFrom(screens: Record<string, JsonObject | null>): Docs {
  return new Map(Object.entries(screens));
}

/** エディタの画面の組を、親へ送る形にする。 */
export function screensOf(docs: Docs): Record<string, Json> {
  return Object.fromEntries(docs);
}

/** `JSON.stringify({ screens, app, theme })` と同じ文字列。変わっていない画面の分は作り直さない。 */
export function setText(screens: Record<string, Json>, app: EmbedApp | null, theme: JsonObject | null): string {
  const parts = Object.entries(screens).map(([name, document]) => `${JSON.stringify(name)}:${jsonText(document)}`);
  return `{"screens":{${parts.join(",")}},"app":${JSON.stringify(app)},"theme":${jsonText(theme)}}`;
}

/** エディタの選びを、親へ送る形にする（遷移の線を選んでいるときは画面なし）。 */
export function embedSelection(selection: Selection): EmbedSelection {
  if (selection === null || selection.kind === "edge") return { screen: null, paths: [] };
  return { screen: selection.screen, paths: selectedPaths(selection) };
}

/**
 * エディタの値（current、JSON の文字列）が変わったとき、親へ changed を送るかを決める純粋な関数。
 * shared は親と今そろっている値（親から最後に受けたか、最後に送った値）、applying は受けたがまだ描かれていない値。
 * 受けた値が描かれるまでの間（前の値のまま描かれた分）は送らない。送ったら、その値を shared にする。
 */
export function outboundStep(current: string, shared: string | null, applying: string | null): { send: boolean; shared: string | null; applying: string | null } {
  if (applying !== null) return { send: false, shared, applying: current === applying ? null : applying };
  if (current === shared) return { send: false, shared, applying: null };
  return { send: true, shared: current, applying: null };
}

/** 整理の情報の頼みへの親の答え。 */
export type MetaReply = { id: number; ok: true; meta?: Record<string, EntryMeta>; saved?: number } | { id: number; ok: false; message: string };

function readEntryMeta(value: unknown): EntryMeta | null {
  if (!isObject(value) || !Array.isArray(value.tags) || !value.tags.every((tag) => typeof tag === "string")) return null;
  const time = (key: string): string | null | undefined => {
    const v = value[key];
    return v === null || v === undefined ? null : typeof v === "string" ? v : undefined;
  };
  const startsAt = time("startsAt");
  const endsAt = time("endsAt");
  const archivedAt = time("archivedAt");
  if (startsAt === undefined || endsAt === undefined || archivedAt === undefined) return null;
  return { tags: value.tags as string[], startsAt, endsAt, archivedAt };
}

/** 親から来た整理の情報の答えを読む。親の origin からでない・形が合わないものは null。読めない札は除く。 */
export function readMetaReply(config: EmbedConfig, origin: string, data: unknown): MetaReply | null {
  if (origin !== config.parentOrigin || !isObject(data) || data.type !== META || typeof data.id !== "number") return null;
  if (data.ok !== true) return { id: data.id, ok: false, message: typeof data.message === "string" ? data.message : "管理画面で受け付けられませんでした" };
  const reply: MetaReply = { id: data.id, ok: true };
  if (isObject(data.meta)) {
    const meta: Record<string, EntryMeta> = {};
    for (const [name, value] of Object.entries(data.meta)) {
      const read = readEntryMeta(value);
      if (read !== null) meta[name] = read;
    }
    reply.meta = meta;
  }
  if (typeof data.saved === "number" && Number.isInteger(data.saved) && data.saved >= 0) reply.saved = data.saved;
  return reply;
}

/** 管理 API に付けるトークンの親の答え（token が null なら親が出せなかった）。 */
export interface TokenReply {
  id: number;
  token: string | null;
}

/** 親から来たトークンの答えを読む。親の origin からでない・形が合わないものは null。 */
export function readTokenReply(config: EmbedConfig, origin: string, data: unknown): TokenReply | null {
  if (origin !== config.parentOrigin || !isObject(data) || data.type !== TOKEN || typeof data.id !== "number") return null;
  // ヘッダーに入らない文字（改行など）を含むトークンは使わない。
  const token = typeof data.token === "string" && /^[\x21-\x7e]{1,8192}$/.test(data.token) ? data.token : null;
  return { id: data.id, token };
}

/** 親の選び手の答え（value が null なら選ばなかった）。image は写真の URL、images は values に写真の URL の並び、video は動画のファイルの URL、product・collection は handle。 */
export interface PickReply {
  id: number;
  value: string | null;
  /** 選んだ商品・コレクションの、名前や URL を変えても変わらない id（親が教えるときだけ）。 */
  gid?: string;
  /** まとめて選んだ写真の URL（images。選んだ順）。 */
  values?: string[];
  /** 選んだ動画の、再生する前に見せる写真の URL（video で、親が教えるときだけ）。 */
  poster?: string;
  /** 選んだ商品の中身（product で、親が教えるときだけ）。商品のカードの写真・名前・値段をそろえるのに使う。 */
  product?: PickedProduct;
}

/** 選んだ商品の中身。price は通貨の記号の無い数（"2180.00"）、varied は種類によって値段が違うか（price はいちばん安いもの）。 */
export interface PickedProduct {
  title?: string;
  image?: string;
  price?: string;
  varied?: boolean;
}

const isHttps = (url: unknown): url is string => typeof url === "string" && url.length <= 2048 && /^https:\/\/[^\s]+$/.test(url);

/** 親が教えた商品の中身。形の合う値だけを取る（名前は 255 文字まで・改行なし、写真は https の URL）。 */
function readPickedProduct(data: unknown): PickedProduct | null {
  if (!isRecord(data)) return null;
  const { title, image, price, varied } = data;
  const product: PickedProduct = {
    ...(typeof title === "string" && title.trim() !== "" && title.length <= 255 && !/[\r\n]/.test(title) ? { title } : {}),
    ...(isHttps(image) ? { image } : {}),
    ...(typeof price === "string" && /^\d{1,12}(\.\d{1,3})?$/.test(price) ? { price } : {}),
    ...(varied === true ? { varied } : {}),
  };
  return Object.keys(product).length === 0 ? null : product;
}

/** 親から来た選び手の答えを読む。親の origin からでない・形が合わないものは null。値は 2,048 文字まで・改行なし。 */
export function readPickReply(config: EmbedConfig, origin: string, data: unknown): PickReply | null {
  if (origin !== config.parentOrigin || !isObject(data) || data.type !== PICKED || typeof data.id !== "number") return null;
  const readable = (text: unknown): text is string => typeof text === "string" && text !== "" && text.length <= 2048 && !/[\r\n]/.test(text);
  const value = readable(data.value) ? data.value : null;
  const values = Array.isArray(data.values) ? data.values.filter(readable).slice(0, MAX_PICKED) : [];
  const product = value === null ? null : readPickedProduct(data.product);
  return { id: data.id, value, ...(value !== null && readable(data.gid) ? { gid: data.gid } : {}), ...(values.length === 0 ? {} : { values }), ...(value !== null && isHttps(data.poster) ? { poster: data.poster } : {}), ...(product === null ? {} : { product }) };
}

/** `?query=` に書ける endpoint の名前（英数字と . _ : -、64 文字まで）。 */
const ENDPOINT_NAME = /^[A-Za-z0-9._:-]{1,64}$/;

/** クエリを試しに流した親の答え。data は答えの data（GraphQL の答えの data）。 */
export type QueryReply = { id: number; ok: true; data: Json } | { id: number; ok: false; message: string };

/** 親から来たクエリの答えを読む。親の origin からでない・形が合わないものは null。断りの文は 500 文字まで。 */
export function readQueryReply(config: EmbedConfig, origin: string, data: unknown): QueryReply | null {
  if (origin !== config.parentOrigin || !isObject(data) || data.type !== QUERY_RESULT || typeof data.id !== "number") return null;
  if (data.ok === true && Object.hasOwn(data, "data")) return { id: data.id, ok: true, data: data.data as Json };
  const message = typeof data.message === "string" && data.message !== "" ? data.message.slice(0, 500) : "管理画面から答えが返りませんでした";
  return { id: data.id, ok: false, message };
}

/** ブラウザが知っている IANA の時間帯の名前か（読めなければ null）。 */
export function knownTimeZone(name: string | null): string | null {
  if (name === null || name === "" || name.length > 64) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

/**
 * 埋め込みで配信（`?hosting=1`）につないだとき、開いておくアプリの名前。アプリがまだ開いておらず、読み込みが済んで（`none`）
 * 配信にアプリが 1 つだけなら、その名前。ほかは null（2 つ以上なら選ぶのは人）。
 */
export function appToOpen(config: EmbedConfig | null, status: string, name: string | null, names: readonly string[]): string | null {
  if (config === null || !config.hosting) return null;
  if (status !== "none" || name !== null || names.length !== 1) return null;
  return names[0] ?? null;
}

/** 親が宣言した頼みごとの、渡す値 1 つ。 */
export interface DeclaredParam {
  key: string;
  label: string;
  type: "string" | "number" | "boolean";
  required: boolean;
}

/** 親が宣言した頼みごと 1 つ（request の endpoint と、選択肢の呼び名・値の欄）。 */
export interface DeclaredJob {
  endpoint: string;
  label: string;
  params: DeclaredParam[];
}

/** 頼みごとの一覧の上限（親の答えをそのまま信じない）。 */
const MAX_JOBS = 100;
const MAX_JOB_PARAMS = 20;
const PARAM_TYPES: ReadonlySet<string> = new Set(["string", "number", "boolean"]);

const shortText = (value: unknown, max: number): value is string => typeof value === "string" && value.trim() !== "" && value.length <= max;

function readDeclaredParam(value: unknown): DeclaredParam | null {
  if (!isObject(value) || !shortText(value.key, 64) || !shortText(value.label, 60) || typeof value.type !== "string" || !PARAM_TYPES.has(value.type)) return null;
  return { key: value.key, label: value.label, type: value.type as DeclaredParam["type"], required: value.required === true };
}

/** 頼みごと 1 つを読む。形の合わない所が 1 つでもあれば null（その頼みごとだけ捨てる）。 */
function readDeclaredJob(value: unknown): DeclaredJob | null {
  if (!isObject(value) || !shortText(value.endpoint, 100) || value.endpoint.includes("${") || !shortText(value.label, 60)) return null;
  const params = Array.isArray(value.params) ? value.params.slice(0, MAX_JOB_PARAMS).map(readDeclaredParam) : [];
  if (params.some((param) => param === null)) return null;
  return { endpoint: value.endpoint, label: value.label, params: params as DeclaredParam[] };
}

/** 親の答え jobs（id と一覧）。jobs が並びでなければ、宣言の無い答え（null）。名前の重なりは先のものを残す。 */
export function readJobsReply(config: EmbedConfig, origin: string, data: unknown): { id: number; jobs: DeclaredJob[] | null } | null {
  if (origin !== config.parentOrigin || !isObject(data) || data.type !== JOBS || typeof data.id !== "number") return null;
  if (!Array.isArray(data.jobs)) return { id: data.id, jobs: null };
  const seen = new Set<string>();
  const jobs: DeclaredJob[] = [];
  for (const entry of data.jobs.slice(0, MAX_JOBS)) {
    const job = readDeclaredJob(entry);
    if (job === null || seen.has(job.endpoint)) continue;
    seen.add(job.endpoint);
    jobs.push(job);
  }
  return { id: data.id, jobs };
}
