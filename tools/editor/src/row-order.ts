// row の子の幅を、端末と同じ順に決める（仕様 13 節）。端末は、残りを分け合わない子を前から順に「残りの幅」で測るので、長い文字が先にあると
// 幅を全部使い、後ろの子は画面の外へ押し出される。CSS の flex は全部の子を一緒に縮めて収めてしまい、キャンバスだけ正しく見えていた。

import { useLayoutEffect, type RefObject } from "react";
import { Styles } from "./FirstFit.tsx";
import { sharesWithin, wholeLines, widthsInOrder } from "./row-widths.ts";

/** 並びの中で場所を取る子（繰り返しの写しは、中身だけの包みを開く）。 */
export function placed(row: HTMLElement): HTMLElement[] {
  return Array.from(row.children).flatMap((child) => {
    if (!(child instanceof HTMLElement)) return [];
    if (child.style.display === "contents") return placed(child);
    return child.style.position === "absolute" || child.style.display === "none" ? [] : [child];
  });
}

/** [style] の [keys] の長さの和。 */
export const inset = (style: CSSStyleDeclaration, ...keys: string[]): number => keys.reduce((sum, key) => sum + (parseFloat(style.getPropertyValue(key)) || 0), 0);

/** [root] の中の row のうち、入りきらないものの子の幅を書き換える。書き換えたものは [styles] で戻せる。外側の row から決める。 */
function arrange(root: HTMLElement, styles: Styles): void {
  const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-row-order]"));
  if (rows.length === 0) return;
  // 入りきらない row があるかを、縮む子を縮めずに 1 回で見る（ほとんどの画面はここで終わる）。
  const whole = new Styles();
  for (const row of rows) for (const kid of placed(row)) if (kid.dataset.yields !== undefined) whole.set(kid, { "flex-shrink": "0" });
  const full = rows.some((row) => row.scrollWidth > row.clientWidth + 1);
  whole.restore();
  if (!full) return;
  for (const row of rows) {
    const kids = placed(row);
    const looks = kids.map((kid) => getComputedStyle(kid));
    const shares = looks.map((look) => Number(look.flexGrow) > 0);
    const yields = kids.map((kid, i) => !shares[i] && kid.dataset.yields !== undefined && Number(looks[i]?.flexShrink) > 0);
    if (!yields.includes(true)) continue;
    const own = getComputedStyle(row);
    const gap = parseFloat(own.columnGap) || 0;
    const room = row.clientWidth - inset(own, "padding-left", "padding-right") - gap * Math.max(0, kids.length - 1);
    const trial = new Styles();
    kids.forEach((kid, i) => yields[i] && trial.set(kid, { "flex-shrink": "0" }));
    const natural = kids.map((kid, i) => (shares[i] ? 0 : kid.offsetWidth));
    trial.restore();
    // 大きさは整数に丸めて読むので、子 1 つにつき 1 までの差は入ったとみなす。
    if (natural.reduce((sum, width) => sum + width, 0) <= room + kids.length) continue;
    widthsInOrder(natural, yields, room).forEach((width, i) => {
      const kid = kids[i];
      if (kid !== undefined && yields[i]) styles.set(kid, { "flex-shrink": "0", ...(width < (natural[i] ?? 0) ? { "min-width": "0px", "max-width": `${width}px` } : {}) });
    });
  }
}

/**
 * 残りを分け合う子に幅の上限があるとき、余った幅をほかの子に配らず、並びの終わりに残す（13 節。CSS の flex は配り直す）。
 */
function shareWithin(root: HTMLElement, styles: Styles): void {
  for (const row of Array.from(root.querySelectorAll<HTMLElement>("[data-row-order]"))) {
    const kids = placed(row);
    const looks = kids.map((kid) => getComputedStyle(kid));
    const weights = looks.map((look) => Number(look.flexGrow));
    const limits = looks.map((look) => (look.maxWidth.endsWith("px") ? parseFloat(look.maxWidth) : Infinity));
    if (!weights.some((weight, i) => weight > 0 && Number.isFinite(limits[i]))) continue;
    const own = getComputedStyle(row);
    const others = kids.reduce((sum, kid, i) => sum + ((weights[i] ?? 0) > 0 ? 0 : kid.offsetWidth), 0);
    const room = row.clientWidth - inset(own, "padding-left", "padding-right") - (parseFloat(own.columnGap) || 0) * Math.max(0, kids.length - 1) - others;
    sharesWithin(weights, limits, room).forEach((width, i) => {
      const kid = kids[i];
      if (kid !== undefined && width !== null) styles.set(kid, { "flex-grow": "0", "flex-shrink": "0", "flex-basis": `${width}px` });
    });
  }
}

/** 高さの無い row の中の、高さが親に従う子（横の scroll・`height: fill` の写真など）を、ほかの子の高さの最大にする（13 節）。内側の row から決める。 */
function followHeights(root: HTMLElement, styles: Styles): void {
  for (const row of Array.from(root.querySelectorAll<HTMLElement>("[data-row-order]")).reverse()) {
    const kids = placed(row);
    const others = kids.filter((kid) => kid.dataset.follows === undefined);
    // 合わせる相手がいなければ端末では高さ 0。編集中は見えなくて直せないので、そのまま見せる（公開の前の検査が知らせる）。
    if (others.length === kids.length || !others.some((kid) => kid.offsetHeight > 0)) continue;
    const height = Math.max(...others.map((kid) => kid.offsetHeight));
    for (const kid of kids) if (kid.dataset.follows !== undefined) styles.set(kid, { height: `${height}px`, "min-height": "0px" });
  }
}

