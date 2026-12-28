// 打ち消し合う transform の前処理（純粋な関数。DOM に触らない）。
// フェードで切り替えるカルーセルの部品には、帯（absolute）を translate で横へずらし、中の札（absolute）を逆向きに同じだけずらして
// 元の位置へ戻すものがある。札の描いた位置は正しいが、帯の描いた箱だけが窓の外へずれるので、取り込みが帯を窓の外へ置き、
// 札が帯の外へはみ出す形（逆向きの位置）になって崩れていた。帯と札の移動が打ち消し合うなら、帯を移動の前の位置に戻し、両方の transform を外す。
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { matrixOf } from "./html-style.ts";
import { MAX_DEPTH, mapChildren } from "./html-walk.ts";

/** 移動の比べの許し（px）。 */
const SLACK = 0.5;

/** 回転・拡大を含まない移動だけの transform の (tx, ty)。それ以外・無しは null。 */
export function translation(transform: string | undefined): [number, number] | null {
  const m = matrixOf(transform);
  if (m === null) return null;
  const [a, b, c, d, tx, ty] = m;
  return a === 1 && b === 0 && c === 0 && d === 1 ? [tx, ty] : null;
}

const absolute = (box: SnapshotBox): boolean => box.style.position === "absolute";
const without = (box: SnapshotBox): SnapshotBox => {
  const { transform: _drop, ...style } = box.style;
  return { ...box, style };
};

function visit(box: SnapshotBox, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH || box.children.length === 0) return box;
  const next = mapChildren(box, (child) => visit(child, depth + 1));
  const own = translation(box.style.transform);
  const cancels = (child: SnapshotBox): boolean => {
    const t = translation(child.style.transform);
    return own !== null && absolute(child) && t !== null && Math.abs(t[0] + own[0]) <= SLACK && Math.abs(t[1] + own[1]) <= SLACK;
  };
  // 動かない帯・子のいない帯・どれか 1 つでも打ち消さない子がいる帯はそのまま。
  if (own === null || (own[0] === 0 && own[1] === 0) || !absolute(box) || !next.children.every(cancels)) return next;
  return { ...without(box), x: box.x - own[0], y: box.y - own[1], children: next.children.map(without) };
}

/** 帯と中の札の移動が打ち消し合うところで、帯を移動の前の位置に戻し、両方の transform を外した木を返す（変わらなければ同じ箱）。 */
export function cancelShifts(root: SnapshotBox): SnapshotBox {
  return visit(root, 0);
}
