// props の値を 1 行の入力欄で編集するための、文字列 ⇄ JSON の値 の決まり。
// 値は文字列・数・真偽・null・オブジェクト・配列のどれでもよく（`${式}` は文字列）、
// 入力欄にはそのまま書けるようにしたい（`Hello` と打てば文字列、`8` と打てば数）。
//
// 決まり:
// - 空の入力は「指定なし」（undefined。キーを消す）。
// - JSON として読める入力は、その値（`8` → 8、`true` → true、`"8"` → 文字列の 8、`{"top":8}` → オブジェクト）。
//   ただし `1e400` のように有限でなくなる数は、打った文字列のまま。
// - それ以外は、打った文字列そのもの（前後の空白も含めて変えない）。
// - formatFieldValue で表示した文字列を parseFieldInput で読むと、元の値に戻る。

import { isExpression, type Json } from "./json.ts";

export function parseFieldInput(text: string): Json | undefined {
  if (text === "") return undefined;
  let value: Json;
  try {
    value = JSON.parse(text) as Json;
  } catch {
    return text;
  }
  // JSON.parse("1e400") は Infinity になり、書き出すと null に変わってしまう。
  return typeof value === "number" && !Number.isFinite(value) ? text : value;
}

/**
 * 数の欄に打った文字を数にする。全角の数字・桁区切りの「,」・「16px」「3秒」「3点」の単位・「.5」・日本語の入力で「-」の代わりに打った「ー」も読む。
 * 数でなければ null（「50%」は割合なので、長さの 50 とは読まない）。
 */
export function typedNumber(text: string): number | null {
  const plain = text.normalize("NFKC").trim().replace(/\s*(?:px|pt|dp|秒|倍|度|行|列|枚|件|個|点|品|つ)$/i, "").replace(/^[−‐–ー]/, "-").replace(/^(-?\d{1,3})((?:,\d{3})+)(?!\d)/, (_, head: string, rest: string) => head + rest.replaceAll(",", ""));
  return /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(plain) ? Number(plain) : null;
}

/** 値段などの数の欄に打った・貼った文字を数にする（「¥1,200」「1200円」「$29.50」も読む）。数でなければ null。 */
export function typedAmount(text: string): number | null {
  return typedNumber(text.normalize("NFKC").trim().replace(/^[¥\\$€£₩]\s*/, "").replace(/\s*円$/, ""));
}

/** 数の欄で ↑・↓ を押したときの数。[text] が空なら [placeholder] の数から動かす。1 ずつ（[big] なら 10 ずつ）、小数や、1 動かすと書けない数（[accepts]）は 0.1 ずつ。動かせなければ null。 */
export function steppedNumber(text: string, placeholder: string, up: boolean, big: boolean, accepts: (value: number) => boolean): number | null {
  const from = typedNumber((text === "" ? placeholder : text).replace(/\s*[%％]\s*$/, ""));
  if (from === null) return null;
  const steps = Number.isInteger(from) ? [1, 0.1] : [0.1];
  const values = steps.map((step) => Number((from + step * (big ? 10 : 1) * (up ? 1 : -1)).toFixed(6)));
  return values.find(accepts) ?? null;
}

/** 横 ÷ 縦の比を読む（「1.5」のほか「16:9」「16/9」「16÷9」も）。0 より大きい数にならなければ null。 */
export function typedRatio(text: string): number | null {
  const sides = text.normalize("NFKC").split(/[:/÷×x]/);
  const [width, height] = sides.map(typedNumber);
  const ratio = sides.length === 1 ? width : sides.length === 2 && width != null && height != null ? Number((width / height).toPrecision(4)) : null;
  return ratio != null && Number.isFinite(ratio) && ratio > 0 ? ratio : null;
}

export function formatFieldValue(value: Json | undefined): string {
  if (value === undefined) return "";
  if (typeof value === "string") {
    // そのまま見せると別の値に読めてしまう文字列（"8"・"true"・"" など）だけ、引用符を付ける。
    return value === "" || parseFieldInput(value) !== value ? JSON.stringify(value) : value;
  }
  return JSON.stringify(value);
}

/** 欄の文字が値 value を表しているか（読み直すと同じ値になるか。"8" と 8 のような書き方の違いでは合わせない）。 */
export function sameField(text: string, value: Json | undefined): boolean {
  return JSON.stringify(parseFieldInput(text)) === JSON.stringify(value);
}

/** 書けない値を打っている間に出す、理由と今の値。[typed] は打った文字を読んだ値（空なら undefined）、[numeric] は数の欄か、[current] は欄に出す形の今の値（書いていなければ空）。 */
export function refusedText(label: string, typed: Json | undefined, numeric: boolean, current: string): string {
  const reason = typed === undefined ? `${label}は空にできません` : typeof typed === "number" ? `この数は使えません（${Number.isInteger(typed) ? "" : "小数が使えないか、"}小さすぎるか、大きすぎます）` : numeric ? "数字で入れてください" : "この値は使えません";
  return `${reason}。${current === "" ? "まだ何も変わっていません" : `今も「${current}」のままです`}`;
}

/** 選ぶ欄の選択肢に無い値 [value] の見せ方。場合によって変わる値（`${式}`）は、式でなく、中に書いた選択肢の呼び名で言う。 */
export function otherChoice(value: Json, options: ReadonlyArray<readonly [string, string]>): string {
  if (!isExpression(value)) return formatFieldValue(value);
  const names = new Set([...String(value).matchAll(/'([^']*)'/g)].flatMap(([, written]) => options.find(([name]) => name === written)?.[1] ?? []));
  return names.size === 0 ? "場合によって変わる" : `場合によって変わる（${[...names].join("・")}）`;
}
