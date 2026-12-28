// 回した・裏返したアイコンの向きを、SVG の中身に書き写す前処理（純粋な関数。DOM に触らない）。
// カルーセルの「前へ」の矢印は、「次へ」と同じ絵を CSS の transform（rotate(180deg)・scaleX(-1)）で返して使うことが多い。
// 裏返しは rotation では書けず、そのまま写すと左右の矢印が両方とも右を向く。SVG だけのアイコンは中身を回した絵に書き換えるので、0.3 までのアプリでも向きが合う。
import { svgOf } from "./html-pseudo-icon.ts";
import type { SnapshotBox } from "./html-snapshot-types.ts";
import { svgDataUrl } from "./html-tables.ts";
import { matrixOf } from "./html-style.ts";
import { MAX_DEPTH, mapChildren } from "./html-walk.ts";

/** transform の行列の、向きと拡大を決める 4 つの数（a, b, c, d）。 */
export type Turn = readonly [number, number, number, number];
const UPRIGHT: Turn = [1, 0, 0, 1];

/** computed の transform（matrix(a, b, c, d, …)）の 4 つの数。無い・3 次元・読めないものは回していないとみなす。 */
export function turnOf(transform: string | undefined): Turn {
  const m = matrixOf(transform);
  return m === null ? UPRIGHT : [m[0], m[1], m[2], m[3]];
}

/** 外側の outer の中で inner を当てた行列。 */
export function combine(outer: Turn, inner: Turn): Turn {
  const [a, b, c, d] = outer;
  const [e, f, g, h] = inner;
  return [a * e + c * f, b * e + d * f, a * g + c * h, b * g + d * h];
}

/** 向きだけを残す（拡大・縮小は箱の大きさに入っている）。つぶれた・回していないものは無い。 */
function facing([a, b, c, d]: Turn): Turn | undefined {
  const x = Math.hypot(a, b);
  const y = Math.hypot(c, d);
  if (x < 1e-3 || y < 1e-3) return undefined;
  const out: Turn = [a / x, b / x, c / y, d / y];
  return out.every((v, i) => Math.abs(v - UPRIGHT[i]!) < 0.02) ? undefined : out;
}

const round = (value: number): number => Math.round(value * 1000) / 1000 + 0;

/**
 * 中身を turn だけ回した SVG の文字列。描く範囲（viewBox）は、回した後の絵を包む大きさに広げる（真ん中は動かさない）。
 * viewBox が無ければ、根の width・height（読み取りが書く、回した後の大きさ）から決める。どちらも無い・svg の形でないものは、そのまま返す。
 */
export function turnedSvg(svg: string, turn: Turn): string {
  const face = facing(turn);
  const open = /<svg\b[^>]*>/i.exec(svg);
  const close = svg.toLowerCase().lastIndexOf("</svg>");
  if (face === undefined || open === null || open[0].endsWith("/>") || close < open.index) return svg;
  const attr = (name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, "i").exec(open[0])?.[2];
  const view = (attr("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
  // 横倒しなら、回す前の幅は回した後の高さ。
  const [width, height] = (Math.abs(face[1]) > Math.abs(face[0]) ? ["height", "width"] : ["width", "height"]).map((name) => Number.parseFloat(attr(name) ?? "")) as [number, number];
  const [x, y, w, h] = view.length === 4 && view.every(Number.isFinite) ? (view as [number, number, number, number]) : [0, 0, width, height];
  if (!(w > 0 && h > 0)) return svg;
  const [a, b, c, d] = face;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const across = Math.abs(a) * w + Math.abs(c) * h;
  const down = Math.abs(b) * w + Math.abs(d) * h;
  const box = [cx - across / 2, cy - down / 2, across, down].map(round).join(" ");
  const matrix = [a, b, c, d, cx - a * cx - c * cy, cy - b * cx - d * cy].map(round).join(" ");
  const root = `${open[0].replace(/\sviewBox\s*=\s*(["']).*?\1/i, "").slice(0, -1)} viewBox="${box}">`;
  const start = open.index + open[0].length;
  return `${svg.slice(0, open.index)}${root}<g transform="matrix(${matrix})">${svg.slice(start, close)}</g>${svg.slice(close)}`;
}

/** data: の SVG の URL の中身を回す。SVG でない URL はそのまま。 */
function turnedUrl(src: string, turn: Turn): string {
  const svg = facing(turn) === undefined ? undefined : svgOf(src);
  return svg === undefined ? src : svgDataUrl(turnedSvg(svg, turn));
}

function visit(box: SnapshotBox, outer: Turn, depth: number): SnapshotBox {
  if (depth > MAX_DEPTH) return box;
  const turn = combine(outer, turnOf(box.style.transform));
  let out = box;
  if (box.svg !== undefined) {
    const svg = turnedSvg(box.svg, turn);
    if (svg !== box.svg) out = { ...out, svg };
  }
  if (box.src !== undefined && box.tag === "img") {
    const src = turnedUrl(box.src, turn);
    if (src !== box.src) out = { ...out, src };
  }
  if (box.icon !== undefined) {
    const src = turnedUrl(box.icon.src, combine(turn, turnOf(box.icon.transform)));
    if (src !== box.icon.src) out = { ...out, icon: { ...box.icon, src } };
  }
  return mapChildren(out, (child) => visit(child, turn, depth + 1));
}

/** 回した・裏返した SVG のアイコンを、その向きの絵に書き換えた木を返す（変わらなければ同じ箱）。 */
export function turnIcons(root: SnapshotBox): SnapshotBox {
  return visit(root, UPRIGHT, 0);
}
