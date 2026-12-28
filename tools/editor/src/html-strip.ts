// 取り込んだ画面の木の、横に送るカードの並び。純粋な関数（React にも DOM にも触れない）。
// HTML のカルーセルは、帯の幅（カード全部の幅の合計）を決めてカードに分け合わせる。そのまま写すと、エディタで 1 枚足したときに
// どのカードも細くなり、消すと太くなる。描いたカードの幅をカードに書き、帯の幅は中身なりにする。
import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { amount, sidePadding } from "./layout-nodes.ts";

/** 帯の幅に意味のある枠か（地・枠線を帯の幅だけ描く。中身を真ん中・後ろに寄せる）。 */
const holdsWidth = ({ type, props }: JsonObject): boolean => isObject(props) && (["background", "border", "shadow"].some((key) => props[key] !== undefined) || (type !== "row" && props.alignment !== undefined && props.alignment !== "start"));

/** 帯 `row` の子を、幅を `total` に決めたときの幅に決めたもの。幅の決まらない子が混じる・余りのある帯の幅が要る（`held`）なら null。 */
function fixedCards(row: JsonObject, total: number, held: boolean): Json[] | null {
  const cards = childrenOf(row);
  if (cards.length < 2 || row.template !== undefined || propsOf(row).wrap === true) return null;
  let room = total - sidePadding(propsOf(row)) - amount(propsOf(row).spacing) * (cards.length - 1);
  let sharing = 0;
  for (const card of cards) {
    const { width, weight, minWidth, maxWidth } = propsOf(card);
    if (typeof width === "number") room -= width;
    else if (width === "fill" && weight === undefined && minWidth === undefined && maxWidth === undefined) sharing++;
    else return null;
  }
  // 分け合う子が無ければ、帯の幅を外すだけでよい（帯の幅を 10000px と書く部品では、最後のカードの後ろが長く空いていた）。
  if (sharing === 0) return held && room > 0 ? null : cards;
  const width = Math.round((room / sharing) * 100) / 100;
  if (width <= 0) return null;
  return cards.map((card) => (isObject(card) && propsOf(card).width === "fill" ? { ...card, props: { ...propsOf(card), width } } : card));
}

/** 子が 1 つだけの枠をたどって、`node` の中の帯のカードの幅を決め、枠の幅を中身なりにする。`total` は `node` に入る幅（決まっていなければ null）、`outer` は外の枠に帯の幅が要るか。 */
function hugging(node: JsonObject, total: number | null, outer = false): JsonObject | null {
  if (node.type !== "row" && node.type !== "column" && node.type !== "stack") return null;
  const { width, ...props } = propsOf(node);
  const held = outer || holdsWidth(node);
  const given = typeof width === "number" ? width : width === "fill" ? total : null;
  const [only, ...rest] = childrenOf(node);
  // 2 段に分けた帯は、どの段も帯なら、段ごとに決める。
  if (rest.length > 0 && node.type === "column") {
    const lines = childrenOf(node).map((line) => (isObject(line) && line.type === "row" ? hugging(line, given === null ? null : given - sidePadding(props), held) : null));
    return lines.includes(null) ? null : { ...node, props, children: lines };
  }
  if (rest.length > 0) {
    const cards = node.type === "row" && given !== null ? fixedCards(node, given, held) : null;
    return cards === null ? null : { ...node, props, children: cards };
  }
  const inner = isObject(only) ? hugging(only, given === null ? null : given - sidePadding(props), held) : null;
  return inner === null ? null : { ...node, props, children: [inner] };
}

/** 横の scroll の中の、幅を決めた帯のカードに描いた幅を書いたもの。ほかの部品はそのまま。 */
export function withCardWidths(node: JsonObject): JsonObject {
  const [only, ...rest] = childrenOf(node);
  if (node.type !== "scroll" || propsOf(node).axis !== "horizontal" || rest.length > 0 || !isObject(only)) return node;
  const inner = hugging(only, null);
  return inner === null ? node : { ...node, children: [inner] };
}
