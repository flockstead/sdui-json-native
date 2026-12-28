// HTML の取り込みの前処理（html-*.ts）が、読み取った箱の木をたどって直すときの共通の部分（純粋な関数）。
import type { SnapshotBox } from "./html-snapshot-types.ts";

/** 木をたどる深さの上限。 */
export const MAX_DEPTH = 512;

/** 子を 1 つずつ `change` に通した箱を返す。どの子も同じ物のままなら、作り直さずに同じ箱を返す（入力は変えない）。 */
export function mapChildren(box: SnapshotBox, change: (child: SnapshotBox) => SnapshotBox): SnapshotBox {
  const children = box.children.map(change);
  return children.some((child, i) => child !== box.children[i]) ? { ...box, children } : box;
}
