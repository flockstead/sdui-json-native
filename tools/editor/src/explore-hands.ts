// 状態をたどる検査（explore.ts）の手のうち、ノードの props・バー・データソースと今の値から組み立てるもの。両実装の ExploreHands と同じ決まり。

import { EMPTY_LIST, isEmptyList } from "./action-parse.ts";
import { valueAt } from "./array-functions.ts";
import { strictlyEqual } from "./canonical-json.ts";
import { INPUT_TYPES, firstPage, morePages, shownInputValue, texts, type Input } from "./explore-inputs.ts";
import { DEFAULT_FAILURE, type DeckSwipe, type ExploreNode, type Operation } from "./explore-runs.ts";
import { byUtf16, type Json, type JsonObject, objectOf } from "./json.ts";
import { parseStatePath, type PagingSpec, type ScreenDocument } from "./screen-doc.ts";
import { isSilentEvent, pickedElement } from "./screen-test-events.ts";
import { screenTestInput, searchInput } from "./screen-test-inputs.ts";
import { screenTestReorder } from "./screen-test-reorder.ts";

/** 候補を少数しか試さない入力部品。 */
export const FREE_INPUT_TYPES = new Set(["textField", "slider", "datePicker", "calendar"]);
/** swipeCards を払う向きのイベント（左 → 右）。 */
export const SWIPE_EVENTS = ["onSwipeLeft", "onSwipeRight"];
/** 入力の手・データの応答の手の event。 */
export const INPUT = "input";
const DATA = "data";
/** ナビゲーションのバーの検索欄の場所。 */
export const SEARCH = "navigation.search";

/** 探索の状態（Store の値と、bind の無い swipeCards の払った数）。 */
export interface Snapshot {
  readonly state: Json;
  readonly data: JsonObject;
  readonly env: Json;
  readonly decks: Readonly<Record<string, number>>;
}

/** 入力部品に値を入れる手（onChange は単独では起こさない）。 */
export function inputOperations(entry: ExploreNode, input: Input, props: JsonObject, locals: Readonly<Record<string, Json>>, snapshot: Snapshot): Operation[] {
  const node = entry.node;
  const shown = input.bind === null ? (shownInputValue(node.type, props) ?? null) : undefined;
  const current = input.bind === null ? (shown ?? null) : (valueAt(snapshot.state, input.bind) ?? null);
  // value を映す入力は、onChange が無ければ見るだけで入れられない（仕様 13.1 節）。
  const onlyShows = shown !== undefined && isEmptyList(node.events.onChange ?? EMPTY_LIST);
  if (onlyShows) return [];
  // 今の表示と同じ値なら何も起きないので除く（描画と同じ判定）。
  const writable = input.values.filter((value) => screenTestInput(node.type, props, value, current) === "write");
  return writable.map((value) => ({ entry, event: INPUT, list: node.events.onChange, locals: shown === undefined ? locals : { ...locals, value }, value, bind: input.bind, free: FREE_INPUT_TYPES.has(node.type) }));
}

/** イベントの列を起こす手（カードを払う手を含む）。 */
export function eventOperations(entry: ExploreNode, props: JsonObject, locals: Readonly<Record<string, Json>>, snapshot: Snapshot): Operation[] {
  const node = entry.node;
  const out: Operation[] = [];
  for (const event of Object.keys(node.events).sort(byUtf16)) {
    if (INPUT_TYPES.has(node.type) && event === "onChange") continue;
    // 表の onChange は見出しの並べ替えの後に走る。並べ替えは手にしないので、単独でも起こさない（screen-explore.md）。
    if (node.type === "table" && event === "onChange") continue;
    // 並べ替えは、行を動かす手としてだけ起こす（reorderOperation）。
    if (node.type === "list" && event === "onReorder") continue;
    // menu を持つノードを押すとメニューが開き、onTap・onLongPress は走らない。
    if (node.hasMenu && (event === "onTap" || event === "onLongPress")) continue;
    // 枠を押せない部品の onTap など、描画では走らないイベントは手にしない（screen-tests.md と同じ）。
    if (isSilentEvent(event, node.type, props)) continue;
    if (node.type === "swipeCards" && SWIPE_EVENTS.includes(event)) {
      const deck = deckSwipe(entry, event, props, locals, snapshot);
      if (deck !== null) out.push(deck);
      continue;
    }
    const free = FREE_INPUT_TYPES.has(node.type) && (event === "onSubmit" || event === "onBlur");
    // 地図のピン・表の行は、番号がいちばん小さいものを押す（無ければ手にしない）。
    const picked = pickedElement(event, node.type, props, undefined);
    if (picked !== null) out.push({ entry, event, list: node.events[event], locals: { ...locals, ...picked }, free, element: picked.index });
  }
  // bind のある swipeCards は、払う向きのイベントが無くても払えば番号が進むので、その向きも払う手にする。
  if (node.type === "swipeCards" && props.bind !== undefined && props.bind !== null) {
    for (const event of SWIPE_EVENTS) {
      if (Object.hasOwn(node.events, event)) continue;
      const deck = deckSwipe(entry, event, props, locals, snapshot);
      if (deck !== null) out.push(deck);
    }
  }
  return out;
}

