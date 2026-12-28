// row の子の幅と、枠の高さに入る文字の行の数の決め方（仕様 12・13 節）。DOM に触れない（テストから読む）。当てるのは row-order.ts。

/**
 * 残りを分け合わない子の幅を、前から順に決める。[natural] は中身どおりの幅、[yields] は残りに合わせて縮む子か（固定の幅の子は縮まない）、
 * [room] は間隔を引いた、並べてよい幅。
 */
export function widthsInOrder(natural: readonly number[], yields: readonly boolean[], room: number): number[] {
  let left = Math.max(0, room);
  return natural.map((width, i) => {
    const drawn = yields[i] === true ? Math.min(width, left) : width;
    left = Math.max(0, left - drawn);
    return drawn;
  });
}

/** 高さ [room] に丸ごと入る、1 行の高さが [line] の行の数（1 行は出す。小数のゆらぎは入ったとみなす）。 */
export function wholeLines(room: number, line: number): number {
  return line > 0 && Number.isFinite(room) ? Math.max(1, Math.floor((room + 0.5) / line)) : 1;
}

/**
 * 残りの幅 [room] を、比 [weights]（0 は分け合わない子）で分けた幅。上限 [limits] を超える分は使わずに残す（ほかの子に配らない）。
 * 分け合わない子は null。
 */
export function sharesWithin(weights: readonly number[], limits: readonly number[], room: number): Array<number | null> {
  const total = weights.reduce((sum, weight) => sum + Math.max(0, weight), 0);
  return weights.map((weight, i) => (weight > 0 ? Math.min((Math.max(0, room) * weight) / total, limits[i] ?? Infinity) : null));
}
