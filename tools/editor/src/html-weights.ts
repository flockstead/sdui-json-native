// HTML の取り込みの後始末：親の幅の割合で決めた子（flex: 1 と flex: 2、1fr 2fr、width: 40%）を、残りを比で分ける幅（width: fill と
// weight）に書き直す。取り込みは描いた 1 つの幅から大きさを決めるので、描いた幅に固めると、広い端末で右が空き、狭い端末ではみ出す。
// 比は描いた幅から決めるので、描いた幅での見た目は変わらない。純粋な関数（DOM に触らない）。
import type { FigmaNode } from "./layout-tree.ts";
import type { LimitContext } from "./html-limits.ts";
import { heldByMax } from "./html-min-size.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 行をちょうど埋めたとみなす空き（px）。 */
const FULL = 3;
/** 整数の比にするときに、描いた幅からずれてよい幅（px）。 */
const CLOSE = 0.75;
/** 整数の比で試す、いちばん小さい子の比の上限。 */
const MAX_UNIT = 12;

/**
 * 横並びの枠 `node`（幅が決まっている）の子に、割合の幅の子（`written.width` が ratio）があれば、その子と残りを取る子を、描いた幅の比で
 * 残りを分ける幅にする。決まった幅・中身なりの子はそのまま。行に空きがあれば、空きも比で取る枠を揃えに合わせて足す。`inner` は枠の中身の幅。
 */
export function weighRow(node: FigmaNode, inner: number, context: LimitContext): void {
  if (node.layoutWrap === "WRAP" || node.overflowDirection === "HORIZONTAL") return;
  const children = node.children ?? [];
  const sources = children.map((child) => context.boxOf(child));
  const scaled = children.map((child, i) => inRatio(child, sources[i]));
  if (!scaled.includes(true) || children.some((child) => child.layoutPositioning === "ABSOLUTE")) return;
  // 上限・下限で止まった子は、割合のとおりの幅になっていない。
  if (children.some((child, i) => child.maxWidth !== undefined || (sources[i] !== undefined && heldByMax(sources[i]!)))) return;
  const widths = children.map((child, i) => sources[i]?.width ?? child.width);
  if (widths.some((w) => w === undefined || !(w >= 0))) return;
  const drawn = widths as number[];
  const gap = node.itemSpacing ?? 0;
  const room = inner - drawn.reduce((sum, w) => sum + w, 0) - gap * (children.length - 1);
  const shares = children.map((child, i) => scaled[i] || child.layoutSizingHorizontal === "FILL");
  const fills = children.some((child, i) => child.layoutSizingHorizontal === "FILL" && !scaled[i]);
  if (room < -FULL || (room > FULL && fills)) return;
  if (room <= FULL) {
    const sharing = children.filter((_, i) => shares[i]);
    if (sharing.length < 2) return;
    weigh(sharing, drawn.filter((_, i) => shares[i]));
    if ((node.primaryAxisAlignItems ?? "MIN").startsWith("SPACE_")) node.primaryAxisAlignItems = "MIN";
    return;
  }
  // 行に空きがある並び。揃えのとおりの場所に、空きを比で取る枠を置く。
  const align = node.primaryAxisAlignItems ?? "MIN";
  const placed: Array<{ node: FigmaNode; width: number; shares: boolean }> = children.map((child, i) => ({ node: child, width: drawn[i]!, shares: shares[i]! }));
  if (align === "SPACE_BETWEEN" && children.length > 1) {
    const each = room / (children.length - 1) + gap;
    for (let i = children.length - 1; i > 0; i--) placed.splice(i, 0, { node: blank(context), width: each, shares: true });
    node.itemSpacing = 0;
  } else if (align === "MIN" || align === "MAX") {
    if (room - gap <= FULL) return;
    placed.splice(align === "MIN" ? children.length : 0, 0, { node: blank(context), width: room - gap, shares: true });
  } else if (align === "CENTER") {
    if (room / 2 - gap <= FULL) return;
    placed.splice(0, 0, { node: blank(context), width: room / 2 - gap, shares: true });
    placed.push({ node: blank(context), width: room / 2 - gap, shares: true });
  } else {
    return;
  }
  node.primaryAxisAlignItems = "MIN";
  node.children = placed.map((k) => k.node);
  const sharing = placed.filter((k) => k.shares);
  weigh(sharing.map((k) => k.node), sharing.map((k) => k.width));
}

