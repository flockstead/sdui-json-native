// HTML の取り込み（html-import.ts）の Mapper の、流れの子を枠の中に並べる部分（横 1 行・縦・何行も・折り返し）。
// 箱を写す本体は html-import.ts の Mapper が、この層を継いで持つ。React にも DOM にも触れない。
import type { FigmaNode } from "./layout-tree.ts";
import type { JsonObject } from "./json.ts";
import { border, cssGap, grows, innerWidth, px } from "./html-style.ts";
import { fillTracks, gridAlign, hugsInGrid, trackCells, isGrid, packedGrid, packedInset } from "./html-grid.ts";
import { crossAlign, inlineAlign, mainAlign, wrapLineAlign } from "./html-align.ts";
import { alignedColumns, bounds, columnsOf, fixColumns, gapFrame, gapOf, gridCells, justified, sortBy, splitRows, type RowLayout } from "./html-geometry.ts";
import { toWrapRow, wrapAlign, wrapsAsRow } from "./html-wrap.ts";
import { fitsContent } from "./html-fit-content.ts";
import { settleRow } from "./html-snug-row.ts";
import { lowerChildren, stretchedApart } from "./html-lowered.ts";
import { ownAlign, placeLine } from "./html-own-align.ts";
import { centerHeld, limitedCross, toLines } from "./html-limits.ts";
import { marginInsets, spansGutters } from "./html-margins.ts";
import { OverlayMapper } from "./html-overlay-mapper.ts";
import { centeredByAuto, pushedRow, sideRoom } from "./html-auto-margin.ts";
import { insetGutter, insetSides, insetMarginText } from "./html-margin-text.ts";
import { inlineGaps, leadMargin, marginGaps, pushedApart, spreadGaps, trackGaps } from "./html-row-margins.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { joinOverlaid, overlaidFrame } from "./html-stacked.ts";

/** 位置の比べで同じとみなす差（px）。小数の丸めのゆらぎを吸う。 */
const EPSILON = 1.5;

/** 変換した子（描いた箱と、写した枠）。 */
export interface Placed {
  box: SnapshotBox;
  node: FigmaNode;
}

const isFlex = (box: SnapshotBox): boolean => box.style.display === "flex" || box.style.display === "inline-flex";

export class ArrangeMapper extends OverlayMapper {
  /** 横並びの子の margin を書いた空の枠（html-row-margins.ts）。 */
  readonly marginGaps = new Set<FigmaNode>();

  /** 流れの子を、描いた形のとおりに枠へ並べる（折り返す横並び・1 行の横並び・縦並び・何行もの並び）。並べた子を、見える順で返す。 */
  protected arrange(frame: FigmaNode, box: SnapshotBox, parent: SnapshotBox | null, read: Placed[], path: string[]): Placed[] {
    let kids = read;
    const flex = isFlex(box);
    const direction = box.style["flex-direction"] ?? "row";
    // 横並びは描いた順（左から）に並べる。order・row-reverse で、文書の順と見える順が違うことがある（右に置いたサムネイルなど）。
    // 縦並びは、逆向き（column-reverse）か order のある子がいるときだけ、上から描いた順にする（負の margin で重ねた子の順を変えない）。
    if (flex && direction.startsWith("row")) kids = sortBy(kids, "x");
    else if (flex && (direction.endsWith("reverse") || kids.some((k) => (k.box.style.order ?? "0") !== "0"))) kids = sortBy(kids, "y");
    if (frame.overflowDirection !== "HORIZONTAL") kids = fillTracks(kids, box, (node, cell) => this.sources.set(node, cell));
    let rows: Placed[][];
    if (flex && box.style["flex-wrap"] !== "wrap" && box.style["flex-wrap"] !== "wrap-reverse") {
      // 折り返さない横並びの子は 1 行に並ぶので、上下に重なる。描いた位置で上下に分かれる子（負の margin・relative で
      // 動かした見出しなど）は、横に並べると端末で隣の部品の幅を押し縮めるので、描いた位置のとおりに積む。
      rows = direction.startsWith("row") ? (splitRows(kids).length > 1 ? splitRows(kids) : kids.length > 0 ? [kids] : []) : kids.map((k) => [k]);
    } else {
      rows = splitRows(kids);
    }
    if (!(flex && direction.startsWith("row"))) {
      rows = joinOverlaid(rows, (row) => this.overlaid(row, box));
      kids = rows.flat();
    }
    if (direction.endsWith("reverse") && flex) {
      this.warn(path, "逆向きの並び（*-reverse）は、見えている順に並べ直した");
    }
    if (wrapsAsRow(box, rows)) {
      // 折り返す横並び: 子を 1 つの折り返す row に流す（行は端末が決め直す）。
      toWrapRow(frame, box, rows);
      toLines(frame, wrapAlign(box), frame.counterAxisSpacing ?? 0);
    } else if (rows.length <= 1 && kids.length > 1) this.arrangeRow(frame, box, parent, kids);
    else if (rows.every((row) => row.length === 1)) this.arrangeColumn(frame, box, kids, rows.map((row) => row[0]!));
    else this.arrangeLines(frame, box, parent, rows);
    return kids;
  }

