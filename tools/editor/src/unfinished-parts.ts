// 置いたままで仕上がっていない部品（見本の文字・空の文字・選んでいない写真・動きの無いボタン）を、部品ごとに 1 つにまとめる。
// 理由ごとに並べると、作っている途中の画面で、同じ部品が何行にも出る。React に触れない。

import { numbered } from "./answers.ts";
import { componentLabel } from "./component-labels.ts";
import type { Fix } from "./fix-field.ts";

/** 足りないもの。先に書いたものから直す。 */
const LACKS = [
  { key: "words", text: "文字が置いたときのまま", fix: "words" },
  { key: "blank", text: "文字がまだ空", fix: "words" },
  { key: "media", text: "写真か動画をまだ選んでいない", fix: "media" },
  { key: "tap", text: "タップしても何も起きない", fix: "tap" },
  { key: "route", text: "タップすると移る画面をまだ選んでいない", fix: "route" },
] as const satisfies ReadonlyArray<{ key: string; text: string; fix: Fix }>;
export type Lack = (typeof LACKS)[number]["key"];

export interface UnfinishedPart {
  screen: string;
  at: string;
  /** 部品の呼び名（同じ名前には何番目かを添える）。 */
  place: string;
  /** 初めに直す欄。 */
  fix: Fix;
  lacks: readonly Lack[];
  /** 足りないもの 1 つずつの印（出ている版と比べる。書き方は findingKey）。 */
  keys: readonly string[];
}

/** 足りないもの 1 つの印。まとめ方が変わっても同じものと分かるように、理由と呼び名だけで決める（写真は呼び名が無いので、枚数で比べる）。 */
export const findingKey = (lack: Lack, name: string): string => `${lack}:${name}`;

/** 見つけたもの。words は見える文字、idle は呼び名、media は場所だけを持つ。 */
export interface UnfinishedFound {
  words: ReadonlyArray<{ text: string; at: string }>;
  blanks: ReadonlyArray<{ name: string; at: string }>;
  media: readonly string[];
  idle: ReadonlyArray<{ origin: string; at: string }>;
}

/** 部品ごとにまとめる。順は、文字・写真・動きの見つかった順。 */
export function unfinishedParts(screen: string, { words, blanks, media, idle }: UnfinishedFound): UnfinishedPart[] {
  const parts = new Map<string, { name: string; lacks: Set<Lack>; keys: string[] }>();
  const add = (at: string, lack: Lack, name: string): void => {
    const part = parts.get(at) ?? { name, lacks: new Set(), keys: [] };
    parts.set(at, part);
    part.lacks.add(lack);
    part.keys.push(findingKey(lack, lack === "media" ? "" : name));
    // 「ボタン「続ける」」のように種類の付いた呼び名があれば、そちらを使う。
    if (lack === "tap") part.name = name;
  };
  for (const { text, at } of words) add(at, "words", text);
  for (const { name, at } of blanks) add(at, "blank", `◆ ${componentLabel(name)}`);
  for (const at of media) add(at, "media", "写真・動画");
  for (const { origin, at } of idle) add(at, "tap", origin);
  const names = [...parts.values()].map(({ name }) => name);
  return [...parts].map(([at, { lacks, keys }], i) => ({ screen, at, place: numbered(names[i] ?? "", names.slice(0, i + 1)), fix: LACKS.find(({ key }) => lacks.has(key))?.fix ?? "words", lacks: [...lacks], keys }));
}

/** まとめた 1 行の文（何か所あるかは、並べる側が添える）。 */
export function unfinishedText(parts: readonly UnfinishedPart[]): string {
  const why = LACKS.filter(({ key }) => parts.some(({ lacks }) => lacks.includes(key))).map(({ text }) => text).join("・");
  return parts.length === 1 && parts[0] !== undefined ? `${parts[0].place} は、まだ仕上がっていません（${why}）` : `まだ仕上がっていない所があります（${why}）`;
}
