// 画面の JSON の木を、テストから読む小さな道具。
import type { JsonObject } from "../src/json.ts";
import type { Path } from "../src/tree.ts";

/** 子の番号だけで書いた道（`at(0, 2)` は 1 つ目の子の 3 つ目の子）。 */
export const at = (...indexes: number[]): Path => indexes.map((index) => ({ slot: "children", index }));

export const props = (node: JsonObject | undefined): JsonObject => (node?.props ?? {}) as JsonObject;
export const kids = (node: JsonObject | undefined): JsonObject[] => (node?.children ?? []) as JsonObject[];

/** 文字 `text` を持つノードまでの道（外側から）。 */
export function trail(node: JsonObject, text: string): JsonObject[] {
  if (props(node).text === text) return [node];
  for (const child of kids(node)) {
    const found = trail(child, text);
    if (found.length > 0) return [node, ...found];
  }
  return [];
}

/** 中にあるオブジェクトを全部（部品でないもの・template の中も。外側から）。 */
export function objects(value: unknown): JsonObject[] {
  if (value === null || typeof value !== "object") return [];
  const inside = Object.values(value).flatMap(objects);
  return Array.isArray(value) ? inside : [value as JsonObject, ...inside];
}

/** 中にある、type を持つもの（部品とアクション）を全部。 */
export const nodes = (value: unknown): JsonObject[] => objects(value).filter((object) => typeof object.type === "string");

/** 中にある `text` の文字を全部（`props.text` も `spans` の中も）。 */
export const texts = (value: unknown): string[] => objects(value).flatMap(({ text }) => (typeof text === "string" ? [text] : []));
