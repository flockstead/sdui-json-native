// 1 行で描いた文字を、端末・プレビューの書体の字の幅で折らずに 1 行に収める（#873 の minimumScaleFactor を付ける）。
// ブラウザの Web の書体より端末の書体の字が 1〜2 割広いと、大見出し・値引きの数字（「50%OFF」）が「5 / 0」と折れる。
import type { JsonObject } from "./json.ts";
import { charEms } from "./html-text-fit.ts";
import { innerHeight, innerWidth, px } from "./html-style.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 縮めてよい下限（字の幅の違いは 1〜2 割なので、それより少し広く取る）。 */
export const FIT_SCALE = 0.7;
/** 折り返してよい文字のうち、縮めて 1 行に収める大きさの下限（px）。本文は端末の文字の設定で折り返すほうがよいので縮めない。 */
export const FIT_MIN_FONT_SIZE = 20;

/**
 * 文字に足す props（maxLines・minimumScaleFactor）。足さなければ `null`。
 * - 折り返さない文字（`maxLines` が 1。white-space: nowrap など）は、縮めてから「…」で切る（ブラウザははみ出して全部描く）。
 * - 折り返してよい文字は、1 行で描いた大きな文字（`FIT_MIN_FONT_SIZE` 以上）だけを 1 行に限って縮める。
 * - 何行かに折れた大きな見出しは、端末の字では行が増える見込みのときだけ、描いた行の数に縮めて収める（`headingFit`）。
 * - 高さを決めて途中で切った文（overflow: hidden）は、見えていた行の数に限る（`cutLines`）。
 * - 「…」で切る文字（text-overflow: ellipsis・line-clamp）は、ブラウザも切っているのでそのまま。
 */
export function fitProps(style: Readonly<Record<string, string>>, box: SnapshotBox, characters: string, maxLines: number | null | undefined, truncates: boolean): JsonObject | null {
  if (!truncates && maxLines === undefined) {
    const cut = cutLines(box, characters);
    if (cut !== undefined) return { maxLines: cut };
    const heading = headingFit(box, characters);
    if (heading !== null) return heading;
  }
  if (characters.includes("\n")) return null;
  // 「…」で切る 1 行の文字でも、ブラウザでは切らずに全部描いていた（文字を描いた幅が中身の幅に収まる）なら、
  // 端末・プレビューの少し広い字で「Shop N…」と切れないよう、先に縮める。
  if (truncates) return maxLines === 1 && drawnWhole(box) ? { minimumScaleFactor: FIT_SCALE } : null;
  if (maxLines === 1) return { minimumScaleFactor: lineScale(box, characters) };
  if ((maxLines ?? undefined) !== undefined || !(bigLine(box) || tightLabel(box, characters))) return null;
  return { maxLines: 1, minimumScaleFactor: lineScale(box, characters) };
}

/** 1 行の文字を縮める下限。大きな見出しが `FIT_SCALE` まで縮めても入らない見込み（細い書体で組んだ見出し）なら、見出しの下限まで下げる。 */
function lineScale(box: SnapshotBox, characters: string): number {
  const size = px(box.style["font-size"]) ?? 16;
  if (size < FIT_MIN_FONT_SIZE) return FIT_SCALE;
  const width = [...characters].reduce((sum, ch) => sum + charEms(ch) * size * FIT_SCALE * WIDER, 0);
  return width > innerWidth(box) ? HEADING_SCALE : FIT_SCALE;
}

/**
 * 1 行で描いた大きな文字（`FIT_MIN_FONT_SIZE` 以上。「…」で切る文字・改行を含む文字は除く）か。縮めて 1 行に収める文字で、
 * 空きの無い横並びの中では残りを取る幅にする（html-shrink.ts。縮める余地を持たせる）。
 */
