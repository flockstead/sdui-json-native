// 上の箱に重ねて置いた箱（margin-top: -30px のカード・grid の同じ升に置いた文字）を、重ねる枠（stack）にまとめる判定。
// DOM に触らない。描いた箱の上下だけを見ると「横に並んだ 1 行」に見え、左右の余白と重なりが消えていた。
import type { FigmaNode } from "./layout-tree.ts";
import { columnsOf, splitRows, type Rect } from "./html-geometry.ts";
import { innerWidth, border, px } from "./html-style.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { insertByZ, zIndexOf } from "./html-z-order.ts";

/** 位置の比べの許し（px）。 */
const SLACK = 1.5;

/** 上下に重なり、横にも重なる（縦に積んで重ねた）子の組か。回り込ませた子（float）の隣の文は
 * 箱だけが、文字どうしは行の高さのはみ出しだけが重なるので当たらない。 */
function overlaid(row: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>): boolean {
  return row.length > 1 && row.some((k) => k.node.type !== "TEXT") && columnsOf(row).length === 1 && row.every((k) => (k.box.style.float ?? "none") === "none");
}

/**
 * 横に並べない枠の子を行に分け、縦に積んで重ねた組を `join` で 1 つにまとめる。
 * `rows` は今の分け方で、重ねた組が無ければそのまま返す。
 */
export function joinOverlaid<T extends { box: SnapshotBox; node: FigmaNode }>(rows: T[][], join: (row: T[]) => T): T[][] {
  const drawn = splitRows(rows.flat());
  if (!drawn.some(overlaid)) return rows;
  const single = rows.every((row) => row.length === 1);
  return drawn.flatMap((row) => (overlaid(row) ? [[join(row)]] : single ? row.map((k) => [k]) : [row]));
}

/** 重なりの順（大きいほど手前）。位置指定・透明・変形の無い子は、z-index: 0 の子より奥に描く。 */
function depth(box: SnapshotBox): number {
  const { position = "static", transform = "none", opacity = "1" } = box.style;
  return position !== "static" || transform !== "none" || opacity !== "1" ? zIndexOf(box) : -0.5;
}

/** 重ねた子 `row` を、枠 `parent` の中身の幅の中で、上からの距離と左右の寄せを余白にして重ねた枠。種類（stack）は呼ぶ側が書く。 */
export function overlaidFrame(row: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>, parent: SnapshotBox): { box: SnapshotBox; node: FigmaNode } {
  const fills = row.some((k) => k.node.layoutSizingHorizontal === "FILL");
  const left = fills ? parent.x + border(parent.style, "left") + (px(parent.style["padding-left"]) ?? 0) : Math.min(...row.map((k) => k.box.x));
  const width = fills ? innerWidth(parent) : Math.max(...row.map((k) => k.box.x + k.box.width)) - left;
  const y = Math.min(...row.map((k) => k.box.y));
  const area: Rect = { x: left, y, width, height: Math.max(...row.map((k) => k.box.y + k.box.height)) - y };
  const layers: FigmaNode[] = [];
  const depths: number[] = [];
  for (const { box, node } of row) insertByZ(layers, depths, layerOf(box, node, area, fills), depth(box));
  const name = `${parent.name} の重なり`;
  return {
    box: { tag: "div", name, kind: "element", ...area, style: { display: "block" }, children: row.map((k) => k.box) },
    node: { type: "FRAME", name, width, height: area.height, layoutMode: "VERTICAL", layoutSizingHorizontal: fills ? "FILL" : "HUG", layoutSizingVertical: "HUG", children: layers },
  };
}

/** 左右の margin を含めると枠いっぱいの文字か、左だけに margin を取った箱か（中身なりにすると、端の近い側へ寄ってしまう）。 */
function spansWithMargins(box: SnapshotBox, area: Rect): boolean {
  const before = px(box.style["margin-left"]) ?? 0;
  const after = px(box.style["margin-right"]) ?? 0;
  return (box.kind !== "element" || Math.abs(after) <= SLACK) && before >= 0 && after >= 0 && Math.abs(box.width + before + after - area.width) <= SLACK;
}

/** 重ねる 1 つを、枠 `area` の中の描いた位置へ余白で寄せる。寄せなくてよければそのまま。 */
function layerOf(box: SnapshotBox, node: FigmaNode, area: Rect, fills: boolean): FigmaNode {
  const top = Math.round(box.y - area.y);
  const start = Math.max(0, Math.round(box.x - area.x));
  const end = Math.max(0, Math.round(area.x + area.width - box.x - box.width));
  if (top <= 0 && start === 0 && (end === 0 || !fills || node.layoutSizingHorizontal !== "FILL")) return node;
  const frame: FigmaNode = { type: "FRAME", name: `${box.name} の位置`, width: area.width, height: box.height + top, layoutMode: "VERTICAL", paddingTop: Math.max(0, top), layoutSizingHorizontal: fills ? "FILL" : "HUG", layoutSizingVertical: "HUG", children: [node] };
  // 幅を書いていない箱（左右に margin を取ったカード・文字）は、余白を引いた残りいっぱい。幅の決まった箱は、近い側へ寄せる。
  if (fills && (box.written?.inset === true || spansWithMargins(box, area))) node.layoutSizingHorizontal = "FILL";
  if (!fills || node.layoutSizingHorizontal === "FILL") return { ...frame, paddingLeft: start, paddingRight: fills ? end : 0 };
  if (Math.abs(start - end) <= SLACK) return { ...frame, counterAxisAlignItems: "CENTER" };
  return start < end ? { ...frame, paddingLeft: start } : { ...frame, counterAxisAlignItems: "MAX", paddingRight: end };
}
