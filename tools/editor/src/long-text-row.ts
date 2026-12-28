// 横に並べた長い文字が、後ろの部品を画面の外へ押し出すかを見る純粋な関数（release-layout.ts から呼ぶ）。
//
// 折り返さない `row` は、残りを分け合わない子を前から順に「残りの幅」で測る（仕様 13 節）。`width` の無い長い文字は、折り返す前の幅が
// 残りより広ければ残りを全部使うので、後ろの子の場所が無くなる。字の幅は端末で少し変わるので、確かに入りきらないものだけを知らせる：
// 広めの携帯の幅で、字の幅は狭めに見積もり、式の入った文字・大きさを名前付きのスタイルで決める文字・出し分けている部品は数えない。

import { isObject, type Json, propsOf } from "./json.ts";
import { amount, arrangedIn, MAX_DEPTH, sidePadding, unset } from "./layout-nodes.ts";

/** 広めの携帯の幅。これより広い窓では入ることがあっても、多くの人の携帯では入らない。 */
export const PHONE_WIDTH = 430;

/** 字の大きさを書いていない文字の大きさ（Android の本文。iOS の 17 より小さいほうで見る）。 */
const BODY_SIZE = 16;

/** 全角の幅で描く字（かな・漢字・全角の記号・ハングル）。絵文字や半角カナは数え過ぎないように狭い字として見る。 */
const FULL_WIDTH = /[\u3000-\u303f\u3041-\u3096\u30a1-\u30fc\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff01-\uff60]/u;
/** 前の字に重なるだけで、幅を足さない字（結合文字・異体字セレクタ・ゼロ幅接合子）。 */
// oxlint-disable-next-line no-misleading-character-class -- 幅の無い文字を 1 つずつ挙げている（組み合わせた文字を探すのではない）。
const NO_WIDTH = /[\p{M}\u200b-\u200d\ufe0e\ufe0f]/u;
/** 半角の字 1 つの幅の、字の大きさに対する割合（狭めの見積もり。細い字の `i` や `l` が続くことは考えない）。 */
const NARROW = 0.4;
/** 大文字・数字（細い `I`・`J`・`1` を除く）と空白の割合。両 OS の書体の、いちばん狭いものに合わせる。 */
const WIDE = 0.55;
const SPACE = 0.25;

const charWidth = (char: string): number => (NO_WIDTH.test(char) ? 0 : FULL_WIDTH.test(char) ? 1 : /[A-HK-Z02-9%]/.test(char) ? WIDE : char === " " ? SPACE : NARROW);

/** 改行で分けた文字の、1 行ずつの幅の少なめの見積もり（字の大きさ [fontSize]。書いていなければ本文の大きさ）。 */
export function lineWidths(text: string, fontSize: Json | undefined): number[] {
  const size = fontSize == null ? BODY_SIZE : amount(fontSize);
  return text.split(/\r\n|[\n\r\u2028\u2029]/).map((line) => size * Array.from(line.normalize("NFC")).reduce((sum, char) => sum + charWidth(char), 0));
}

/** 折り返さずに描いたときの幅の、少なめの見積もり。分からないものは 0。[tight] は、置く所の高さに上限があるか。 */
export function leastWidth(node: Json, depth = 0, tight = true): number {
  if (depth > MAX_DEPTH || !isObject(node) || node.visible != null) return 0;
  const props = propsOf(node);
  if (typeof props.width === "number") return amount(props.width);
  // 縦横比だけを決めた部品は、使ってよい幅を全部取る（仕様 12 節）。高さに上限のある所と、高さで決まりうる縦長の比は分からないものとする。
  if (typeof props.aspectRatio === "number" && props.aspectRatio >= 1 && depth === 0 && !tight && unset(props, "width", "height", "maxWidth", "maxHeight", "style", "rotation")) return Infinity;
  if (!unset(props, "width", "maxWidth", "aspectRatio", "style", "rotation")) return 0;
  const pad = sidePadding(props);
  if (node.type === "text") {
    const text = props.text;
    if (typeof text !== "string" || text.includes("${") || !unset(props, "format", "minimumScaleFactor")) return 0;
    return pad + lineWidths(text, props.fontSize).reduce((most, line) => Math.max(most, line), 0);
  }
  if (isObject(node.template)) return 0;
  const inside = arrangedIn(node).filter((child) => isObject(child) && child.type !== "panel").map((child) => leastWidth(child, depth + 1));
  if (node.type === "column" || node.type === "stack") return pad + inside.reduce((most, width) => Math.max(most, width), 0);
  if (node.type === "row" && (props.wrap == null || props.wrap === false)) return pad + inside.reduce((sum, width) => sum + width, 0);
  return 0;
}

/** 中の幅が [room]・間隔が [gap] の、折り返さない `row` の子 [children] のうち、残りの幅を全部使って後ろの子を押し出すものの番号。無ければ -1。 */
export function crowdingChild(children: readonly Json[], room: number, gap = 0, tight = true): number {
  const seen = (child: Json | undefined): boolean => isObject(child) && child.visible == null && child.type !== "panel" && child.type !== "spacer";
  let used = Math.max(0, gap) * Math.max(0, children.filter(seen).length - 1);
  for (const [index, child] of children.entries()) {
    if (!seen(child)) continue;
    used += leastWidth(child, 0, tight);
    if (used < room) continue;
    // 幅を数で決めた子は、「いっぱい」にしても直るとは限らないので、文字のせいで入らないものだけを見る。
    const fixed = isObject(child) && typeof propsOf(child).width === "number";
    return !fixed && children.slice(index + 1).some(seen) ? index : -1;
  }
  return -1;
}
