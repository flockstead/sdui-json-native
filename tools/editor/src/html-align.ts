// HTML の取り込みの、箱の並びの揃え（主軸・交わる向き・折り返しの行）を位置から決める判定（純粋な関数）。

import type { FigmaCounterAlign, FigmaPrimaryAlign } from "./layout-tree.ts";
import { bounds, GEOMETRY_EPSILON, type Rect } from "./html-geometry.ts";
import type { SnapshotBox } from "./html-import.ts";
import { border, px } from "./html-style.ts";

/**
 * CSS の justify-content を、主軸の揃えにする（分からない値は先頭）。`reverse`（row-reverse・column-reverse）では、flex-start・flex-end と
 * 既定（normal）が主軸の向きで逆になる（start・end・left・right は書く向きで決まるので変わらない）。
 */
export function mainAlign(justify: string | undefined, reverse = false): FigmaPrimaryAlign {
  // safe・unsafe は、はみ出したときの扱いだけなので外す。Chromium は flex-end を flow-end と返すことがある。
  const value = justify?.replace(/^(?:un)?safe\s+/, "");
  switch (value) {
    case "center":
      return "CENTER";
    case "flex-end":
    case "flow-end":
      return reverse ? "MIN" : "MAX";
    case "end":
    case "right":
      return "MAX";
    case "space-between":
      return "SPACE_BETWEEN";
    case "space-evenly":
      return "SPACE_EVENLY";
    case "space-around":
      return "SPACE_AROUND";
    case "start":
    case "left":
      return "MIN";
    default:
      return reverse ? "MAX" : "MIN";
  }
}

/** 交差軸の揃え。子がみな中央なら CENTER、みな末尾なら MAX、ほかは MIN。 */
export function crossAlign(boxes: readonly Rect[], parent: SnapshotBox, axis: "x" | "y"): FigmaCounterAlign {
  const drawn = alignOf(boxes, parent, axis, false);
  // CSS は margin の外側の箱を揃えるので、描いた箱で揃いが見えなければ margin を含めて比べ直す（margin-left の付いた真ん中寄せの項目が先頭寄せと読まれていた）。
  // 負の margin（親の余白へのはみ出し）は html-margins.ts が扱うので数えない。
  // 先に描いた箱で見るのは、auto の margin（読み取りでは使った px）で寄せた箱が、margin を含めると幅いっぱいになって揃えが消えるため。
  if (drawn === "MAX" && gutters(boxes, parent, axis)) return alignOf(boxes, parent, axis, true);
  return drawn !== "MIN" ? drawn : alignOf(boxes, parent, axis, true);
}

/**
 * 末尾に揃って見える子がみな `leadingGutter`（左の余白）か。block の中の幅 auto の子に margin-left を付けた形は、
 * 右端が親の右端に付くので末尾寄せに見えるが揃えではない（margin-left: auto で右へ寄せた形と読み取りでは見分けられないが、余白のほうがずっと多い）。
 */
function gutters(boxes: readonly Rect[], parent: SnapshotBox, axis: "x" | "y"): boolean {
  if (axis !== "x") return false;
  const loose = boxes.filter((b) => b.width < innerSize(parent) - GEOMETRY_EPSILON);
  return loose.length > 0 && loose.every((b) => "style" in b && leadingGutter(b as SnapshotBox, parent));
}

function innerSize(parent: SnapshotBox): number {
  return parent.width - (px(parent.style["padding-left"]) ?? 0) - (px(parent.style["padding-right"]) ?? 0) - border(parent.style, "left") - border(parent.style, "right");
}

/**
 * flex・grid でない枠 `parent` の子 `box` が、左だけに正の margin を取り、margin を含めると枠の中身の幅いっぱいか（左の余白を付けた block）。
 * 返すのは margin-left（違えば 0）。
 */
export function leadingGutter(box: SnapshotBox, parent: SnapshotBox): number {
  if (/flex|grid/.test(parent.style.display ?? "block")) return 0;
  const before = px(box.style["margin-left"]) ?? 0;
  const after = px(box.style["margin-right"]) ?? 0;
  if (!(before > 0) || after > 0) return 0;
  const start = parent.x + (px(parent.style["padding-left"]) ?? 0) + border(parent.style, "left");
  if (Math.abs(box.x - before - start) >= GEOMETRY_EPSILON || Math.abs(box.width + before - innerSize(parent)) >= GEOMETRY_EPSILON) return 0;
  return before;
}

