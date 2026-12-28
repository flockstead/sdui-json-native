// 画面の簡易表示（ScreenPreview.tsx）の枠まわり（端末の上下の帯・スクロールの箱・はみ出しの知らせ・下に寄せる一覧・遷移の取っ手）。1 ファイル 1,000 行の決まりのために分けた。

import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type CSSProperties, type HTMLAttributes, type ReactElement, type ReactNode } from "react";
import { LOOKS, type Platform } from "./preview-look.ts";
import type { PartAttributes } from "./preview-style.ts";
import { endLink, startLink } from "./dnd.ts";
import { wheelRelay } from "./wheel-relay.ts";
import type { Path } from "./tree.ts";

/**
 * 下から並べる縦の list（`anchor: "bottom"`。14.1 節）。端末と同じく、項目が枠に収まれば上から並べ、はみ出すときは
 * 末尾の項目が枠の下端に付くように描く（はみ出した上の分を切る）。
 */
export function BottomAnchoredList({ gap, frame, children, ...rest }: { gap: number; frame: CSSProperties; children: ReactNode } & PartAttributes): ReactElement {
  // 余りは下の余白が取るので、収まる間は上から並ぶ。はみ出すと余白が 0 になり、flex-end で下端に付く。
  return (
    <div {...rest} style={{ display: "flex", flexDirection: "column", justifyContent: "flex-end", ...frame }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", gap, flexShrink: 0, marginBottom: "auto" }}>{children}</div>
    </div>
  );
}

/** 端末の上の帯（時刻・電波・電池）。中身は飾りで、アプリが描くものではない。 */
export function StatusBar({ platform }: { platform: Platform }): ReactElement {
  const ios = platform === "ios";
  return (
    <div
      aria-hidden
      style={{
        height: LOOKS[platform].statusBarHeight,
        flexShrink: 0,
        display: "flex",
        alignItems: ios ? "flex-end" : "center",
        justifyContent: "space-between",
        padding: ios ? "0 30px 8px 36px" : "0 16px",
        fontSize: ios ? 16 : 13,
        fontWeight: ios ? 600 : 500,
        boxSizing: "border-box",
      }}
    >
      <span>9:41</span>
      <span style={{ display: "flex", gap: 5, alignItems: "center" }}>
        <span style={{ width: 17, height: 10, background: "linear-gradient(to right, currentColor 0 22%, transparent 22% 26%, currentColor 26% 48%, transparent 48% 52%, currentColor 52% 74%, transparent 74% 78%, currentColor 78%)", clipPath: "polygon(0 70%, 100% 0, 100% 100%, 0 100%)" }} />
        <span style={{ width: ios ? 25 : 10, height: ios ? 12 : 15, border: ios ? "1px solid currentColor" : 0, borderRadius: ios ? 3 : 2, padding: ios ? 1 : 0, boxSizing: "border-box", background: ios ? undefined : "currentColor", opacity: ios ? 0.9 : 1 }}>
          {ios && <span style={{ display: "block", width: "80%", height: "100%", background: "currentColor", borderRadius: 1.5 }} />}
        </span>
      </span>
    </div>
  );
}

/** 端末の下の帯（iOS のホームインジケータ・Android のジェスチャーのナビゲーションバー）。 */
export function BottomBar({ platform }: { platform: Platform }): ReactElement {
  const ios = platform === "ios";
  return (
    <div aria-hidden style={{ height: LOOKS[platform].bottomBarHeight, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
      <span style={{ width: ios ? 134 : 108, height: ios ? 5 : 4, borderRadius: 3, background: "currentColor", opacity: ios ? 1 : 0.55, marginTop: ios ? 8 : 0 }} />
    </div>
  );
}

/**
 * `scroll` と、自分でスクロールする list・grid の切る箱。端末と同じく、スクロールの向きにはホイール・トラックパッドで動かせる（画面の下に足した部品を見られる）。
 * 交わる向きは切るだけ（13 節）。スクロールバーは端末と同じく出さない（中身が枠の端で切れて見えるのが手がかり）。
 * キャンバスはホイールで拡大・縮小するので、動かせる分があり、スクロールの向きに回したときだけキャンバスへ渡さない。
 * 1 画面だけを開いているときは、縦の端で回し直すと、続きでキャンバスを上下に動かす（wheel-relay.ts）。
 * Ctrl・⌘ を押したホイール（トラックパッドのピンチを含む）は、いつもキャンバスの拡大・縮小にする。
 */
export function ScrollPort({ horizontal, style, ...rest }: { horizontal: boolean } & HTMLAttributes<HTMLDivElement>): ReactElement {
  const port = useRef<HTMLDivElement>(null);
  // ホイールの受け手は horizontal が変わったら付け直す。ref のコールバックでは付け直す時を選べないので effect のまま。
  useEffect(() => {
    const element = port.current;
    if (element === null) return;
    const relay = wheelRelay();
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return;
      // Shift を押した縦のホイールは、ブラウザが横のスクロールにする。
      const along = horizontal ? Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey : !event.shiftKey && Math.abs(event.deltaY) >= Math.abs(event.deltaX);
      const room = horizontal ? element.scrollWidth - element.clientWidth : element.scrollHeight - element.clientHeight;
      // キャンバス（React Flow）は外の要素でホイールを受けるので、ここで止めると、ブラウザがこの箱をスクロールする。
      if (!along || room <= 0) return;
      const ended = event.deltaY > 0 ? element.scrollTop >= room - 1 : element.scrollTop <= 0;
      const passed = relay(event.timeStamp, ended);
      if (!horizontal && passed && element.closest(".one-screen > [data-open]") !== null) return;
      event.stopPropagation();
    };
    element.addEventListener("wheel", onWheel, { passive: true });
    return () => element.removeEventListener("wheel", onWheel);
  }, [horizontal]);
  return (
    <div
      ref={port}
      {...rest}
      className={horizontal ? undefined : "scroll-port"}
      style={{
        ...style,
        overflow: undefined,
        overflowX: horizontal ? "auto" : "hidden",
        overflowY: horizontal ? "hidden" : "auto",
        // 端まで動かしても、外へ回さない（index.html の .scroll-port）。交わる向きは外へ回す。
        ...(horizontal ? { overscrollBehaviorX: "contain" } : {}),
        scrollbarWidth: "none",
      }}
    />
  );
}

/**
 * 根が画面の下にはみ出しているか（スクロールしない根に、画面の高さを超えて部品を置いたとき）。
 * 中身が変わるたびと、大きさが変わったとき（画像の読み込みなど）に測る。
 */
export function useOverflowsBottom(area: RefObject<HTMLDivElement | null>, version: unknown): boolean {
  const [over, setOver] = useState(false);
  // 中身（version）が変わるたびに測り直すので layout effect のまま。
  useLayoutEffect(() => {
    const element = area.current;
    if (element === null) return;
    const measure = () => setOver(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of Array.from(element.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [area, version]);
  return over;
}

/**
 * 根が画面の下にはみ出しているときに、安全な領域の下の端に出す注意。端末でも下は切れて見えないことと、
 * スクロールにすれば見られることを伝える。`onWrap` を渡すと、根をスクロールで包むボタンを付ける。
 * 部品を置く判定の邪魔をしないよう、ボタンのほかは押しても下に通す。
 */
export function OverflowNotice({ onWrap }: { onWrap?: () => void }): ReactElement {
  // 高さ 0 の箱を安全な領域のすぐ下に置き、その上へ重ねる（並びの高さを変えない）。
  return (
    <div style={{ position: "relative", height: 0, flexShrink: 0 }}>
      <OverflowNoticeBody onWrap={onWrap} />
    </div>
  );
}

function OverflowNoticeBody({ onWrap }: { onWrap?: () => void }): ReactElement {
  return (
    <div
      data-overflow-notice=""
      style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", justifyContent: "center", padding: "24px 8px 8px", background: "linear-gradient(to bottom, transparent, rgba(0,0,0,.18))", pointerEvents: "none", font: "12px/1.4 var(--ui-font, system-ui, sans-serif)", zIndex: 3 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: 8, background: "#1f1f1f", color: "#fff", boxShadow: "0 2px 6px rgba(0,0,0,.25)" }}>
        <span>画面の下にはみ出しています（端末でも見えません）</span>
        {onWrap !== undefined && (
          <button
            type="button"
            className="nodrag nopan"
            title="画面の下の方もスクロールで見られるようにする"
            onClick={(event) => {
              event.stopPropagation();
              onWrap();
            }}
            style={{ pointerEvents: "auto", border: 0, borderRadius: 6, padding: "3px 8px", background: "#0b6bcb", color: "#fff", font: "inherit", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
          >
            スクロールにする
          </button>
        )}
      </div>
    </div>
  );
}

/** [target] の右の辺の真ん中に付ける「＋」の、[root] の中での場所（画面の端からははみ出さない）。キャンバスの拡大・縮小（transform）に左右されないよう、offset で測る。 */
function edgeOf(target: HTMLElement, root: HTMLElement): { x: number; y: number } | null {
  let x = target.offsetWidth;
  let y = target.offsetHeight / 2;
  let element: Element | null = target;
  while (element instanceof HTMLElement && element !== root) {
    x += element.offsetLeft;
    y += element.offsetTop;
    element = element.offsetParent;
  }
  // offset はスクロールした分を含まないので、間の scroll の動いた分を引く。
  for (let scroller = target.parentElement; scroller !== null && scroller !== root; scroller = scroller.parentElement) {
    x -= scroller.scrollLeft;
    y -= scroller.scrollTop;
  }
  return element === root ? { x: Math.min(x, root.offsetWidth - 10) - 9, y: Math.max(12, Math.min(y, root.offsetHeight - 12)) - 9 } : null;
}

/**
 * 選んでいる部品の右に出す「＋」。つかんでほかの画面の枠に落とすと、その画面へ移る遷移を足す（Figma のプロトタイプの線と同じ）。
 * 部品の中に置くと角丸の切り抜き（overflow: hidden）で隠れるので、画面の上に重ねて、部品の位置を測って置く。
 */
export function LinkHandle({
  path,
  screen,
  version,
  platform,
}: {
  path: Path;
  screen: string;
  /** 変わったら測り直す（画面の中身）。 */
  version: unknown;
  platform: Platform;
}): ReactElement {
  const key = JSON.stringify(path);
  const handle = useRef<HTMLDivElement>(null);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  // 部品の場所は描いた後にしか測れない。中の scroll を動かしたとき・部品か外側の並びの大きさが変わったとき（文字の大きさ・写真の読み込みなど）も測り直す。
  // ResizeObserver は見始めた時にも、ほかの並べ直し（row-order.ts）が済んだ後、目に見える前に 1 回呼ぶので、最初の 1 回もそこで測る。
  useLayoutEffect(() => {
    const container = handle.current?.parentElement;
    if (container == null) return;
    const target = Array.from(container.querySelectorAll<HTMLElement>("[data-path]")).find((element) => element.dataset.path === key);
    if (target === undefined) return setPoint(null);
    const measure = () => setPoint(edgeOf(target, container));
    const observer = new ResizeObserver(measure);
    for (let element: HTMLElement | null = target; element !== null && element !== container; element = element.parentElement) observer.observe(element);
    container.addEventListener("scroll", measure, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", measure, { capture: true });
    };
  }, [key, version, platform]);
  return (
    <div
      ref={handle}
      // nodrag-far：縮めて並べているときも、つかんで画面が動かないようにする（Board.tsx の noDragClassName）。
      className="link-handle nodrag-far"
      draggable
      title="ドラッグしてほかの画面の枠に落とすと、タップしたときにその画面へ移る"
      aria-label="タップしたときの行き先をつなぐ"
      onClick={(event) => event.stopPropagation()}
      onDragStart={(event) => {
        event.stopPropagation();
        startLink(event, { screen, path });
      }}
      onDragEnd={endLink}
      style={{
        position: "absolute",
        left: point?.x,
        top: point?.y,
        width: 18,
        height: 18,
        borderRadius: "50%",
        background: "#2b6cff",
        color: "#fff",
        border: "2px solid #fff",
        boxShadow: "0 1px 3px rgba(0,0,0,.3)",
        display: point === null ? "none" : "flex",
        alignItems: "center",
        justifyContent: "center",
        font: "bold 14px/1 system-ui, sans-serif",
        cursor: "grab",
        zIndex: 2,
      }}
    >
      +
    </div>
  );
}