export function bigLine(box: SnapshotBox): boolean {
  const style = box.style;
  if (box.kind !== "text" || style["text-overflow"] === "ellipsis" || (box.text ?? "").includes("\n")) return false;
  const size = px(style["font-size"]) ?? 16;
  // 字の箱は行の高さより高いことがある（大きな数字を行の高さを詰めて描く）ので、字の大きさの 1.2 倍までの高さは 1 行とみなす。
  // ただし行の高さを詰めた何行もの見出し（32px の字・行の高さ 28.8px の 2 行＝57.6px）を 1 行とみなさないよう、
  // 行の高さが分かるときは、その 1.5 倍と字の大きさの 1.2 倍の大きい方で見る（前は両方の大きい方の 1.5 倍で、2 行が収まっていた）。
  const lineHeight = px(style["line-height"]);
  const limit = lineHeight !== undefined ? Math.max(lineHeight * 1.5, size * 1.2) : size * 1.2 * 1.5;
  return size >= FIT_MIN_FONT_SIZE && innerHeight(box) < limit;
}

/** 縮めて収める見出しの行の数の上限（それより長いものは文とみなして、折り返しに任せる）。 */
const HEADING_MAX_LINES = 4;
/** 端末の字の幅が、見積もり（`charEms`）より広いことの見込み。 */
const WIDER = 1.1;
/** 見出しを縮める下限（細い書体で組んだ見出しは、端末の字だと 1.5 倍を超える幅になる）。要る分しか縮めない。 */
const HEADING_SCALE = 0.5;

/**
 * 何行かに折れて描いた大きな見出し（`FIT_MIN_FONT_SIZE` 以上・`HEADING_MAX_LINES` 行まで）に足す props。端末の字では行が増える見込みで、
 * 縮めれば描いた行の数に収まる見込みのときだけ、行の数と縮める下限を返す。増えたままだと、写真に重ねた見出しがボタンや次の区切りを押し下げる。
 * 縮めても収まらない見込みなら、「…」で切れて読めなくならないよう何もしない。
 */
function headingFit(box: SnapshotBox, characters: string): JsonObject | null {
  const size = px(box.style["font-size"]) ?? 16;
  const lineHeight = px(box.style["line-height"]);
  const width = innerWidth(box);
  if (box.kind !== "text" || box.runs !== undefined || size < FIT_MIN_FONT_SIZE || lineHeight === undefined || lineHeight <= 0 || width <= 0) return null;
  const rows = box.textLines ?? wholeRows(innerHeight(box) / lineHeight);
  if (rows === undefined || rows < 2 || rows > HEADING_MAX_LINES) return null;
  const spacing = px(box.style["letter-spacing"]) ?? 0;
  const at = (scale: number) => wrappedLines(characters, width, size * scale * WIDER, spacing);
  return at(1) > rows && at(HEADING_SCALE) <= rows ? { maxLines: rows, minimumScaleFactor: HEADING_SCALE } : null;
}

/**
 * 書いた改行（br）でだけ何行かになった文字か（折り返した行が無い）。中身なりの幅にしても行の形が変わらず、端末の少し広い字でも途中で折れない
 * （「ショップ・／ブランド」のような、アイコンの下の 2 行の名前）。
 */
export function brokenByHand(box: SnapshotBox): boolean {
  const parts = (box.text ?? "").trim().split("\n");
  // 読み取った行の数は、空の行（続けた br）を数えない。
  const written = box.textLines === undefined ? parts.length : parts.filter((part) => part.trim() !== "").length;
  const lineHeight = px(box.style["line-height"]);
  const rows = box.textLines ?? (lineHeight === undefined || lineHeight <= 0 ? undefined : wholeRows(innerHeight(box) / lineHeight));
  return parts.length > 1 && rows === written;
}

/** 行の数の無い前の読み取りで、箱の高さから見た行の数。行の高さのちょうど何倍かでなければ undefined。 */
function wholeRows(rows: number): number | undefined {
  return Math.abs(rows - Math.round(rows)) <= 0.05 ? Math.round(rows) : undefined;
}

