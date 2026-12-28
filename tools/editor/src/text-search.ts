// 画面の中の、お客さんに見える文字を全部の画面から探し、まとめて置き換える（「冬のセール」を「春のセール」に）。React に触れない。
// 文字の集め方は翻訳と同じ（locale-texts.ts）。式（`${…}`）・URL・画面の名前には触らない。

import { tabsOf } from "./app-skeleton.ts";
import { LINK_URL } from "./inline-markdown.ts";
import { linkCopies, linksOf } from "./copy-link.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import { at, isTranslatable, readSpot, textSpots, writeSpot, type TextSpot } from "./locale-texts.ts";
import { looseRanges, looseReplace, type Looseness } from "./loose-match.ts";
import { matchesQuery } from "./part-words.ts";
import { parsePointer } from "./navigation.ts";
import { placePath } from "./place-label.ts";
import { withoutMarks } from "./plain-words.ts";
import { openableUrl } from "./plain-url.ts";
import { walkDocument } from "./release-types.ts";
import { segments } from "./embedded-text.ts";
import type { Path } from "./tree.ts";
import { outsideText } from "./written-texts.ts";
import { componentName } from "./component-type.ts";

/** まとめて置き換えた変更に付ける、取り消しの段の印の頭。 */
export const REPLACE_GROUP = "replace text";

/** 見つかった文字 1 つ。path は文字を持つ部品（画面の題・コンポーネントの中身など、部品でなければ null）。 */
export interface TextHit {
  screen: string;
  text: string;
  path: Path | null;
  /** タップすると開く URL か（見える文字ではない）。 */
  link: boolean;
}

/** 文字の、お客さんに見える部分（途中で値に変わる所は「…」）。 */
export function visibleText(text: string): string {
  return segments(text).map((part) => (part.kind === "text" ? part.text : "…")).join("");
}

/**
 * お客さんに見える文字か。アプリの処理などに渡す値（アクションの args・params）は、翻訳は集めても、置き換えるとアプリの動きが変わりうるので外す。
 */
function isShown(document: Json, spot: TextSpot): boolean {
  return spot.path.every((key, i) => {
    if (key !== "args" && key !== "params") return true;
    if (i === 2 && spot.path[0] === "components") return true;
    const owner = at(document, spot.path.slice(0, i));
    return isObject(owner) && componentName(owner.type) !== null;
  });
}

const shownSpots = (document: Json): TextSpot[] => textSpots(document).filter((spot) => isShown(document, spot));

/** 字の無い、日付・率・値段だけの文字（「12/28〜1/3」「30%」「¥1,980」「$20」）も含めて集める（訳す文字は、字のあるものだけ）。 */
const WITH_NUMBERS = (text: string): boolean => isTranslatable(text) || segments(text).some((part) => part.kind === "text" && /[\d０-９]\s*(?:[./／月-]\s*[\d０-９]|[%％])|[¥￥$€£₩]\s*[\d０-９]/.test(part.text));

/** 探す・書き換えるときに見る文字。 */
const searchedSpots = (document: Json): TextSpot[] => textSpots(document, WITH_NUMBERS).filter((spot) => isShown(document, spot));
/** URL を探しているか（「example.com」「shop.example/sale」。日付の「12/28」や率の「1.5」は含まない）。 */
const isAddress = (query: string): boolean => /[a-z]/i.test(query.normalize("NFKC")) && /[/.]/.test(query.normalize("NFKC"));

/** 電話番号なら、電話をかける URL（「03-1234-5678」→「tel:0312345678」）。 */
const phoneUrl = (text: string): string | null => {
  const url = openableUrl(text);
  return url.startsWith("tel:") ? url : null;
};

/** タップすると開く URL（外のページ・電話・メール・共有）のうち、[query] に当てはまるもの。 */
function linkSpots(document: Json, query: string): TextSpot[] {
  const phone = phoneUrl(query);
  if (phone === null && !isAddress(query)) return [];
  const found: TextSpot[] = [];
  walkDocument(document, {
    node: () => undefined,
    action: (action, where) => {
      if ((action.type !== "openURL" && action.type !== "share") || typeof action.url !== "string") return;
      if (phone === null ? !matches(visibleText(action.url), query) : phoneUrl(action.url) !== phone) return;
      found.push({ path: [...(parsePointer(where) ?? []).map((key) => (/^\d+$/.test(key) ? Number(key) : key)), "url"], text: action.url });
    },
  });
  return found;
}

