// 公開の窓の「元に戻す」の、正解の計算。本物（src/return-change.ts・src/screen-diff.ts）を使わない。
// 部品に番号を付けた木の上で直しと戻しを行い、画面の JSON にする。番号は JSON に書かないので、本物からは見えない。

import type { Json, JsonObject } from "../src/json.ts";

type Kind = "text" | "button" | "image" | "async" | "textField" | "row" | "column";
type Attr = "word" | "color" | "background" | "size" | "icon" | "route";
export interface Item {
  id: number;
  kind: Kind;
  attrs: Partial<Record<Attr, string | number>>;
  kids: Item[];
}

/** でたらめに選んだ数。どの部品・どの場所に当たるかは、[plan] がそのときの木の大きさで割って決める。 */
export type Edit =
  | { op: "set"; target: number; attr: Attr; value: number }
  | { op: "remove"; target: number }
  | { op: "insert"; frame: number; at: number; kind: number; word: number }
  | { op: "move"; target: number; frame: number; at: number };
interface Seed {
  kind: number;
  word: number;
}
export interface History {
  parts: Array<Seed & { kids: Seed[] }>;
  edits: Edit[];
  /** 最後まで戻すとき、残りの何番目の行から押すか。 */
  presses: number[];
}

/** 木の上で起きた直し 1 つ。 */
export type Done = { op: "set"; id: number; attr: Attr } | { op: "remove" | "insert" | "move"; id: number };
export interface Plan {
  published: Item;
  draft: Item;
  done: Done[];
}

const WORDS = ["あ", "い", "買う", "か\u3099", "❤️", "ranking", "𠮷野家", "冬のセール"];
/** 読み込みのデータ・入力の欄の値と同じ名前の画面も混ぜる（名前だけで使っていると数えないように）。 */
const ROUTES = ["home", "s1", "s2", "s3", "s4"];
const VALUES: Readonly<Record<Exclude<Attr, "word">, ReadonlyArray<string | number>>> = {
  color: ["#112233", "#AABBCC", "#FF0000"],
  background: ["#112233", "#AABBCC", "#FF0000"],
  size: [12, 14, 18],
  icon: ["star", "heart", "cart"],
  route: ROUTES,
};
const LEAVES = ["text", "button", "image", "async", "textField"] as const;
const FRAMES: readonly Kind[] = ["row", "column"];
/** 直せる所。1 つ目は、選んだ所が無い部品のときに直す所。 */
const ATTRS: Readonly<Record<Kind, readonly Attr[]>> = {
  text: ["color", "word", "background", "size", "route"],
  button: ["background", "word", "color", "icon", "route"],
  image: ["background", "word", "route"],
  async: ["word"],
  textField: ["background"],
  row: ["background", "route"],
  column: ["background", "route"],
};

const pick = <T>(list: readonly T[], n: number): T => list[n % list.length] as T;
const clone = (item: Item): Item => ({ ...item, attrs: { ...item.attrs }, kids: item.kids.map(clone) });
const all = (item: Item): Item[] => [item, ...item.kids.flatMap(all)];
export const find = (root: Item, id: number): Item | undefined => all(root).find((item) => item.id === id);
const parentOf = (root: Item, id: number): Item => all(root).find(({ kids }) => kids.some((kid) => kid.id === id)) as Item;

function made(id: number, kind: Kind, word: number, sameWords: boolean): Item {
  if (FRAMES.includes(kind)) return { id, kind, attrs: {}, kids: [] };
  const name = kind === "async" || kind === "textField" ? `s${id}` : `${pick(WORDS, sameWords ? word % 2 : word)}${sameWords ? "" : id}`;
  return { id, kind, attrs: { word: name, ...(kind === "button" ? { route: pick(ROUTES, word) } : {}) }, kids: [] };
}

/**
 * 公開中の画面と、直した下書き。足した・消した・動かした部品には、ほかの直しを重ねない（1 つの直しが 1 つの行になるように）。
 * 部品の文字は 1 つずつ違うものにする（同じだと、どれを動かしたと読むかが決まらない）。[sameWords] なら同じ文字を混ぜ、文字のほかの設定だけを直す。
 */
