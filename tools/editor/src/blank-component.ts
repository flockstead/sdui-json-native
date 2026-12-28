// 置いたばかりで文字がまだ空のコンポーネント（見出しも文も空のお知らせなど）を見分ける。
// 空のままだと、キャンバスでは高さが無くなって見えず、公開してもお客さんには空の箱が出る。React に触れない。

import { argLabel } from "./arg-labels.ts";
import { declaredArgs } from "./components.ts";
import { isUnchosenMedia } from "./sample-media.ts";
import { isObject, type Json, type JsonObject, objectOf, put, visitObjects } from "./json.ts";
import { componentName } from "./component-type.ts";

/** 定義の中で、文字としてそのまま出す引数（`"text": "${args.title}"`）の名前。 */
function textArgs(definition: Json | undefined): string[] {
  const declared = declaredArgs(definition);
  const found = new Set<string>();
  const stack: Json[] = isObject(definition) && definition.body !== undefined ? [definition.body] : [];
  while (stack.length > 0) {
    const value = stack.pop() as Json;
    if (Array.isArray(value)) stack.push(...value);
    else if (isObject(value)) {
      const props = value.props;
      if (isObject(props)) {
        for (const text of [props.text, props.title]) {
          const key = typeof text === "string" ? /^\$\{\s*args\.(\w+)\s*\}$/.exec(text)?.[1] : undefined;
          if (key !== undefined && Object.hasOwn(declared, key)) found.add(key);
        }
      }
      stack.push(...(Object.values(value) as Json[]));
    }
  }
  return Object.keys(declared).filter((key) => found.has(key));
}

/**
 * 定義の中で、いつも出る写真・動画の URL にそのまま使う引数（`"url": "${args.image}"`）の名前。写真か、その外側に visible が
 * あるものは、写真なしでも使えるように作ってあることがあるので数えない。中のコンポーネントへさらに渡すものも見ない。
 */
function mediaArgs(definition: Json | undefined): string[] {
  const declared = declaredArgs(definition);
  const found = new Set<string>();
  if (isObject(definition) && definition.body !== undefined) {
    visitObjects(definition.body, (node) => {
      if (node.visible !== undefined && node.visible !== null) return false;
      if ((node.type !== "image" && node.type !== "video") || !isObject(node.props) || typeof node.props.url !== "string") return;
      const key = /^\$\{\s*args\.(\w+)\s*\}$/.exec(node.props.url)?.[1];
      if (key !== undefined && Object.hasOwn(declared, key)) found.add(key);
    });
  }
  return [...found];
}

/** コンポーネントに渡す写真・動画のうち、まだ選んでいないもの（渡していなければもとの値で見る）の数。 */
export function unchosenMediaArgs(definition: Json | undefined, use: JsonObject): number {
  const given = objectOf(use.args);
  const declared = declaredArgs(definition);
  return mediaArgs(definition).filter((key) => isUnchosenMedia((Object.hasOwn(given, key) ? given[key] : declared[key]) ?? undefined)).length;
}

/** 見出しの文字（読み上げで見出しにしたもの）[props] が、空の引数をそのまま出すだけなら、その欄の呼び名。見出しだけが空の棚は、欄に気づかないまま公開しやすい。 */
export function blankHeading(props: JsonObject, args: Json | undefined): string | null {
  const key = props.accessibilityHeading === true && typeof props.text === "string" ? /^\$\{\s*args\.(\w+)\s*\}$/.exec(props.text)?.[1] : undefined;
  if (key === undefined || !isObject(args)) return null;
  const value = Object.hasOwn(args, key) ? args[key] : undefined;
  return typeof value === "string" && value.trim() === "" ? argLabel(key) : null;
}

/** 文字の引数がどれも空（渡していなければもとの値で見る）なら、欄の呼び名を入れた引数（見本に薄く出す）。1 つでも書いてあれば null。 */
export function blankTexts(definition: Json | undefined, use: JsonObject): JsonObject | null {
  const keys = textArgs(definition);
  const given = objectOf(use.args);
  const declared = declaredArgs(definition);
  const empty = (value: Json | undefined) => value === undefined || value === null || (typeof value === "string" && value.trim() === "");
  if (keys.length === 0 || !keys.every((key) => empty(Object.hasOwn(given, key) ? given[key] : declared[key]))) return null;
  const out: JsonObject = {};
  for (const key of keys) put(out, key, argLabel(key));
  return out;
}

/** 文字がまだ空のコンポーネントを、使っている所ごとに名前と場所（JSON Pointer）で（画面の中の順）。[definitionOf] は名前から定義を引く。 */
export function blankComponents(document: Json | null, definitionOf: (name: string) => Json | undefined): Array<{ name: string; at: string }> {
  const found: Array<{ name: string; at: string }> = [];
  const visit = (node: JsonObject, at: string): void => {
    const name = componentName(node.type);
    if (name !== null && blankTexts(definitionOf(name), node) !== null) found.push({ name, at });
  };
  if (document !== null) visitObjects(document, visit, (key) => key !== "components");
  return found;
}