/** 同じものを、見えるとおりの文字と場所で（場合によって変わる文字は、1 つずつ別の場所）。 */
export const searchedTexts = (document: Json): Array<{ text: string; at: string }> => searchedSpots(document).map((spot) => ({ text: visibleText(spot.text), at: spotAt(spot) }));


/** 式で比べている文字（`item.title == '冬'`）。同じ文字だけを変えると、出し分けが壊れる。 */
function comparedTexts(document: Json): Set<string> {
  const found = new Set<string>();
  const stack: Json[] = [document];
  while (stack.length > 0) {
    const value = stack.pop() as Json;
    if (typeof value === "string") {
      if (value.includes("==") || value.includes("!=")) for (const [, after, before] of value.matchAll(/[=!]=\s*'((?:[^'\\]|\\.)*)'|'((?:[^'\\]|\\.)*)'\s*[=!]=/g)) found.add((after ?? before ?? "").replaceAll("\\'", "'"));
    } else if (Array.isArray(value)) stack.push(...value);
    else if (isObject(value)) stack.push(...(Object.values(value) as Json[]));
  }
  return found;
}

const token = (key: string | number): string => String(key).replaceAll("~", "~0").replaceAll("/", "~1");

/** 文字の場所（JSON Pointer。場合によって変わる文字の 1 つなら、後ろに番号）。 */
const spotAt = (spot: TextSpot): string => spotPlace(spot) + (spot.part === undefined ? "" : `#${spot.part}`);
const spotPlace = (spot: TextSpot): string => spot.path.map((key) => `/${token(key)}`).join("");

/** 画面の中の、お客さんに見える文字を、書いてある順に。at は文字の場所（JSON Pointer）。 */
export function shownTexts(document: Json): Array<{ text: string; at: string }> {
  return shownSpots(document).map((spot) => ({ text: visibleText(spot.text), at: spotPlace(spot) }));
}

/** [base] から [edited] に直して変わった文字の、前と後（足した・消した文字は含まない）。 */
export function rewrittenTexts(base: Json, edited: Json): Array<{ from: string; to: string }> {
  const after = new Map(searchedTexts(edited).map(({ at, text }) => [at, text]));
  return searchedTexts(base).flatMap(({ at, text }) => {
    const to = after.get(at);
    return to === undefined || to === text ? [] : [{ from: text, to }];
  });
}

/** 飾りの付いた文字を、画面で見えるとおりにつないだもの。「冬の**セール**」も、部分ごとの文字（spans）に分けた「冬の」「セール」も「冬のセール」。飾りが無ければ null。 */
function joinedText(document: Json, spot: TextSpot): string | null {
  const owner = at(document, spot.path.slice(0, -1));
  if (isObject(owner) && owner.format === "markdown" && spot.path.at(-1) === "text") return withoutMarks(visibleText(spot.text));
  const spans = spot.path.at(-3) === "spans" && spot.part === undefined ? at(document, spot.path.slice(0, -2)) : undefined;
  return Array.isArray(spans) ? spans.map((span) => (isObject(span) && typeof span.text === "string" ? visibleText(span.text) : "")).join("") : null;
}

const matches = (text: string, query: string): boolean => matchesQuery(text, query) || looseRanges(text, query, "search").length > 0;

/** [document] の [query] を含む文字。飾りで分かれた文字は、つないで見えるとおりでも探す（部分ごとの文字は、まとめて 1 つ）。 */
function foundIn(document: Json, query: string): Array<{ text: string; at: string; link: boolean }> {
  const joinedAt = new Set<string>();
  const texts = searchedSpots(document).flatMap((spot) => {
    const [text, joined] = [visibleText(spot.text), joinedText(document, spot)];
    if (matches(text, query)) return [{ text: joined !== null && spot.path.at(-3) !== "spans" && matches(joined, query) ? joined : text, at: spotPlace(spot), link: false }];
    if (joined === null || !matches(joined, query)) return [];
    const whole = spot.path.at(-3) === "spans" ? spotPlace({ ...spot, path: spot.path.slice(0, -2) }) : spotPlace(spot);
    // 部分のどれかだけで当てはまるなら、その部分のほうで並ぶ。
    const spans = at(document, spot.path.slice(0, -2));
    if (joinedAt.has(whole) || (Array.isArray(spans) && spans.some((span) => isObject(span) && typeof span.text === "string" && matches(visibleText(span.text), query)))) return [];
    joinedAt.add(whole);
    return [{ text: joined, at: spotPlace(spot), link: false }];
  });
  return [...texts, ...linkSpots(document, query).map((spot) => ({ text: visibleText(spot.text), at: spotPlace(spot), link: true }))];
}