  /** 子を 1 行に横に並べる。 */
  private arrangeRow(frame: FigmaNode, box: SnapshotBox, parent: SnapshotBox | null, kids: Placed[]): void {
    const flex = isFlex(box);
    const direction = box.style["flex-direction"] ?? "row";
    frame.layoutMode = "HORIZONTAL";
    // 左右に重なる子（グリッドで同じ列に縦に積んだもの）は、縦に積む枠にまとめる。
    const columns = flex ? kids.map((k) => [k]) : columnsOf(kids);
    const cells = columns.map((column) => (column.length === 1 ? column[0]! : this.column(column, box)));
    frame.children = cells.map((k) => k.node);
    frame.itemSpacing = flex && pushedApart(kids.map((k) => k.box), box) ? cssGap(box) : gapOf(cells.map((k) => k.box), "x");
    // 1 つの子にだけ付いた margin のすき間は、残りを取る空の枠で書く（html-row-margins.ts）。
    const extras = flex ? marginGaps(cells, frame.itemSpacing, cssGap(box)) : isGrid(box) && frame.overflowDirection !== "HORIZONTAL" ? trackGaps(cells, frame.itemSpacing) : inlineGaps(kids.map((k) => k.box), box, frame.itemSpacing);
    if (extras.some((extra) => extra > 0)) {
      const last = cells[cells.length - 1]!.box;
      const reachesEnd = Math.abs(last.x + last.width - (box.x + box.width - (px(box.style["padding-right"]) ?? 0) - border(box.style, "right"))) <= 1.5;
      frame.children = frame.children.flatMap((child, i) => {
        const extra = extras[i - 1] ?? 0;
        if (extra === 0) return [child];
        // 子が中身の右の端まで届いていれば、残りを取る空きにする（auto の margin は読み取りでは使った px なので指定の px と見分けられない。
        // 描いた幅では同じで、文字の幅が違う端末でも並びが端からはみ出さない）。届いていなければ幅の決まった空き。
        const gap: FigmaNode = { ...gapFrame(0), width: Math.max(0, extra - (frame.itemSpacing ?? 0)), layoutSizingHorizontal: reachesEnd && (flex ? extra >= Math.max(...extras) - EPSILON : i - 1 === extras.indexOf(Math.max(...extras))) ? "FILL" : "FIXED" };
        this.later(gap, (out) => delete (out.props as JsonObject | undefined)?.height);
        this.marginGaps.add(gap);
        return [gap, child];
      });
    }
    // 横の scroll（はみ出す grid）は、セルを描いた幅に決めてあるのでそのまま。
    if (isGrid(box) && frame.overflowDirection !== "HORIZONTAL") this.gridRow(cells, box, parent);
    // すき間が残りを取る grid では、右の端のセルは列の幅のまま（ヘッダーの「ロゴ・検索・メニュー」のメニュー）。
    const end = cells[cells.length - 1]!;
    if (!flex && extras.some((extra) => extra > 0) && end.node.layoutSizingHorizontal === "FILL") Object.assign(end.node, { layoutSizingHorizontal: "FIXED", width: end.box.width });
    frame.counterAxisAlignItems = stretchedApart(kids.map((k) => k.box), box) ? "MIN" : crossAlign(kids.map((k) => k.box), box, "y");
    const justify = flex ? mainAlign(box.style["justify-content"], direction.endsWith("reverse")) : isGrid(box) ? gridAlign(cells.map((k) => k.box), box) : inlineAlign(cells.map((k) => k.box), box);
    // 伸びる子があるか、空きが無いなら、揃えは位置を変えないので先頭に寄せる（両端揃えのまま書くと子の間の間隔が消える）。
    frame.primaryAxisAlignItems = justify !== "MIN" && (grows(box) || !justified(cells.map((k) => k.box), innerWidth(box), cssGap(box))) ? "MIN" : justify;
    // 真ん中寄せでも、描いた子が末尾に寄っていれば末尾に寄せる（読み取りに入らない見えない子が左の空きを取っている、カードの「＋ ADD」）。
    if (frame.primaryAxisAlignItems === "CENTER" && crossAlign([bounds(cells.map((k) => k.box))], box, "x") === "MAX") frame.primaryAxisAlignItems = "MAX";
    // 先頭の子の margin-left: auto で行の終わりへ押しやった並び（html-auto-margin.ts）。
    const pushed = pushedRow(box, kids.map((k) => k.box));
    if (pushed !== undefined) {
      frame.primaryAxisAlignItems = "MAX";
      frame.paddingRight = (frame.paddingRight ?? 0) + pushed;
    } else if (frame.primaryAxisAlignItems === "MIN") frame.paddingLeft = (frame.paddingLeft ?? 0) + leadMargin(kids.map((k) => k.box), box);
  }

