// HTML の取り込みの、文字がその幅に収まるか・中身の幅で描くか（1 行の文字・丸いボタン）の判定（純粋な関数）。

import type { FigmaNode } from "./layout-tree.ts";
import { fillsInside, type RowLayout } from "./html-geometry.ts";
import type { SnapshotBox } from "./html-import.ts";
import { innerHeight, px } from "./html-style.ts";

/** 地の色・枠線のある枠か（タグ・札の形）。 */
export function pill(node: FigmaNode): boolean {
  return (node.fills ?? []).some((f) => f.visible !== false) || ((node.strokes ?? []).length > 0 && (node.strokeWeight ?? 0) > 0);
}

/** `node` か子孫の枠に、CSS で中身なりの幅になる inline の箱があるか。 */
function hasInline(node: FigmaNode, inline: (node: FigmaNode) => boolean): boolean {
  return node.type === "FRAME" && (inline(node) || (node.children ?? []).some((k) => hasInline(k, inline)));
}

/** 子孫の文字がみな左揃え（真ん中・右揃えでない）か。 */
export function leftAligned(node: FigmaNode): boolean {
  return node.type === "TEXT" ? node.textAlignHorizontal !== "CENTER" && node.textAlignHorizontal !== "RIGHT" : (node.children ?? []).every(leftAligned);
}

/** 子孫の文字の数。 */
function countTexts(node: FigmaNode): number {
  return node.type === "TEXT" ? 1 : (node.children ?? []).reduce((n, k) => n + countTexts(k), 0);
}

/** 1 行の文字か（描いた高さが字の大きさの 2 倍に届かない。行の高さはふつう字の大きさの 1〜1.8 倍）。 */
export function singleLine(node: FigmaNode, anyAlign = false): boolean {
  if (node.type !== "TEXT" || typeof node.fontSize !== "number" || node.fontSize <= 0 || node.height >= node.fontSize * 2) return false;
  // 中央・右に揃えた文字は、枠が文字より広い（幅をそろえたボタンの列）ことがあるので外す（読み取りの文字の箱は要素の幅で、字の幅ではない）。
  return anyAlign || node.textAlignHorizontal === undefined || node.textAlignHorizontal === "LEFT";
}

/**
 * 縦に積む枠の中で、`child` と同じ幅に描いた札（地の色・枠線のある子）がほかにもあるか（幅をそろえたボタンを縦に並べた組）。
 * そろえた組を中身なりにすると、ボタンごとに幅が変わるので変えない。
 */
export function sameWidthPills(frame: FigmaNode, child: FigmaNode, layout?: RowLayout): boolean {
  const width = (n: FigmaNode): number => layout?.boxOf(n)?.width ?? n.width ?? 0;
  const shaped = (n: FigmaNode): boolean => pill(n) || fillsInside(n).some(pill);
  return (frame.children ?? []).some((k) => k !== child && shaped(k) && Math.abs(width(k) - width(child)) <= 1.5);
}

/**
 * タグ・札（地の色か枠線のある枠）の中の 1 行の文字だけが幅いっぱいなら、その鎖を中身なり（HUG）にする（変えたら true）。
 * CSS のタグはふつう中身なりの幅で、描いた幅に決めると、端末・プレビューの字がブラウザより少し広いだけで札の中で 1 字ずつ折れる
 * （「Pytho / n」）。地の色の無い枠（幅を決めた列の中の見出し）は、枠が文字より広いことがあるので変えない。
 * `centered` は、子を真ん中に置く縦の枠の中の子を見るとき。真ん中揃えの 1 行の文字なら、枠が文字より広くても中身なりにして
 * 見た目が変わらない（真ん中に置いた文字は真ん中のまま）ので、地の色の無い枠も変える。描いた幅に決めると、端末・プレビューの字
 * （Web フォントが無い）がブラウザより広いだけで、真ん中に置いた見出し・ボタンの文字が 2 行に折れる。
 */
