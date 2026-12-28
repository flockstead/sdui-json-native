// iOS の見本で、日本語を本物の iPhone と同じ幅で描く書体。
// iOS は日本語をヒラギノで描くとき、字の大きさの 0.936 倍に縮めて並べる（iPhone 17・iOS 27 のシミュレータで、11〜34pt・細い字から
// 太い字まで同じ）。ブラウザは縮めないので、そのままだと行の折り返しが端末より早くなる。
// fontFamily を書いた文字と、「※」「→」「①」などの記号は測っていないので縮めない。

export const IOS_JAPANESE_FAMILY = "sdui-ios-japanese";

const SCALE = "93.6%";
/** 日本語の文字（かな・漢字・全角の記号）。英数字は SF のまま描く。 */
const RANGE = "U+3000-30FF, U+3400-9FFF, U+F900-FAFF, U+FF00-FFEF";
/** 字の太さごとの、手元の書体の名前（local() は 1 つずつの書体の名前で探すので、PostScript の名前も並べる。Mac のヒラギノ、無ければ Noto・Windows の書体）。どれも無ければ、この書体は使われない。
 * Windows の Yu Gothic UI は、かなの幅が狭く、折り返しが端末より遅くなるので使わない。 */
const FACES: ReadonlyArray<readonly [weight: string, names: readonly string[]]> = [
  ["100 400", ["HiraginoSans-W4", "NotoSansJP-Regular", "Noto Sans JP", "NotoSansCJKjp-Regular", "Noto Sans CJK JP", "YuGothic-Medium", "Yu Gothic Medium", "Meiryo"]],
  ["500", ["HiraginoSans-W5", "NotoSansJP-Medium", "Noto Sans JP Medium", "NotoSansCJKjp-Medium", "Noto Sans CJK JP Medium", "YuGothic-Medium", "Yu Gothic Medium", "Meiryo"]],
  ["600", ["HiraginoSans-W6", "NotoSansJP-SemiBold", "Noto Sans JP SemiBold", "NotoSansCJKjp-Bold", "Noto Sans CJK JP Bold", "YuGothic-Bold", "Yu Gothic Bold", "Meiryo Bold"]],
  ["700", ["HiraginoSans-W7", "NotoSansJP-Bold", "Noto Sans JP Bold", "NotoSansCJKjp-Bold", "Noto Sans CJK JP Bold", "YuGothic-Bold", "Yu Gothic Bold", "Meiryo Bold"]],
  ["800 900", ["HiraginoSans-W8", "NotoSansJP-Black", "Noto Sans JP Black", "NotoSansCJKjp-Black", "Noto Sans CJK JP Black", "YuGothic-Bold", "Yu Gothic Bold", "Meiryo Bold"]],
];

export const IOS_JAPANESE_CSS = FACES.map(
  ([weight, names]) =>
    `@font-face { font-family: "${IOS_JAPANESE_FAMILY}"; font-weight: ${weight}; src: ${names.map((name) => `local("${name}")`).join(", ")}; size-adjust: ${SCALE}; unicode-range: ${RANGE}; }`,
).join("\n");
