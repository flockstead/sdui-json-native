// 高さを数で決めた縦の並びから、中の部品がはみ出すかを見る純粋な関数（release-layout.ts から呼ぶ）。
//
// `column` は高さを決めると、入りきらない子の分だけ広がることはなく、後ろの子が枠の下へはみ出す（仕様 13 節。角丸の枠では切れて見えない）。
// カードの高さを決めた後に部品を足したときに起こる。文字は入る行の数で「…」になるので 1 行ぶんだけを数え、高さの分からない部品は 0 と
// みなして、確かに入りきらないものだけを知らせる。

import { isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { amount, arrangedIn, endPadding, MAX_DEPTH, unset } from "./layout-nodes.ts";

/** 文字の 1 行の高さの、字の大きさに対する割合（両 OS の書体の行の高さより少し低く見る）。 */
const LINE = 1.1;
/** 大きさを書いていない文字・アイコンの大きさ（iOS・Android の小さいほう）。 */
const TEXT_SIZE = 16;
const ICON_SIZE = 24;
/** 重ねて描くか、残りの高さを取るだけで、並びの高さを増やさない部品。 */
const WEIGHTLESS = new Set(["panel", "spacer"]);

const inFlow = (child: Json): boolean => isObject(child) && child.visible == null && !WEIGHTLESS.has(String(child.type));

/** 縦に並べた [children] の高さの、少なめの見積もり（間隔 [gap] を含む）。出し分けている子は数えない。 */
export function leastStack(children: readonly Json[], gap: number, depth = 0): number {
  const placed = children.filter(inFlow);
  return placed.reduce<number>((sum, child) => sum + leastHeight(child, depth + 1), Math.max(0, gap) * Math.max(0, placed.length - 1));
}

/** 部品の高さの、少なめの見積もり。分からないものは 0。 */
export function leastHeight(node: Json, depth = 0): number {
  if (depth > MAX_DEPTH || !isObject(node) || !inFlow(node)) return 0;
  const props = propsOf(node);
  if (typeof props.height === "number") return amount(props.height);
  if (!unset(props, "height", "maxHeight", "aspectRatio", "style", "rotation")) return 0;
  const pad = endPadding(props);
  // ボタンは、標準の余白をテーマで外せるので、題の 1 行だけを数える。
  if (node.type === "text" || node.type === "button") return pad + (unset(props, "minimumScaleFactor", "lineHeight") ? LINE * (props.fontSize == null ? TEXT_SIZE : amount(props.fontSize)) : 0);
  if (node.type === "icon") return pad + (props.size == null ? ICON_SIZE : amount(props.size));
  if (isObject(node.template)) return 0;
  const children = arrangedIn(node);
  if (node.type === "column") return pad + leastStack(children, amount(props.spacing), depth);
  if (node.type === "row" || node.type === "stack") return pad + children.reduce<number>((most, child) => Math.max(most, leastHeight(child, depth + 1)), 0);
  return 0;
}

/** 高さを数で決めた `column` の、下へはみ出す最初の子の番号。全部入る・高さを決めていないなら -1。 */
export function spillingChild(node: JsonObject): number {
  const props = propsOf(node);
  if (node.type !== "column" || typeof props.height !== "number" || isObject(node.template)) return -1;
  const children = arrangedIn(node);
  const room = Math.max(0, props.height - endPadding(props));
  // 画素への丸めで 1 までは入ったとみなす。
  return children.findIndex((child, index) => inFlow(child) && index > 0 && leastStack(children.slice(0, index + 1), amount(props.spacing)) > room + 1);
}
