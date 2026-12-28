// 画面に書いたクーポンのコードを直したとき、それをコピーする手順の「コピーする文字」も同じに直す。
// 別々の欄なので、片方だけ直すと、お客さんには新しいコードが見えて、コピーされるのは古いコードになる。
// サーバに渡すコード（「カートで使う」が渡す code）も、押すと探すことば（「ニット」の札が開く画面に渡す "ニット" や「「ニット」の検索結果」）も同じ。
// 画面に書いた電話番号・メールアドレスと、タップしたときのかけ先・送り先も同じ。
// つながっているかは、打ち始める前の様子で決める（打っている途中の文字がたまたま同じになっても、つなげない）。React に触れない。

import { argPickKind, dataLabel } from "./arg-labels.ts";
import { copiedCode } from "./code-value.ts";
import { copyObject, escapeToken, isObject, put, type Json, type JsonObject } from "./json.ts";
import { contactIn, openableUrl } from "./plain-url.ts";
import { walkDocument } from "./release-types.ts";

/** 文字と手順が「近い」とみなす、共通の枠までの深さ（同じ枠か、その 1 つ外まで）。 */
const NEAR = 2;

const keysOf = (pointer: string): string[] => pointer.split("/").slice(1).map((key) => key.replaceAll("~1", "/").replaceAll("~0", "~"));

function valueAt(value: Json, keys: readonly string[]): Json | undefined {
  let current: Json | undefined = value;
  for (const key of keys) {
    if (Array.isArray(current)) current = current[Number(key)];
    else if (isObject(current) && Object.hasOwn(current, key)) current = current[key];
    else return undefined;
  }
  return current;
}

function withValueAt(value: Json, [key, ...rest]: readonly string[], next: Json): Json {
  if (key === undefined) return next;
  if (Array.isArray(value)) return value.map((child, i) => (String(i) === key ? withValueAt(child, rest, next) : child));
  if (!isObject(value)) return value;
  const copy = copyObject(value);
  put(copy, key, withValueAt(copy[key] ?? null, rest, next));
  return copy;
}

/** 文字・ボタンに書いた文字。欄を空にすると text そのものが無くなるので、無いものは空の文字とみなす。式と、ほかの部品は null。 */
function textOf(node: Json | undefined): string | null {
  if (!isObject(node) || (node.type !== "text" && node.type !== "button")) return null;
  const text = isObject(node.props) ? (node.props[node.type === "text" ? "text" : "title"] ?? "") : "";
  return typeof text === "string" && !text.includes("${") ? text : null;
}

/** 部品の場所から、いちばん外の枠までの場所（自分から外へ）。 */
const chainOf = (pointer: string, nodes: ReadonlySet<string>): string[] => {
  const chain: string[] = [];
  const keys = pointer.split("/");
  for (let end = keys.length; end > 0; end--) {
    const at = keys.slice(0, end).join("/");
    if (nodes.has(at)) chain.push(at);
  }
  return chain;
};

/**
 * 開く画面に渡す値 [written] の中の、画面の文字 [from] を [to] に替えた値。値が文字そのもの（探すことば）か、「」で囲んで入っている（題）ときだけ。
 * 英数字だけのもの（"sale" など）は、文字でなく商品の種類の番号かもしれないので null。
 */
export function wordReplaced(written: Json | undefined, from: string, to: string): string | null {
  if (typeof written !== "string" || !/[^\x00-\x7f]/.test(from) || written.includes("${")) return null;
  if (written === from) return to;
  return written.includes(`「${from}」`) ? written.replaceAll(`「${from}」`, () => `「${to}」`) : null;
}

/** サーバに頼む手順 [action] が渡す値のうち、クーポンのコード（ほかの値は、商品の番号などかもしれない）。キーごと。 */
export function sentCodes(action: JsonObject): JsonObject {
  const params = action.type === "request" && isObject(action.request) && isObject(action.request.params) ? action.request.params : {};
  return Object.fromEntries(Object.entries(params).filter(([key]) => /code|coupon/i.test(key)));
}

