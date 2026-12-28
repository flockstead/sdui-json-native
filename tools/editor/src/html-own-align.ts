// HTML の取り込みで、縦に積む flex・grid の子が 1 つずつ違う左右の揃え（align-self・justify-self・margin-left: auto）を持つときの書き方。
// 枠の揃えは子みなに共通の 1 つしか書けず、揃っていなければ先頭に寄せるので、真ん中・右に置いた子まで左に寄っていた。純粋な関数（DOM に触らない）。
import type { FigmaCounterAlign, FigmaNode } from "./layout-tree.ts";
import { crossAlign } from "./html-align.ts";
import type { Rect } from "./html-mapper-base.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { border, innerWidth, px } from "./html-style.ts";

/** 位置・幅の比べの許し（px）。 */
const EPSILON = 1.5;

/** 子 1 つの左右の揃え。枠いっぱいの子・幅いっぱいに広げる子は揃えに関わらないので null。 */
function alignAlone(box: SnapshotBox, node: FigmaNode, parent: SnapshotBox): FigmaCounterAlign | null {
  if (node.layoutSizingHorizontal === "FILL" || box.width >= innerWidth(parent) - EPSILON) return null;
  return crossAlign([box], parent, "x");
}

/**
 * 縦に積む flex・grid の枠 `parent` の揃え `cross` が先頭か真ん中で、子の揃えが 1 つずつ違うときに、枠の揃えと、子ごとに包む節を決める。
 * 子みなが同じ揃えなら枠の揃えにし、違えば、真ん中・右の子を幅いっぱいの枠で包む。
 */
export function ownAlign(kids: ReadonlyArray<{ box: SnapshotBox; node: FigmaNode }>, parent: SnapshotBox, cross: FigmaCounterAlign): { cross: FigmaCounterAlign; wrap: (node: FigmaNode) => FigmaNode } {
  const same = { cross, wrap: (node: FigmaNode) => node };
  const display = parent.style.display ?? "block";
  if (cross === "MAX" || kids.length < 2 || !/flex|grid/.test(display) || (display.endsWith("flex") && !(parent.style["flex-direction"] ?? "row").startsWith("column"))) return same;
  const aligns = new Map(kids.map((k) => [k.node, alignAlone(k.box, k.node, parent)]));
  const narrow = [...aligns.values()].filter((align) => align !== null);
  // 真ん中寄せの枠の中で、margin-left: auto で右へ押しやった子だけは、margin まで含めると真ん中にも見える。
  if (cross === "CENTER" && !narrow.includes("MAX")) return same;
  if (narrow.every((align) => align === "MIN")) return same;
  if (narrow.length === kids.length && narrow.every((align) => align === narrow[0])) return { cross: narrow[0]!, wrap: same.wrap };
  const boxes = new Map(kids.map((k) => [k.node, k.box]));
  return {
    cross: "MIN",
    wrap: (node) => {
      const align = aligns.get(node);
      const box = boxes.get(node);
      if (box === undefined || (align !== "CENTER" && align !== "MAX")) return node;
      return {
        type: "FRAME", name: `${box.name} の左右の揃え`, width: innerWidth(parent), height: box.height, layoutMode: "VERTICAL",
        counterAxisAlignItems: align, layoutSizingHorizontal: "FILL", layoutSizingVertical: "HUG", children: [node],
      };
    },
  };
}

/**
 * 折り返さない flex の横並びが、子の align-self などで上下に分かれて描かれたときの、行 1 つの左右の位置。行の先頭が枠の先頭とは限らない
 * ので、真ん中・右に合う行はその寄せにし、ほかは描いた位置までの空きを左の余白にする。折り返す並びは行ごとの寄せで足りる。
 */
export function placeLine(line: FigmaNode, area: Rect, parent: SnapshotBox): void {
  if ((parent.style["flex-wrap"] ?? "").startsWith("wrap") || line.primaryAxisAlignItems !== "MIN") return;
  const align = crossAlign([area], parent, "x");
  if (align === "CENTER" || align === "MAX") line.primaryAxisAlignItems = align;
  else line.paddingLeft = Math.max(0, Math.round(area.x - parent.x - border(parent.style, "left") - (px(parent.style["padding-left"]) ?? 0)));
}
