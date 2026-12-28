// 取り込んだ画面の木から、何も描かない空の層を外す。純粋な関数（React にも DOM にも触れない）。
// HTML では、写真の上に中身の無い要素（ボタンを載せる面・閉じている窓の暗い幕）を重ねておくことが多い。そのまま写すと、
// 見えない層が写真と文字を覆い、エディタで押しても選べない。
import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { amount, endPadding, isBare } from "./layout-nodes.ts";

/** 子を並べる・重ねる枠。 */
export const FRAMES: ReadonlySet<string> = new Set(["column", "row", "stack"]);

/** 見た目を持つ props（ほかは、中身の無い枠では大きさと位置だけを決める）。 */
const INKED = ["background", "border", "shadow", "blur", "blendMode"] as const;

/** 中身も動きも無く、何も描かない枠か（透明な枠は、地があっても描かない）。 */
function paintsNothing(node: JsonObject): boolean {
  if (!FRAMES.has(String(node.type)) || childrenOf(node).length > 0 || !isBare(node)) return false;
  const props = propsOf(node);
  return props.opacity === 0 || INKED.every((key) => props[key] === undefined);
}

/** 空の枠で、大きさに効かない（か、`keepsSize` が見る）props。余白は、幅も高さも決めていれば効かない。 */
const SIZED: ReadonlySet<string> = new Set([...INKED, "width", "height", "alignment", "spacing", "cornerRadius", "offset", "opacity"]);

/** 部品の高さの、確かに言える下限。 */
function leastHeight(node: Json): number {
  const props = propsOf(node);
  if (typeof props.height === "number") return props.height;
  const inner = childrenOf(node).map(leastHeight);
  const content = isObject(node) && node.type === "column" ? inner.reduce((sum, height) => sum + height, 0) + amount(props.spacing) * Math.max(0, inner.length - 1) : Math.max(0, ...inner);
  return Math.min(typeof props.maxHeight === "number" ? props.maxHeight : Infinity, Math.max(amount(props.minHeight), endPadding(props) + content));
}

/** 重ねた層 `layer` を外しても、stack の大きさが変わらないか（stack の大きさは、決めていなければ一番大きい子の大きさ）。 */
function keepsSize(stack: JsonObject, layer: JsonObject, others: readonly Json[]): boolean {
  const { width, height, padding, ...rest } = propsOf(layer);
  if (!Object.keys(rest).every((key) => SIZED.has(key)) || (padding !== undefined && (width === undefined || height === undefined))) return false;
  const wide = propsOf(stack).width !== undefined || width === undefined || others.some((other) => propsOf(other).width === width);
  const tall = propsOf(stack).height !== undefined || height === undefined || height === "fill" || others.some((other) => leastHeight(other) >= amount(height) - 1);
  return wide && tall;
}

/** 重ねた層から、何も描かない空の層を外した stack。ほかの部品はそのまま。 */
export function withoutBlankLayers(node: JsonObject): JsonObject {
  if (node.type !== "stack" || !Array.isArray(node.children)) return node;
  let kept = node.children;
  for (const layer of childrenOf(node)) {
    const others = kept.filter((child) => child !== layer);
    if (others.length > 0 && isObject(layer) && paintsNothing(layer) && keepsSize(node, layer, others)) kept = others;
  }
  return kept.length === node.children.length ? node : { ...node, children: kept };
}
