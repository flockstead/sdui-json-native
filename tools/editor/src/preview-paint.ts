// 部品の色・地（グラデーション・すりガラス）を CSS にする（仕様 12 節。キャンバスの枠の中で使う）。

import { isObject, type Json, type JsonObject } from "./json.ts";

/**
 * 見本の色にするのは `#rgb`・`#rgba`・`#rrggbb`・`#rrggbbaa` だけ。トークン（@color/…）と式は色として読めず、
 * それ以外の文字列を CSS に通すと `url(…)` で外部へ取りに行けてしまう。
 */
export function color(value: Json | undefined): string | undefined {
  return typeof value === "string" && /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value) ? value : undefined;
}

type Point = readonly [number, number];
const TOP: Point = [0.5, 0];
const BOTTOM: Point = [0.5, 1];
const POINTS: Readonly<Record<string, Point>> = {
  topStart: [0, 0],
  top: TOP,
  topEnd: [1, 0],
  start: [0, 0.5],
  center: [0.5, 0.5],
  end: [1, 0.5],
  bottomStart: [0, 1],
  bottom: BOTTOM,
  bottomEnd: [1, 1],
};

/**
 * `background`（12 節）。色か、線形のグラデーション `{linear: {colors, stops, from, to}}` を CSS の背景にする。
 * 読めない色が 1 つでもある・色が 2〜16 個でなければ背景なし。`stops` が読めなければ等間隔、点が読めない・同じなら上 → 下。
 * 2 点を結ぶ向きと位置を、CSS の角度と、その角度の線の上の位置に写す（枠が正方形のときに一致する。長方形では向きが少しずれる）。
 */
export function backgroundOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return color(value);
  const linear = value.linear;
  // 線形を書いていなければ放射状（両方あれば線形。仕様 12 節）。
  if ((linear === undefined || linear === null) && isObject(value.radial)) return radialOf(value.radial);
  if (!isObject(linear)) return undefined;
  const read = gradientStops(linear);
  if (read === undefined) return undefined;
  const { colors, stops } = read;
  const point = (v: Json | undefined): Point | undefined => (typeof v === "string" && Object.hasOwn(POINTS, v) ? POINTS[v] : undefined);
  // 片方だけ書いたときは、もう片方をその反対の点にする（中心について点対称）。
  const opposite = (p: Point): Point => [1 - p[0], 1 - p[1]];
  const writtenFrom = point(linear.from);
  const writtenTo = point(linear.to);
  let from: Point = writtenFrom ?? (writtenTo ? opposite(writtenTo) : TOP);
  let to: Point = writtenTo ?? (writtenFrom ? opposite(writtenFrom) : BOTTOM);
  if (from[0] === to[0] && from[1] === to[1]) [from, to] = [TOP, BOTTOM];
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // CSS の線は枠の中心を通り、長さは |ux| + |uy|（辺 1 の正方形）。
  const line = Math.abs(ux) + Math.abs(uy);
  const at = (s: number) => {
    const x = from[0] + dx * s - 0.5;
    const y = from[1] + dy * s - 0.5;
    return ((x * ux + y * uy) / line + 0.5) * 100;
  };
  const parts = colors.map((c, i) => `${c} ${Number(at(stops[i] ?? 0).toFixed(3))}%`);
  return `linear-gradient(${Number(angle.toFixed(3))}deg, ${parts.join(", ")})`;
}

/** グラデーションの色と位置（`linear`・`radial` で同じ読み方）。読めない色が 1 つでもある・色が 2〜16 個でなければ undefined。 */
function gradientStops(fields: JsonObject): { colors: string[]; stops: number[] } | undefined {
  if (!Array.isArray(fields.colors)) return undefined;
  const colors = fields.colors.map((c) => color(c));
  if (colors.length < 2 || colors.length > 16 || colors.some((c) => c === undefined)) return undefined;
  const n = colors.length;
  const raw = fields.stops;
  const valid =
    Array.isArray(raw) &&
    raw.length === n &&
    raw.every((v, i) => typeof v === "number" && v >= 0 && v <= 1 && (i === 0 || v >= (raw[i - 1] as number)));
  return { colors: colors as string[], stops: valid ? (raw as number[]) : colors.map((_, i) => i / (n - 1)) };
}

/**
 * 放射状のグラデーション `{radial: {colors, stops, center, radius}}`（12 節）を CSS の `radial-gradient` にする。形は枠と同じ
 * 縦横比の楕円で、横の半径は幅 × radius、縦の半径は高さ × radius（CSS の割合の楕円の大きさと同じ）。読めない center・radius は既定。
 */
function radialOf(radial: JsonObject): string | undefined {
  const read = gradientStops(radial);
  if (read === undefined) return undefined;
  const fraction = (v: Json | undefined) => (typeof v === "number" && v >= 0 && v <= 1 ? v : 0.5);
  const c = radial.center;
  const center: Point = typeof c === "string" && Object.hasOwn(POINTS, c) ? (POINTS[c] as Point) : isObject(c) ? [fraction(c.x), fraction(c.y)] : [0.5, 0.5];
  const r = radial.radius;
  const radius = typeof r === "number" && r > 0 && r <= 10 ? r : 0.5;
  const pct = (v: number) => `${Number((v * 100).toFixed(3))}%`;
  const parts = read.colors.map((col, i) => `${col} ${pct(read.stops[i] ?? 0)}`);
  return `radial-gradient(${pct(radius)} ${pct(radius)} at ${pct(center[0])} ${pct(center[1])}, ${parts.join(", ")})`;
}

/** `color`（12 節）がグラデーションなら、その CSS の背景。1 色・読めない値なら undefined。 */
export function inkGradient(value: Json | undefined): string | undefined {
  return isObject(value) ? backgroundOf(value) : undefined;
}

/** `color`（12 節）を 1 色で塗るときの色。グラデーションなら最初の色（入力・選択などの部品と、文字のグラデーションの下地）。 */
export function inkOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return color(value);
  const fields = isObject(value.linear) ? value.linear : value.radial;
  return isObject(fields) ? gradientStops(fields)?.colors[0] : undefined;
}

/**
 * `material`（12 節）の塗り。明るい表示は半透明の白、暗い表示は半透明の黒（Android の近似と同じ色と不透明度）。
 * どちらの表示かは、画面の枠が `--sdui-glass`（CANVAS_GLASS）で決める（無ければ白）。
 */
const MATERIALS: Readonly<Record<string, number>> = { ultraThin: 0.35, thin: 0.55, regular: 0.72, thick: 0.85 };

export function materialOf(value: Json | undefined): string | undefined {
  if (typeof value !== "string" || !Object.hasOwn(MATERIALS, value)) return undefined;
  return `rgba(var(--sdui-glass, 255, 255, 255), ${MATERIALS[value]})`;
}

/** 背景の上に重ねるもの（`background`）と、その下に敷くすりガラス（`material`）を、CSS の背景の層にまとめる。 */
export function layeredBackground(props: JsonObject): string | undefined {
  const top = backgroundOf(props.background);
  const glass = materialOf(props.material);
  if (glass === undefined) return top;
  if (top === undefined) return glass;
  // CSS の背景の層は、色を最後の層にしか書けない。上の色は 1 色のグラデーションにして重ねる。
  const layer = top.includes("gradient(") ? top : `linear-gradient(${top}, ${top})`;
  return `${layer}, ${glass}`;
}
