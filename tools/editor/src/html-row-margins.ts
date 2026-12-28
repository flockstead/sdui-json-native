// HTML の取り込みの、横並びの子の margin が作るすき間（純粋な関数）。
// 横並びの間隔はいちばん多いすき間 1 つ（gapOf）なので、1 つの子にだけ付いた大きな margin（`margin-right: 182px` で検索ボタンを左に、
// 残りのボタンを右に置くヘッダー）が消え、子がくっついて並んでいた。

import type { FigmaNode } from "./layout-tree.ts";
import type { JsonObject } from "./json.ts";
import { GAP_TOLERANCE, gapFrame, verticalGaps } from "./html-geometry.ts";
import type { Rect } from "./html-mapper-base.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, px } from "./html-style.ts";

/** 丸めの許し（px）。 */
const EPSILON = 1.5;

/**
 * 横に並ぶ子（左から順）の、間隔 `spacing` を超える分のすき間のうち、前の子の margin-right と次の子の margin-left（正のものだけ）で
 * 説明できるもの。i 番目は子 i と子 i+1 の間に足す幅（無ければ 0）。子が SnapshotBox でない（まとめた列）所は 0。
 * `gap` は CSS の間隔。間隔 `spacing` もほかの子の margin から取った並び（6px と 24px）は、CSS の間隔と margin の和ですき間の全部を説明できればよい。
 */
export function marginGaps(cells: ReadonlyArray<{ box: { x: number; width: number } | SnapshotBox }>, spacing: number, gap = spacing): number[] {
  const out: number[] = [];
  for (let i = 1; i < cells.length; i++) {
    const prev = cells[i - 1]!.box;
    const next = cells[i]!.box;
    const extra = Math.round(next.x - (prev.x + prev.width)) - spacing;
    const margin = ("style" in prev ? Math.max(0, px(prev.style["margin-right"]) ?? 0) : 0) + ("style" in next ? Math.max(0, px(next.style["margin-left"]) ?? 0) : 0);
    out.push(extra > 2 && margin > 2 && (Math.abs(extra - margin) <= EPSILON || Math.abs(extra + spacing - gap - margin) <= EPSILON) ? extra : 0);
  }
  return out;
}

/** インラインの箱の間の、文字の空白 1 つの幅の上限（px）。 */
const SPACE_MAX = 8;

/** 余った幅（margin: auto）で離したとみなす、間の空きの下限（px）。これより狭いのは、書いた余白。 */
const APART = 40;

/**
 * 子が 2 つの flex の行で、後ろの子を margin-left: auto（前の子の margin-right: auto）で終わりへ離しているか。子が 2 つだと、すき間は 1 つしか無く、
 * それを間隔として書くと、幅の違う画面で後ろの子が端に付かない。
 */
export function pushedApart(kids: readonly SnapshotBox[], parent: SnapshotBox): boolean {
  const [first, last] = kids;
  if (kids.length !== 2 || first === undefined || last === undefined) return false;
  const gap = px(parent.style["column-gap"]) ?? 0;
  const end = parent.x + parent.width - border(parent.style, "right") - (px(parent.style["padding-right"]) ?? 0);
  return Math.abs(last.x + last.width - end) <= EPSILON && marginGaps([{ box: first }, { box: last }], gap)[0]! >= APART;
}

/**
 * インラインの箱だけを並べた行の、間隔 `spacing` を超える分のすき間のうち、子の margin が空けたもの（ほかに文字の空白 1 つ分までを含む）。
 * i 番目は子 i と子 i+1 の間に足す幅（無ければ 0）。インラインの箱だけの行でなければ全部 0。
 */
export function inlineGaps(kids: readonly SnapshotBox[], parent: SnapshotBox, spacing: number): number[] {
  if (!inlineRow(parent, kids)) return kids.slice(1).map(() => 0);
  return kids.slice(1).map((next, i) => {
    const prev = kids[i]!;
    const total = Math.round(next.x - (prev.x + prev.width));
    const rest = total - Math.max(0, px(prev.style["margin-right"]) ?? 0) - Math.max(0, px(next.style["margin-left"]) ?? 0);
    return total - spacing > 2 && rest >= -EPSILON && rest <= SPACE_MAX && total - rest > 2 ? total - spacing : 0;
  });
}

