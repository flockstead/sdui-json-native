// 並びの入れ替えの判定。つかんで動かす配管は use-reorder.tsx に置き、ここは React・DOM に触れない。

/** [list] の [from] 番目を、[gap] 番目の前（数と同じなら最後）へ動かす。動かないなら null。 */
export function movedTo<T>(list: readonly T[], from: number, gap: number): T[] | null {
  if (from < 0 || from >= list.length || gap < 0 || gap > list.length || gap === from || gap === from + 1) return null;
  const next = [...list];
  const [moved] = next.splice(from, 1) as [T];
  next.splice(gap > from ? gap - 1 : gap, 0, moved);
  return next;
}

/** [from] 番目を [gap] 番目の前へ動かした後の、もとの [index] 番目の場所。 */
export function placeAfter(index: number, from: number, gap: number): number {
  const to = gap > from ? gap - 1 : gap;
  if (index === from) return to;
  return index - (index > from ? 1 : 0) + (index >= gap ? 1 : 0);
}

/** 並んだ箱 [boxes] の上で [at] を指しているとき、何番目の前に入るか（箱の真ん中より手前なら、その箱の前。どれも過ぎていれば最後）。 */
export function gapAt(boxes: ReadonlyArray<{ start: number; end: number }>, at: number): number {
  const found = boxes.findIndex(({ start, end }) => at < (start + end) / 2);
  return found < 0 ? boxes.length : found;
}

/** 線を引く所（[index] 番目の箱の前か後ろ）。落としても並びが変わらない所には引かない。 */
export function dropLine(index: number, count: number, held: number, gap: number): "before" | "after" | undefined {
  if (gap === held || gap === held + 1) return undefined;
  if (gap === index) return "before";
  return gap === count && index === count - 1 ? "after" : undefined;
}
