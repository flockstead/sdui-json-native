// `margin-left: auto` などで行の終わり・真ん中へ押しやった箱（純粋な関数。DOM に触らない）。
// 読み取りの margin は使った px（auto なら余った幅）なので、大きな左の margin を余白のまま書くと、端末の字が少し広いだけで中身がはみ出したり、
// 行の先頭に寄ったりしていた。残りの幅を片側に集めた箱は、余白でなく揃えで置く。
import type { FigmaNode } from "./layout-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, innerWidth, px } from "./html-style.ts";

const EPSILON = 1.5;
/** 押しやったとみなす左の空きの下限（px）。これより狭いのは、ふつうの字下げ・余白。 */
const PUSHED = 40;

const margin = (box: SnapshotBox, side: "margin-left" | "margin-right"): number => Math.max(0, px(box.style[side]) ?? 0);

/** 左の margin が余った幅（auto）で、親の終わりへ押しやられた箱か。左右の margin を含めると、親の中身の幅いっぱいになる。幅の 1/4 より狭い空きは、書いた余白とみなす。 */
export function pushedToEnd(box: SnapshotBox, parent: SnapshotBox): boolean {
  const before = margin(box, "margin-left");
  const after = margin(box, "margin-right");
  return before >= Math.max(PUSHED, innerWidth(parent) / 4) && before >= after * 2 && Math.abs(box.width + before + after - innerWidth(parent)) <= EPSILON;
}

/** 箱の中の文字がどれも 1 行で描かれているか（文字が無くてもよい）。 */
function shortTexts(box: SnapshotBox): boolean {
  const line = px(box.style["line-height"]) ?? (px(box.style["font-size"]) ?? 16) * 1.5;
  const inner = box.height - (px(box.style["padding-top"]) ?? 0) - (px(box.style["padding-bottom"]) ?? 0);
  if ((box.text ?? "").trim() !== "" && inner > line * 1.6) return false;
  return box.children.every(shortTexts);
}

/** 終わりへ押しやった箱 `box`（変換した `node`）を、右に寄せる幅いっぱいの枠で包む。1 行の文字だけの箱は中身なり、ほかは描いた幅。 */
export function endHeld(box: SnapshotBox, node: FigmaNode, right: number): FigmaNode {
  if (node.layoutSizingHorizontal === "FILL" || !shortTexts(box)) {
    node.layoutSizingHorizontal = "FIXED";
    node.width = box.width;
  }
  return { type: "FRAME", name: `${box.name} の左右の余白`, width: box.width + right, height: box.height, layoutMode: "VERTICAL", counterAxisAlignItems: "MAX", paddingRight: right, layoutSizingHorizontal: "FILL", layoutSizingVertical: "HUG", children: [node] };
}

/**
 * 横並びの枠 `box` の子（左から順）が、先頭の子の左の余った幅で終わりへ押しやられているか。返すのは最後の子の右の margin（枠の余白に足す）。
 * 違えば無い。
 */
export function pushedRow(box: SnapshotBox, kids: readonly SnapshotBox[]): number | undefined {
  const display = box.style.display ?? "block";
  if ((display !== "flex" && display !== "inline-flex") || (box.style["flex-direction"] ?? "row") !== "row" || kids.length === 0) return undefined;
  const first = kids[0]!;
  const last = kids[kids.length - 1]!;
  const start = box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left");
  const end = box.x + box.width - (px(box.style["padding-right"]) ?? 0) - border(box.style, "right");
  const before = margin(first, "margin-left");
  const after = margin(last, "margin-right");
  if (before < PUSHED || before < after * 2 || Math.abs(first.x - before - start) > EPSILON || Math.abs(last.x + last.width + after - end) > EPSILON) return undefined;
  // どの子にも同じ左の margin がある並び（流れる帯の項目の間）は、余った幅でなく項目の間の空き。
  if (kids.slice(1).some((k) => Math.abs(margin(k, "margin-left") - before) <= 1)) return undefined;
  return after;
}

/**
 * 左右に同じ大きさの余った幅を取って真ん中に置いた子だけが、親いっぱいでない子か。負の margin のはみ出しを親へ収めた後は、
 * 親の幅が変わって描いた位置が真ん中からずれて見えるので、margin で見分ける。
 */
export function centeredByAuto(kids: readonly SnapshotBox[], parent: SnapshotBox): boolean {
  const inner = innerWidth(parent);
  const loose = kids.filter((k) => k.width < inner - EPSILON);
  return loose.length > 0 && loose.every((k) => margin(k, "margin-left") >= PUSHED && Math.abs(margin(k, "margin-left") - margin(k, "margin-right")) <= EPSILON && k.width + margin(k, "margin-left") * 2 >= inner - EPSILON);
}

/**
 * 折り返す flex を行ごとに積んだ枠の、左右の同じ空き（真ん中に寄せた余り・子の margin）。行の子を等分に伸ばす（`fills`）と空きが消えて
 * 写真が画面の端に付くので、枠の余白にする分を返す。いちばん広い行の左右の空きが違う・余白でなく揃えで置ける並びは 0。
 */
export function sideRoom(box: SnapshotBox, rows: ReadonlyArray<ReadonlyArray<SnapshotBox>>, fills: boolean): number {
  if (!fills || !(box.style.display ?? "").endsWith("flex")) return 0;
  const start = box.x + (px(box.style["padding-left"]) ?? 0) + border(box.style, "left");
  const end = start + innerWidth(box);
  const spans = rows.filter((row) => row.length > 0).map((row) => ({ left: Math.min(...row.map((k) => k.x)) - start, right: end - Math.max(...row.map((k) => k.x + k.width)) }));
  const widest = spans.reduce((a, b) => (b.left + b.right < a.left + a.right ? b : a), { left: Infinity, right: Infinity });
  return widest.left > EPSILON && widest.left < innerWidth(box) / 4 && Math.abs(widest.left - widest.right) <= EPSILON ? Math.round(widest.left) : 0;
}
