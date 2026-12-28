// お客さんがスイッチ・選択肢で選んだ答えで、ほかの部品を出し分ける（「ギフト包装」をオンにしたら説明を出す、店舗を選んだらその案内を出すなど）。
// 条件は「出す期間」とつなげられる形（period.ts の rest）で書く。React に触れない。

import { valueAt } from "./array-functions.ts";
import { pickerOptionPath } from "./explore-inputs.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { isObject, type Json, type JsonObject, visitObjects } from "./json.ts";
import { spokenWords } from "./layer-words.ts";
import { periodOf, visibleOf } from "./period.ts";
import type { Leftover } from "./release-leftovers.ts";

/** 選べる条件 1 つ。rest は式の中身。 */
export interface AnswerChoice {
  /** 答えを書く置き場所。 */
  bind: string;
  rest: string;
  label: string;
}

/** 出す条件の選び直しの案内。見出しは右の欄（DesignPanel.tsx・ComponentPanel.tsx の「出す期間・…」）と同じ言葉。 */
export const PICK_AGAIN = "右の「出す期間…」を開いて、「いつ出すか」を選び直してください";

const PLACE = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;
const PICKED = /^state\.([\w.]+) == ('(?:[^'\\]|\\.)*'|-?\d+(?:\.\d+)?)$/;

const literal = (value: string | number): string => (typeof value === "number" ? String(value) : `'${value.replace(/[\\']/g, (c) => `\\${c}`)}'`);
const plain = (value: Json | undefined): string | null => (typeof value === "string" && value.trim() !== "" && !value.includes("${") ? value : null);

const bindOf = (node: JsonObject): string | null => (isObject(node.props) && typeof node.props.bind === "string" && PLACE.test(node.props.bind) ? node.props.bind : null);

/** そのまま書いた選択肢の値と呼び名。データで決まるなら null。 */
function optionsOf(node: JsonObject): Array<{ value: string | number; label: string }> | null {
  const options = isObject(node.props) ? node.props.options : undefined;
  if (!Array.isArray(options)) return null;
  const props = node.props as JsonObject;
  const [valueKey, labelKey] = [pickerOptionPath(props, "valueKey"), pickerOptionPath(props, "labelKey")];
  return options.flatMap((option) => {
    const value = valueAt(option, valueKey);
    if (!isObject(option) || (typeof value !== "string" && !(typeof value === "number" && Number.isFinite(value)))) return [];
    return [{ value, label: plain(valueAt(option, labelKey)) ?? String(value) }];
  });
}

/** 呼び名 [name] に、[names]（自分までの呼び名）の中で同じものの何番目かを添える。1 つ目はそのまま。 */
export function numbered(name: string, names: readonly string[]): string {
  const count = names.filter((other) => other === name).length;
  return count < 2 ? name : `${name}（${count} つ目）`;
}

/** 画面 [root] のスイッチ・選択肢で選べる条件。[node] の中にあるもの（自分が出ないと選べない）は出さない。 */
export function answerChoices(root: Json, node: Json = null): AnswerChoice[] {
  const inside = new Set<string>();
  visitObjects(node, (part) => {
    const bind = bindOf(part);
    if (bind !== null) inside.add(bind);
  });
  const found: AnswerChoice[] = [];
  const seen = new Set<string>();
  const count = { toggle: 0, picker: 0 };
  // 置いたままの案内（「選んでください」）などで呼び名が同じになるものは、上から何番目かを添える。
  const names: string[] = [];
  visitObjects(root, (part) => {
    if (part.type !== "toggle" && part.type !== "picker") return;
    const bind = bindOf(part);
    if (bind === null) return;
    const number = ++count[part.type];
    if (seen.has(bind)) return;
    seen.add(bind);
    const props = part.props as JsonObject;
    const kind = part.type === "toggle" ? "スイッチ" : "選択肢";
    const words = plain(part.type === "toggle" ? props.label : props.placeholder) ?? spokenWords(part);
    const base = words === null ? `${number} つ目の${kind}` : `${kind}「${words}」`;
    names.push(base);
    const name = numbered(base, names);
    if (inside.has(bind)) return;
    if (part.type === "toggle") {
      found.push({ bind, rest: `state.${bind} == true`, label: `${name}がオンのとき` }, { bind, rest: `state.${bind} != true`, label: `${name}がオフのとき` });
      return;
    }
    const options = optionsOf(part);
    if (options === null) return;
    for (const { value, label } of options) {
      const rest = `state.${bind} == ${literal(value)}`;
      if (!found.some((other) => other.rest === rest)) found.push({ bind, rest, label: `${name}で「${label}」を選んだとき` });
    }
    found.push({ bind, rest: `state.${bind} == null`, label: `${name}をまだ選んでいないとき` });
  });
  return found;
}

/** 部品に付けた条件が、答えで出し分けるものなら、その条件。条件が無ければ ""、ほかの形（開発する人が書いた条件など）は null。 */
export function answerOf(visible: Json | undefined, choices: ReadonlyArray<Pick<AnswerChoice, "rest">>): string | null {
  const period = periodOf(visible);
  if (period === null) return null;
  const rest = period.rest ?? "";
  return rest === "" || choices.some((choice) => choice.rest === rest) ? rest : null;
}

/** 答えの条件を付け替えた visible（出す期間は残す）。"" で外す。 */
export function withAnswer(visible: Json | undefined, rest: string): Json | undefined {
  const period = periodOf(visible);
  return period === null ? visible : visibleOf({ ...period, rest: rest === "" ? null : rest });
}

/** [draft] の選択肢が書く置き場所ごとの、選べる値（式の書き方）。ほかの部品や手順も書くなど、どの値になるか分からなければ null。 */
function pickedValues(draft: Json): Map<string, Set<string> | null> {
  const values = new Map<string, Set<string> | null>();
  visitObjects(draft, (node) => {
    const bind = bindOf(node);
    if (bind !== null) {
      const own = node.type === "picker" ? optionsOf(node) : null;
      const known = values.get(bind);
      values.set(bind, own === null || known === null ? null : new Set([...(known ?? []), ...own.map(({ value }) => literal(value))]));
    }
    if (node.type === "setState" && typeof node.path === "string") values.set(node.path, null);
  });
  return values;
}

/** 出す条件 [visible] が、もう無い選択肢を選んだときか。[values] は pickedValues の答え。 */
function picksLost(visible: Json | undefined, values: ReadonlyMap<string, Set<string> | null>): boolean {
  const match = PICKED.exec(periodOf(visible)?.rest ?? "");
  const known = match === null ? null : values.get(match[1] as string);
  return known !== undefined && known !== null && !known.has(match?.[2] as string);
}

/** 出す条件が、画面 [root] にもう無い選択肢を選んだときか。 */
export const picksLostOption = (visible: Json | undefined, root: Json): boolean => picksLost(visible, pickedValues(withoutHidden(root)));

/** もう無い選択肢を選んだときだけ出る部品（どれを選んでも出ない）の知らせ。 */
export function lostAnswers(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name: screen, draft: written }) => {
    if (written === null) return [];
    const draft = withoutHidden(written);
    const values = pickedValues(draft);
    const found: Leftover[] = [];
    visitObjects(draft, (node, at) => {
      if (typeof node.type !== "string" || !picksLost(node.visible, values)) return;
      found.push({ screen, at, text: `画面「${labelOf(screen)}」に、もう無い選択肢を選んだときだけ出る部品があります（お客さんには出ません）。${PICK_AGAIN}` });
    });
    return found;
  });
}
