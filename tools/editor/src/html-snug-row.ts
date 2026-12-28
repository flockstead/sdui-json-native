// 中身なりに縮んだ横並び（「カートに入れる ¥2,600」のボタン・元の値段と割引の値段の組）を、中身なりのまま書く判定と、
// 入力欄とボタンを横に並べた行で、残りの幅を取る側を決める判定（純粋な関数）。
import type { FigmaNode } from "./layout-tree.ts";
import { settleFills } from "./html-fills.ts";
import type { RowLayout } from "./html-geometry.ts";
import { drawnInOneLine, emsOf, naturalWidths, pill, singleLine } from "./html-text-fit.ts";

const SLACK = 2;
const MAX_DEPTH = 32;

type Widths = { drawn: number; guess: number; texts: number };

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const pads = (node: FigmaNode): number => (node.paddingLeft ?? 0) + (node.paddingRight ?? 0);

/**
 * 中身を積み上げた幅。`drawn` は読み取りが描いた字の幅で、`guess` は Web の書体が無い端末での見積もり。
 * 何行もの文字・縦に積んだもの・横に送る枠・両端に配る並び・文字の幅が分からないものを含めば null。
 */
function widthsOf(node: FigmaNode, depth: number, frames: FigmaNode[]): Widths | null {
  if (depth > MAX_DEPTH) return null;
  if (node.type === "TEXT") {
    const natural = naturalWidths.get(node);
    if (natural === undefined || !(singleLine(node, true) || drawnInOneLine(node, natural))) return null;
    frames.push(node);
    return { drawn: natural, guess: Math.max(natural, emsOf(node.characters ?? "") * (typeof node.fontSize === "number" ? node.fontSize : 16)), texts: 1 };
  }
  const children = node.children ?? [];
  if (node.type !== "FRAME" || children.length === 0) return node.layoutSizingHorizontal === "FILL" ? null : { drawn: node.width, guess: node.width, texts: 0 };
  if (node.overflowDirection !== undefined || (node.primaryAxisAlignItems ?? "MIN").startsWith("SPACE_")) return null;
  if (node.layoutMode === "HORIZONTAL" && node.layoutWrap === "WRAP") return null;
  const parts = children.map((k) => widthsOf(k, depth + 1, frames));
  if (parts.some((p) => p === null)) return null;
  const known = parts as Widths[];
  const across = node.layoutMode === "HORIZONTAL";
  if (!across && children.length > 1) return null; // 縦に積んだもの（カード）は、いちばん長い文字の幅に縮んだとは限らない
  const gaps = across ? Math.max(0, node.itemSpacing ?? 0) * (children.length - 1) : 0;
  const total = (values: number[]): number => sum(values) + gaps + pads(node);
  const out = { drawn: total(known.map((p) => p.drawn)), guess: total(known.map((p) => p.guess)), texts: sum(known.map((p) => p.texts)) };
  // 地や枠線のある箱が中身より広ければ、幅を決めた札。中身なりにすると縮む。
  if (pill(node) && node.width - out.drawn > SLACK) return null;
  frames.push(node);
  return out;
}

/**
 * 文字を 2 つ以上並べた、中身の幅ちょうどに縮んだ枠なら、中の枠と文字をみな中身なりにする（変えたら true）。
 * 描いた幅に決めると、端末の字が Web の書体（細い見出しの書体）より広いだけで、どの文字も「…」になる。
 * 見積もった幅が `room`（親の中で使える幅）に入らないときは、並びからはみ出すので今までどおり。
 */
export function snugRow(node: FigmaNode, room: number): boolean {
  if (node.type !== "FRAME") return false;
  const frames: FigmaNode[] = [];
  const widths = widthsOf(node, 0, frames);
  if (widths === null || widths.texts < 2 || Math.abs(node.width - widths.drawn) > SLACK || widths.guess > room) return false;
  for (const f of frames) f.layoutSizingHorizontal = "HUG";
  return true;
}

