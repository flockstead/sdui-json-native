// 部分ごとに飾った文字（text の spans。値引き後と値引き前の値段を 1 行に書いたものなど）を、部分ごとに直す。React に触れない。
import { isObject, type Json, type JsonObject, objectOf, put } from "./json.ts";

/** 直せる部分。`index` は spans の何番目か、`link` は部分を押したときに開く URL（リンクの部分だけ）。 */
export interface SpanText {
  index: number;
  text: string;
  link?: string;
}

/** `node` の部分ごとの文字（間を空けるだけの部分は除く）。部分に分けていない部品は null。 */
export function spanTexts(node: JsonObject): SpanText[] | null {
  const { spans } = objectOf(node.props);
  if (node.type !== "text" || !Array.isArray(spans)) return null;
  return spans.flatMap((span, index) => {
    if (!isObject(span)) return [];
    const text = typeof span.text === "string" ? span.text : typeof span.text === "number" ? String(span.text) : "";
    return text !== "" && text.trim() === "" ? [] : [{ index, text, ...(typeof span.link === "string" ? { link: span.link } : {}) }];
  });
}

/** `node` の部分をつないだ文字。部分に分けていない部品は null。 */
export function joinedSpans(node: JsonObject): string | null {
  const { spans } = objectOf(node.props);
  if (node.type !== "text" || !Array.isArray(spans)) return null;
  return spans.map((span) => (isObject(span) && (typeof span.text === "string" || typeof span.text === "number") ? String(span.text) : "")).join("");
}

/** `spans` の `index` 番目の文字かリンクを `value` にした写し。 */
export function withSpan(spans: Json | undefined, index: number, key: "text" | "link", value: string): Json[] {
  return (Array.isArray(spans) ? spans : []).map((span, i) => {
    if (i !== index || !isObject(span)) return span;
    const out: JsonObject = { ...span };
    put(out, key, value);
    return out;
  });
}
