// 画面に置いた店の共通のコンポーネントの中も、画面と同じ見方で見る。中身は画面の JSON に無いので、画面だけを見る知らせでは、
// 中の動画・リンク・日付などが動かなくても何も言えない。直す所は、画面に置いた所（そこから中を開ける）。React に触れない。

import { filledBody } from "./component-detach.ts";
import { componentLabel } from "./component-labels.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { isObject, type Json, type JsonObject, objectOf } from "./json.ts";
import { usesOf } from "./linked-uses.ts";
import { walkDocument } from "./release-types.ts";
import type { Leftover } from "./release-leftovers.ts";
import { usedComponents } from "./release.ts";
import { componentName } from "./component-type.ts";

export interface SharedInside {
  name: string;
  /** 画面に置いた所（コンポーネントの中のコンポーネントなら、外側を置いた所。JSON Pointer）。 */
  at: string;
  /** 外側を置いた所のコンポーネントの名前（じかに置いてあれば name と同じ）。 */
  outer: string;
  body: Json;
}

/** [draft] に出ている（隠していない）共通のコンポーネントの中身。その中で使うコンポーネントもたどる。 */
export function sharedInside(draft: Json, library: JsonObject): SharedInside[] {
  const shown = withoutHidden(draft);
  const used = usedComponents([shown], library);
  const placed = [...used].flatMap((name) => {
    const [at] = usesOf(shown, name);
    return at === undefined ? [] : [{ outer: name, at, holds: new Set([name, ...usedComponents([library[name] ?? null], library)]) }];
  });
  return [...used].flatMap((name) => {
    const definition = library[name];
    const place = placed.find(({ outer }) => outer === name) ?? placed.find(({ holds }) => holds.has(name));
    return place === undefined || !isObject(definition) || definition.body === undefined ? [] : [{ name, at: place.at, outer: place.outer, body: definition.body }];
  });
}

/** 中で見つけたことの知らせ。どの画面に置いた何の中か、どこから直すかを添える。[screenLabel] は画面の呼び名。 */
export function insideNote(screen: string, screenLabel: string, { name, at, outer }: SharedInside, text: string): Leftover {
  const label = `「${componentLabel(name)}」`;
  const where = outer === name ? label : `「${componentLabel(outer)}」の中の${label}`;
  return { screen, at, text: `画面「${screenLabel}」に置いた${where}で、${text}（「◆ 使う画面すべてをまとめて直す」で中を開けます）`, inside: { name, text } };
}

/**
 * 画面だけを見る知らせ [find] を、置いた共通のコンポーネントの中にも当てる。同じコンポーネントは、初めに出てきた画面で 1 度だけ言う
 * （直すのは 1 か所なので、置いた画面の数だけ並べない）。
 */
export function insideNotes(
  screens: ReadonlyArray<{ name: string; draft: Json | null }>,
  library: JsonObject,
  labelOf: (name: string) => string,
  find: (screens: ReadonlyArray<{ name: string; draft: Json | null }>) => Leftover[],
): Leftover[] {
  const seen = new Set<string>();
  return screens.flatMap(({ name: screen, draft }) => {
    if (draft === null) return [];
    return sharedInside(draft, library).flatMap((part) => {
      const { name, body } = part;
      if (seen.has(name)) return [];
      seen.add(name);
      const head = `画面「${labelOf(screen)}」`;
      return find([{ name: screen, draft: { version: 1, body } }]).map(({ text, light }) => ({
        ...insideNote(screen, labelOf(screen), part, text.startsWith(head) ? text.slice(head.length).replace(/^(?:に、?|の|は、)\s*/, "") : text),
        ...(light === true ? { light } : {}),
      }));
    });
  });
}

/**
 * コンポーネントの欄に入れた値（リンク先・動画・コードの中身）で動かない所。画面の JSON には欄の値しか無いので、値を中身に入れてから
 * [find] で見る。中身そのものがおかしいもの（値を入れなくても出る知らせ）は言わない。[definitionOf] は画面から見たコンポーネントの定義。
 */
export function filledNotes(
  screens: ReadonlyArray<{ name: string; draft: Json | null }>,
  definitionOf: (draft: Json | null, name: string) => Json | undefined,
  labelOf: (name: string) => string,
  find: (screens: ReadonlyArray<{ name: string; draft: Json | null }>) => Leftover[],
): Leftover[] {
  return screens.flatMap(({ name: screen, draft }) => {
    if (!isObject(draft)) return [];
    const head = `画面「${labelOf(screen)}」`;
    const textsOf = (body: Json): string[] => [...new Set(find([{ name: screen, draft: { version: 1, body } }]).map(({ text }) => (text.startsWith(head) ? text.slice(head.length).replace(/^(?:に、?|の|は、)\s*/, "") : text)))];
    const found: Leftover[] = [];
    walkDocument({ body: withoutHidden(draft.body ?? null) }, {
      node: (node, at) => {
        const name = componentName(node.type);
        const definition = name === null ? undefined : definitionOf(draft, name);
        if (name === null || !isObject(definition) || definition.body === undefined) return;
        const filled = filledBody(definition, objectOf(node.args));
        if (filled === null) return;
        const own = new Set(textsOf(definition.body));
        for (const text of textsOf(filled)) if (!own.has(text)) found.push({ screen, at, text: `${head}の「${componentLabel(name)}」で、${text}` });
      },
    });
    return found;
  });
}