/** ふつうの箱の中に、インラインの箱だけを並べた行か（grid は列の位置で決まるので外す）。 */
export function inlineRow(parent: SnapshotBox, kids: readonly SnapshotBox[]): boolean {
  return !(parent.style.display ?? "").endsWith("grid") && kids.every((kid) => (kid.style.display ?? "").startsWith("inline"));
}

/** 真ん中寄せ・字下げでなく、先頭の子の margin-left が作る先頭の空きの上限（px）。これより広いものは、余った幅（auto）かもしれない。 */
const LEAD_MAX = 60;

/**
 * 先頭から並べる flex の行・インラインの箱（inline-block のタブの列）の行の、先頭の子の margin-left が作る左の空き（枠の左の余白に足す）。子の margin で説明できない・広すぎる・
 * 左右に同じ余った幅（真ん中寄せの auto）は 0。
 */
export function leadMargin(kids: readonly SnapshotBox[], parent: SnapshotBox): number {
  const [first, ...rest] = kids;
  if (first === undefined || rest.length === 0 || !((parent.style.display ?? "").endsWith("flex") || inlineRow(parent, kids))) return 0;
  const lead = px(first.style["margin-left"]) ?? 0;
  const start = parent.x + border(parent.style, "left") + (px(parent.style["padding-left"]) ?? 0);
  if (lead <= 2 || lead > LEAD_MAX || Math.abs(first.x - start - lead) > EPSILON) return 0;
  const last = rest[rest.length - 1]!;
  const end = parent.x + parent.width - border(parent.style, "right") - (px(parent.style["padding-right"]) ?? 0);
  if (Math.abs(end - (last.x + last.width) - lead) <= EPSILON && Math.abs((px(first.style["margin-right"]) ?? 0) - lead) > EPSILON) return 0;
  return lead;
}

/**
 * 縦に積んだ枠 `frame` の子（描いた箱は `boxes`）のすき間がそろわない（見出しの margin と、くっついて並ぶ開閉など）なら、間隔を 0 にし、
 * すき間を高さの決まった空の枠で書く。いちばん多いすき間で全部を空けると、くっついていた所が離れ、広く空いていた所が詰まる。
 */
export function spreadGaps(frame: FigmaNode, boxes: readonly Rect[], later: (gap: FigmaNode, decorate: (out: Record<string, unknown>) => void) => void): void {
  const gaps = verticalGaps(boxes);
  if (gaps.length === 0 || Math.max(...gaps) - Math.min(...gaps) <= GAP_TOLERANCE) return;
  frame.itemSpacing = 0;
  frame.children = (frame.children ?? []).flatMap((child, i) => {
    if (i === 0 || gaps[i - 1]! === 0) return [child];
    const gap = gapFrame(gaps[i - 1]!);
    // 幅は書かない（中身の無い枠なので 0 になる）。
    later(gap, (out) => delete (out.props as JsonObject | undefined)?.width);
    return [gap, child];
  });
}

/**
 * margin のすき間の枠のうち残りを取る空きは、同じ横並びにほかに残りを取る子があれば外す。auto の margin（読み取りでは使った px）で端へ押しやった
 * 矢印などは、残りを取る子が空きを埋めているので、すき間も残りを取ると空きを分け合って子が縮む。
 */
export function dropFilledGaps(node: FigmaNode, gaps: ReadonlySet<FigmaNode>): void {
  const children = node.children ?? [];
  if (node.layoutMode === "HORIZONTAL" && children.some((child) => gaps.has(child))) {
    const filled = children.some((child) => !gaps.has(child) && child.layoutSizingHorizontal === "FILL");
    node.children = filled ? children.filter((child) => !gaps.has(child) || child.layoutSizingHorizontal !== "FILL") : children;
  }
  for (const child of node.children ?? []) dropFilledGaps(child, gaps);
}

/**
 * 1 行の grid に並ぶ子の、間隔 `spacing` を超える分のすき間。列（`1fr 44px auto` の 1fr）より狭い子の後ろに残る空きで、CSS に margin は無い。
 * i 番目は子 i と子 i+1 の間に足す幅（無ければ 0）。
 */
export function trackGaps(cells: ReadonlyArray<{ box: { x: number; width: number } }>, spacing: number): number[] {
  return cells.slice(1).map((cell, i) => {
    const prev = cells[i]!.box;
    const extra = Math.round(cell.box.x - (prev.x + prev.width)) - spacing;
    return extra > 2 ? extra : 0;
  });
}
