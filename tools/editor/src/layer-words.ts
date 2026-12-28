// 左の一覧で、同じ種類のまとまり（「縦に並べる」など）が並んだときに添える、中のはじめの文字。React に触れない。

import { dataLabel } from "./arg-labels.ts";
import { readableText } from "./expression-words.ts";
import { childrenOf, isExpression, isObject, isUnseenFiller, type Json, objectOf } from "./json.ts";
import { shownWords } from "./shown-words.ts";
import { joinedSpans } from "./span-texts.ts";
import { NEW_SOURCE, nodeAt, type Path } from "./tree.ts";

const MAX_DEPTH = 32;

/** 場合によって出る部品か（通信できないときの帯・ログインの案内など）。 */
const sometimes = (node: Json): number => (isObject(node) && isExpression(node.visible) ? 1 : 0);

/**
 * [node] の中（上から順）に書いてある文字（文字・ボタンの言葉・画像の説明。番号だけの文字は飛ばす）。
 * 場合によって出る部品の文字は後ろに回す（キャンバスに見えていない文字で呼ぶと、どのまとまりか分からない）。[always] なら、いつも出る文字だけ。
 */
function textsIn(node: Json | undefined, always = false, depth = 0, found: string[] = []): string[] {
  if (!isObject(node) || isUnseenFiller(node) || depth > MAX_DEPTH) return found;
  // コンポーネントは、渡した見出し。
  const props = isObject(node.props) ? node.props : objectOf(node.args);
  for (const key of ["text", "title", "alt"]) {
    const value = props[key];
    if (typeof value === "string" && value.trim() !== "" && !/^\p{Nd}+[.．]?$/u.test(value.trim())) found.push(readableText(key === "text" ? shownWords(node.type, props.format, value) : value));
  }
  const joined = joinedSpans(node)?.trim() ?? "";
  if (joined !== "") found.push(readableText(joined));
  const children = Array.isArray(node.children) ? node.children.filter((child) => !always || sometimes(child) === 0) : [];
  for (const child of children.sort((a, b) => sometimes(a) - sometimes(b))) textsIn(child, always, depth + 1, found);
  return found;
}

/** [node] の中の文字。1 件の形（template）と読み込んだ後の中身（content）も見る。 */
function slotTexts(node: Json | undefined, depth = 0): string[] {
  if (!isObject(node) || isUnseenFiller(node) || depth > MAX_DEPTH) return [];
  const own = textsIn({ ...node, children: [] });
  const children = childrenOf(node);
  return [...own, ...[...children, node.template, node.content].flatMap((child) => slotTexts(child, depth + 1))];
}

/** [nodes] に書いてある文字を 1 行ずつ。無ければ空。 */
export function allWords(nodes: readonly Json[]): string {
  return nodes.flatMap((node) => slotTexts(node)).join("\n");
}

/** [node] の中のはじめの文字。無ければ null。 */
export function firstWords(node: Json): string | null {
  return textsIn(node)[0] ?? null;
}

/** 開発する人が名前（id）を付けたまとまりの、中のはじめの文字（まとまりでない・文字が無い・データで決まる文字だけなら null）。場合によって出る文字（商品の「売り切れ」など）は、いつも出る文字が 1 つも無いときだけ使う。 */
export function nameWords(node: Json): string | null {
  if (!isObject(node) || !Array.isArray(node.children)) return null;
  const always = textsIn(node, true);
  return (always.length > 0 ? always : textsIn(node)).find((text) => !text.startsWith("‹")) ?? null;
}

/** [path] の部品が中身のあるまとまりで、同じ種類が隣に並んでいるとき、見分けるための中のはじめの文字。要らなければ null。 */
export function groupWords(root: Json, path: Path): string | null {
  const step = path[path.length - 1];
  const node = nodeAt(root, path);
  const parent = step?.slot === "children" ? nodeAt(root, path.slice(0, -1)) : null;
  if (node === null || parent === null || !Array.isArray(node.children) || node.children.length === 0 || !Array.isArray(parent.children)) return null;
  const others = parent.children.filter((child, i) => i !== step?.index && isObject(child) && child.type === node.type);
  if (others.length === 0) return null;
  if (isUnseenFiller(node)) return "見えないすき間";
  // 隣と同じ文字（どれも「クーポンコード」で始まるなど）では見分けられないので、違う文字を先に選ぶ。
  const shared = new Set(others.flatMap((other) => textsIn(other)));
  const own = textsIn(node);
  return own.find((text) => !shared.has(text)) ?? own[0] ?? null;
}

/** 「読み込み」に添える、読み込む内容の呼び名（いくつも並ぶと、どれのことか分からない）。読み込みでない・まだ選んでいない・呼び名の無い内容は null。 */
export function loadWords(node: Json): string | null {
  if (!isObject(node) || node.type !== "async" || typeof node.source !== "string" || node.source === NEW_SOURCE) return null;
  const label = dataLabel(node.source);
  return label === node.source ? null : label;
}

/** 文字の出ない部品（設定の行のスイッチ・アイコンだけのボタンなど）に付けた読み上げの名前。同じ種類が並んでも見分けられるように添える。式・まとまり・無いものは null。 */
export function spokenWords(node: Json): string | null {
  if (!isObject(node) || !isObject(node.props) || Array.isArray(node.children)) return null;
  const name = node.props.accessibilityLabel;
  return typeof name === "string" && name.trim() !== "" && !name.includes("${") ? name : null;
}

/** 開発する人が名前（id）を付けた部品に添える言葉。まとまりの中の文字、読み上げの名前（中の部品のものも）、データで決まる文字、一覧の 1 件の中の決まった文字の順。どれも無ければ null（id は運営の人には分からないので使わない）。 */
export function idWords(node: Json): string | null {
  return nameWords(node) ?? spokenIn(node) ?? firstWords(node) ?? slotTexts(node).find((text) => !text.startsWith("‹")) ?? null;
}

/** 部品か、中の部品の、初めの読み上げの名前。式を含む名前（「星 1${…}」）は、式の前まで。 */
function spokenIn(node: Json, depth = 0): string | null {
  if (!isObject(node) || depth > MAX_DEPTH) return null;
  const name = isObject(node.props) ? node.props.accessibilityLabel : undefined;
  const own = typeof name === "string" ? (name.split("${")[0] ?? "").trim() : "";
  if (own !== "") return own;
  for (const child of childrenOf(node)) {
    const words = spokenIn(child, depth + 1);
    if (words !== null) return words;
  }
  return null;
}
