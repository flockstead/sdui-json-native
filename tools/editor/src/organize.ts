// 画面・部品の束の整理（タグ・公開期間・アーカイブ。#999）の判定。React に触らない。
// 情報は配信の Worker の D1（/v1/admin/meta）に置き、配信する JSON には入れない。公開期間は一覧で分けて見せるためだけのもの。

import { COPY_SUFFIX } from "./copy-suffix.ts";
import { scanNavigations } from "./screen-links.ts";
import { distinctScreenLabel } from "./component-labels.ts";
import { appEntrances } from "./screen-openers.ts";
import { rootOf, treeRows, type Path } from "./tree.ts";
import { isObject, isRecord, perDocument, type Json, type JsonObject } from "./json.ts";
import { COMPONENT_PREFIX, componentsUsedIn, libraryComponentsUsedBy } from "./component-type.ts";

/** 部品の束の札の名前の頭（配信の Worker と同じ）。 */
export const LIBRARY_ENTRY_PREFIX = "_components.";
/** 1 つの札に付けられるタグの数・タグ 1 つの長さ（コードポイント。配信の Worker の上限と同じ）。 */
export const MAX_TAGS_PER_ENTRY = 20;
export const MAX_TAG_LENGTH = 40;

/** 札 1 つの整理の情報（配信の Worker の GET /v1/admin/meta の値）。 */
export interface EntryMeta {
  tags: string[];
  startsAt: string | null;
  endsAt: string | null;
  archivedAt: string | null;
  actor?: string;
  updatedAt?: string;
}

/** 書いた項目だけを変える書き込み（PUT /v1/admin/meta の 1 札分）。 */
export interface MetaPatch {
  tags?: string[];
  startsAt?: string | null;
  endsAt?: string | null;
  archived?: boolean;
}

/** 札（札の名前 → 情報）から、書くものを決める。書かないなら null。 */
export type MetaChange = (meta: ReadonlyMap<string, EntryMeta>) => Record<string, MetaPatch> | null;

export const EMPTY_META: EntryMeta = { tags: [], startsAt: null, endsAt: null, archivedAt: null };

/** 一覧の 1 行（画面か部品の束）。 */
export interface OrganizeItem {
  kind: "screen" | "library";
  /** 画面名・束の名前（頭の `_components.` は付けない）。 */
  name: string;
  /** 配信中か（公開中の版がある）。 */
  published: boolean;
  meta: EntryMeta;
}

/** 札の名前（Worker に送る名前）。 */
export function entryKey(item: Pick<OrganizeItem, "kind" | "name">): string {
  return item.kind === "library" ? LIBRARY_ENTRY_PREFIX + item.name : item.name;
}

/** 公開期間から見た今の段階。none は期間を決めていない。 */
export type Phase = "none" | "scheduled" | "live" | "ended";

/**
 * 今の段階。始まり <= 今 < 終わり を公開中にする（終わりの時刻ちょうどで終了）。片方だけ決めたときは、決めた方だけを見る。
 * `now` は UTC のミリ秒。
 */
export function phaseOf(meta: Pick<EntryMeta, "startsAt" | "endsAt">, now: number): Phase {
  // 読めない日時は決めていないものとして扱う（並べ替えと同じ）。
  const read = (iso: string | null) => {
    const time = iso === null ? Number.NaN : Date.parse(iso);
    return Number.isFinite(time) ? time : null;
  };
  const start = read(meta.startsAt);
  const end = read(meta.endsAt);
  if (start === null && end === null) return "none";
  if (end !== null && now >= end) return "ended";
  if (start !== null && now < start) return "scheduled";
  return "live";
}

/**
 * タグを整える（配信の Worker と同じ決まり：前後の空白を外して NFC。空・長すぎる・制御文字を含むものは null）。
 * 大文字小文字は区別する。
 */
export function normalizeTag(value: string): string | null {
  const tag = value.normalize("NFC").trim();
  if (tag.length === 0 || [...tag].length > MAX_TAG_LENGTH) return null;
  if (/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(tag.replace(/\u200d/g, ""))) return null;
  return tag;
}

/** キャンバスで画面をまとめる枠は、この頭のタグとして札に書く（サーバにはタグとして保存され、ほかの人にも同じ枠が出る）。タグの一覧には出さない。 */
export const FRAME_TAG_PREFIX = "枠:";

