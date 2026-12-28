// いくつも選んだ部品の見た目を、1 回でそろえる。見出し 3 つの色を変えるのに、1 つずつ選び直さずに済むように。
// どの見出しを出すか・いまの値が同じか・書き込みをここで決め、欄はデザインの見出しをそのまま使う（MultiInspector.tsx）。

import { withKeptWeight } from "./button-weight.ts";
import { isBuiltin } from "./catalog.ts";
import { jsonEqual, isObject, type Json, type JsonObject, propsOf, put, unset } from "./json.ts";
import { paddingFrom, paddingParts, withRatio } from "./panel-size.ts";
import { sectionsFor, withProp } from "./panel.ts";
import { nodeAt, setProps, type Path } from "./tree.ts";

/** まとめて直せる見出し。中身・並べ方は部品ごとに違うので出さない。 */
export type ManySection = "size" | "text" | "fill" | "corner" | "border" | "shadow";
const SECTIONS: readonly ManySection[] = ["size", "text", "fill", "corner", "border", "shadow"];

/** いまの値が違うときに名前を出すもの（キーと、欄と同じ呼び名）。 */
const NAMES: Readonly<Record<ManySection, ReadonlyArray<readonly [string, string]>>> = {
  size: [["width", "幅"], ["height", "高さ"], ["aspectRatio", "縦横比"]],
  text: [
    ["typography", "文字のスタイル"],
    ["fontWeight", "太さ"],
    ["fontSize", "文字の大きさ"],
    ["color", "文字の色"],
    ["textAlign", "文字の揃え"],
    ["lineHeight", "行の高さ"],
    ["lineHeightMode", "1 行の文字にも行の高さを使うか"],
    ["letterSpacing", "字間"],
    ["textDecoration", "文字に引く線"],
    ["maxLines", "行の数"],
    ["minimumScaleFactor", "縮める下限"],
    ["textOverflow", "入りきらない文字の終わり"],
    ["textScaling", "スマホの設定に合わせるか"],
  ],
  fill: [["background", "背景の色"], ["opacity", "不透明度"]],
  corner: [["cornerRadius", "角丸"], ["padding", "余白"]],
  border: [["border", "枠線"]],
  shadow: [["shadow", "影"]],
};

/** 見た目を決めるキー（中身・並べ方は入らない）。 */
export const LOOK_KEYS: readonly string[] = Object.values(NAMES).flatMap((names) => names.map(([key]) => key));

/** 見た目を決めるキーの呼び名。 */
export const LOOK_NAMES: ReadonlyMap<string, string> = new Map(Object.values(NAMES).flat());

/** 値が違うことを表す見本。選ぶ欄（太さ・幅など）には値として渡し、「標準」「中身」にそろえることも選べるようにする。 */
export const MIXED = "ばらばら";
const CHOSEN: ReadonlySet<string> = new Set(["fontWeight", "lineHeightMode", "textDecoration", "textOverflow", "textScaling", "width", "height", "aspectRatio"]);

export interface ManyLook {
  /** 選んだ全部の部品にある見出し。 */
  sections: ManySection[];
  /** 欄に渡す props。全部で同じ値と、選ぶ欄の「ばらばら」。違うものは入れない（余白は、同じ辺だけを入れる）。 */
  shared: JsonObject;
  /** 部品によって値が違うキーと呼び名（見出しに出すものだけ）。sample は、付いているもののうち、はじめに選んだものの値。 */
  mixed: Array<{ key: string; name: string; sample: Json }>;
  /** 余白が違う向き。 */
  mixedPadding: { horizontal: boolean; vertical: boolean };
  /** 辺に分けられない形（式など）の余白が混ざっていて、丸ごとしかそろえられないか。 */
  wholePadding: boolean;
}

const SIDES = ["top", "bottom", "start", "end"] as const;
type Sides = Record<(typeof SIDES)[number], Json | undefined>;

/** 余白を 4 辺に分ける。式など、分けられない形なら null。 */
function sidesOf(value: Json | undefined): Sides | null {
  const parts = paddingParts(value);
  if (parts.mode === "other") return null;
  if (parts.mode === "sides") return { top: parts.top, bottom: parts.bottom, start: parts.start, end: parts.end };
  return { top: parts.vertical, bottom: parts.vertical, start: parts.horizontal, end: parts.horizontal };
}

const same = (a: Json | undefined, b: Json | undefined): boolean => (unset(a) || unset(b) ? unset(a) && unset(b) : jsonEqual(a as Json, b as Json));


