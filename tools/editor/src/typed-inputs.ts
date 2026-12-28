// お客さんが入れた文字や選んだ答えを、開く画面に渡す（店の中を探す欄・店舗の選択など）。React に触れない。

import { numbered } from "./answers.ts";
import { isObject, type Json, propsOf } from "./json.ts";
import { spokenWords } from "./layer-words.ts";

/** 渡せる入力欄 1 つ。value は、画面へ渡す値に書く式。gives は、何が渡るかの言葉。 */
export interface TypedInput {
  value: string;
  gives: string;
}

/** 式にそのまま書ける置き場所の名前。 */
const PLACE = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;

/** 渡せる種類の呼び名と、答えの言い方。オン・オフは、受け取る画面での使い道が無いので入れない。 */
const KINDS: Readonly<Record<string, readonly [string, string]>> = {
  textField: ["入力欄", "に入れた文字"],
  picker: ["選択肢", "で選んだもの"],
  datePicker: ["日付", "で選んだ日"],
  calendar: ["カレンダー", "で選んだ日"],
  slider: ["スライダー", "で選んだ数"],
};

const off = (value: Json | undefined): boolean => value === undefined || value === null || value === false;

/** 画面の中の、答えを 1 つの値で渡せる入力。同じ置き場所のものは 1 つ。パスワードなどの伏せ字の欄と、範囲・いくつも選ぶもの（値が 1 つでない）は出さない。 */
export function typedInputs(root: Json): TypedInput[] {
  const found: TypedInput[] = [];
  const seen = new Set<string>();
  const names: string[] = [];
  const counts = new Map<string, number>();
  const visit = (value: Json, depth: number): void => {
    if (depth > 256) return;
    if (Array.isArray(value)) return value.forEach((child) => visit(child, depth + 1));
    if (!isObject(value)) return;
    const props = propsOf(value);
    const kind = typeof value.type === "string" && Object.hasOwn(KINDS, value.type) ? KINDS[value.type] : undefined;
    if (kind !== undefined && typeof props.bind === "string" && PLACE.test(props.bind) && off(props.secure) && off(props.range) && off(props.multiple) && !seen.has(props.bind)) {
      seen.add(props.bind);
      const [name, gives] = kind;
      const number = (counts.get(name) ?? 0) + 1;
      counts.set(name, number);
      const words = typeof props.placeholder === "string" && props.placeholder.trim() !== "" && !props.placeholder.includes("${") ? props.placeholder : (spokenWords(value) ?? "");
      const called = words === "" ? `${number} つ目の${name}` : `${name}「${words}」`;
      names.push(called);
      found.push({ value: `\${state.${props.bind}}`, gives: `${numbered(called, names)}${gives}` });
    }
    for (const [key, child] of Object.entries(value)) if (key !== "props" && key !== "state") visit(child as Json, depth + 1);
  };
  visit(root, 0);
  return found;
}
