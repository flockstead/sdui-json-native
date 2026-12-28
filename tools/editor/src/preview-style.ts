// 部品の表示に使う見た目の変換（キャンバスの枠の中で使う）。React の型だけを使い、DOM には触れない（テストから読む）。
// 仕様（docs/spec/schema-v1.md の 12・13 節）の既定値と、組み込みのボタンの既定（15.2 節）に合わせ、iOS と Android を切り替えて描く。
// 見た目の正は実機。テーマ（トークン・名前付きのスタイル）はエディタでは解かないので、その値は指定なしとして描く。式は見本の値で描く（sample.ts）。

import type { Scope } from "./evaluate.ts";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { Platform } from "./preview-look.ts";
import { color, layeredBackground, materialOf } from "./preview-paint.ts";
import { partsText, sampleParts } from "./sample-data.ts";
import type { CSSProperties, HTMLAttributes } from "react";

export function show(value: Json | undefined): string {
  if (value === undefined || value === null) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** キャンバスに出す文字の `${式}` を見本の値で埋めた文字（sample-data.ts の sampleParts。目印は ‹名前›）。値が文字でなければ show と同じ。 */
export function sampleText(value: Json | undefined, scope: Scope): string {
  if (typeof value !== "string" || !value.includes("${")) return show(value);
  return partsText(sampleParts(value, scope));
}

/** 長さ（0 以上 10000 以下の数）。それ以外は指定なし。 */
export function px(value: Json | undefined): number | undefined {
  return typeof value === "number" && value >= 0 && value <= 10000 ? value : undefined;
}

type Padding = Pick<CSSProperties, "paddingTop" | "paddingBottom" | "paddingInlineStart" | "paddingInlineEnd">;

/** `padding`（12 節）。長さなら四辺、オブジェクトなら辺ごと（辺の指定が horizontal / vertical より勝ち、無い辺は 0）。 */
export function paddingOf(value: Json | undefined): Padding {
  const all = px(value);
  if (all !== undefined) return { paddingTop: all, paddingBottom: all, paddingInlineStart: all, paddingInlineEnd: all };
  if (!isObject(value)) return {};
  const side = (key: string, axis: string) => px(value[key]) ?? px(value[axis]) ?? 0;
  return {
    paddingTop: side("top", "vertical"),
    paddingBottom: side("bottom", "vertical"),
    paddingInlineStart: side("start", "horizontal"),
    paddingInlineEnd: side("end", "horizontal"),
  };
}

/** `border`（12 節）。`color` が読めなければ枠線なし、`width` は省略時・読めないとき 1。 */
export function borderOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return undefined;
  const c = color(value.color);
  return c === undefined ? undefined : `${px(value.width) ?? 1}px solid ${c}`;
}

/**
 * `padding` を CSS にし、枠線の太さだけ引く。端末の枠線は枠の内側に重ねて描いて場所を取らないが、CSS の border は中身を内側へ押し、
 * 中身に合わせる枠を太さの分だけ広げるため。余白が枠線より細い所は 0 まで（足りない分だけ中身が内側に寄る）。
 */
export function paddingInsideBorder(props: JsonObject): Padding {
  const padding = paddingOf(props.padding);
  if (!isObject(props.border) || borderOf(props.border) === undefined) return padding;
  const width = px(props.border.width) ?? 1;
  return Object.fromEntries(Object.entries(padding).map(([side, value]) => [side, Math.max(0, Number(value) - width)]));
}

/**
 * `shadow`（12 節）。数の意味は CSS の `box-shadow` と同じ（ぼかしの標準偏差は blur の半分、枠の外側にだけ描く）。
 * 省略・読めないキーは既定（`#00000040`・blur 4・x 0・y 4）。オブジェクトでなければ影なし。
 */
export function shadowOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return undefined;
  const num = (v: Json | undefined, min: number, max: number, fallback: number) =>
    typeof v === "number" && v >= min && v <= max ? v : fallback;
  const x = num(value.x, -1000, 1000, 0);
  const y = num(value.y, -1000, 1000, 4);
  const blur = num(value.blur, 0, 100, 4);
  return `${x}px ${y}px ${blur}px ${color(value.color) ?? "#00000040"}`;
}

