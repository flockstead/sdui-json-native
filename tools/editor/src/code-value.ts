// QR コード・バーコードにできない値。アプリは何も描かないので、打った人に訳が伝わらない。React に触れない。

import { withoutHidden } from "./hidden-visible.ts";
import { isObject, type Json, type JsonObject, propsOf, visitObjects } from "./json.ts";
import { openableUrl } from "./plain-url.ts";
import type { Leftover } from "./release-leftovers.ts";

/** 直す所。fix は、1 回で直せるときの値（無ければ null）。drawn は、描かれはするが思ったとおりに読めないもの。 */
export interface CodeTrouble { text: string; fix: string | null }

/** QR コードに入るバイト数（仕様 13 節の errorCorrection の段階）。 */
const QR_BYTES: Readonly<Record<string, number>> = { low: 2953, medium: 2331, quartile: 1663, high: 1273 };
const BARCODE_LENGTH = 80;
const PRINTABLE = /^[\x20-\x7e]+$/;

/** 全角の英数字・記号と、長音などで打った「-」を半角にする。 */
const halfWidth = (text: string): string => text.normalize("NFKC").replace(/[‐-―−ー]/g, "-").trim();

/** コピーする文字を全角の英数字で打ったもの（ＷＥＬＣＯＭＥ１０）は半角にする。そのままだと、貼っても使えないコードになる。日本語の入ったものは、打ったまま。 */
export const copiedCode = (text: string): string => (PRINTABLE.test(halfWidth(text)) ? halfWidth(text) : text);

/** コードの部品 [node] の値がそのままでは使えないなら、その訳。式の値はアプリで決まるので見ない。 */
export function codeTrouble(node: JsonObject): CodeTrouble | null {
  if (node.type !== "barcode" && node.type !== "qrCode") return null;
  const props: JsonObject = propsOf(node);
  const value = props.value ?? "";
  if (typeof value === "object") return null;
  const text = String(value);
  if (text.includes("${")) return null;
  const barcode = node.type === "barcode";
  if (text.trim() === "") return { text: barcode ? "バーコードに入れる番号が空なので、アプリでは何も出ません" : "QR コードに入れる文字か URL が空なので、アプリでは何も出ません", fix: null };
  if (barcode) {
    if (!PRINTABLE.test(text)) {
      const half = halfWidth(text);
      return { text: "バーコードに入れられるのは半角の英数字と記号だけなので、アプリでは何も出ません", fix: PRINTABLE.test(half) && half.length <= BARCODE_LENGTH ? half : null };
    }
    return text.length > BARCODE_LENGTH ? { text: `バーコードに入れる番号が ${BARCODE_LENGTH} 文字を超えているので、アプリでは何も出ません`, fix: null } : null;
  }
  const limit = QR_BYTES[String(props.errorCorrection)] ?? QR_BYTES.medium!;
  if (new TextEncoder().encode(text).length > limit) return { text: "QR コードに入れる文字が長すぎるので、アプリでは何も出ません", fix: null };
  const url = openableUrl(text);
  return url !== text && /^https?:/i.test(url) ? { text: "QR コードの URL がこのままだと、読み取ってもページが開かないことがあります", fix: url } : null;
}

/** 使えない値のコード（場所ごとに 1 行ずつ）。 */
export function codeNotes(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name: screen, draft }) => {
    const found: Leftover[] = [];
    const visit = (node: JsonObject, at: string): void => {
      const trouble = codeTrouble(node);
      if (trouble !== null) found.push({ screen, at, text: `画面「${labelOf(screen)}」の${trouble.text}` });
    };
    if (isObject(draft)) visitObjects(withoutHidden(draft), visit, (key) => key !== "props");
    return found;
  });
}
