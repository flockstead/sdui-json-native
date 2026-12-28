// 取り込んだ画面の木から、見た目を変えずに外せる包みを外す。純粋な関数（React にも DOM にも触れない）。
// HTML の div をそのまま写すと、子 1 つを包むだけの列が何重にもなり、エディタで文字や写真を選ぶまでに何回も押すことになる。
import { FRAMES, withoutBlankLayers } from "./html-layers.ts";
import { withCardWidths } from "./html-strip.ts";
import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { isBare } from "./layout-nodes.ts";

/** 包みを外しても同じ所に同じ大きさで描く、中身の部品（縦の残りを取る list・scroll などは、包みの有無で高さの決まり方が変わる）。 */
const INNER = new Set(["text", "image", "button", "column", "row", "stack"]);

/** 1 つの文字の揃えに直せる包みの揃え（`start` は列の揃えの既定）。 */
const TEXT_ALIGN: Readonly<Record<string, string>> = { start: "start", center: "center", end: "end" };

/** 幅を広げても描く形が変わらない、文字の設定（地・枠・余白・傾き・ずらしなどは、広げると形か位置が変わる）。 */
const WORDS = new Set(["text", "spans", "format", "fontSize", "fontWeight", "fontFamily", "color", "italic", "textDecoration", "textAlign", "lineHeight", "lineHeightMode", "letterSpacing", "maxLines", "minimumScaleFactor", "width"]);

/** 押したときの動き・メニューなどの無い、広げてよい文字か。 */
const plainText = (node: JsonObject): boolean => node.type === "text" && Object.keys(node).every((key) => key === "type" || key === "props" || key === "visible") && Object.keys(propsOf(node)).every((key) => WORDS.has(key));

/** 幅（いっぱいか、決めた長さ）を決めて子 1 つを置くだけの包みなら、その子と揃え・幅。ほかの設定・動きのある包みは null。 */
function plainWrapper(node: JsonObject): { child: JsonObject; alignment: string; width: Json } | null {
  if (!FRAMES.has(String(node.type)) || !isBare(node)) return null;
  const child = Array.isArray(node.children) && node.children.length === 1 ? node.children[0] : undefined;
  const { width, alignment = "start", ...rest } = propsOf(node);
  // 中身と同じ高さを決めただけの包み（写真に重ねた層が無くなった stack）。
  if (typeof rest.height === "number" && isObject(child) && child.visible === undefined && propsOf(child).height === rest.height) delete rest.height;
  if ((width !== "fill" && typeof width !== "number") || typeof alignment !== "string" || Object.keys(rest).length > 0 || !isObject(child) || !INNER.has(String(child.type))) return null;
  return { child, alignment, width };
}

/** 包み `node` を外した中身。外すと見た目が変わるなら null。 */
function unwrapped(node: JsonObject): JsonObject | null {
  const wrapper = plainWrapper(node);
  if (wrapper === null) return null;
  const { child, alignment, width } = wrapper;
  const props = propsOf(child);
  // 高さ・幅の上限・分ける比は、親の揃えや並びの向きで効き方が変わる。
  if (props.height === "fill" || props.maxWidth !== undefined || props.weight !== undefined) return null;
  // 決めた幅は中身に移す（横に流れるカードの li の中のリンク。包みが残ると、カードを写したときに隣でなく下に並ぶ）。
  if (props.width === "fill" && width === "fill") return child;
  if (props.width === "fill" && Array.isArray(child.children) && child.children.length > 1) return { ...child, props: { ...props, width } };
  // 中身なりの幅の文字は、幅いっぱいにして文字の揃えで寄せる。地・枠・余白のある文字は、広げると見た目が変わる。
  if (width !== "fill" || node.type !== "column" || !plainText(child) || props.width !== undefined) return null;
  const align = TEXT_ALIGN[alignment];
  const own = props.textAlign ?? "start";
  // 何行にも折れた文字は、箱の寄せと行の寄せが違うことがある（真ん中に置いた左揃えの文）。
  if (align === undefined || own !== align) return null;
  return { ...child, props: { ...props, width: "fill" } };
}

/** 幅を広げても描く形が変わらない列か（先頭に寄せた文字だけ）。 */
function plainTexts(node: JsonObject): boolean {
  const { alignment = "start", ...props } = propsOf(node);
  if (node.type !== "column" || alignment !== "start" || !isBare(node) || Object.keys(props).some((key) => key !== "width" && key !== "spacing" && key !== "padding")) return false;
  return Array.isArray(node.children) && node.children.every((child) => {
    if (!isObject(child)) return false;
    const inner = propsOf(child);
    return inner.width !== "fill" || (plainText(child) && (inner.textAlign ?? "start") === "start");
  });
}

const hasImage = (node: Json): boolean => isObject(node) && (node.type === "image" || (Array.isArray(node.children) && node.children.some(hasImage)));