/**
 * 組み込みのボタンの既定（15.2 節）。テーマの `defaults.button` が無いアプリでの見た目。
 * `props` に書いたキーが勝つ（キーごと）。`typography`・面の見た目があれば、文字の大きさ・太さは重ねない（standardButtonDefaults）。
 */
export const STANDARD_BUTTON: Readonly<Record<Platform, JsonObject>> = {
  ios: {
    background: "#007AFF",
    color: "#FFFFFF",
    cornerRadius: 10,
    padding: { horizontal: 16, vertical: 10 },
    fontWeight: "semibold",
    textAlign: "center",
  },
  android: {
    background: "#6750A4",
    color: "#FFFFFF",
    cornerRadius: 20,
    padding: { horizontal: 24, vertical: 10 },
    fontSize: 14,
    fontWeight: "medium",
    textAlign: "center",
  },
};

/**
 * ボタンの props に実際に重なる組み込みの既定（15.2 節）。`typography` か面の見た目（`background`・`border`・`material`）を
 * 書いたボタンには、文字の大きさ・太さを重ねない（見た目を書いたボタンは両 OS で同じ文字）。右のパネルの薄い字にも使う。
 */
export function standardButtonDefaults(props: JsonObject, platform: Platform): JsonObject {
  const written = (key: string) => props[key] !== undefined && props[key] !== null;
  const dropText = ["typography", "background", "border", "material"].some(written);
  const merged: JsonObject = {};
  for (const [key, value] of Object.entries(STANDARD_BUTTON[platform])) {
    if (dropText && (key === "fontSize" || key === "fontWeight")) continue;
    merged[key] = value;
  }
  return merged;
}

/** ボタンの props に組み込みの既定を重ねる（`null` のキーは書いていないものとする）。 */
export function withButtonDefaults(props: JsonObject, platform: Platform): JsonObject {
  const merged: JsonObject = standardButtonDefaults(props, platform);
  for (const [key, value] of Object.entries(props)) {
    if (value !== null) merged[key] = value;
  }
  return merged;
}

/** `blur`（12 節）を CSS の `filter` にする。標準偏差は `blur ÷ 2`（CSS の `blur()` は標準偏差）。0〜100 の外は読まない。 */
export function blurOf(value: Json | undefined): string | undefined {
  if (typeof value !== "number" || !(value > 0) || value > 100) return undefined;
  return `blur(${value / 2}px)`;
}

/** 12 節の `aspectRatio`（0 より大きく 1000 以下の数）。無い・読めなければ undefined。 */
export function ratioOf(props: JsonObject): number | undefined {
  const ratio = props.aspectRatio;
  return typeof ratio === "number" && ratio > 0 && ratio <= 1000 ? ratio : undefined;
}

/**
 * 12 節の幅・高さの下限と上限。下限が上限より大きければ下限が勝つのは CSS も同じ。残りを分け合う子の上限で余った長さは、
 * 端末では使わずに残す（CSS はほかの分け合う子に配る）。下限は、端末では親が使わせてよい大きさまで（CSS は親からはみ出す）。
 * どちらも見本の描画の既知の差。
 */
export function sizeLimitsOf(props: JsonObject): CSSProperties {
  return defined({ minWidth: px(props.minWidth), maxWidth: px(props.maxWidth), minHeight: px(props.minHeight), maxHeight: px(props.maxHeight) });
}

/** `height` が無く、`aspectRatio` で高さが決まるか（縦に並べる親の中の `pager`。14.3 節）。 */
export function ratioSizesHeight(props: JsonObject): boolean {
  return (props.height === undefined || props.height === null) && ratioOf(props) !== undefined;
}