/** 手順に書いた文字の場所。 */
interface Link {
  at: string;
  /** 画面の文字が [to] になったときの文字。 */
  written(to: string): string;
}

/** つながっている文字と、手順に書いた文字の場所。from は打ち始める前の文字。 */
interface Pair {
  text: string;
  from: string;
  links: readonly Link[];
}

/** 手順 [action]（場所は [at]）に書いた文字のうち、画面の文字 [from] と同じもの。 */
export function linksOf(action: JsonObject, at: string, from: string): Link[] {
  const same = (code: Json | undefined) => code === from || code === copiedCode(from);
  if (action.type === "copy") return same(action.text) ? [{ at: `${at}/text`, written: copiedCode }] : [];
  if (action.type === "openURL") {
    const contact = typeof action.url === "string" ? contactIn(from) : null;
    if (contact === null) return [];
    // メールの題など（?subject=…）は残す。
    const [opened, ...query] = openableUrl(String(action.url)).split("?");
    return opened === contact ? [{ at: `${at}/url`, written: (to) => [contactIn(to) ?? contact, ...query].join("?") }] : [];
  }
  if (action.type === "request") return Object.entries(sentCodes(action)).flatMap(([key, code]) => (same(code) ? [{ at: `${at}/request/params/${escapeToken(key)}`, written: copiedCode }] : []));
  if (action.type !== "navigate" || !isObject(action.params)) return [];
  return Object.entries(action.params).flatMap(([key, value]) =>
    wordReplaced(value, from, from) === null ? [] : [{ at: `${at}/params/${escapeToken(key)}`, written: (to) => wordReplaced(value, from, to) ?? from }],
  );
}

/** 文字の場所までの並びの、どれも数が変わっていないか（消す・足すで番号がずれた文字は、書き直したのではない）。 */
function staysPut(before: Json | undefined, after: Json | undefined, [key, ...rest]: readonly string[]): boolean {
  if (key === undefined) return true;
  if (Array.isArray(before) && (!Array.isArray(after) || before.length !== after.length)) return false;
  return staysPut(valueAt(before ?? null, [key]), valueAt(after ?? null, [key]), rest);
}

/**
 * 打ち始める前の画面 [base] で、[edited] で直した文字と同じ文字をコピーする・渡す、いちばん近い手順。
 * 直した文字が 1 つでない・近くに手順が無い・同じ文字がその枠にまだ残っている（どちらを指すか分からない）なら null。
 */
function pairOf(base: Json, edited: Json): Pair | null {
  const nodes = new Set<string>();
  const texts: Array<{ at: string; text: string }> = [];
  const actions: Array<{ at: string; action: JsonObject }> = [];
  walkDocument(base, {
    node: (node, at) => {
      nodes.add(at);
      const text = textOf(node);
      if (text !== null) texts.push({ at, text });
    },
    action: (action, at) => {
      if (action.type === "copy" || action.type === "openURL" || action.type === "navigate" || action.type === "request") actions.push({ at, action });
    },
  });
  if (actions.length === 0) return null;
  const changed = texts.flatMap(({ at, text }) => {
    const now = textOf(valueAt(edited, keysOf(at)));
    return now === null || now === text ? [] : [{ at, from: text, to: now }];
  });
  const [only, more] = changed;
  if (only === undefined || more !== undefined || only.from.trim() === "" || !staysPut(base, edited, keysOf(only.at))) return null;
  const outer = chainOf(only.at, nodes).slice(1, NEAR + 1);
  const near = actions.flatMap(({ at, action }) => {
    const links = linksOf(action, at, only.from);
    if (links.length === 0) return [];
    const chain = chainOf(at, nodes);
    // 文字そのものを押す形は、chain の先頭が文字自身。
    if (chain[0] === only.at) return [{ links, box: only.at, distance: 0 }];
    const box = outer.findIndex((pointer) => chain.slice(0, NEAR + 1).includes(pointer));
    return box < 0 ? [] : [{ links, box: outer[box] as string, distance: box + 1 }];
  });
  const closest = near.filter(({ distance }) => distance === Math.min(...near.map((one) => one.distance)));
  const box = closest[0]?.box;
  if (box === undefined || texts.some(({ at, text }) => at !== only.at && text === only.from && at.startsWith(`${box}/`))) return null;
  return { text: only.at, from: only.from, links: closest.flatMap(({ links }) => links) };
}