/**
 * 幅いっぱいの横並びの終わりに置いた文字の列（写真の右の商品名・値段）の幅が、描いた文字の幅で決まっていれば、残りいっぱいにする。
 * 決めたままだと、商品名を長くしたときに空きがあるのに折れる。
 */
function widenLastTexts(row: JsonObject): JsonObject {
  if (row.type !== "row" || propsOf(row).width !== "fill" || propsOf(row).wrap === true || !Array.isArray(row.children) || row.children.length < 2) return row;
  const last = row.children[row.children.length - 1]!;
  if (!row.children.slice(0, -1).some(hasImage)) return row;
  const taken = row.children.slice(0, -1).some((child) => !isObject(child) || child.type === "spacer" || propsOf(child).width === "fill" || propsOf(child).weight !== undefined);
  if (taken || !isObject(last) || typeof propsOf(last).width !== "number" || !plainTexts(last)) return row;
  return { ...row, children: [...row.children.slice(0, -1), { ...last, props: { ...propsOf(last), width: "fill" } }] };
}

/** 枠の揃えの左右（重ねる枠の `bottomStart` などは後ろの語。`top` などは真ん中）。 */
const sideOf = (alignment: Json | undefined): string => (alignment === undefined || /start$/i.test(String(alignment)) ? "start" : /end$/i.test(String(alignment)) ? "end" : "center");

/** 描いた文字の幅で決めた枠に 1 行の文字だけを入れたもの（見出し・リンク）なら、幅を中身なりにした枠。文字を長くしても、空きがあれば縮まず切れない。`side` は親が寄せる側。 */
function huggingLabel(node: Json, side: string): Json {
  if (!isObject(node) || node.type !== "column" || !isBare(node)) return node;
  const { width, spacing, alignment: _, ...rest } = propsOf(node);
  const labels = childrenOf(node);
  const [align = "start"] = labels.map((label) => propsOf(label).textAlign);
  // 1 行に縮める文字は、文字が枠の幅を埋めているもの（html-fit.ts）。ほかの文字だけなら、枠の幅は CSS で決めたもの。
  const filled = labels.some((label) => propsOf(label).minimumScaleFactor !== undefined);
  if (typeof width !== "number" || Object.keys(rest).length > 0 || !filled || align !== side || !labels.every((label) => isObject(label) && plainText(label) && propsOf(label).maxLines === 1 && (propsOf(label).textAlign ?? "start") === align)) return node;
  const children = labels.map((label) => {
    const { width: __, ...props } = propsOf(label);
    return { ...(label as JsonObject), props };
  });
  return { ...node, props: { ...(spacing === undefined ? {} : { spacing }), ...(align === "start" ? {} : { alignment: align }) }, children };
}

/** 縦に並べた・重ねた中の、文字の幅で決めた枠を中身なりにする（横並びの中や、幅の決まらない枠の中では、長くした文字が隣を押し出すので変えない）。 */
const withHuggingLabels = (node: JsonObject): JsonObject => (propsOf(node).width !== undefined && (node.type === "column" || node.type === "stack") && Array.isArray(node.children) ? { ...node, children: node.children.map((child) => huggingLabel(child, sideOf(propsOf(node).alignment))) } : node);

/** 木 [node] の中の、要らない包みを外す。 */
export function tidy(node: Json): Json {
  if (!isObject(node) || !Array.isArray(node.children)) return node;
  const made = widenLastTexts(withCardWidths(withHuggingLabels(withoutBlankLayers({ ...node, children: node.children.map(tidy) }))));
  return unwrapped(made) ?? made;
}

/** 書体の本来の行の高さ（字の大きさの倍）。 */
const NATURAL_LINE = 1.2;

/**
 * 1 行の文字の高さを `lineHeight` で決められない版（`lineHeightMode` の無い 0.4.0 より前）のアプリに向けて、
 * 1 行目の上と最後の行の下の空きを余白に書き直す。余白・高さのある文字は、行の設定を外すだけにする。
 */
export function padLines(node: Json): Json {
  if (Array.isArray(node)) return node.map(padLines);
  if (!isObject(node)) return node;
  const made = Object.fromEntries(Object.entries(node).map(([key, value]) => [key, key === "props" ? value : padLines(value)]));
  if (node.type !== "text" || propsOf(node).lineHeightMode !== "box") return made;
  const { lineHeightMode: _, ...props } = propsOf(node);
  const spans = Array.isArray(props.spans) ? props.spans.filter(isObject) : [];
  const size = Math.max(...[props, ...spans].map((part) => (typeof part.fontSize === "number" ? part.fontSize : 0)));
  const room = typeof props.lineHeight === "number" ? Math.round((props.lineHeight - size * NATURAL_LINE) / 2) : 0;
  if (room > 0 && size > 0 && props.padding === undefined && props.height === undefined) props.padding = { vertical: room };
  return { ...made, props };
}
