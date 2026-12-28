// maxLines の行に入りきらない文字を、字の大きさを縮めて入れて描く枠（仕様 12 節の minimumScaleFactor。決め方は preview-fit.ts）。
import { useLayoutEffect, useRef, type HTMLAttributes, type ReactNode } from "react";
import { FIT_SCALE, fitScale, fittedStyle } from "./preview-fit.ts";

/**
 * 入りきらないか。1 行の文字（折り返さない書き方）は、「…」で切っても中身の幅（Range の幅）が枠の中の幅を超えるかで見る
 * （scrollWidth は整数に丸めるので、0.5 px 足りないだけで「…」になるのを見落とす）。行の数で切る文字は、隠れた行があるか（scrollHeight）で見る。
 * キャンバスの拡大・縮小（transform）に左右されないよう、幅は transform 前の値（offsetWidth・計算済みの padding と border）で比べる。
 * 幅に上限が無い所（横の scroll・marquee の中）では入りきらないことが無いので縮めない（端末も同じ）。
 */
export function overflowing(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  if (style.whiteSpace !== "pre" && style.whiteSpace !== "nowrap") return el.scrollHeight > el.clientHeight + 0.5;
  const range = document.createRange();
  range.selectNodeContents(el);
  const zoom = el.offsetWidth > 0 ? el.getBoundingClientRect().width / el.offsetWidth : 1;
  const edges = ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"] as const;
  const inner = el.offsetWidth - edges.reduce((sum, key) => sum + (Number.parseFloat(style[key]) || 0), 0);
  return range.getBoundingClientRect().width / (zoom || 1) > inner + 0.01;
}

interface FitTextProps extends HTMLAttributes<HTMLDivElement> {
  factor: number | undefined;
  clip?: string;
  children: ReactNode;
}

/**
 * `factor` が無ければふつうの div。あれば親の幅に入るまで縮める。
 * `clip` があれば、その高さより下の行を … なしで切る（仕様 12 節の textOverflow）。
 * 選ぶ印・押す・つかむ（Node が付ける data-path・onClick など）は div に渡す。
 */
export function FitText({ factor, clip, children, ...rest }: FitTextProps) {
  if (factor !== undefined) return <ShrunkText {...rest} factor={factor}>{children}</ShrunkText>;
  // 行の数は内側の枠で切る。高さを決めた枠に付けると、「…」の行より下の行が枠の残りに見えてしまう。
  const { display, WebkitBoxOrient, WebkitLineClamp, ...frame } = rest.style ?? {};
  const cut = WebkitLineClamp !== undefined;
  // 空の文字も、アプリでは 1 行分の高さを取る（帯の説明を空にすると、下が 1 行分空く）。
  return (
    <div {...rest} style={cut ? frame : rest.style}>
      <div data-lines="" style={{ minHeight: "1lh", ...(clip !== undefined ? { maxHeight: clip, overflow: "hidden" } : cut ? { display, WebkitBoxOrient, WebkitLineClamp, overflow: "hidden" } : {}) }}>
        {children}
      </div>
    </div>
  );
}

/** 字の大きさに掛ける割合（FIT_SCALE）を、描くたびと親の幅が変わるたびに測って決める。中の spans の大きさにも fittedStyle を通しておく。 */
function ShrunkText({ factor, style, children, ...rest }: { factor: number; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  // 入りきるかは描いた後にしか測れない。中身・見た目のどれが変わっても入り方が変わるので、描くたびに測る。
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const apply = (scale: number) => el.style.setProperty(FIT_SCALE, String(scale));
    const fit = () => apply(fitScale(factor, (scale) => (apply(scale), overflowing(el))));
    fit();
    const parent = el.parentElement;
    if (parent === null) return;
    let width = parent.clientWidth;
    const observer = new ResizeObserver(() => {
      if (parent.clientWidth === width) return;
      width = parent.clientWidth;
      fit();
    });
    observer.observe(parent);
    return () => observer.disconnect();
  });
  return <div ref={ref} {...rest} style={fittedStyle(style ?? {})}>{children}</div>;
}