/** 割合の幅で描いた枠・文字・写真か。 */
function inRatio(node: FigmaNode, box: SnapshotBox | undefined): boolean {
  return box?.written?.width === "ratio" && (node.type === "FRAME" || node.type === "TEXT" || node.type === "RECTANGLE");
}

/** 空きを比で取る枠。変換した後に spacer にする。 */
function blank(context: LimitContext): FigmaNode {
  const node: FigmaNode = { type: "FRAME", name: "空き", width: 0, height: 1, layoutSizingHorizontal: "FILL", layoutSizingVertical: "FIXED", children: [] };
  context.later(node, (out) => {
    for (const key of Object.keys(out)) delete out[key];
    out.type = "spacer";
    if (node.weight !== undefined) out.props = { weight: node.weight };
  });
  return node;
}

/**
 * 縦に積む枠 `node` の、親より狭い割合の幅の子（width: 80% のボタン）を、左右の空きと比で分ける横並びで包む。枠の中身いっぱいの子は
 * 残りを取る幅にする。描いた幅に固めると、狭い端末でボタンが画面からはみ出す。写真は高さが幅に付いてこないので、描いた幅のまま。
 * `parent` は枠のもとの箱、`inner` は枠の中身の幅。もとの箱の無い枠（取り込みが足した節）では左右の空きが分からないので、包まない。
 */
export function weighStacked(node: FigmaNode, parent: SnapshotBox | undefined, inner: number, context: LimitContext): void {
  if (node.overflowDirection === "HORIZONTAL" || node.children === undefined) return;
  // 枠の余白は、CSS の余白より広いことがある（子を寄せるために取り込みが足したもの）。
  const room = Math.min(inner, (parent?.width ?? node.width) - (node.paddingLeft ?? 0) - (node.paddingRight ?? 0));
  node.children = node.children.map((child) => {
    const box = context.boxOf(child);
    if (box === undefined || child.type === "RECTANGLE" || !inRatio(child, box) || child.layoutSizingHorizontal !== "FIXED" || child.layoutSizingVertical === "FILL") return child;
    if (child.layoutPositioning === "ABSOLUTE" || child.maxWidth !== undefined || child.overflowDirection !== undefined || heldByMax(box)) return child;
    if (Math.abs(room - box.width) <= FULL) {
      child.layoutSizingHorizontal = "FILL";
      return child;
    }
    if (parent === undefined) return child;
    const left = box.x - parent.x - (node.paddingLeft ?? 0);
    const right = room - left - box.width;
    if (left < -FULL || right < -FULL) return child;
    const parts = [...(left > FULL ? [{ node: blank(context), width: left }] : []), { node: child, width: box.width }, ...(right > FULL ? [{ node: blank(context), width: right }] : [])];
    weigh(parts.map((k) => k.node), parts.map((k) => k.width));
    return { type: "FRAME", name: `${child.name} の行`, width: room, height: child.height, layoutMode: "HORIZONTAL", counterAxisAlignItems: "MIN", layoutSizingHorizontal: "FILL", layoutSizingVertical: "HUG", children: parts.map((k) => k.node) };
  });
}

/** `nodes` を、残りを `widths` の比で分ける幅にする。 */
function weigh(nodes: readonly FigmaNode[], widths: readonly number[]): void {
  const weights = ratioOf(widths);
  nodes.forEach((node, i) => {
    node.layoutSizingHorizontal = "FILL";
    if (weights[i] === 1) delete node.weight;
    else node.weight = weights[i]!;
  });
}

/** 描いた幅 `widths` の比。小さな整数の比で書けるなら（描いた幅からのずれが {@link CLOSE} 未満）整数、書けなければいちばん小さい幅を 1 とした小数。 */
export function ratioOf(widths: readonly number[]): number[] {
  const least = Math.min(...widths.filter((w) => w > 0));
  if (!Number.isFinite(least)) return widths.map(() => 1);
  const total = widths.reduce((sum, w) => sum + w, 0);
  for (let unit = 1; unit <= MAX_UNIT; unit++) {
    const parts = widths.map((w) => Math.max(1, Math.round((w / least) * unit)));
    const sum = parts.reduce((n, p) => n + p, 0);
    if (parts.every((p, i) => Math.abs((p / sum) * total - widths[i]!) < CLOSE)) return parts;
  }
  return widths.map((w) => Math.min(1000, Math.max(0.001, Math.round((w / least) * 1000) / 1000)));
}