/** ナビゲーションのバーのボタンと検索欄（いつも出ていて押せる）を起こす手。 */
export function barOperations(nav: NonNullable<ScreenDocument["navigation"]>, snapshot: Snapshot, compared: Iterable<string>): Operation[] {
  const out: Operation[] = [];
  for (const a of nav.actions) {
    out.push({ entry: null, event: "onTap", list: a.onTap, locals: {}, place: a.place, placeId: a.id });
  }
  const search = nav.search;
  if (search !== null) {
    const current = valueAt(snapshot.state, search.bind) ?? null;
    for (const text of texts(compared)) {
      if (searchInput(text, current) !== "write") continue;
      out.push({ entry: null, event: INPUT, list: search.onChange, locals: {}, value: text, bind: search.bind, place: SEARCH, free: true });
    }
    out.push({ entry: null, event: "onCancel", list: search.onCancel, locals: {}, place: SEARCH });
    out.push({ entry: null, event: "onSubmit", list: search.onSubmit, locals: {}, place: SEARCH, free: true });
  }
  return out;
}

/** データソース source の応答（読み込み中・失敗の見本・成功の見本）を届ける手。今と同じ値になるものは除く。 */
export function dataOperations(source: string, paging: PagingSpec | null, successes: readonly Json[], failures: readonly Json[], snapshot: Snapshot): Operation[] {
  const current = (Object.hasOwn(snapshot.data, source) ? snapshot.data[source] : null) as Json;
  const base = objectOf(current);
  const value = (base.value ?? null) as Json;
  const candidates: Json[] = [
    published(base, "loading", value, null),
    ...failures.map((f) => published(base, "error", value, f)),
    ...successes.map((s) => (paging === null ? published(base, "success", s, null) : firstPage(base, s, paging))),
    ...(paging === null ? [] : morePages(current, successes, paging, DEFAULT_FAILURE)),
  ];
  return candidates.filter((candidate) => !strictlyEqual(candidate, current)).map((candidate) => ({ entry: null, event: DATA, list: undefined, locals: {}, value: candidate, source }));
}

/**
 * list の 1 行目を 2 行目の後ろへ動かす手（画面のテストの reorder と同じ。もう一度起こすと並びは元に戻るので、並びの状態は 2 倍までしか増えない）。
 * 動かせなければ null。ほかの並びはたどらないので、書く state は neverOperable で確かめられない値とみなす（free）。
 */
export function reorderOperation(entry: ExploreNode, props: JsonObject, locals: Readonly<Record<string, Json>>, snapshot: Snapshot): Operation | null {
  const moved = screenTestReorder(entry.node.type, props, 0, 1, snapshot.state);
  if (moved === "unchanged" || "refused" in moved) return null;
  return { entry, event: "onReorder", list: entry.node.events.onReorder, locals: { ...locals, ...moved.locals }, value: moved.value, bind: moved.bind, free: true, reorders: true };
}

/** swipeCards のいちばん上のカードを event の向きに払う手（残りのカードが無ければ null）。 */
function deckSwipe(entry: ExploreNode, event: string, props: JsonObject, locals: Readonly<Record<string, Json>>, snapshot: Snapshot): Operation | null {
  const items = Array.isArray(props.items) ? props.items : [];
  const bindValue = props.bind === null ? undefined : props.bind;
  const bindAt = `${entry.location}.props.bind`;
  const bind = typeof bindValue === "string" ? parseStatePath(bindValue) : null;
  const issues: DeckSwipe["issues"][number][] = [];
  // 読めない bind は報告して、無いときと同じく扱う。
  if (bindValue !== undefined && bind === null) issues.push({ code: "invalidProp", location: bindAt });
  let top: number;
  if (bind !== null) {
    const v = valueAt(snapshot.state, bind) ?? null;
    if (typeof v === "number" && Number.isInteger(v)) top = Math.min(Math.max(v, 0), items.length);
    else {
      if (v !== null) issues.push({ code: "invalidProp", location: bindAt });
      top = 0;
    }
  } else top = snapshot.decks[entry.location] ?? 0;
  if (top >= items.length) return null;
  return {
    entry,
    event,
    list: entry.node.events[event],
    locals: { ...locals, item: items[top] as Json, index: top },
    value: top + 1,
    bind,
    deck: { issues, bound: bind !== null },
  };
}

/** データソースの値（`data.<名前>` で読める形）。base のほかのキーは残す。 */
function published(base: JsonObject, status: string, value: Json, error: Json): Json {
  return { ...base, status, value, error };
}