export function hugSingleLineTexts(node: FigmaNode, centered = false, spaced = false, inline?: (node: FigmaNode) => boolean): boolean {
  const chain: FigmaNode[] = [];
  // 真ん中に置くとき、中の文字を inline の箱（inline-block のボタンなど）が包むなら、箱は文字の幅に縮むので、文字の揃えは見た目に効かない
  // （左揃えのままの「NEW ARRIVALS」のボタン）。真ん中揃えでなくても中身なりにしてよい。
  const wrapped = centered && inline !== undefined && hasInline(node, inline);
  // `spaced` は、両端・等間隔に配る横並び（justify-content: space-*、伸びる子なし）の子を見るとき。CSS では中身なりの幅で、位置は揃えが決めるので、
  // 地の色の無い枠でも中身なりにしてよい（「$28」の値段を描いた幅に決めると、端末の字が少し広いだけで「$2 / 8」と折れる）。
  let shaped = pill(node) || centered || spaced;
  // 真ん中に置くときは、真ん中揃えで「…」に省略しない文字だけ（省略する文字は描いた幅で切るので、中身なりにすると親の幅まで伸びる）。
  const line = (f: FigmaNode): boolean => (centered ? singleLine(f, true) && (wrapped || f.textAlignHorizontal === "CENTER") && f.maxLines === undefined : singleLine(f));
  const ok = (frame: FigmaNode): boolean =>
    fillsInside(frame).every((f) => {
      if (line(f)) return chain.push(f) > 0;
      if (f.type !== "FRAME") return false;
      shaped ||= pill(f);
      chain.push(f);
      // 幅いっぱいの札の中の文字が、もう中身なり（1 行）なら、札を中身なりにするだけでよい。
      // 文字の無い幅を決めた飾り（評価の星の列などの絵）だけを持つ幅いっぱいの枠は、中身なりにしても飾りの幅のまま（文字の幅を決めない）。
      if (fillsInside(f).length === 0) return (f.children ?? []).length > 0 && (f.children ?? []).every((k) => (line(k) && k.layoutSizingHorizontal !== "FILL") || (k.layoutSizingHorizontal === "FIXED" && !hasText(k)));
      return ok(f);
    });
  // タグは文字が 1 つ（リンクを縦に積んだ列などは、幅を決めた列なので変えない）。
  if (fillsInside(node).length === 0 || !ok(node) || !shaped || countTexts(node) !== 1) return false;
  // 真ん中に置く札（ボタン）は、中身が文字のおおよその幅に近いときだけ（中身なりに縮んだボタン）。CSS で幅を決めた広いボタン
  // （min-width の CTA）は、中身なりにすると文字の幅まで縮むので変えない。地の色の無い見出しは、縮んでも見た目が変わらない。
  if (centered && [node, ...chain].some((f) => f.type === "FRAME" && pill(f) && !hugsText(f))) return false;
  for (const f of chain) f.layoutSizingHorizontal = "HUG";
  return true;
}

/**
 * 文字（TEXT）を読み取りが描いた幅（`SnapshotBox.textWidth`）。取り込みが文字を作るときに入れる（前の読み取りには無いので入らない）。
 */
export const naturalWidths = new WeakMap<FigmaNode, number>();

/** 文字（TEXT）を描いた行の数（`SnapshotBox.textLines`）。 */
export const drawnLines = new WeakMap<FigmaNode, number>();

/** 大きさの違う部分（runs）を持つ文字。字の大きさ 1 つから幅を見積もれない。 */
export const mixedSizes = new WeakSet<FigmaNode>();

/**
 * 1 行の文字だけを包む枠の鎖で、どの枠の中身の幅も文字を描いた幅と同じ（中身なりに縮んだ札・ボタン・リンク）なら、鎖を中身なりにする（変えたら true）。
 * CSS で中身なりの幅（inline-block・flex の子・fit-content のボタン）なので、中身なりにしても見た目は変わらない。描いた幅に決めると、
 * 端末・プレビューの字（Web の書体が無い）がブラウザより少し広いだけで 2 行に折れる。文字を描いた幅が分からなければ false。
 */
export function snugText(node: FigmaNode): boolean {
  const chain = snugChain(node);
  if (chain === null) return false;
  for (const f of chain) f.layoutSizingHorizontal = "HUG";
  return true;
}

/** `snugText` に当たる鎖の中の文字（鎖の幅は変えない）。当たらなければ null。 */
export function snugTextNode(node: FigmaNode): FigmaNode | null {
  return snugChain(node)?.at(-1) ?? null;
}

/**
 * `snugText` の鎖（外の枠から文字まで）。当たらなければ null。
 * 文字の隣に、幅を決めた文字の無い絵（矢印・開閉の印のアイコン）だけが並ぶ横並びも、絵と間の分を足して見る（「READ MORE →」のリンク・「Shop now ▾」のボタン）。
 */