export function plan({ parts, edits }: History, sameWords = false): Plan {
  let next = 1;
  const published: Item = { id: 0, kind: "column", attrs: {}, kids: [] };
  for (const { kind, word, kids } of parts) {
    const item = made(next++, pick([...LEAVES, "row", "column"], kind), word, sameWords);
    if (FRAMES.includes(item.kind)) item.kids = kids.map((kid) => made(next++, pick(LEAVES, kid.kind), kid.word, sameWords));
    published.kids.push(item);
  }
  const draft = clone(published);
  const done: Done[] = [];
  const shifted = new Set<number>();
  const touched = new Set<number>();
  for (const edit of edits) {
    if (sameWords && (edit.op !== "set" || edit.attr === "word")) continue;
    const free = all(draft).filter(({ id }) => !shifted.has(id));
    const frames = free.filter(({ kind }) => FRAMES.includes(kind));
    if (edit.op === "insert") {
      const frame = pick(frames, edit.frame);
      const item = made(next++, pick(LEAVES, edit.kind), edit.word, false);
      frame.kids.splice(edit.at % (frame.kids.length + 1), 0, item);
      shifted.add(item.id);
      touched.add(frame.id);
      done.push({ op: "insert", id: item.id });
      continue;
    }
    if (free.length < 2) continue;
    const item = pick(free.slice(1), edit.target);
    if (edit.op === "set") {
      const attr = ATTRS[item.kind].includes(edit.attr) ? edit.attr : (ATTRS[item.kind][0] as Attr);
      if (sameWords && attr === "word") continue;
      const value = attr !== "word" ? pick(VALUES[attr], edit.value) : item.kind === "async" ? `t${item.id}` : `新${pick(WORDS, edit.value)}${item.id}`;
      if (item.attrs[attr] === value || done.some((one) => one.op === "set" && one.id === item.id && one.attr === attr)) continue;
      item.attrs[attr] = value;
      touched.add(item.id);
      done.push({ op: "set", id: item.id, attr });
      continue;
    }
    if (all(item).some(({ id }) => touched.has(id) || shifted.has(id))) continue;
    const from = parentOf(draft, item.id);
    const was = from.kids.indexOf(item);
    from.kids.splice(was, 1);
    if (edit.op === "move") {
      const frame = pick(frames.filter(({ id }) => find(item, id) === undefined && (item.kids.length === 0 || id === 0)), edit.frame);
      const at = edit.at % (frame.kids.length + 1);
      frame.kids.splice(at, 0, item);
      if (frame === from && at === was) continue;
      touched.add(frame.id);
    }
    for (const { id } of all(item)) shifted.add(id);
    touched.add(from.id);
    done.push({ op: edit.op, id: item.id });
  }
  return { published, draft, done };
}

/** 直し 1 つだけを戻した木。消した・動かした部品の戻り先は、もとからまわりにある部品との前後が守られる所なら、どこでもよい。 */
export function undone({ published, draft }: Plan, one: Done): Item[] {
  const base = clone(draft);
  const was = find(published, one.id) as Item;
  if (one.op === "set") {
    const { attrs } = find(base, one.id) as Item;
    const old = was.attrs[one.attr];
    if (old === undefined) delete attrs[one.attr];
    else attrs[one.attr] = old;
    return [base];
  }
  if (one.op !== "remove") {
    const from = parentOf(base, one.id);
    from.kids = from.kids.filter(({ id }) => id !== one.id);
  }
  if (one.op === "insert") return [base];
  const home = parentOf(published, one.id);
  const order = home.kids.map(({ id }) => id);
  const orders = (find(base, home.id) as Item).kids.map(({ id }) => order.indexOf(id));
  const self = order.indexOf(one.id);
  const places = Array.from({ length: orders.length + 1 }, (_, at) => at);
  const fit = places.filter((at) => orders.every((o, i) => o < 0 || (i < at ? o < self : o > self)));
  // まわりの並びも変わっていると、前後が決まらない（どこでもよい）。
  return (fit.length > 0 ? fit : places).map((at) => {
    const tree = clone(base);
    (find(tree, home.id) as Item).kids.splice(at, 0, clone(was));
    return tree;
  });
}

/** 画面の JSON。読み込みのデータ・初めの値は、使っている分だけを書く。 */
export function toJson(root: Item): JsonObject {
  const node = ({ kind, attrs: { word = "", route, size, ...looks }, id, kids }: Item): Json => {
    if (kind === "async") return { type: kind, source: word, content: { type: "text", props: { text: "棚" } } };
    const content: JsonObject = kind === "text" ? { text: word } : kind === "button" ? { title: word } : kind === "image" ? { url: `https://example.com/${id}.png`, alt: word } : kind === "textField" ? { bind: word } : {};
    const props: JsonObject = { ...content, ...looks, ...(size === undefined ? {} : { fontSize: size }) };
    return { type: kind, ...(Object.keys(props).length > 0 ? { props } : {}), ...(route === undefined ? {} : { onTap: { type: "navigate", route } }), ...(FRAMES.includes(kind) ? { children: kids.map(node) } : {}) };
  };
  const names = (kind: Kind) => [...new Set(all(root).flatMap((item) => (item.kind === kind ? [String(item.attrs.word)] : [])))];
  const [data, state] = [names("async"), names("textField")];
  return {
    version: 1,
    ...(data.length > 0 ? { data: Object.fromEntries(data.map((name) => [name, { request: { endpoint: name } }])) } : {}),
    ...(state.length > 0 ? { state: Object.fromEntries(state.map((name) => [name, ""])) } : {}),
    body: node(root),
  };
}
