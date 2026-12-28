// テンプレから置いたまとまり（クーポンのコード・よくある質問など）の呼び名。置いた後も、部品の一覧で選んだ名前で見分けられるように、
// 中の部品の組み方から決める（JSON には印を書かない。組み方が変われば「縦に並べる」などに戻る。枠のあるまとまりは「カード」のまま）。React に触れない。

import type { PartInfo } from "./catalog.ts";
import { isHidingHeader } from "./hiding-header.ts";
import { innerTabsAt } from "./inner-tabs.ts";
import { childrenOf, isObject, type Json, type JsonObject } from "./json.ts";
import { isCard } from "./margin-box.ts";
import { isQuestionItem } from "./question-items.ts";
import { TEMPLATE_PREFIX, TEMPLATES } from "./templates.ts";

/** 中の部品の種類の組み方。同じものが続けば 1 つにまとめる（質問・手順・コマを増やしても同じ）。条件で出すものには ? を付ける。 */
function shapeOf(node: Json): string {
  if (!isObject(node) || typeof node.type !== "string") return "";
  const inner = childrenOf(node).map((child) => `${shapeOf(child)}${isObject(child) && typeof child.visible === "string" ? "?" : ""}`);
  const kept = inner.filter((shape, i) => shape !== inner[i - 1]);
  return kept.length === 0 ? node.type : `${node.type}(${kept.join()})`;
}

/** 丸く切り抜いた写真か。 */
function isRound(image: Json | undefined): boolean {
  const { width, cornerRadius } = isObject(image) && isObject(image.props) ? image.props : {};
  return typeof width === "number" && typeof cornerRadius === "number" && cornerRadius * 2 >= width;
}

/** 組み方だけでは、人が作った枠と見分けられないテンプレの、もう 1 つの目印。 */
const MARKS: Readonly<Record<string, (node: JsonObject) => boolean>> = {
  card: isCard,
  couponCode: (node) => JSON.stringify(node).includes('"type":"copy"'),
  countdown: (node) => JSON.stringify(node).includes("durationParts("),
  // 左の文字と、押せる右の文字（「すべて見る」）。合計と金額のような行とは分ける。
  sectionHeader: (node) => Array.isArray(node.children) && isObject(node.children[2]) && node.children[2].onTap !== undefined,
  // 丸い写真の横の文字。四角い写真なら、商品やお知らせの行。
  profileHeader: (node) => isRound(childrenOf(node)[0]),
};

/** 名前を出さないテンプレ：中が 1 つだけの枠は、余白のための箱と同じ組み方になる。 */
const UNNAMED: ReadonlySet<string> = new Set(["bottomButton"]);

/** テンプレの中の 1 つ分。 */
const PIECES: ReadonlyArray<{ id: string; shape: string; info: PartInfo }> = [
  { id: "faq", shape: "column(row(text,icon),text?,divider)", info: { type: "column", label: "質問と答え", icon: "？", description: "押すと答えが開く質問 1 つ" } },
  { id: "steps", shape: "row(stack(text),column(text))", info: { type: "row", label: "手順", icon: "①", description: "番号の付いた手順 1 つ" } },
];

const NAMED: ReadonlyMap<string, { id: string; info: PartInfo }> = new Map(
  TEMPLATES.filter((template) => !UNNAMED.has(template.id)).map((template) => [shapeOf(template.node), { id: template.id, info: { type: String(template.node.type) as PartInfo["type"], label: template.label, icon: template.icon, description: template.description } }]),
);

const CARD = [...NAMED.values()].find(({ id }) => id === "card")?.info ?? null;
const HEADER = [...NAMED.values()].find(({ id }) => id === "scrollHeader")?.info ?? null;
const QUESTIONS = [...NAMED.values()].find(({ id }) => id === "faq")?.info ?? null;
const TABS = [...NAMED.values()].find(({ id }) => id === "segmentTabs")?.info ?? null;

/** テンプレから置いたまとまりの名前と印。そうでなければ null。 */
export function templateInfo(node: Json): PartInfo | null {
  if (!isObject(node) || (node.type !== "column" && node.type !== "row" && node.type !== "stack")) return null;
  // 画面に重ねたヘッダーは、テンプレから本文を除いた形になる。
  if (isHidingHeader(node)) return HEADER;
  const shape = shapeOf(node);
  const found = NAMED.get(shape);
  if (found !== undefined) return MARKS[found.id]?.(node) === false ? null : found.info;
  // タブは、中身を足すたびに組み方が変わる。タブのボタンと中身がつながっているかで見る。
  if (node.type === "column" && innerTabsAt(node, []) !== null) return TABS;
  const own = childrenOf(node);
  if (own.length > 0 && own.every(isQuestionItem)) return QUESTIONS;
  const piece = PIECES.find((each) => (each.id === "faq" ? isQuestionItem(node) : each.shape === shape));
  if (piece !== undefined) return piece.info;
  // カードは、中にボタンなどを足しても、枠のある 1 枚に見える。
  return isCard(node) && Array.isArray(node.children) && node.children.length > 0 ? CARD : null;
}

/** テンプレから置いたまとまり [node] の、部品の一覧での type（複製したものを、置いたばかりのものと同じに扱う。質問・手順の 1 つ分も、そのテンプレとみなす）。テンプレでなければ null。 */
export function templateTypeOf(node: Json | null): string | null {
  const label = node === null ? undefined : templateInfo(node)?.label;
  const id = label === undefined ? undefined : (TEMPLATES.find((each) => each.label === label) ?? PIECES.find((each) => each.info.label === label))?.id;
  return id === undefined ? null : `${TEMPLATE_PREFIX}${id}`;
}

/** 足すと後ろに置く、出来上がったまとまり（中に余白が無く、入れると端に貼り付く・番号や質問の並びが崩れる）。 */
const WHOLE: ReadonlySet<string> = new Set(["faq", "steps", "countdown"]);

/** 押すと開く質問・番号の付いた手順・カウントダウンの、まとまり全体か。 */
export function isWholeSet(node: Json): boolean {
  if (!isObject(node) || node.type !== "column") return false;
  const found = NAMED.get(shapeOf(node));
  return found !== undefined && WHOLE.has(found.id) && MARKS[found.id]?.(node) !== false;
}