function snugChain(node: FigmaNode): FigmaNode[] | null {
  const frames: Array<{ frame: FigmaNode; beside: number }> = [];
  let text: FigmaNode | undefined;
  for (let n: FigmaNode | undefined = node; n !== undefined; ) {
    if (n.type === "TEXT") {
      text = n;
      break;
    }
    const children: FigmaNode[] = n.children ?? [];
    const beside = n.type === "FRAME" ? besideText(n) : null;
    if (beside === null) return null;
    frames.push({ frame: n, beside });
    n = children.find((k) => children.length === 1 || hasText(k));
  }
  const natural = text === undefined ? undefined : naturalWidths.get(text);
  // 枠が文字を描いた幅まで縮んでいるので、文字の揃え（真ん中・右）は見た目に効かない。
  // 1 行に限った文字（nowrap・縮めて収める文字）は、描いた幅のままなら字を縮めて収まるので変えない（中身なりにすると並びからはみ出す）。
  // 縦横のそろった札（丸い番号の札）は、中身なりにすると円がつぶれるので、高さを決めたボタンとはみなさない。
  const round = frames.some(({ frame }) => pill(frame) && Math.abs(frame.width - frame.height) <= SNUG_SLACK);
  if (text === undefined || natural === undefined || text.maxLines !== undefined || !(singleLine(text, true) || (!round && drawnInOneLine(text, natural)))) return null;
  // 枠の中身の幅から、さらに内側の枠の左右の余白も引く（余白を中の枠が持つボタン：外の枠は文字＋中の余白の幅に縮んでいる）。
  let inner = 0;
  const fits = [...frames].reverse().every(({ frame, beside }) => {
    inner += (frame.paddingLeft ?? 0) + (frame.paddingRight ?? 0) + beside;
    return frame.width - inner <= natural + SNUG_SLACK;
  });
  // 枠の無い文字は、文字の幅そのもので見る（字よりずっと広く決めたタブの文字は、中身なりにすると左へ寄る）。
  if (frames.length === 0 && text.width > natural + SNUG_SLACK) return null;
  return fits ? [...frames.map((f) => f.frame), text] : null;
}

/** 枠 `frame` の、文字を持つ 1 つの子の横に並ぶもの（文字の無い、残りを取らない絵と、子の間）の幅の合計。子が 1 つなら 0、そういう並びでなければ null。 */
function besideText(frame: FigmaNode): number | null {
  const children = frame.children ?? [];
  if (children.length <= 1) return children.length === 1 ? 0 : null;
  if (frame.layoutMode !== "HORIZONTAL" || frame.layoutWrap === "WRAP" || frame.overflowDirection === "HORIZONTAL") return null;
  if ((frame.primaryAxisAlignItems ?? "MIN").startsWith("SPACE_") || children.filter(hasText).length !== 1) return null;
  const rest = children.filter((k) => !hasText(k));
  if (rest.some((k) => k.layoutSizingHorizontal === "FILL" || (k.layoutSizingHorizontal !== "FIXED" && fillsInside(k).length > 0))) return null;
  return rest.reduce((n, k) => n + k.width, 0) + (frame.itemSpacing ?? 0) * (children.length - 1);
}

/**
 * 文字を 1 行で描いたか。読み取りが描いた行の数（`drawnLines`）を持てばそれで決める。無い前の読み取りでは、1 行に並べたときの見積もりの幅が、
 * 描いた幅 `natural`（いちばん長い行）よりずっと広ければ何行かに折れている。幅の狭い書体では 1 行でも false になる（今までどおり描いた幅に決めるだけ）。描いた幅が分からなければ false。
 */
export function drawnInOneLine(text: FigmaNode, natural = naturalWidths.get(text)): boolean {
  const lines = drawnLines.get(text);
  if (lines !== undefined) return lines === 1;
  const characters = (text.characters ?? "").trim();
  if (natural === undefined || typeof text.fontSize !== "number" || characters.includes("\n") || mixedSizes.has(text)) return false;
  return emLine(characters, text.fontSize) <= natural * 1.25;
}