/** 幅 `width` に、字の大きさ `size` の文字を折り返して並べたおおよその行の数。日本語などは字ごと、ほかは語ごとに折り返す。 */
export function wrappedLines(characters: string, width: number, size: number, spacing = 0): number {
  let lines = 0;
  for (const paragraph of characters.split("\n")) {
    lines += 1;
    let x = 0;
    for (const word of paragraph.match(/[\u2e80-\u{10ffff}]|[^\s\u2e80-\u{10ffff}]+|\s+/gu) ?? []) {
      const w = [...word].reduce((sum, ch) => sum + charEms(ch) * size + spacing, 0);
      if (/^\s/.test(word)) {
        if (x > 0) x += w;
        continue;
      }
      if (x > 0 && x + w > width) {
        lines += 1;
        x = 0;
      }
      // 1 語が幅を超えれば、語の途中で折れる。
      lines += Math.max(0, Math.ceil(w / width) - 1);
      x += w > width ? w % width : w;
    }
  }
  return lines;
}

/** 仕様 12 節の maxLines の上限。 */
const MAX_LINES = 1000;

/**
 * 高さを決めて途中で切った文（overflow: hidden・clip。投稿の本文・商品の説明の頭だけを見せる）の、見えていた行の数。切っていなければ undefined。
 * 高さは写さない（端末の文字の設定で切れる）ので、行の数に限らないと全文が出て、何倍もの高さになる。
 */
function cutLines(box: SnapshotBox, characters: string): number | undefined {
  const overflow = box.style["overflow-y"];
  const lineHeight = px(box.style["line-height"]);
  if (box.kind !== "text" || (overflow !== "hidden" && overflow !== "clip") || lineHeight === undefined || lineHeight <= 0) return undefined;
  const shown = innerHeight(box) / lineHeight;
  // 1 行も見えない箱（閉じた開閉・読み上げだけの文字）は、ここでは決めない。
  if (shown < 0.9) return undefined;
  // 行の数の無い前の読み取りでは、見積もりが見えている行の 1.5 倍を超えるときだけ切ったとみなす。
  const size = px(box.style["font-size"]) ?? 16;
  const all = box.textLines !== undefined ? box.textLines : wrappedLines(characters, innerWidth(box), size) / 1.5;
  const lines = Math.max(1, Math.round(shown));
  return all > shown + 0.6 && lines <= MAX_LINES ? lines : undefined;
}

/** ブラウザで文字を切らずに全部描いたか（読み取りの文字を描いた幅が中身の幅に収まる）。描いた幅が無ければ false。 */
function drawnWhole(box: SnapshotBox): boolean {
  return box.textWidth !== undefined && box.textWidth > 0 && box.textWidth <= innerWidth(box) + 0.5;
}

/** 縮めて収める短いラベルの字数の上限（ボタンの「Shop Now」など。文は折り返すほうがよい）。 */
const LABEL_MAX_CHARS = 24;

/**
 * 幅いっぱいまで字が詰まった 1 行の短いラベル（ボタンの文字。左右の余白で幅を決めた箱の中身の幅を、描いた字がほぼ埋める）か。
 * 字の幅が少し広い端末・プレビューの書体で「Shop / Now」と 2 行に折れるので、大きな見出しと同じく 1 行に限って縮める。
 */
function tightLabel(box: SnapshotBox, characters: string): boolean {
  if (box.kind !== "text" || box.textWidth === undefined || box.textWidth <= 0 || [...characters.trim()].length > LABEL_MAX_CHARS) return false;
  const size = px(box.style["font-size"]) ?? 16;
  const lineHeight = px(box.style["line-height"]) ?? size * 1.2;
  return innerHeight(box) < Math.max(lineHeight * 1.5, size * 1.2) && innerWidth(box) - box.textWidth <= TIGHT_SLACK;
}

/** 字が中身の幅を埋めているとみなす空き（px）。 */
const TIGHT_SLACK = 2;
