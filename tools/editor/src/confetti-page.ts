// 画面いっぱいに舞う紙吹雪。紙吹雪は自分の大きさを持たないので、スクロールの中に置くと高さが 0 になって何も見えない。
// 画面全体を「重ねる」の枠（stack）で包み、本文の上に置く。本文に部品を足す・固定するところは、この枠を無いものとして見る。React に触れない。

import { copyObject, isObject, type Json, type JsonObject, propsOf, unset } from "./json.ts";
import type { Path } from "./tree.ts";

const PAGE: Path[number] = { slot: "children", index: 0 };

/** 本文の上に紙吹雪だけを重ねた枠なら、その本文。 */
export function strewnPage(node: Json | null | undefined): JsonObject | null {
  if (!isObject(node) || node.type !== "stack" || !unset(node.visible) || !Array.isArray(node.children) || node.children.length < 2) return null;
  const { width, height } = propsOf(node);
  const [page, ...others] = node.children;
  return width === "fill" && height === "fill" && isObject(page) && page.type !== "confetti" && others.every((child) => isObject(child) && child.type === "confetti") ? page : null;
}

/** 画面の根 [root] の上に紙吹雪 [node] を重ねる。もう重ねてあれば、同じ枠に足す。 */
export function strewn(root: JsonObject, node: JsonObject): { root: JsonObject; path: Path } {
  if (strewnPage(root) !== null) {
    const children = root.children as Json[];
    return { root: { ...root, children: [...children, node] }, path: [{ slot: "children", index: children.length }] };
  }
  const { background } = propsOf(root);
  const page = copyObject(root);
  page.props = { ...propsOf(root), width: "fill", height: "fill" };
  // 時計などの帯は根の地の色で塗られるので、外の枠にも同じ地を書く。
  return { root: { type: "stack", props: { width: "fill", height: "fill", ...(unset(background) ? {} : { background: background as Json }) }, children: [page, node] }, path: [{ slot: "children", index: 1 }] };
}

/** 本文の上に重ねたものが無くなった枠 [node]（消す前は [before]）を外した、本文だけの画面。外さなくてよければ null。 */
export function unstrewn(before: Json, node: Json): JsonObject | null {
  return strewnPage(before) !== null && isObject(node) && Array.isArray(node.children) && node.children.length === 1 && isObject(node.children[0]) && node.children[0].type !== "confetti" ? node.children[0] : null;
}

/** 本文の中の場所を、枠ごとの場所にする。 */
export const inStrewn = (path: Path): Path => [PAGE, ...path];
