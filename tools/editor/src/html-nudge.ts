// HTML の取り込み：流れの中に置いたまま動かした要素（position: relative と top・left）の前処理（純粋な関数。DOM に触らない）。
// CSS では、動かしても並びは動かす前の場所を取る。描いた位置のまま並びに直すと、動かした分が間の余白に化けたり、揃えの違う子に
// 見えたりして、まわりの部品までずれていた。動かす前の位置に戻して並べ、動かした分は `offset` で書く（offset も並びの大きさを変えない）。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { MAX_DEPTH } from "./html-walk.ts";

/** offset で書く上限（px）。これより大きく動かしたものは、並べ替えの代わりの使い方なので、描いた位置で並べる。 */
const MAX_NUDGE = 100;

const small = (value: number): boolean => Number.isFinite(value) && Math.abs(value) <= MAX_NUDGE;

/** 動かした分を戻した木を返す（動かした要素が無ければ同じ箱）。書ける分だけ `nudge` を残す。 */
export function undoNudges(root: SnapshotBox): SnapshotBox {
  const visit = (box: SnapshotBox, dx: number, dy: number, depth: number): SnapshotBox => {
    if (depth > MAX_DEPTH) return box;
    const own = box.nudge !== undefined && small(box.nudge.x) && small(box.nudge.y) ? box.nudge : undefined;
    const [x, y] = [dx + (own?.x ?? 0), dy + (own?.y ?? 0)];
    const children = box.children.map((child) => visit(child, x, y, depth + 1));
    if (x === 0 && y === 0 && own === box.nudge && children.every((child, i) => child === box.children[i])) return box;
    const { nudge: _drop, ...rest } = box;
    return { ...rest, x: box.x - x, y: box.y - y, children, ...(own === undefined ? {} : { nudge: own }) };
  };
  return visit(root, 0, 0, 0);
}

/** 動かした分を `offset` の値にする（0 の軸は書かない）。 */
export function offsetOf(nudge: { x: number; y: number }): Record<string, number> {
  const round = (value: number): number => Math.round(value * 10) / 10;
  return { ...(round(nudge.x) === 0 ? {} : { x: round(nudge.x) }), ...(round(nudge.y) === 0 ? {} : { y: round(nudge.y) }) };
}
