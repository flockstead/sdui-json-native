// HTML の取り込み：flex・grid の横並びの子が 1 つずつ違う高さに置かれているとき（文字の下の線をそろえた値段の行、align-self・margin-top の子）の書き方。
// 並びの揃えは子みなに共通の 1 つしか書けず、文字の下の線（baseline）の揃えも無いので、上に揃えて、下がっている分を子ごとの上の余白にする。
// 純粋な関数（DOM に触らない）。
import type { FigmaNode } from "./layout-tree.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, innerHeight, lineOf, px } from "./html-style.ts";

/** 位置の比べの許し（px）。 */
const EPSILON = 1.5;

/** 箱の中身（文字の行・子）の高さ。わからなければ箱の高さ（引き伸ばしたとみなさない）。 */
function contentHeight(box: SnapshotBox): number {
  if (box.kind === "text" && box.textLines !== undefined) return box.textLines * lineOf(box.style);
  if (box.children.length === 0) return box.height;
  return Math.max(...box.children.map((c) => c.y + c.height)) - box.y;
}

/**
 * 上下に margin を取って、並びの高さいっぱいに引き伸ばした子（何も書かない flex の行の `p` など）がある並びか。箱は上下の真ん中に見えるが、
 * 中身は箱の上から始まるので、上に揃える（下がっている分は `lowerChildren` が書く）。中身より高い子が 1 つも無い並びは、引き伸ばしたか決められない（margin: auto 0 の真ん中寄せかもしれない）ので違うとする。
 */
export function stretchedApart(kids: readonly SnapshotBox[], parent: SnapshotBox): boolean {
  if (!/(flex|grid)$/.test(parent.style.display ?? "") || !/^(normal|stretch)$/.test(parent.style["align-items"] ?? "normal")) return false;
  const inner = innerHeight(parent);
  const full = (k: SnapshotBox): boolean => k.height >= inner - EPSILON;
  const apart = kids.filter((k) => !full(k));
  const byMargins = (k: SnapshotBox): boolean => {
    const margins = (px(k.style["margin-top"]) ?? 0) + (px(k.style["margin-bottom"]) ?? 0);
    return margins > 0 && Math.abs(k.height + margins - inner) <= EPSILON;
  };
  return apart.length > 0 && apart.every(byMargins) && kids.some((k) => contentHeight(k) < k.height - EPSILON);
}

/**
 * 上に揃えた横並びの枠 `frame` の子のうち、描いた位置がいちばん上の子より下がっているものを、下がった分の余白を持つ枠で包む。
 * どの子も下がっている分（並び全体の上の空き）は、枠の余白で書くので引く。高さをほかの子に合わせる子・重ねた子は触らない。
 */
export function lowerChildren(frame: FigmaNode, kids: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>, parent: SnapshotBox, wrapped: (wrapper: FigmaNode, box: SnapshotBox) => void): void {
  if (!/(flex|grid)$/.test(parent.style.display ?? "") || frame.counterAxisAlignItems !== "MIN" || kids.length < 2) return;
  const inner = parent.y + border(parent.style, "top") + (px(parent.style["padding-top"]) ?? 0);
  const top = Math.max(inner, Math.min(...kids.map((k) => k.box.y)));
  const boxes = new Map(kids.map((k) => [k.node, k.box]));
  frame.children = (frame.children ?? []).map((child) => {
    const box = boxes.get(child);
    if (box === undefined || child.layoutSizingVertical === "FILL" || child.layoutPositioning === "ABSOLUTE") return child;
    const down = Math.round(box.y - top);
    if (down <= EPSILON) return child;
    const width = child.layoutSizingHorizontal ?? "HUG";
    // 決めた幅は包む枠が持ち、子はその中いっぱいにする。
    if (width === "FIXED") child.layoutSizingHorizontal = "FILL";
    const wrapper: FigmaNode = {
      type: "FRAME", name: `${box.name} の上の空き`, width: width === "FIXED" ? child.width : box.width, height: box.height + down, layoutMode: "VERTICAL", paddingTop: down,
      layoutSizingHorizontal: width, layoutSizingVertical: "HUG", children: [child],
    };
    wrapped(wrapper, box);
    return wrapper;
  });
}