/** 特集ページの棚に入れた画面の印（screen-shelf.ts）。枠と同じく、タグとして札に書き、タグの一覧には出さない。 */
export const SHELF_TAG = "棚:特集";
/** エディタが使うタグの頭。 */
const RESERVED = [FRAME_TAG_PREFIX, "棚:"];
const isReserved = (tag: string): boolean => RESERVED.some((prefix) => tag.startsWith(prefix));

/** 枠・棚の印を除いた、ふつうのタグ。 */
export function plainTags(tags: readonly string[]): string[] {
  return tags.filter((tag) => !isReserved(tag));
}

/** 打ったタグを整える。枠・棚の印と同じ頭のものは、付けた途端に一覧から消えてしまうので断る。 */
export function typedTag(value: string): string | null {
  const tag = normalizeTag(value);
  return tag === null || isReserved(tag) ? null : tag;
}

/** 一覧の絞り込み。 */
export interface OrganizeFilter {
  /** 全部を持つ札だけ（AND）。 */
  tags: readonly string[];
  /** この段階の札だけ（null はすべて）。 */
  phase: Phase | null;
  /** 種類（null はすべて）。 */
  kind: OrganizeItem["kind"] | null;
  /** アーカイブした札も出す。 */
  showArchived: boolean;
  /** 名前・タグの部分一致（大文字小文字はそのまま比べる）。 */
  query: string;
}

export const DEFAULT_FILTER: OrganizeFilter = { tags: [], phase: null, kind: null, showArchived: false, query: "" };

export function matches(item: OrganizeItem, filter: OrganizeFilter, now: number): boolean {
  if (!filter.showArchived && item.meta.archivedAt !== null) return false;
  if (filter.kind !== null && item.kind !== filter.kind) return false;
  if (filter.phase !== null && phaseOf(item.meta, now) !== filter.phase) return false;
  if (!filter.tags.every((tag) => item.meta.tags.includes(tag))) return false;
  const query = filter.query.normalize("NFC").trim();
  if (query !== "" && !item.name.includes(query) && !item.meta.tags.some((tag) => tag.includes(query))) return false;
  return true;
}