/**
 * 縦に並べる親の中の `list`・`grid`・`pager`・`scroll`（と、その案内の枠）の縦の取り方。高さが固定の数なら残りを分け合わず、
 * その高さを取って縮まない（13 節。`flex: 1 1 0` は `height` より強く、縦のスクロールの中では 0 に潰れる）。
 * `height` の無い `pager` に `aspectRatio` があるときも、高さが幅と比で決まるので分け合わない（14.3 節）。
 * 書いていない・`fill`・書けない値なら、親の残りを分け合う。
 */
export function sharesColumnRemainder(props: JsonObject, type?: string): CSSProperties {
  return px(props.height) !== undefined || (type === "pager" && ratioSizesHeight(props)) ? { flexShrink: 0 } : { flex: "1 1 0", minHeight: 0 };
}

/**
 * `list`・`grid`・`pager` の項目 1 つを包む枠。横の `list` の項目は縮めない（はみ出した分は枠で切る。実機では横にスクロールする）。
 * `pager` のページは pager の大きさいっぱいを取る（端末と同じく、中の `fill` がページの大きさになる）。
 */
export function collectionCellStyle(type: string, horizontal: boolean): CSSProperties {
  return { display: "flex", flexDirection: "column", minWidth: 0, ...(horizontal ? { flexShrink: 0 } : {}), ...(type === "pager" || type === "swipeCards" ? { height: "100%" } : {}) };
}

/**
 * 12 節のスタイルを CSS にする。描く順番は opacity → shadow → border → 角丸で切り抜き → material → blur → 背景 → 大きさ →
 * padding（border-box）。エディタの `blur` は要素ごとぼかし（枠線もぼける。端末では背景と中身だけ）、`clip-path` で枠に切る
 * （`overflow` では `filter` を切れないため。そのぶん `blur` があると影も切れる）。`material` は明るい表示の白の近似で、
 * 後ろのぼかしの量は iOS の標準のすりガラスに見た目を寄せた固定の値（Android では後ろをぼかさないが、エディタはぼかす）。
 */
export function styleOf(props: JsonObject): CSSProperties {
  const corners = cornersOf(props.cornerRadius);
  const uniform = px(props.cornerRadius);
  const blur = blurOf(props.blur);
  // 切り抜くかは 0 を含めて「読める blur があるか」で決める（仕様 12 節。端末の実装と同じ）。
  const clipped = typeof props.blur === "number" && props.blur >= 0 && props.blur <= 100;
  const glass = materialOf(props.material);
  return defined({
    ...paddingInsideBorder(props),
    width: props.width === "fill" ? "100%" : px(props.width),
    height: props.height === "fill" ? "100%" : px(props.height),
    ...sizeLimitsOf(props),
    aspectRatio: ratioOf(props),
    // CSS は比で決めた高さを中身の高さまで広げるが、端末では比のままで、中身がはみ出す。
    ...(ratioSizesHeight(props) && px(props.minHeight) === undefined ? { minHeight: 0 } : {}),
    background: layeredBackground(props),
    backdropFilter: glass === undefined ? undefined : "blur(20px) saturate(180%)",
    filter: blur,
    border: borderOf(props.border),
    boxShadow: shadowOf(props.shadow),
    translate: offsetOf(props.offset),
    rotate: rotationOf(props.rotation),
    borderRadius: uniform,
    // 角ごとは書字方向に従う論理プロパティで書く（start は日本語・英語では左）。
    ...(uniform === undefined && corners !== undefined
      ? { borderStartStartRadius: corners[0], borderStartEndRadius: corners[1], borderEndStartRadius: corners[2], borderEndEndRadius: corners[3] }
      : {}),
    // 角ごとのオブジェクトは {} でも切り抜く（仕様 12 節）。数の 0 は今までどおり切り抜かない。
    overflow: (uniform !== undefined ? uniform > 0 : corners !== undefined) || clipped ? "hidden" : undefined,
    clipPath: clipped ? `inset(0 round ${corners === undefined || uniform !== undefined ? `${uniform ?? 0}px` : `${corners[0]}px ${corners[1]}px ${corners[3]}px ${corners[2]}px`})` : undefined,
    opacity: typeof props.opacity === "number" && props.opacity >= 0 && props.opacity <= 1 ? props.opacity : undefined,
    boxSizing: "border-box",
  });
}

