// 1 画面だけを開いているとき、画面の中を端までスクロールした後のホイールを、キャンバスへ渡すかの判定。
// 画面の下に固定したボタンは、下の道具の帯の下にあることが多い。画面の中を送るだけでは出てこないので、続きでキャンバスを動かす。React に触れない。

/**
 * キャンバスとその上の道具の帯・一覧で Ctrl を押して回したとき（トラックパッドのピンチを含む）、ブラウザにページごと拡大させない。
 * キャンバスを拡大するつもりで、少し外れて回すことが多い。ref に渡す（React の onWheel では止められない）。
 */
export function keepPageZoom(element: HTMLElement | null): (() => void) | undefined {
  const keep = (event: WheelEvent) => event.ctrlKey && event.preventDefault();
  element?.addEventListener("wheel", keep, { passive: false });
  return () => element?.removeEventListener("wheel", keep);
}

/** これより間が空いたら、新しい回し始めとみなす（ミリ秒。トラックパッドの惰性は、この間を空けずに続く）。 */
const PAUSE = 200;

/**
 * ホイールの知らせを順に受けて、キャンバスへ渡すなら true を返す関数を作る。[ended] は、回した向きにもう動かせる分が無いか。
 * 端に着いた勢いのままでは渡さず、端で回し直したときだけ渡す（見ている所が急に動かない）。渡し始めたら、その回が終わるまで渡す。
 */
export function wheelRelay(): (time: number, ended: boolean) => boolean {
  let last = -Infinity;
  let passing = false;
  return (time, ended) => {
    if (time - last > PAUSE) passing = ended;
    passing &&= ended;
    last = time;
    return passing;
  };
}
