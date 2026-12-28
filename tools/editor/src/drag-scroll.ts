// つかんだまま、送れる箱（画面の中身・横の棚・レイヤーの一覧）の端へ近づけると、その向きに送る。
// ブラウザ任せだと、レイヤーでは送られず、キャンバスでも少ししか送られない。

/** 端から何 px（画面の座標）で送り始めるか。 */
const NEAR = 48;
/** 端の近くに何ミリ秒いたら送り始めるか（道具の帯から画面へ入るときなど、通り過ぎるだけでは送らない）。 */
const WAIT = 500;
/** いちばん端での速さ（px／ミリ秒）。 */
const SPEED = 0.6;

/** start から end までの箱の at にいるときの送る速さ（start の側なら負、端の近くでなければ 0）。端に近いほど速い。 */
export function edgeSpeed(at: number, start: number, end: number): number {
  // 小さな箱でも、真ん中では送らない。
  const near = Math.min(NEAR, (end - start) / 4);
  if (at < start || at > end || near <= 0) return 0;
  const depth = at < start + near ? at - start - near : Math.max(0, at - end + near);
  return (depth / near) * SPEED;
}

const scrolls = (overflow: string) => overflow === "auto" || overflow === "scroll";

/** (x, y) で端の近くにある、まだ送れる箱を 1 つ、ms ミリ秒分だけ送る。そういう箱があれば true。 */
function scrollAt(x: number, y: number, ms: number): boolean {
  // 下に固定した帯や案内の後ろにある箱も見る。
  for (const element of document.elementsFromPoint(x, y)) {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const down = scrolls(style.overflowY) ? edgeSpeed(y, Math.max(0, rect.top), Math.min(window.innerHeight, rect.bottom)) : 0;
    const across = scrolls(style.overflowX) ? edgeSpeed(x, Math.max(0, rect.left), Math.min(window.innerWidth, rect.right)) : 0;
    const canDown = down < 0 ? element.scrollTop > 0 : down > 0 && element.scrollTop < element.scrollHeight - element.clientHeight - 1;
    const canAcross = across < 0 ? element.scrollLeft > 0 : across > 0 && element.scrollLeft < element.scrollWidth - element.clientWidth - 1;
    if (!canDown && !canAcross) continue;
    element.scrollBy({ top: canDown ? down * ms : 0, left: canAcross ? across * ms : 0, behavior: "instant" });
    return true;
  }
  return false;
}

/** ページ全体のドラッグに付ける。dragover は止めていても届き続けるので（ブラウザによって 50〜350 ミリ秒ごと）、時計は要らない。 */
export function scrollWhileDragging(): void {
  let since: number | null = null;
  let last = 0;
  const onDragOver = (event: DragEvent) => {
    const now = event.timeStamp;
    // 間が空いたとき（ほかの窓へ出て戻ったなど）に、一度に大きく送らない。
    const ms = since !== null && now - since >= WAIT ? Math.min(now - last, 400) : 0;
    last = now;
    if (!scrollAt(event.clientX, event.clientY, ms)) since = null;
    else since ??= now;
  };
  window.addEventListener("dragover", onDragOver, { capture: true });
  for (const name of ["dragend", "drop"]) window.addEventListener(name, () => (since = null), { capture: true });
}
