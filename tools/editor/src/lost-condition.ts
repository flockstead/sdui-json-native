// 出す条件（visible）が、その画面に無いデータソースを読んでいるか。別の画面から写した部品などに残り、アプリでは出ないままになる。
// React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";
import { periodOf, visibleOf } from "./period.ts";
import { segments } from "./embedded-text.ts";
import { scopeReads } from "./expression.ts";
import { resolve } from "./sample.ts";

/** 画面のどこかに書いてあるデータソースの名前（画面の data と、部品に書いた data）。 */
export function dataNames(document: Json | null): Set<string> {
  const names = new Set<string>();
  const stack: Json[] = [document];
  while (stack.length > 0) {
    const value = stack.pop() as Json;
    if (Array.isArray(value)) stack.push(...value);
    else if (isObject(value)) {
      if (isObject(value.data) && (value === document || typeof value.type === "string")) for (const name of Object.keys(value.data)) names.add(name);
      stack.push(...(Object.values(value) as Json[]));
    }
  }
  return names;
}

/** visible が、[names] に無いデータソースを読むか。 */
export function readsLostData(visible: Json | undefined, names: ReadonlySet<string>): boolean {
  if (typeof visible !== "string" || !visible.includes("${")) return false;
  return segments(visible).some((part) => part.kind === "expression" && scopeReads(part.source, ["data"] as const).some(({ key }) => key !== null && !names.has(key)));
}

/** 公開期間だけを残し、ほかの条件を外した visible（期間も無ければ undefined ＝ いつも出す）。 */
export function onlyPeriod(visible: Json | undefined): Json | undefined {
  const period = periodOf(visible);
  return period === null ? undefined : visibleOf({ ...period, rest: null });
}

/**
 * 公開期間のほかの条件を外しても、中身が空にならないと言えるか。条件が読み込んだ中身（data）だけを見ていて、部品の中身はそれを使って
 * いないとき（セールの間だけ出すバナーを写して、次のバナーを作ったときなど）。一覧の 1 件・ログインの様子などを見る条件は決めない。
 */
export function removableCondition(node: JsonObject): boolean {
  const rest = periodOf(node.visible)?.rest ?? null;
  if (rest === null || /\b(?:state|item|index|args|env|result)\b/.test(rest)) return false;
  const names = scopeReads(rest, ["data"] as const).map(({ key }) => key);
  const { visible: _visible, ...content } = node;
  const text = JSON.stringify(content);
  return names.length > 0 && names.every((name) => name !== null && !text.includes(name));
}

/**
 * [location]（`body.children.5.children.0`）の部品か、それを包む部品が、画面に無いデータを読む条件のためにずっと出ないか。
 * 画面の根の条件は見ない（公開の窓が別に知らせるのは、選んで直せる部品だけ）。
 */
export function hiddenByLostData(document: Json, location: string, names: ReadonlySet<string> = dataNames(document)): boolean {
  if (!isObject(document)) return false;
  const [root, ...keys] = location.split(".");
  let value: Json | undefined = root === undefined ? undefined : document[root];
  for (const key of keys) {
    value = Array.isArray(value) ? value[Number(key)] : isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
    if (!isObject(value) || typeof value.type !== "string" || !readsLostData(value.visible, names)) continue;
    const shown = resolve(value.visible, { state: document.state ?? null, data: null });
    if (shown === null || shown === false || shown === undefined) return true;
  }
  return false;
}