/** 手順に書いた文字を、[edited] の今の文字に合わせた写し。式に変えたら、打ち始める前の文字に戻す（途中の `$` などを残さない）。 */
function synced(pair: Pair, edited: Json): Json {
  const to = textOf(valueAt(edited, keysOf(pair.text))) ?? pair.from;
  return pair.links.reduce<Json>((document, { at, written }) => {
    const keys = keysOf(at);
    const now = valueAt(document, keys);
    return typeof now === "string" && now !== written(to) ? withValueAt(document, keys, written(to)) : document;
  }, edited);
}

/** 開いた先に並ぶものを決める値の呼び名。それ以外の値は null。 */
function aimWord(key: string): string | null {
  const pick = argPickKind(key);
  if (pick === "product" || key === "handle") return pick === "product" ? "開く商品" : "開く商品・コレクション";
  if (pick === "collection") return "コレクション";
  return key === "q" || key === "tag" ? dataLabel(key) : null;
}

/**
 * 札の文字を変えて、開く画面の見出しも付いて変わったのに、開いた先に並ぶもの（検索の言葉など）は前のままのときの一言。
 * 見出しと中身の食い違った画面が、気づかれずに公開されないように。無ければ null。
 */
function keptAim(pair: Pair, document: Json): string | null {
  if (textOf(valueAt(document, keysOf(pair.text))) === pair.from) return null;
  for (const { at } of pair.links) {
    const [, params] = /^(.*\/params)\/[^/]+$/.exec(at) ?? [];
    const written = params === undefined || params.endsWith("/request/params") ? undefined : valueAt(document, keysOf(params));
    if (!isObject(written)) continue;
    const linked = new Set(pair.links.map((one) => one.at));
    const kept = Object.entries(written).flatMap(([key, value]) => {
      const word = linked.has(`${params}/${escapeToken(key)}`) || typeof value !== "string" || value === "" || value.includes("${") ? null : aimWord(key);
      return word === null ? [] : [`${word}は「${String(value)}」`];
    });
    if (kept.length > 0) return `開く画面の見出しも一緒に変えました。${kept.join("、")}のままです。並ぶ商品も変えるなら、「タップしたとき」で直してください`;
  }
  return null;
}

/** 続けて打っている間、打ち始める前の画面を覚えておくもの。 */
export interface CopyLink {
  screen: string;
  group: string;
  base: Json;
  /** 初めに直したときに決めた、つながり（元の文字に戻しても、つながったまま）。 */
  pair: Pair | null;
  last: Json;
}

/**
 * 画面 [screen] の変更 [edited] に、手順に書いた文字の直しを足す。同じ欄（[group]）を続けて打っていて、間にほかの変更・取り消しが無ければ、
 * 打ち始める前と比べる。返す link は次の変更のときに渡す。kept は、付いて変わらなかったものの一言。
 */
export function linkCopies(link: CopyLink | null, screen: string, before: Json, edited: Json, group: string | undefined): { document: Json; link: CopyLink | null; kept: string | null } {
  const typing = link !== null && link.screen === screen && link.group === group && (link.last === before || JSON.stringify(link.last) === JSON.stringify(before));
  const base = typing ? link.base : before;
  const pair = (typing ? link.pair : null) ?? pairOf(base, edited);
  const document = pair === null ? edited : synced(pair, edited);
  return { document, link: group === undefined ? null : { screen, group, base, pair, last: document }, kept: pair === null ? null : keptAim(pair, document) };
}