/** [query] を含む文字を、画面の順・書いてある順に。全角・半角、空白の有無（「3点」と「3 点」）、大文字・小文字、ひらがな・カタカナ、飾り（太字など）の違いは同じとみなす。何も打っていなければ空。 */
export function findText(docs: Iterable<readonly [string, Json | null]>, query: string): TextHit[] {
  if (query.trim() === "") return [];
  return [...docs].flatMap(([screen, document]) => (document === null ? [] : foundIn(document, query).map(({ text, at: where, link }) => ({ screen, text, path: placePath(document, where), link }))));
}

/** 下のタブの名前のうち、[query] を含むもの（画面の外にあるので、まとめて置き換えても変わらない）。 */
export function tabsWith(app: Json | null, query: string): string[] {
  if (query.trim() === "") return [];
  return tabsOf(app).flatMap((tab) => (isObject(tab) && typeof tab.label === "string" && matches(visibleText(tab.label), query) ? [visibleText(tab.label)] : []));
}

/** 開いている画面 [current] で見つかったものを先に（ほかの順は変えない）。 */
export function currentFirst(hits: readonly TextHit[], current: string | null): TextHit[] {
  return [...hits.filter((hit) => hit.screen === current), ...hits.filter((hit) => hit.screen !== current)];
}

/** 書き換えてよい文字。コピーさせる文字（クーポンのコードなど）と、式で比べている文字は、変えると店の決めごとや出し分けと食い違うので外す。 */
function changeableSpots(document: Json): TextSpot[] {
  const compared = comparedTexts(document);
  return searchedSpots(document).filter((spot) => {
    const owner = at(document, spot.path.slice(0, -1));
    return !(isObject(owner) && owner.type === "copy") && !(spot.part === undefined && compared.has(spot.text));
  });
}

/** 書き換えてよい文字のうち、式の外の所を [change] に通すと変わるもの。at は文字の場所。 */
export function changedTexts(document: Json, change: (text: string) => string): Array<{ text: string; next: string; at: string }> {
  return changeableSpots(document).flatMap((spot) => {
    const next = changedOutside(spot.text, change);
    return next === null || next === spot.text ? [] : [{ text: visibleText(spot.text), next: visibleText(next), at: spotAt(spot) }];
  });
}

/** `changedTexts` のうち、[places]（文字の場所）だけを書き換えた写し。 */
export function changeTexts(document: Json, change: (text: string) => string, places: ReadonlySet<string>): Json {
  const copy = structuredClone(document);
  for (const spot of changeableSpots(document)) {
    const next = places.has(spotAt(spot)) ? changedOutside(spot.text, change) : null;
    if (next !== null && next !== spot.text && readSpot(copy, spot) === spot.text) writeSpot(copy, spot, next);
  }
  return copy;
}

/** 文字の中の、開く先の URL（`[言葉](URL)` の URL と、そのまま書いた URL）。 */
const URLS = new RegExp(String.raw`(?<=\]\()${LINK_URL}+|https?:\/\/[^\s<>"'（）「」『』、。]+`, "g");

/** [text] の URL はそのままに、ほかの所だけを [change] に通す。 */
function changedAround(text: string, change: (text: string) => string): string {
  let [out, from] = ["", 0];
  for (const { 0: url, index } of text.matchAll(URLS)) {
    out += change(text.slice(from, index)) + url;
    from = index + url.length;
  }
  return from === 0 ? change(text) : out + change(text.slice(from));
}

/** 文字の、式の外の所（[urls] でなければ URL も外す）を [change] に通したもの。組み立て直して元に戻らない文（閉じていない式など）は null。 */
function changedOutside(text: string, change: (text: string) => string, urls = false): string | null {
  const parts = segments(text);
  // 式の直前の「$」は、続く `${` と合わさって別の意味（`$${`）になるので、outsideText に式として書かせる。
  const join = (each: (value: string) => string): string =>
    parts.map((part, i) => (part.kind === "expression" ? `\${${part.source}}` : outsideText(each(part.text), parts[i + 1]?.kind === "expression"))).join("");
  return join((value) => value) === text ? join(urls ? change : (value) => changedAround(value, change)) : null;
}

