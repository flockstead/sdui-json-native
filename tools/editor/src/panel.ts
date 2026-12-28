// 右のパネル（デザイン）の判定。部品の種類ごとにどの見出しを出すか。中身の欄は panel-content.ts、幅・高さ・余白は panel-size.ts、
// 並べ方は panel-frame.ts、色は panel-color.ts。React に触れない（Node のテストで確かめる）。

import { isExpression, type Json, type JsonObject, propsOf, put } from "./json.ts";
import { contentFields } from "./panel-content.ts";
import { isFrame } from "./panel-frame.ts";

/** パネルの見出し。 */
export type Section = "content" | "layout" | "size" | "text" | "fill" | "corner" | "border" | "shadow";

/** 文字の見出しを出す部品。 */
const TEXTUAL: ReadonlySet<string> = new Set(["text", "markdown", "html", "button", "textField", "toggle", "picker", "datePicker", "table"]);

/** その部品で出す見出し（上から順）。 */
export function sectionsFor(type: string): Section[] {
  const out: Section[] = [];
  if (contentFields(type).length > 0) out.push("content");
  if (isFrame(type)) out.push("layout");
  out.push("size");
  if (TEXTUAL.has(type)) out.push("text");
  // 区切り・すき間・進み具合・スライダーは色と太さだけ（内容の欄）で足りる。
  if (type !== "divider" && type !== "spacer" && type !== "progress" && type !== "slider") out.push("fill", "corner", "border", "shadow");
  return out;
}

/** props の 1 キーを差し替えた写し（undefined はキーを消す）。キーの順は保ち、新しいキーは後ろに足す。 */
export function withProp(props: JsonObject, key: string, value: Json | undefined): JsonObject {
  const next: JsonObject = {};
  let placed = false;
  for (const [k, v] of Object.entries(props)) {
    if (k !== key) put(next, k, v);
    else if (value !== undefined) {
      put(next, k, value);
      placed = true;
    }
  }
  if (!placed && value !== undefined) put(next, key, value);
  return next;
}

/** 太さの名前（スキーマの順）と、パネルに出す呼び名。 */
export const FONT_WEIGHTS: ReadonlyArray<readonly [string, string]> = [
  ["ultraLight", "極細"],
  ["thin", "細"],
  ["light", "やや細"],
  ["regular", "ふつう"],
  ["medium", "中"],
  ["semibold", "中太"],
  ["bold", "太字"],
  ["heavy", "極太"],
  ["black", "最太"],
];

/** 数で書いた太さ（100〜900）を、同じ太さの名前にする（スキーマの順に 100 ずつ。「700」でなく「太字」と見せる）。ほかはそのまま。 */
export const weightName = (value: Json | undefined): Json | undefined => (typeof value === "number" ? (FONT_WEIGHTS[value / 100 - 1]?.[0] ?? value) : value);

/** 行の数を決めてあるテキスト・ボタン [node] の、行の数の決まり（と、それに合わせる縮め方・切り方）を外した props。字の大きさは縮めて描いていた大きさのままで、行の高さも同じ割合にする。決めていない・データで決まる文字なら null。 */
export function withoutLineLimit(node: JsonObject): JsonObject | null {
  const props = propsOf(node);
  const words = node.type === "text" ? props.text : node.type === "button" ? props.title : undefined;
  if (typeof words !== "string" || isExpression(words) || typeof props.maxLines !== "number") return null;
  const { maxLines: _lines, minimumScaleFactor: scale, textOverflow: _end, ...rest } = props;
  if (typeof scale !== "number") return rest;
  return Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, (key === "fontSize" || key === "lineHeight") && typeof value === "number" ? Math.round(value * scale) : value]));
}
