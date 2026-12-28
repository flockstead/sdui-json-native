// 並べ方の検査（release-layout.ts・long-text-row.ts など）と HTML の取り込みが、ノードの props と子を読む小さな関数。

import { childrenOf, isObject, type Json, type JsonObject } from "./json.ts";

/** 並べる子（row・column・stack の template は、繰り返すので子の代わりに見る）。 */
export function arrangedIn(node: JsonObject): Json[] {
  return isObject(node.template) ? [node.template] : childrenOf(node);
}

/** 木をたどる深さの上限（壊れた入力でも止まる）。 */
export const MAX_DEPTH = 256;

/** props の並べ方の指定が、書かれていないか（null は書かないのと同じ）。 */
export const unset = (props: JsonObject, ...keys: string[]): boolean => keys.every((key) => props[key] == null);

/** 種類・props・子のほかに、動き・名前・出す条件などを持たないか。 */
export const isBare = (node: JsonObject): boolean => Object.keys(node).every((key) => key === "type" || key === "props" || key === "children");

/** 書いてある長さ（書いていない・トークン・式は 0 とみなす）。 */
export const amount = (value: Json | undefined): number => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0);

/** 左右の余白の合計（トークン・式は 0 とみなす）。 */
export function sidePadding({ padding }: JsonObject): number {
  return isObject(padding) ? amount(padding.start ?? padding.horizontal) + amount(padding.end ?? padding.horizontal) : amount(padding) * 2;
}

/** 上下の余白の合計（トークン・式は 0 とみなす）。 */
export function endPadding({ padding }: JsonObject): number {
  return isObject(padding) ? amount(padding.top ?? padding.vertical) + amount(padding.bottom ?? padding.vertical) : amount(padding) * 2;
}
