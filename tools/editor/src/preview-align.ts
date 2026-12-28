// 並べ方・重ね方の揃えを CSS にする（仕様 13 節。キャンバスの枠の中で使う）。

import { isObject, type Json, type JsonObject } from "./json.ts";
import type { CSSProperties } from "react";

/** `column` の子の横の揃え（既定 start）・`row` の子の縦の揃え（既定 center）。 */
export function alignItemsOf(type: "column" | "row", value: Json | undefined): CSSProperties["alignItems"] {
  if (value === "start") return "flex-start";
  if (value === "center") return "center";
  if (value === "end") return "flex-end";
  return type === "column" ? "flex-start" : "center";
}

const STACK_ALIGN: Readonly<Record<string, readonly [string, string]>> = {
  topStart: ["start", "start"],
  top: ["start", "center"],
  topEnd: ["start", "end"],
  start: ["center", "start"],
  center: ["center", "center"],
  end: ["center", "end"],
  bottomStart: ["end", "start"],
  bottom: ["end", "center"],
  bottomEnd: ["end", "end"],
};

/** `stack` の子の置き場所（既定 topStart）。[縦, 横] を CSS の grid の align / justify にする。 */
export function stackAlignOf(value: Json | undefined): Pick<CSSProperties, "alignItems" | "justifyItems"> {
  const [vertical, horizontal] = (typeof value === "string" && Object.hasOwn(STACK_ALIGN, value) ? STACK_ALIGN[value] : undefined) ?? ["start", "start"];
  return { alignItems: vertical, justifyItems: horizontal };
}

/** 割合の置き場所（`{x, y}`）の 1 つの向き。書いていない・読めない向きは 0.5（コアの `stackPoint` と同じ）。 */
export const fraction = (value: Json | undefined): number => (typeof value === "number" && value >= 0 && value <= 1 ? value : 0.5);

/**
 * `stack` のすぐ中の子が自分で決めた置き場所（`stackAlignment`）。書いていない・知らない値なら空（`stack` の揃え）。
 * 割合（`{x, y}`）は、子の真ん中を升目の幅・高さの割合の所へずらす（升目は `position: relative`。x は書字方向によらず左から）。
 */
export function stackPlaceOf(value: Json | undefined): Pick<CSSProperties, "alignSelf" | "justifySelf" | "left" | "top" | "transform"> {
  if (isObject(value)) return { alignSelf: "start", justifySelf: "left", left: `${fraction(value.x) * 100}%`, top: `${fraction(value.y) * 100}%`, transform: "translate(-50%, -50%)" };
  if (typeof value !== "string" || !Object.hasOwn(STACK_ALIGN, value)) return {};
  const { alignItems, justifyItems } = stackAlignOf(value);
  return { alignSelf: alignItems, justifySelf: justifyItems };
}

/**
 * `stack` の升目。親が渡す大きさで止める向き（row の中なら縦、column の中なら横、それ以外は両方。仕様 13 節）だけ、
 * 中身の大きさで親を押し広げないように 0 から始める。並べる向きは中身の大きさを下限に残す（詰まっても重ならない）。
 * ただし並べる向きでも、自分の大きさが決まっている（`fill` で残りを分け合う・長さを書いた）なら、その大きさで止める
 * （横のスクロールに並べた札が、1 行の文字の長さで札の幅を超えて広がっていた。端末の ZStack・Box も決めた幅に収める）。
 */
export function stackTracks(axis: "row" | "column" | null, props: JsonObject): CSSProperties {
  const bounded = "minmax(0, 1fr)";
  const sized = (value: Json | undefined): boolean => value === "fill" || typeof value === "number";
  return {
    gridTemplateColumns: axis === "row" && !sized(props.width) ? "auto" : bounded,
    gridTemplateRows: axis === "column" && !sized(props.height) ? "auto" : bounded,
  };
}