  /** 子を縦に積む（`stacked` は `kids` を上から順に並べたもの）。 */
  private arrangeColumn(frame: FigmaNode, box: SnapshotBox, kids: Placed[], stacked: Placed[]): void {
    const flex = isFlex(box);
    const direction = box.style["flex-direction"] ?? "row";
    frame.layoutMode = "VERTICAL";
    // 左右に margin を取った何行もの文字は、余白を持つ枠で包む（真ん中に置く枠の中で中身なりになって折れ方が変わらないように）。
    // 左だけ・左右に margin を取った block（余白）も包む。子みなに共通の分は下で枠の余白にする（marginInsets）ので、その残りだけ。
    const shared = marginInsets(box, kids.map((k) => k.box), this.marginsRead);
    const spans = spansGutters(kids.map((k) => k.box), box, shared) && kids.every((k) => k.node.type === "TEXT" || k.node.layoutSizingHorizontal !== "FIXED");
    // 子は幅いっぱいなので、文字も幅いっぱいにして、真ん中・右揃えを文字の寄せ方に任せる。
    if (spans) for (const k of kids) if (k.node.type === "TEXT") k.node.layoutSizingHorizontal = "FILL";
    const pushed = pushedRow(box, kids.map((k) => k.box));
    if (pushed !== undefined) frame.paddingRight = (frame.paddingRight ?? 0) + pushed;
    const shape = spans ? "MIN" : pushed !== undefined ? "MAX" : centeredByAuto(kids.map((k) => k.box), box) ? "CENTER" : limitedCross(kids.map((k) => k.box), box, crossAlign(kids.map((k) => k.box), box, "x"));
    // 子ごとに違う左右の揃え（align-self・margin-left: auto）は、揃える子だけを包んで書く（html-own-align.ts）。
    const { cross, wrap } = spans ? { cross: shape, wrap: (node: FigmaNode) => node } : ownAlign(kids, box, shape);
    frame.children = stacked.map((k) => {
      const held = centerHeld(k.box, k.node, box, cross !== "CENTER");
      if (held !== null && held !== undefined) return held;
      const inset = insetSides(k.box, insetGutter(k.box, insetMarginText(k.box, k.node, box, shared), box, shared.left), box, shared);
      return inset === k.node ? wrap(k.node) : inset;
    });
    frame.itemSpacing = gapOf(stacked.map((k) => k.box), "y");
    spreadGaps(frame, stacked.map((k) => k.box), (gap, decorate) => this.later(gap, decorate));
    frame.counterAxisAlignItems = cross;
    frame.primaryAxisAlignItems = flex && direction.startsWith("column") ? mainAlign(box.style["justify-content"], direction.endsWith("reverse")) : "MIN";
    // 表の行（tr）のように、横に並ぶ行を縦に積んで列がそろうなら、列の幅をそろえる。
    const lines = frame.children.map((child) => (child.layoutMode === "HORIZONTAL" ? (child.children ?? []) : []));
    const cells = lines.map((line) => line.map((cell) => this.sources.get(cell)));
    if (cells.every((line) => line.every((c) => c !== undefined)) && alignedColumns(cells as SnapshotBox[][])) {
      for (const line of lines) fixColumns(line);
    }
  }