/** 1 字のおおよその幅（em。全角 1 字、大文字 0.68 字、ほかは 0.52 字、空白 0.27 字）。 */
export function charEms(ch: string): number {
  // 前の字に重ねる字（濁点の結合文字・絵文字のつなぎと異体字セレクタ）は幅を取らない。
  if (/[\p{M}\u200d]/u.test(ch)) return 0;
  return /\s/.test(ch) ? 0.27 : (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : /[A-Z]/.test(ch) ? 0.68 : 0.52;
}

/** 1 行に並べたときのおおよその幅（`charEms`）。 */
function emLine(characters: string, fontSize: number): number {
  let width = 0;
  for (const ch of characters) width += charEms(ch) * fontSize;
  return width;
}

/**
 * 文字の箱を描いた行の数。行の数の無い前の読み取りでは、箱の高さが行の高さのちょうど 2 倍・3 倍… で、見積もりの幅が描いた幅（いちばん長い行）を
 * 超えるなら、短い 2 行目のある何行かとみなす（2 を返す）。分からなければ undefined。
 */
export function rowsOf(box: SnapshotBox): number | undefined {
  if (box.textLines !== undefined) return box.textLines;
  const line = px(box.style["line-height"]) ?? 0;
  if (box.textWidth === undefined || line <= 0) return undefined;
  const rows = innerHeight(box) / line;
  const several = rows >= 1.9 && Math.abs(rows - Math.round(rows)) <= 0.05 && emLine((box.text ?? "").trim(), px(box.style["font-size"]) ?? 16) > box.textWidth;
  return several ? 2 : undefined;
}

/** 文字のおおよその幅（em。全角 1 字、ほかは 0.6 字、空白は 0.3 字）。 */
export function emsOf(characters: string): number {
  let ems = 0;
  for (const ch of characters) ems += /\s/.test(ch) ? 0.3 : (ch.codePointAt(0) ?? 0) >= 0x2e80 ? 1 : 0.6;
  return ems;
}

/** `snugText` の許し（px。文字の行の箱と要素の中身の幅の丸めの違い）。 */
const SNUG_SLACK = 2;

/**
 * 札 `frame` の中身の幅が、中の 1 行の文字のおおよその幅（全角 1 字、ほかは 0.6 字、空白は 0.3 字。字間は数えない）の 1.5 倍＋8 までか。
 * 読み取りは文字の箱を要素の幅で持ち字の幅を持たないので、字数から見積もる（中身なりに縮んだボタンか、幅を決めたボタンかの見分け）。
 */
export function hugsText(frame: FigmaNode): boolean {
  const text = (function find(n: FigmaNode): FigmaNode | undefined {
    return n.type === "TEXT" ? n : (n.children ?? []).map(find).find((k) => k !== undefined);
  })(frame);
  if (text === undefined || typeof text.fontSize !== "number") return false;
  // 読み取りが文字を描いた幅を持つなら、それで見る（見積もりより確か）。
  const natural = naturalWidths.get(text);
  if (natural !== undefined) return frame.width - (frame.paddingLeft ?? 0) - (frame.paddingRight ?? 0) <= natural * 1.1 + 4;
  const inner = frame.width - (frame.paddingLeft ?? 0) - (frame.paddingRight ?? 0);
  return inner <= emsOf(text.characters ?? "") * text.fontSize * 1.5 + 8;
}

/** 子の無い枠を、すき間とみなす高さ（px）。 */
const MAX_GAP = 60;

/**
 * 伸ばしても見た目の変わらない、真ん中揃えの列か（文字を 1 つ以上含む）。地の色・枠線の無い枠と、次のものだけでできている。
 * - 中央揃えの 1 行の文字（何行もの文字は、伸ばすと折り返す所が変わる。「…」に省略する文字は、省略する所が変わるので外す）
 * - 真ん中に寄せた縦の枠の中の、幅いっぱいに伸びない部品（中身なりのボタン・幅を決めた絵）
 * 横に送る列は、伸ばすと列の始まりが動くので外す。重ねた枠（写真の上に文字を置いた層）も、伸ばすと写真の大きさが変わるので外す。
 */
export function centeredText(node: FigmaNode): boolean {
  const plain = (n: FigmaNode, placed: boolean): boolean => {
    if (n.type === "TEXT") return n.textAlignHorizontal === "CENTER" && n.maxLines === undefined && (singleLine(n, true) || drawnInOneLine(n));
    if (n.overflowDirection === "HORIZONTAL") return false;
    if (placed && (n.layoutSizingHorizontal === "FIXED" || (n.layoutSizingHorizontal === "HUG" && fillsInside(n).length === 0))) return true;
    // 重ねた層（写真）は後から別に足すので、ここでは子の無い高い枠に見える。低い空の枠は、すき間。
    const flows = (n.children ?? []).length > 0 || n.height <= MAX_GAP;
    return n.type === "FRAME" && !pill(n) && flows && (n.children ?? []).every((k) => plain(k, n.layoutMode === "VERTICAL" && n.counterAxisAlignItems === "CENTER"));
  };
  return plain(node, false) && hasText(node);
}

/** 文字を含むか（自分か子孫が TEXT）。 */
export function hasText(node: FigmaNode): boolean {
  return node.type === "TEXT" || (node.children ?? []).some(hasText);
}