/** 選んだ部品の、まとめて直せる見た目。読めない部品・店のコンポーネントが混ざっていれば null。 */
export function manyLook(root: Json, paths: readonly Path[]): ManyLook | null {
  const nodes = paths.map((path) => nodeAt(root, path));
  const all = nodes.filter((node) => node !== null);
  if (all.length < 2 || all.length !== nodes.length || !all.every(({ type }) => isBuiltin(type))) return null;
  const sections = SECTIONS.filter((section) => all.every(({ type }) => sectionsFor(type).includes(section)));
  if (sections.length === 0) return null;
  const shared: JsonObject = {};
  const mixed: ManyLook["mixed"] = [];
  const mixedPadding = { horizontal: false, vertical: false };
  let wholePadding = false;
  const [first, ...rest] = all.map(propsOf) as [JsonObject, ...JsonObject[]];
  for (const [key, name] of sections.flatMap((section) => NAMES[section])) {
    const value = first[key];
    if (rest.every((props) => same(value, props[key]))) {
      if (!unset(value)) put(shared, key, value as Json);
      continue;
    }
    if (key === "padding") {
      const padding = sharedPadding([first, ...rest].map((props) => props.padding));
      wholePadding = padding === null;
      if (padding?.value !== undefined) put(shared, key, padding.value);
      if (padding?.differ.length === 0) continue;
      mixedPadding.horizontal = padding?.differ.some((side) => side === "start" || side === "end") === true;
      mixedPadding.vertical = padding?.differ.some((side) => side === "top" || side === "bottom") === true;
    } else if (CHOSEN.has(key)) put(shared, key, MIXED);
    mixed.push({ key, name, sample: [first, ...rest].map((props) => props[key]).find((each) => !unset(each)) ?? null });
  }
  return { sections, shared, mixed, mixedPadding, wholePadding };
}

/** いくつかの余白のうち、全部で同じ辺だけの余白と、違う辺。分けられない形が混ざっていれば null。 */
function sharedPadding(values: ReadonlyArray<Json | undefined>): { value: Json | undefined; differ: ReadonlyArray<keyof Sides> } | null {
  const all = values.map(sidesOf);
  const [first, ...rest] = all;
  if (first === undefined || first === null || !rest.every((sides) => sides !== null)) return null;
  const differ = SIDES.filter((side) => !rest.every((sides) => same(sides[side], first[side])));
  const common = { ...first, ...Object.fromEntries(differ.map((side) => [side, undefined])) };
  return { value: paddingFrom({ mode: "sides", ...common }, undefined), differ };
}

/** 余白の欄で変えた辺だけを、部品の余白に重ねる（値の違うほかの辺は、部品ごとのまま残す）。 */
function mergedPadding(own: Json | undefined, before: Json | undefined, after: Json | undefined): Json | undefined {
  const [mine, from, to] = [sidesOf(own), sidesOf(before), sidesOf(after)];
  if (mine === null || from === null || to === null) return after;
  const changed = SIDES.filter((side) => !same(from[side], to[side]));
  return paddingFrom({ mode: "sides", ...mine, ...Object.fromEntries(changed.map((side) => [side, to[side]])) }, own);
}

/** 選んだ部品の全部に、同じ値を書く（undefined はキーを消す。余白は変えた辺だけ）。1 つでも書けなければ null。 */
export function withManyLook(root: Json, paths: readonly Path[], values: Readonly<Record<string, Json | undefined>>): JsonObject | null {
  const look = "padding" in values ? manyLook(root, paths) : null;
  const byPart = look !== null && !look.wholePadding;
  let next: Json = root;
  for (const path of paths) {
    const node = nodeAt(next, path);
    if (node === null) return null;
    const own = propsOf(node);
    // 縦横比は、部品ごとの幅・高さに合わせて書く（欄の幅・高さは「ばらばら」のことがある）。
    const mine = "aspectRatio" in values ? withRatio(node.type, own, values.aspectRatio, typeof values.height === "number" ? values.height : 200) : values;
    const props = Object.entries(mine).reduce((all, [key, value]) => withProp(all, key, key === "padding" && byPart ? mergedPadding(own.padding, look.shared.padding, value) : value), own);
    const written = setProps(next, path, withKeptWeight(node.type, own, props));
    if (written === null) return null;
    next = written;
  }
  return isObject(next) ? next : null;
}