/** 使われているタグと数（多い順、同じ数は名前の順）。アーカイブした札のタグも数える（戻したときに使うので）。 */
export function tagCounts(items: readonly OrganizeItem[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) for (const tag of plainTags(item.meta.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => (a.count !== b.count ? b.count - a.count : a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
}

/** タグを足す（もう付いていれば何もしない）。上限を超えるなら null。 */
export function addTag(tags: readonly string[], tag: string): string[] | null {
  if (tags.includes(tag)) return [...tags];
  if (tags.length >= MAX_TAGS_PER_ENTRY) return null;
  return [...tags, tag];
}


/**
 * アーカイブの前に知らせること。公開中ならアプリには出たままなこと、画面ならそこへ移る入口が残っている画面、部品の束ならそれを使っている画面（アーカイブしていない画面だけ。名前の順）。
 * `owners` は部品の名前 → 束の名前、`screens` は画面名 → 中身、`library` は店の共通のコンポーネントの表（引数で渡した行き先を拾うため）、`app` はアプリ全体の設定（下のタブ・URL の入口を拾うため）。
 */
export function archiveWarnings(
  item: OrganizeItem,
  owners: ReadonlyMap<string, string>,
  screens: ReadonlyMap<string, Json | null>,
  archived: ReadonlySet<string>,
  library: JsonObject | null = null,
  app: Json | null = null,
): string[] {
  const labels = (names: readonly string[]): string => names.map((name) => `「${distinctScreenLabel(name, screens)}」`).join("");
  const warnings: string[] = [];
  if (item.published) {
    warnings.push(
      item.kind === "screen"
        ? "アプリで公開中です。アーカイブはこの一覧を片付けるだけで、お客さんには出たままです。アプリから無くすには「画面を削除…」を使います。"
        : "アプリで公開中です。アーカイブはこの一覧を片付けるだけで、アプリでは使われたままです。",
    );
  }
  if (item.kind === "screen") {
    const sources = [...screens].filter(([name, document]) => name !== item.name && !archived.has(name) && scanNavigations(document, library).navigations.some((n) => n.route === item.name)).map(([name]) => name);
    const places = [...appEntrances(app, item.name), ...(sources.length > 0 ? [labels(sources.sort())] : [])];
    if (places.length > 0) warnings.push(`${places.join("、")}に、この画面を開く所が残っています。使わないなら、先にそちらを外すか行き先を変えてください。`);
  }
  if (item.kind === "library") {
    const users: string[] = [];
    for (const [screen, document] of screens) {
      if (archived.has(screen)) continue;
      for (const component of libraryComponentsUsedBy(document)) {
        if (owners.get(component) === item.name) {
          users.push(screen);
          break;
        }
      }
    }
    users.sort();
    if (users.length > 0) warnings.push(`${labels(users)}で使っています。`);
  }
  return warnings;
}

/** まとめて書く本文（札の名前 → 書く項目）と、上限で書けなかった札。 */
export interface BulkPatches {
  patches: Record<string, MetaPatch>;
  /** タグの上限（`MAX_TAGS_PER_ENTRY`）で足せなかった札の名前。 */
  skipped: string[];
}

/**
 * タグの名前を変える（付いている札を全部書き換える）。新しい名前がもう付いている札では 1 つにまとめ、元の位置に置く。
 * 同じ名前なら何も書かない。まとめるので数は増えず、上限で書けない札は無い。
 */
export function renameTagPatches(items: readonly OrganizeItem[], from: string, to: string): Record<string, MetaPatch> {
  const patches: Record<string, MetaPatch> = {};
  if (from === to) return patches;
  for (const item of items) {
    if (!item.meta.tags.includes(from)) continue;
    const tags: string[] = [];
    for (const tag of item.meta.tags) {
      const next = tag === from ? to : tag;
      if (!tags.includes(next)) tags.push(next);
    }
    patches[entryKey(item)] = { tags };
  }
  return patches;
}

/** まとめてアーカイブする・戻す（もうそうなっている札は書かない）。 */
export function bulkArchivePatches(items: readonly OrganizeItem[], archived: boolean): Record<string, MetaPatch> {
  const patches: Record<string, MetaPatch> = {};
  for (const item of items) if ((item.meta.archivedAt !== null) !== archived) patches[entryKey(item)] = { archived };
  return patches;
}

/**
 * 複製した画面の名前の候補：`<名前>-2`、あれば `-3`…（末尾が `-数` ならその次から）。64 文字に収まるよう元の名前を切る。
 * 名前の決まり（英数字で始まり、英数字・`-`・`_` の 64 文字まで）は元の名前が守っているので、切っても崩れない。
 */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const match = /^(.*?)-(\d+)$/.exec(name);
  const base = match?.[1] !== undefined && match[1] !== "" ? match[1] : name;
  let n = match !== null && base !== name ? Number(match[2]) + 1 : 2;
  for (;;) {
    const suffix = `-${n}`;
    const candidate = base.slice(0, 64 - suffix.length) + suffix;
    if (!taken.has(candidate)) return candidate;
    n += 1;
  }
}

/** 複製の名前の候補。呼び名のある画面は「冬のセールのコピー」（画面の名前は作るときに自動で付く）、無ければ `copyName`。 */
export function suggestCopyName(name: string, label: string, taken: ReadonlySet<string>): string {
  return label === name ? copyName(name, taken) : `${label}${COPY_SUFFIX}`;
}

/** 複製に付ける整理の情報：タグは引き継ぎ、期間は空にして付け直してもらう。アーカイブはしない。 */
export function copyMeta(meta: EntryMeta): MetaPatch {
  // 枠は写さない（写した画面は離れた所に置かれるので、枠がそこまで伸びてしまう）。棚の印は写す（去年の特集ページから今年のものを作る）。
  return { tags: meta.tags.filter((tag) => tag === SHELF_TAG || !isReserved(tag)), startsAt: null, endsAt: null, archived: false };
}

/** アーカイブした画面の名前（整理の情報の札から。部品の束の札は入れない）。 */
export function archivedScreenNames(meta: Readonly<Record<string, Pick<EntryMeta, "archivedAt">>> | ReadonlyMap<string, Pick<EntryMeta, "archivedAt">>): Set<string> {
  const names = new Set<string>();
  const entries = meta instanceof Map ? meta.entries() : Object.entries(meta);
  for (const [key, value] of entries) if (!key.startsWith(LIBRARY_ENTRY_PREFIX) && value.archivedAt !== null) names.add(key);
  return names;
}

/**
 * キャンバス・レイヤー・ページの一覧で隠す画面。アーカイブを出すときは何も隠さない。
 * 今ある画面だけを返す（消した画面の札が残っていても数えない）。
 */
export function hiddenScreens(archived: ReadonlySet<string>, screens: Iterable<string>, showArchived: boolean): Set<string> {
  const hidden = new Set<string>();
  if (showArchived) return hidden;
  for (const name of screens) if (archived.has(name)) hidden.add(name);
  return hidden;
}

/** アーカイブした画面の数（今ある画面のうち。出す・隠すの切り替えに数を見せる）。 */
export function archivedCount(archived: ReadonlySet<string>, screens: Iterable<string>): number {
  let count = 0;
  for (const name of screens) if (archived.has(name)) count += 1;
  return count;
}

/** コンポーネント 1 つの使われ方。 */
export interface ComponentUse {
  name: string;
  /** 使っている画面（名前の順。アーカイブした画面も入れる）。 */
  screens: string[];
}

/** 画面 1 つの中に置いたコンポーネントの名前（打つたびに全部の画面をたどらないよう、画面ごとに覚える）。 */
const placedComponents = perDocument((document): ReadonlySet<string> => componentsUsedIn(document));

/**
 * コンポーネントの使われ方（コンポーネント → 使っている画面）。画面の木と、画面の `components` の中身（コンポーネントの中のコンポーネント）
 * にある `@component/` を数える。`known`（部品の束の名前など）と画面の `components` にあって誰も使わない名前は、空の一覧で入れる。名前の順。
 */
export function componentUsage(screens: Iterable<readonly [string, unknown]>, known: Iterable<string> = []): ComponentUse[] {
  const users = new Map<string, Set<string>>();
  const user = (name: string) => {
    let set = users.get(name);
    if (set === undefined) users.set(name, (set = new Set()));
    return set;
  };
  for (const name of known) user(name);
  for (const [screen, document] of screens) {
    if (isRecord(document) && isRecord(document.components)) for (const name of Object.keys(document.components)) user(name);
    for (const name of placedComponents(document as Json)) user(name).add(screen);
  }
  return [...users]
    .map(([name, set]) => ({ name, screens: [...set].sort() }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * 画面 [document] の中で、コンポーネント [name] を使っている所のうち上から最初の場所。画面に直に置いていなければ、
 * 中でそれを使うコンポーネント（この画面の定義）の場所。どこにも無ければ null。
 */
export function firstUse(document: Json, name: string): Path | null {
  const root = rootOf(document);
  if (root === null) return null;
  const rows = treeRows(root.node);
  const definitions = isObject(document) && isObject(document.components) ? Object.entries(document.components) : [];
  const inside = definitions.map(([outer, definition]) => ({ outer, uses: new Set(componentUsage([["", definition]]).map((use) => use.name)) }));
  // 中で使うコンポーネントを、さらに中で使うものへ広げながら探す（近いものを先に）。同じ名前は 1 度だけ見るので止まる。
  const seen = new Set([name]);
  for (let names = [name]; names.length > 0; ) {
    const types = new Set(names.map((entry) => `${COMPONENT_PREFIX}${entry}`));
    const row = rows.find(({ type }) => types.has(type));
    if (row !== undefined) return row.path;
    names = inside.filter(({ outer, uses }) => !seen.has(outer) && names.some((entry) => uses.has(entry))).map(({ outer }) => outer);
    for (const outer of names) seen.add(outer);
  }
  return null;
}

/** 書いたものが、読み直した [meta] にもう入っているか（答えが届かなかった書き込みが、本当は済んでいたか）。 */
export function patchesLanded(meta: ReadonlyMap<string, EntryMeta>, patches: Readonly<Record<string, MetaPatch>>): boolean {
  return Object.entries(patches).every(([key, { tags, startsAt, endsAt, archived }]) => {
    const now = meta.get(key) ?? EMPTY_META;
    return (
      (tags === undefined || JSON.stringify(tags) === JSON.stringify(now.tags)) &&
      (startsAt === undefined || startsAt === now.startsAt) &&
      (endsAt === undefined || endsAt === now.endsAt) &&
      (archived === undefined || archived === (now.archivedAt !== null))
    );
  });
}

/** 書き込みを当てた後の札（タグだけ。期間・アーカイブは、書けたと分かってから見せる）。 */
export function withPatches(meta: ReadonlyMap<string, EntryMeta>, patches: Readonly<Record<string, MetaPatch>>): Map<string, EntryMeta> {
  const next = new Map(meta);
  for (const [key, patch] of Object.entries(patches)) if (patch.tags !== undefined) next.set(key, { ...(meta.get(key) ?? EMPTY_META), tags: patch.tags });
  return next;
}