function alignOf(boxes: readonly Rect[], parent: SnapshotBox, axis: "x" | "y", withMargins: boolean): FigmaCounterAlign {
  if (boxes.length === 0) return "MIN";
  const start = axis === "x" ? parent.x + (px(parent.style["padding-left"]) ?? 0) + border(parent.style, "left") : parent.y + (px(parent.style["padding-top"]) ?? 0) + border(parent.style, "top");
  const size = axis === "x"
    ? parent.width - (px(parent.style["padding-left"]) ?? 0) - (px(parent.style["padding-right"]) ?? 0) - border(parent.style, "left") - border(parent.style, "right")
    : parent.height - (px(parent.style["padding-top"]) ?? 0) - (px(parent.style["padding-bottom"]) ?? 0) - border(parent.style, "top") - border(parent.style, "bottom");
  const [before, after] = axis === "x" ? (["margin-left", "margin-right"] as const) : (["margin-top", "margin-bottom"] as const);
  const margin = (b: Rect, side: typeof before | typeof after): number => {
    const value = withMargins && "style" in b ? px((b as SnapshotBox).style[side]) : undefined;
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  };
  const lead = (b: Rect): number => (axis === "x" ? b.x : b.y) - margin(b, before) - start;
  const extent = (b: Rect): number => (axis === "x" ? b.width : b.height) + margin(b, before) + margin(b, after);
  // 交差軸いっぱいの子は揃えに関わらない。
  const loose = boxes.filter((b) => extent(b) < size - GEOMETRY_EPSILON);
  if (loose.length === 0) return "MIN";
  if (loose.every((b) => Math.abs(lead(b)) < GEOMETRY_EPSILON)) return "MIN";
  if (loose.every((b) => Math.abs(lead(b) + extent(b) / 2 - size / 2) < GEOMETRY_EPSILON)) return "CENTER";
  if (loose.every((b) => Math.abs(lead(b) + extent(b) - size) < GEOMETRY_EPSILON)) return "MAX";
  return "MIN";
}

/**
 * 折り返す横並び（flex-wrap の flex）を行ごとに分けたときの、1 行の中の寄せ。`justify-content: center`・`flex-end` は、
 * 行ごとに中身を真ん中・右に寄せる（最後の短い行も）。描いた位置がその寄せに合う行だけ寄せる（合わなければ先頭）。
 * 両端揃え（space-*）は行ごとに空きが違うので書かない。flex でない枠は `inlineAlign`。
 */
export function wrapLineAlign(boxes: readonly Rect[], parent: SnapshotBox): FigmaPrimaryAlign {
  if (boxes.length === 0 || !(parent.style.display ?? "").endsWith("flex") || (parent.style["flex-direction"] ?? "row").startsWith("column")) return inlineAlign(boxes, parent);
  const wanted = mainAlign(parent.style["justify-content"], (parent.style["flex-direction"] ?? "row").endsWith("reverse"));
  if (wanted !== "CENTER" && wanted !== "MAX") return "MIN";
  return crossAlign([outerBounds(boxes)], parent, "x") === wanted ? wanted : "MIN";
}

/**
 * 子の並びの範囲を、左端の子の margin-left と右端の子の margin-right（正のものだけ）まで広げた箱。
 * flex の行は margin の外側の箱を寄せるので、項目みなに margin-left を付けた真ん中寄せの行は、描いた箱では margin の半分ずれて見える。
 */
function outerBounds(boxes: readonly Rect[]): Rect {
  const area = bounds(boxes);
  const margin = (b: Rect, side: "margin-left" | "margin-right"): number => {
    const value = "style" in b ? px((b as SnapshotBox).style[side]) : undefined;
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  };
  const first = boxes.reduce((m, b) => (b.x < m.x ? b : m));
  const last = boxes.reduce((m, b) => (b.x + b.width > m.x + m.width ? b : m));
  const left = margin(first, "margin-left");
  return { x: area.x - left, y: area.y, width: area.width + left + margin(last, "margin-right"), height: area.height };
}

/**
 * flex・grid でない枠の中で横に並ぶ inline の行の揃え（text-align）。text-align が中央・右で、行が実際にそこに描かれているときだけ
 * CENTER・MAX、ほかは MIN（行が中身の幅いっぱいなら揃えは位置を変えない）。
 */
export function inlineAlign(boxes: readonly Rect[], parent: SnapshotBox): FigmaPrimaryAlign {
  const display = parent.style.display ?? "block";
  if (boxes.length === 0 || /flex|grid|table/.test(display)) return "MIN";
  const align = parent.style["text-align"];
  const wanted = align === "center" || align === "-webkit-center" ? "CENTER" : align === "right" || align === "end" || align === "-webkit-right" ? "MAX" : "MIN";
  if (wanted === "MIN") return "MIN";
  // inline-block の margin も行の中身なので、margin の外側の箱で比べる（項目みなに margin-left を付けた真ん中寄せのリンクの並び）。
  return crossAlign([outerBounds(boxes)], parent, "x") === wanted ? wanted : "MIN";
}