/**
 * 12 節の `cornerRadius` を、上の始め・上の終わり・下の始め・下の終わりの 4 つの半径にする。長さなら 4 つ同じ、オブジェクトなら
 * 角ごと（書かない角・読めない角は 0）。読めなければ undefined（角丸なし）。枠に収まらないときの縮め方は CSS の決まりに任せる
 * （4 つをそろえて縮める。端末は 12 節の順で縮めるので、大きすぎる値ではずれる）。`clip-path` の角は物理の向き（左上から）で、
 * エディタの見本は左から右の画面だけを描く。
 */
export function cornersOf(value: Json | undefined): [number, number, number, number] | undefined {
  const all = px(value);
  if (all !== undefined) return [all, all, all, all];
  if (!isObject(value)) return undefined;
  const corner = (key: string) => px(value[key]) ?? 0;
  return [corner("topStart"), corner("topEnd"), corner("bottomStart"), corner("bottomEnd")];
}

/**
 * 12 節の `offset` を CSS の `translate` にする（並びの大きさは変えず、描く所だけずらす。端末と同じ）。エディタの見本は左から
 * 右の画面だけを描くので、x の正は右。オブジェクトでなければ undefined、読めない軸は 0。CSS の translate は重なりで前の要素を
 * 上に描くことがある（端末は後ろの兄弟が上）。重ねる見本は負の y で前の要素に重ねる形にする。
 */
export function offsetOf(value: Json | undefined): string | undefined {
  if (!isObject(value)) return undefined;
  const axis = (v: Json | undefined) => (typeof v === "number" && Math.abs(v) <= 1000 ? v : 0);
  const x = axis(value.x);
  const y = axis(value.y);
  return x === 0 && y === 0 ? undefined : `${x}px ${y}px`;
}

/** 12 節の `rotation`（度。時計回りが正）を CSS の `rotate` にする（`translate` でずらした先で、枠の真ん中を中心に回す。端末と同じ）。 */
export function rotationOf(value: Json | undefined): string | undefined {
  return typeof value === "number" && value !== 0 && Math.abs(value) <= 360 ? `${value}deg` : undefined;
}

/** 値が undefined のキーを除く（後から重ねたときに、前の指定を消さないため）。 */
export function defined(style: CSSProperties): CSSProperties {
  return Object.fromEntries(Object.entries(style).filter(([, value]) => value !== undefined)) as CSSProperties;
}

/** 選ぶ印・押す・つかむ（ScreenPreview の Node が付ける data-path・onClick など）。部品の絵のいちばん外の要素に渡す（渡し忘れると、キャンバスで選べない）。 */
export type PartAttributes = Omit<HTMLAttributes<HTMLElement>, "style" | "color">;

export const placeholder: CSSProperties = {
  border: "1px dashed #aaa",
  borderRadius: 6,
  padding: 8,
  color: "#666",
  fontSize: 12,
};

/** 中が空の並べる部品に、編集中だけ付ける枠と大きさ（押せる・置ける）。高さか幅を決めた向きは変えず、両方決めた飾り（線・丸）には枠も付けない。 */
export function emptyFrame(style: CSSProperties): CSSProperties {
  const height = typeof style.height === "number";
  const width = typeof style.width === "number";
  return { ...(height ? {} : { minHeight: 32 }), ...(width ? {} : { minWidth: 32 }), ...(height && (width || style.background !== undefined) ? {} : { border: "1px dashed #bbb" }) };
}

/** スイッチの幅を隣の長い文字に取られないようにする（端末と同じに、譲るのは文字のほう）。ラベルがあれば、ラベルは縮んでよい。 */
export function switchRoom(alone: boolean, width: number): CSSProperties {
  return { minWidth: width, ...(alone ? { flexShrink: 0 } : {}) };
}