/** 文字 [text] の、式の外にある [from] を [to] にする。無ければ null。URL の中は、URL を打ったときだけ変える（リンクが開かなくなる）。どこまで同じとみなすかは [looseness]。 */
export function replacedText(text: string, from: string, to: string, looseness: Looseness = "width"): string | null {
  const found = segments(text).some((part) => part.kind === "text" && looseRanges(part.text, from, looseness).length > 0);
  return found ? changedOutside(text, (value) => looseReplace(value, from, to, looseness), /[/.]/.test(from.normalize("NFKC"))) : null;
}

export interface Replacement {
  /** 変わる画面だけの、置き換えた後の中身。 */
  docs: Map<string, Json>;
  /** 置き換えた所の数。 */
  count: number;
}

/**
 * 全部の画面の文字の [from] を [to] に置き換える。全角・半角と空白の違いは同じとみなす。
 * 大文字・小文字とかなの違いは見た目の決めごと（見出しだけ「SALE」など）なので、書いたとおりのものが 1 つも無いときだけ同じとみなす。
 */
export function replaceText(docs: Iterable<readonly [string, Json | null]>, from: string, to: string): Replacement {
  const all = [...docs];
  const exists = all.some(([, document]) => document !== null && searchedTexts(document).some(({ text }) => looseRanges(text, from, "width").length > 0));
  return replaceWith(all, from, to, exists ? "width" : "search");
}

/** 開く画面やサーバに値を渡す手順の全部。 */
function passingActions(document: Json): JsonObject[] {
  const found: JsonObject[] = [];
  walkDocument(document, { node: () => undefined, action: (action) => void ((action.type === "navigate" || action.type === "request") && found.push(action)) });
  return found;
}

/** 画面 [docs] と、店の共通のコンポーネントの束 [libraries] の文字を、一緒に置き換える。 */
export function replaceEverywhere(docs: ReadonlyMap<string, Json | null>, libraries: ReadonlyMap<string, Json | null>, from: string, to: string): Replacement & { libraries: ReadonlyMap<string, Json> } {
  const key = (name: string) => `@component/${name}`;
  const all = replaceText([...docs, ...[...libraries].map(([name, document]) => [key(name), document] as const)], from, to);
  const changed = [...libraries.keys()].flatMap((name) => (all.docs.has(key(name)) ? [[name, all.docs.get(key(name)) as Json] as const] : []));
  return { docs: new Map([...all.docs].filter(([name]) => docs.has(name))), libraries: new Map(changed), count: all.count };
}

function replaceWith(docs: Iterable<readonly [string, Json | null]>, from: string, to: string, looseness: Looseness): Replacement {
  const changed = new Map<string, Json>();
  let count = 0;
  for (const [screen, document] of docs) {
    if (document === null) continue;
    const spots: Array<{ spot: TextSpot; next: string }> = [];
    const compared = comparedTexts(document);
    const links = linkSpots(document, from);
    const targets = [...searchedSpots(document), ...links];
    for (const spot of targets) {
      if (spot.part === undefined && compared.has(spot.text)) continue;
      const next = links.includes(spot) && phoneUrl(from) !== null ? phoneUrl(to) : replacedText(spot.text, from, to, looseness);
      if (next !== null && next !== spot.text) spots.push({ spot, next });
    }
    if (spots.length === 0) continue;
    const passing = passingActions(document);
    let copy: Json = structuredClone(document);
    let written = 0;
    for (const { spot, next } of spots) {
      if (readSpot(copy, spot) !== spot.text) continue;
      // 札のことば・クーポンのコードを、押したときに開く画面やサーバへ渡しているなら、そちらも一緒に（1 つずつ直したときと同じ）。
      const before: Json = passing.some((action) => linksOf(action, "", spot.text).length > 0) ? structuredClone(copy) : null;
      if (!writeSpot(copy, spot, next)) continue;
      written += 1;
      if (before !== null) copy = linkCopies(null, screen, before, copy, undefined).document;
    }
    if (written === 0) continue;
    // 一緒に替わった、コピーする文字なども数える（探して見つかった数と合うように）。
    count += targets.filter((spot) => readSpot(copy, spot) !== spot.text).length;
    changed.set(screen, copy);
  }
  return { docs: changed, count };
}