/** 横並びの中で `child` が使える幅（枠の中身の幅から、ほかの子の描いた幅と子の間を引く）。縦に積む枠では枠の中身の幅。 */
export function roomFor(frame: FigmaNode, child: FigmaNode, layout: RowLayout): number {
  if (frame.layoutMode !== "HORIZONTAL") return layout.inner;
  const others = (frame.children ?? []).filter((k) => k !== child);
  return layout.inner - sum(others.map((k) => (layout.boxOf(k)?.width ?? k.width) + Math.max(0, frame.itemSpacing ?? 0)));
}

/**
 * 入力欄とボタンを幅いっぱいに並べた行（メールアドレスの欄と「登録」）で、残りの幅を取る子が無ければ、行の半分より広い入力欄が取る。
 * 欄を中身なりのままにすると、代わりにボタンが残りを取り、欄が縮んでボタンが広がる。
 */
export function fieldTakesRest(frame: FigmaNode, layout: RowLayout | undefined): void {
  const children = frame.children ?? [];
  if (layout === undefined || frame.layoutMode !== "HORIZONTAL" || children.length < 2 || children.some((k) => k.layoutSizingHorizontal === "FILL")) return;
  const boxes = children.map((k) => layout.boxOf(k));
  if (boxes.some((b) => b === undefined)) return;
  const drawn = boxes as Array<{ x: number; width: number; field?: unknown }>;
  const span = Math.max(...drawn.map((b) => b.x + b.width)) - Math.min(...drawn.map((b) => b.x));
  const fields = children.filter((_, i) => drawn[i]!.field !== undefined && drawn[i]!.width >= layout.inner / 2);
  if (fields.length === 1 && layout.inner - span <= 4) fields[0]!.layoutSizingHorizontal = "FILL";
}

/** 子の大きさが決まった枠の、中身に合わせる子の中の「幅いっぱい」を直す（`settleFills`）。先に、上の 2 つの形を決める。 */
export function settleRow(frame: FigmaNode, layout: RowLayout): void {
  fieldTakesRest(frame, layout);
  for (const child of frame.children ?? []) if (child.layoutSizingHorizontal === "HUG" && layout.grows?.(child) !== true) snugRow(child, roomFor(frame, child, layout));
  settleFills(frame, layout);
  growAlone(frame, layout);
}

/**
 * flex の横並びでただ 1 つ残りに伸びる子（flex: 1 の見出しと、幅を決めた札の組）を、残りを取る幅にする。中身なり・描いた幅のままだと、描いた幅では
 * 右の札が端に付いて見えても、広い画面では札が文字のすぐ右に寄る。2 つ以上でも、同じ幅に描いた子（見出しの左右の線の flex: 1）は
 * 等分に残りを取らせる。ほかに残りを取る子があるか、幅が違うなら触らない（中身の幅も足して分けるので、等分とは限らない）。
 */
function growAlone(frame: FigmaNode, layout: RowLayout): void {
  const kids = frame.children ?? [];
  if (layout.row !== true || frame.layoutMode !== "HORIZONTAL" || kids.length < 2 || kids.some((k) => k.layoutSizingHorizontal === "FILL")) return;
  const growing = kids.filter((k) => layout.grows?.(k) === true);
  if (growing.length === 0) return;
  const widths = growing.map((k) => layout.boxOf(k)?.width ?? 0);
  if (Math.max(...widths) - Math.min(...widths) > 1.5) return;
  // 描いた並びが枠の端まで届いていること（max-width などで伸び切らなかった子は中身なりのまま）。
  const drawn = kids.map((k) => layout.boxOf(k));
  if (drawn.some((b) => b === undefined)) return;
  const span = Math.max(...drawn.map((b) => b!.x + b!.width)) - Math.min(...drawn.map((b) => b!.x));
  if (Math.abs(layout.inner - span) <= 1.5) for (const child of growing) child.layoutSizingHorizontal = "FILL";
}
