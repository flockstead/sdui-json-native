// 中に入力欄・画面の中のタブ・押すと開く質問を持つコンポーネントを、同じ画面に 2 つ以上置いた所。定義が 1 つなので置き場所も 1 つで、
// 片方のタブを押すともう片方も切り替わり、片方に打った文字がもう片方にも出る。React に触れない。

import { componentLabel } from "./component-labels.ts";
import { componentsOf } from "./components.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { sharedPlaces } from "./input-bind.ts";
import { escapeToken, isObject, type Json, type JsonObject } from "./json.ts";
import type { Leftover } from "./release-leftovers.ts";
import { componentName } from "./component-type.ts";

const MAX_DEPTH = 128;

/** [value] の中でコンポーネント [name] を使う所（定義の中は見ない）。 */
export function usesOf(value: Json, name: string): string[] {
  const found: string[] = [];
  const visit = (at: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(at)) return at.forEach((child, i) => visit(child, `${path}/${i}`, depth + 1));
    if (!isObject(at)) return;
    if (componentName(at.type) === name) found.push(path);
    for (const [key, child] of Object.entries(at)) if (depth > 0 || key !== "components") visit(child as Json, `${path}/${escapeToken(key)}`, depth + 1);
  };
  visit(value, "", 0);
  return found;
}

/** コンポーネント [name] を画面に 2 つ以上置いていて、中の入力欄・タブが一緒に変わるなら、使う所（そうでなければ空）。 */
export function linkedUses(document: Json, name: string, library: JsonObject = {}): string[] {
  const table = componentsOf(document);
  const definition = Object.hasOwn(table, name) ? table[name] : Object.hasOwn(library, name) ? library[name] : undefined;
  if (!isObject(definition) || sharedPlaces(definition.body ?? null).length === 0) return [];
  const uses = usesOf(document, name);
  return uses.length > 1 ? uses : [];
}

/** 画面ごとに、一緒に変わるコンポーネントを 1 行ずつ。 */
export function linkedComponents(screens: ReadonlyArray<{ name: string; draft: Json | null }>, library: JsonObject, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name: screen, draft }) => {
    if (draft === null) return [];
    const shown = withoutHidden(draft);
    return [...new Set([...Object.keys(componentsOf(shown)), ...Object.keys(library)])].flatMap((name) => {
      const at = linkedUses(shown, name, library)[1];
      return at === undefined ? [] : [{ screen, at, text: `画面「${labelOf(screen)}」の「${componentLabel(name)}」は、中のタブ・ページ送り・押すと開く質問・入力欄が、同じ画面のもう 1 つと一緒に変わります。別々に動かすには、片方を選んで、右の欄の「切り離す」から、ここだけ切り離してください` }];
    });
  });
}
