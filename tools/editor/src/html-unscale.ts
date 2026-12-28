// HTML の取り込み：並びの中で少し大きくして目立たせた札（真ん中のプランの transform: scale(1.05) など）の前処理（純粋な関数。DOM に触らない）。
// 拡大は並びの大きさを変えないので、描いた箱は隣の札に重なる。重なったまま読むと横並びとみなせず、札が縦に積まれて崩れる。
// 隣と重なるのが拡大のせいだけなら、拡大の前の大きさに戻して並べる（拡大そのものは書けないので、同じ大きさの札になる）。
import { uniformScale } from "./html-scale.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { MAX_DEPTH } from "./html-walk.ts";

/** 目立たせるための拡大とみなす割合の上限。 */
const MAX_EMPHASIS = 1.5;
/** 重なりとみなす幅（px）。 */
const EPSILON = 1;

type Rect = Pick<SnapshotBox, "x" | "y" | "width" | "height">;

const inFlow = (box: SnapshotBox): boolean => box.style.position !== "absolute" && box.style.position !== "fixed" && box.width > 0 && box.height > 0;
const overlaps = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EPSILON && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > EPSILON;

/** 箱の真ん中（transform-origin の既定）を中心に 1/scale にした位置と大きさ。 */
function shrunk(rect: Rect, cx: number, cy: number, scale: number): Rect {
  return { x: cx + (rect.x - cx) / scale, y: cy + (rect.y - cy) / scale, width: rect.width / scale, height: rect.height / scale };
}

function restore(box: SnapshotBox, cx: number, cy: number, scale: number, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH) return box;
  return {
    ...box, ...shrunk(box, cx, cy, scale),
    ...(box.textWidth === undefined ? {} : { textWidth: box.textWidth / scale }),
    children: box.children.map((child) => restore(child, cx, cy, scale, depth + 1)),
  };
}

/** 拡大のせいで隣と重なった札を、拡大の前に戻した木を返す（変わらなければ同じ箱）。 */
export function undoOverlapScales(root: SnapshotBox): SnapshotBox {
  const visit = (box: SnapshotBox, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH || box.children.length === 0) return box;
    // 重なりは戻す前の描いた箱どうしで見る。隣も拡大していれば、隣も戻した大きさで比べる。
    const plain = box.children.map((child): { scale: number; tx: number; ty: number } | null => {
      const t = inFlow(child) ? uniformScale(child.style.transform) : null;
      return t !== null && t.scale > 1 && t.scale <= MAX_EMPHASIS && t.tx === 0 && t.ty === 0 ? t : null;
    });
    const before = box.children.map((child, i): Rect => {
      const t = plain[i];
      return t === null || t === undefined ? child : shrunk(child, child.x + child.width / 2, child.y + child.height / 2, t.scale);
    });
    const children = box.children.map((child, i) => {
      const t = plain[i];
      const others = box.children.map((_, j) => j).filter((j) => j !== i && inFlow(box.children[j]!));
      if (t === null || t === undefined || !others.some((j) => overlaps(child, box.children[j]!)) || others.some((j) => overlaps(before[i]!, before[j]!))) return visit(child, depth + 1);
      const { transform: _drop, ...style } = child.style;
      return visit({ ...restore(child, child.x + child.width / 2, child.y + child.height / 2, t.scale, depth), style }, depth + 1);
    });
    return children.every((child, i) => child === box.children[i]) ? box : { ...box, children };
  };
  return visit(root, 0);
}
