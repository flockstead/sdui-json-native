// QR コード・バーコードの地。アプリは模様だけを描き、地と周りの余白は塗らない（仕様 13 節）ので、地を付けないと、
// スマホがダークのとき黒い模様が背景に溶けて読み取れない。React に触れない。

import { codeTrouble } from "./code-value.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { escapeToken, isObject, propsOf, type Json, type JsonObject } from "./json.ts";
import { NODE_SLOTS } from "./release-types.ts";
import type { Leftover } from "./release-leftovers.ts";
import type { Path } from "./tree.ts";

/** 読み取れるように付ける地と、周りの余白。 */
export const CODE_GROUND: JsonObject = { background: "#FFFFFF", padding: 16 };

/** 模様の色がこれより明るいと、白い地では読み取れない（0〜255 の明るさ）。 */
const DARK_ENOUGH = 128;
const MAX_DEPTH = 256;

export const CODE_GROUND_TEXT = "後ろに白い色が無いので、スマホがダークのとき、背景に溶けて読み取れません";

export const isCode = (node: JsonObject): boolean => node.type === "qrCode" || node.type === "barcode";

/** 自分で地を塗っているか、後ろに何が来るか分からない（重ねる枠・名前付きのスタイル）部品か。 */
function hasGround(node: JsonObject): boolean {
  const props = propsOf(node);
  return [props.background, props.material, props.style].some((value) => value !== undefined && value !== null && value !== "") || node.type === "stack";
}

/** 黒っぽい模様か（書いていなければ黒）。式・名前の色は分からないので、違うとみなす。 */
function darkInk(value: Json | undefined): boolean {
  if (value === undefined || value === null || value === "") return true;
  const hex = typeof value === "string" ? /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:ff)?$/i.exec(value) : null;
  if (hex === null) return false;
  const [r = 0, g = 0, b = 0] = hex.slice(1, 4).map((part) => parseInt(part, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < DARK_ENOUGH;
}

const lacksGround = (node: JsonObject): boolean => isCode(node) && !hasGround(node) && darkInk(propsOf(node).color);

/** [root] の [path] のコードに、地が要るのに無いか。 */
export function codeLacksGround(root: Json, path: Path): boolean {
  let node: Json | undefined = root;
  for (const { slot, index } of path) {
    if (!isObject(node) || hasGround(node) || slot.endsWith("Overlay")) return false;
    const held: Json | undefined = node[slot];
    node = Array.isArray(held) && index !== undefined ? held[index] : held;
  }
  return isObject(node) && lacksGround(node);
}

/** 読み取れる地と余白を付けた props。書いてある余白は残す。 */
export function withCodeGround(props: JsonObject): JsonObject {
  return { ...props, background: CODE_GROUND.background as Json, ...((props.padding ?? null) === null ? { padding: CODE_GROUND.padding as Json } : {}) };
}

/**
 * 地の無いコード（場所ごとに 1 行）。[alwaysLight] は、アプリがいつもライトか。画面でライトに決めているときも知らせない。
 * コンポーネントの中は、置く所の地が分からないので見ない。
 */
export function codeGroundNotes(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string, alwaysLight = false): Leftover[] {
  return screens.flatMap(({ name: screen, draft }) => {
    const shown = isObject(draft) ? withoutHidden(draft) : null;
    const fixed = isObject(shown) && isObject(shown.navigation) ? shown.navigation.appearance : undefined;
    if (!isObject(shown) || fixed === "light" || (alwaysLight && fixed !== "dark")) return [];
    const found: Leftover[] = [];
    const visit = (value: Json | undefined, at: string, depth: number): void => {
      if (depth > MAX_DEPTH) return;
      if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
      if (!isObject(value) || hasGround(value)) return;
      // 中身が使えないコードは何も出ないので、先にそちらだけを知らせる（code-value.ts）。
      if (lacksGround(value) && codeTrouble(value) === null) found.push({ screen, at, text: `画面「${labelOf(screen)}」の${value.type === "qrCode" ? "QR コード" : "バーコード"}は、${CODE_GROUND_TEXT}` });
      // 重ねる差し込み口は、後ろに何が来るか分からない。
      for (const slot of ["children", ...NODE_SLOTS]) if (!slot.endsWith("Overlay")) visit(value[slot], `${at}/${escapeToken(slot)}`, depth + 1);
    };
    visit(shown.body, "/body", 0);
    return found;
  });
}