  /** グリッド・表・折り返す横並び: 行ごとに横の枠を作って縦に積む。 */
  private arrangeLines(frame: FigmaNode, box: SnapshotBox, parent: SnapshotBox | null, rows: Placed[][]): void {
    const flex = isFlex(box);
    frame.layoutMode = "VERTICAL";
    frame.itemSpacing = gapOf(rows.map((row) => bounds(row.map((k) => k.box))), "y");
    frame.counterAxisAlignItems = "MIN";
    // 行の中で左右に重なる子（grid の名前の領域で、隣の列が何行にもまたがるので 1 行にまとまった、同じ列に縦に積んだ子）は、縦に積む枠にまとめる。
    const lines = flex ? rows : rows.map((row) => columnsOf(row).map((column) => (column.length === 1 ? column[0]! : this.column(column, box))));
    const columns = alignedColumns(lines.map((row) => sortBy(row, "x").map((k) => k.box)));
    const widest = Math.max(...lines.map((row) => bounds(row.map((k) => k.box)).width));
    const grid = isGrid(box);
    // 横の scroll にした枠（列が枠の右へはみ出す grid）は、セルを描いた幅に決めてある（overflowing）ので、行は中身なりに並べる。
    const sideways = frame.overflowDirection === "HORIZONTAL";
    frame.children = lines.map((row, i) => {
      const sorted = sortBy(row, "x");
      const area = bounds(row.map((k) => k.box));
      const line: FigmaNode = {
        type: "FRAME",
        name: `${box.name} の ${i + 1} 行目`,
        width: area.width,
        height: area.height,
        layoutMode: "HORIZONTAL",
        itemSpacing: gapOf(sorted.map((k) => k.box), "x"),
        counterAxisAlignItems: "MIN",
        layoutSizingHorizontal: sideways ? "HUG" : "FILL",
        layoutSizingVertical: "HUG",
        children: sorted.map((k) => k.node),
      };
      if (sideways) return line;
      // 行の中で同じ幅に分けたセル（グリッドの 1fr）は、等分に伸ばす。いちばん広い行より短い行（グリッドの最後の行の残り）は、
      // 等分に伸ばすと 1 つのセルが何列分にも広がるので、伸ばさずに左から並べる（中の幅いっぱいは下の settleFills が描いた幅に決める）。
      const short = area.width < widest - EPSILON;
      if (grid) {
        this.gridRow(sorted, box, parent, { short });
      } else if (!short && sorted.length > 1 && sorted.every((k) => Math.abs(k.box.width - sorted[0]!.box.width) < EPSILON)) {
        for (const k of sorted) k.node.layoutSizingHorizontal = "FILL";
      } else if (columns && !short) {
        fixColumns(sorted.map((k) => k.node));
      }
      settleRow(line, this.rowLayout(box));
      lowerChildren(line, sorted, box, (wrapper, own) => this.sources.set(wrapper, own));
      line.primaryAxisAlignItems = wrapLineAlign(sorted.map((k) => k.box), box);
      if (flex) placeLine(line, area, box); // 折り返さない flex の子が上下に分かれた行（html-own-align.ts）
      return line;
    });
    spreadGaps(frame, lines.map((row) => bounds(row.map((k) => k.box))), (gap, decorate) => this.later(gap, decorate));
    // 寄せた grid（justify-content: center・end）は、行を左から並べ、列の組の左の端までの空きを余白にする（html-grid.ts）。
    frame.paddingLeft = (frame.paddingLeft ?? 0) + packedInset(box);
    // 割合の幅の子を真ん中に寄せた折り返す並び（2 列の写真）は、等分に伸ばす前に左右の空きを余白にする（html-auto-margin.ts）。
    const sides = sideRoom(box, lines.map((row) => row.map((k) => k.box)), frame.children.some((line) => (line.children ?? []).some((cell) => cell.layoutSizingHorizontal === "FILL")));
    frame.paddingLeft += sides;
    frame.paddingRight = (frame.paddingRight ?? 0) + sides;
  }

