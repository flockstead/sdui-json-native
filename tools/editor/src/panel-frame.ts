// 右のパネル（デザイン）の並べ方：縦・横・重ねるの切り替え、折り返し、そろえ方。React に触れない。

import { isExpression, isObject, type Json, type JsonObject, propsOf, put } from "./json.ts";
import { withProp } from "./panel.ts";

/** 並べる枠（並べ方の見出しを出す）。 */
export const FRAMES = ["column", "row", "stack"] as const;
export type Frame = (typeof FRAMES)[number];

export function isFrame(type: string): type is Frame {
  return (FRAMES as readonly string[]).includes(type);
}

/** 折り返しの並び（row の wrap）と、そのときだけ効くキー（13 節）。 */
export const WRAP_KEYS: readonly string[] = ["wrap", "lineSpacing", "minColumnWidth", "lineAlignment"];

/** 折り返しを切る（`on` が偽。そのときだけ効くキーも外す）・入れる。 */
export function withWrap(props: JsonObject, on: boolean): JsonObject {
  return on ? withProp(props, "wrap", true) : WRAP_KEYS.reduce((rest, key) => withProp(rest, key, undefined), props);
}

/** 1 列の最小の幅を変える。書くと行の寄せ方は効かないので外す（同じ幅の列が行を埋める）。 */
export function withMinColumn(props: JsonObject, value: Json | undefined): JsonObject {
  const next = withProp(props, "minColumnWidth", value);
  return value === undefined ? next : withProp(next, "lineAlignment", undefined);
}

/** 重ねる（stack）の寄せる所を、上から・左から数えた並び。 */
const STACK_PLACES = [
  ["topStart", "top", "topEnd"],
  ["start", "center", "end"],
  ["bottomStart", "bottom", "bottomEnd"],
] as const;
const LINEAR_PLACES = ["start", "center", "end"] as const;

/**
 * 縦・横の揃えと、重ねるの寄せる所を読み替える（縦の「中央」は重ねるの「上の中央」）。真ん中に寄せた文字が、重ねるに替えた
 * だけで左上へ動くのを防ぐ。書かないのと同じになるものと、読み替えられないものは undefined。
 */
function turnedAlignment(value: Json | undefined, from: string, to: Frame): Json | undefined {
  if (to === "stack") {
    const at = LINEAR_PLACES.findIndex((name) => name === value);
    if (at <= 0) return undefined;
    return from === "row" ? STACK_PLACES[at]?.[0] : STACK_PLACES[0][at];
  }
  const line = STACK_PLACES.findIndex((names) => names.some((name) => name === value));
  if (line < 0) return undefined;
  const at = to === "row" ? line : (STACK_PLACES[line] ?? []).findIndex((name) => name === value);
  const name = LINEAR_PLACES[at];
  return name === (to === "row" ? "center" : "start") ? undefined : name;
}

/**
 * 並べる枠の種類を変える。row ⇄ column は揃え・間隔をそのまま使う。
 * 重ねる（stack）との間は、揃えを読み替え、重ねるに無い間隔を外す（`${式}` の揃えはどちらでも書けるので残す）。
 */
export function switchFrame(node: JsonObject & { type: string }, type: Frame): JsonObject {
  const next: JsonObject = {};
  const crossing = (node.type === "stack") !== (type === "stack");
  for (const [key, value] of Object.entries(node)) {
    if (key === "type") put(next, key, type);
    else if (key === "props" && isObject(value)) {
      // 折り返し（wrap と、その中の決めごと）は横に並べる（row）だけのもの（13 節）。
      const linear = type === "row" ? value : withWrap(value, false);
      if (!crossing) put(next, key, linear);
      else {
        const keep = isExpression(linear.alignment);
        put(next, key, withProp(keep ? linear : withProp(linear, "alignment", turnedAlignment(linear.alignment, node.type, type)), "spacing", type === "stack" ? undefined : linear.spacing));
      }
    } else put(next, key, value);
  }
  return next;
}

/** 見比べるために枠の種類を次々に変えたとき、前の種類で決めていた並べ方の props（種類ごとの最後のもの）。 */
export type LeftFrames = Readonly<Partial<Record<Frame, JsonObject>>>;

/**
 * 枠の種類を変え、前にその種類だったときの並べ方（間隔・揃え・折り返し）へ戻す。重ねる・縦を試して横へ戻しただけで、間隔が 0 に
 * なるのを防ぐ。`left` は離れた種類の控えで、新しい控えも返す。今の枠に残っている値はそちらが勝つ。
 */
export function returnToFrame(node: JsonObject & { type: Frame }, type: Frame, left: LeftFrames): { node: JsonObject; left: LeftFrames } {
  const now = propsOf(node);
  // 縦と横は揃え・間隔を分け合うので、横から離れるときは縦の控えも今の値にする（折り返しは横の控えだけが持つ）。
  const next: LeftFrames = node.type === "row" ? { ...left, row: now, column: now } : { ...left, [node.type]: now };
  const switched = switchFrame(node, type);
  const crossing = (node.type === "stack") !== (type === "stack");
  const flow = type === "stack" ? next.stack : next.column;
  let props = propsOf(switched);
  // 前にその種類だったなら、読み替えた揃えより、そのときの揃え（書いていなかったことも）を使う。
  if (crossing && (type === "stack" ? left.stack : (left.column ?? left.row)) !== undefined && !isExpression(props.alignment)) props = withProp(props, "alignment", undefined);
  const restore = (from: JsonObject | undefined, keys: readonly string[]): void => {
    for (const key of keys) if (from !== undefined && Object.hasOwn(from, key) && !Object.hasOwn(props, key)) props = withProp(props, key, from[key]);
  };
  if (crossing) restore(flow, type === "stack" ? ["alignment"] : ["spacing", "alignment"]);
  if (type === "row" && node.type !== "row") restore(next.row, WRAP_KEYS);
  if (Object.keys(props).length === 0 && !Object.hasOwn(switched, "props")) return { node: switched, left: next };
  return { node: { ...switched, props }, left: next };
}

/** 重ねる枠の揃え（3×3 の格子の順。左上から右へ）。 */
export const STACK_ALIGNMENTS = ["topStart", "top", "topEnd", "start", "center", "end", "bottomStart", "bottom", "bottomEnd"] as const;
/** 縦・横に並べる枠の揃え。 */
export const LINEAR_ALIGNMENTS = ["start", "center", "end"] as const;