/**
 * 高さを数で決めた枠（か文字）の中の文字を、入る行の数で切る。端末は、文字を残りの高さで測って末尾を「…」にする（`column` は前から順に
 * 残った高さ、`row`・`stack` は枠の高さ）。CSS の文字は枠の下へはみ出して、後ろの部品まで下へ押していた。
 */
function fitLines(root: HTMLElement, styles: Styles): void {
  for (const el of Array.from(root.querySelectorAll<HTMLElement>("[data-room]"))) {
    // 外側の枠から順に見る。高さを決めた枠の中は、その枠を見るときに済んでいる。
    if (heightOf(el) !== null) shorten(el, Infinity, styles);
  }
}

/** 数で決めた高さ・高さの上限（書いていなければ null）。 */
function heightOf(el: HTMLElement): number | null {
  const lengths = [el.style.height, el.style.maxHeight].filter((value) => value.endsWith("px")).map(parseFloat);
  return lengths.length === 0 ? null : Math.min(...lengths);
}

/** [el] に使わせてよい高さを [offered] として、入りきらない文字を切る。 */
function shorten(el: HTMLElement, offered: number, styles: Styles): void {
  const ratio = Number(el.dataset.ratio);
  if (ratio > 0 && el.offsetHeight > offered + 1) {
    // 縦横比だけを決めた部品は、高さが足りなければ高さいっぱいにして、幅を縮める（12 節）。
    styles.set(el, { width: `${Math.max(0, offered) * ratio}px`, "max-width": "none", "flex-shrink": "0" });
  }
  const kind = el.dataset.room;
  if (kind === undefined) return;
  const own = ratio > 0 ? Math.min(el.offsetHeight, offered) : heightOf(el);
  // 高さを数で決めた子は、残りが足りなくても縮まない（はみ出す）。
  const outer = el.style.height.endsWith("px") ? (own ?? offered) : Math.min(own ?? Infinity, offered);
  if (!Number.isFinite(outer)) return;
  const look = getComputedStyle(el);
  const room = outer - inset(look, "padding-top", "padding-bottom", "border-top-width", "border-bottom-width");
  if (kind === "text") {
    const words = el.querySelector<HTMLElement>(":scope > [data-lines]");
    if (words === null || words.scrollHeight <= room + 1) return;
    const lines = wholeLines(room, parseFloat(look.lineHeight));
    // すでに行の数で切っている文字は、少ないほうにする。
    const limit = Number(getComputedStyle(words).webkitLineClamp);
    if (limit >= 1 && limit <= lines) return;
    styles.set(words, { display: "-webkit-box", "-webkit-box-orient": "vertical", "-webkit-line-clamp": String(lines), overflow: "hidden" });
    return;
  }
  const kids = placed(el);
  if (kind !== "column") {
    for (const kid of kids) shorten(kid.dataset.stackCell === undefined ? kid : ((kid.firstElementChild as HTMLElement | null) ?? kid), room, styles);
    return;
  }
  let left = room - (parseFloat(look.rowGap) || 0) * Math.max(0, kids.length - 1);
  const sharing = kids.filter((kid) => Number(getComputedStyle(kid).flexGrow) > 0);
  for (const kid of kids) {
    if (sharing.includes(kid)) continue;
    shorten(kid, Math.max(0, left), styles);
    left -= kid.offsetHeight;
  }
  // 残りを分け合う子は、ほかの子が決まった後の高さで見る。
  for (const kid of sharing) shorten(kid, kid.offsetHeight, styles);
}

/** 画面 [root] の中の入りきらない並びを、端末と同じにする（row の幅を決めてから、文字の行の数を決める）。返すものの restore で戻せる。 */
function layOut(root: HTMLElement): Styles {
  const styles = new Styles();
  // 出さない項目の空の枠は、場所も間隔も取らない（14.1 節）。
  for (const cell of Array.from(root.querySelectorAll<HTMLElement>("[data-item-index]:empty"))) styles.set(cell, { display: "none" });
  shareWithin(root, styles);
  arrange(root, styles);
  followHeights(root, styles);
  fitLines(root, styles);
  return styles;
}

/** 画面 [area] の中身（[version]）が変わるたびと、中の写真が届くたびに、並びを端末と同じにする。 */
export function useAppLayout(area: RefObject<HTMLElement | null>, ...version: readonly unknown[]): void {
  // 描いた大きさを測って直すので、目に見える前（layout）にする。
  useLayoutEffect(() => {
    const root = area.current;
    if (root === null) return;
    let styles = layOut(root);
    // 大きさを書いていない写真は、届いて初めて大きさが決まる。続けて届いた分は、次に描く前に 1 回でまとめて測る。
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        styles.restore();
        styles = layOut(root);
      });
    };
    root.addEventListener("load", again, true);
    root.addEventListener("error", again, true);
    return () => {
      cancelAnimationFrame(frame);
      root.removeEventListener("load", again, true);
      root.removeEventListener("error", again, true);
      styles.restore();
    };
  // oxlint-disable-next-line react-hooks/exhaustive-deps -- 何が変わったら測り直すかは、呼び出し側が決める。
  }, [area, ...version]);
}