  /**
   * grid の 1 行だけの並び（2 つに分けたボタンの組など）のセルの幅。右の端まで届く同じ幅のセル（1fr 1fr）は等分に伸ばし、
   * ほかは列の幅に固めて右の端まで届くセルだけ残りを取る（何行もある grid と同じ）。中身なりにすると、セルが文字の幅まで縮む。
   */
  protected gridRow(all: readonly Placed[], box: SnapshotBox, parent: SnapshotBox | null, rows?: { short: boolean }): void {
    // 列いっぱいに伸びないセル（中身なりの列・justify-self で寄せた札）は、中身に合わせたまま（html-grid.ts）。
    const cells = all.filter((k) => !hugsInGrid(k.box, box, parent, rows === undefined));
    if (cells.length === 0) return;
    const right = box.x + box.width - (px(box.style["padding-right"]) ?? 0) - border(box.style, "right");
    const last = cells[cells.length - 1]!;
    // 何行もある grid（rows）の行は、そろった幅のセルが 2 つ以上なら等分に伸ばす（最後の短い行は除く）。1 行だけの grid は右の端まで届くときだけ。
    // 寄せた grid の列は伸びない（列の組が中身の幅に届かない）ので等分に伸ばさない。
    const even = !packedGrid(box) && cells.length === all.length && cells.every((k) => Math.abs(k.box.width - cells[0]!.box.width) < EPSILON);
    if (even && (rows === undefined ? last.box.x + last.box.width >= right - EPSILON : !rows.short && cells.length > 1)) {
      for (const k of cells) k.node.layoutSizingHorizontal = "FILL";
    } else {
      gridCells(cells, right);
      trackCells(cells);
    }
  }

  /** 縦に積んで重ねた子（負の margin のカードなど）を、重ねる枠にまとめる（html-stacked.ts）。 */
  private overlaid(row: readonly Placed[], parent: SnapshotBox): Placed {
    const joined = overlaidFrame(row, parent);
    this.drawn.set(joined.node, joined.box);
    this.later(joined.node, (out) => (out.type = "stack"));
    return joined;
  }

  /** 同じ列に縦に積んだ子を、中身に合わせる縦の枠にまとめる（`columnsOf`）。 */
  protected column(items: readonly Placed[], parent: SnapshotBox): Placed {
    const area = bounds(items.map((k) => k.box));
    const node: FigmaNode = { type: "FRAME", name: `${parent.name} の列`, width: area.width, height: area.height, layoutMode: "VERTICAL", itemSpacing: gapOf(items.map((k) => k.box), "y"), counterAxisAlignItems: "MIN", layoutSizingHorizontal: "HUG", layoutSizingVertical: "HUG", children: items.map((k) => k.node) };
    this.drawn.set(node, area);
    return { box: { ...parent, ...area, name: node.name, children: items.map((k) => k.box) }, node };
  }

  /** 横並びの枠 `box` を描いたときの形（中身の幅・子の描いた箱）。 */
  protected rowLayout(box: SnapshotBox, parent: SnapshotBox | null = null): RowLayout {
    const distributes = (box.style["justify-content"] ?? "").includes("space-");
    const growing = (n: FigmaNode): boolean => (Number.parseFloat(this.sources.get(n)?.style["flex-grow"] ?? "0") || 0) > 0;
    const row = (box.style.display ?? "").endsWith("flex") && !(box.style["flex-direction"] ?? "row").startsWith("column");
    return { inner: innerWidth(box), boxOf: (n) => this.sources.get(n) ?? this.drawn.get(n), grows: growing, row, wraps: (box.style.display ?? "").startsWith("inline-") || fitsContent(box, parent), inline: (n) => (this.sources.get(n)?.style.display ?? "").startsWith("inline-"), ...(distributes ? { distribute: { grows: grows(box), gap: cssGap(box) } } : {}) };
  }
}
