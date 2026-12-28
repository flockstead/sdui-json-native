// 余白だけの箱：地や枠のある部品（ボタン・入力欄）を画面の端から離すために、外側に置く column（placing.ts が作る）。
// 運営の人にはボタン 1 つに見えるので、消す・動かす・複製する・後ろに足すときは、箱と中の部品をひとまとまりで扱う。React に触れない。

import { unstrewn } from "./confetti-page.ts";
import { outermost } from "./group.ts";
import { withoutHeader } from "./hiding-header.ts";
import { withOwnBinds } from "./input-bind.ts";
import { innerTabIndex, innerTabsAt, withInnerTab, withoutInnerTab } from "./inner-tabs.ts";
import { childrenOf, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { questionItemAt } from "./question-items.ts";
import { duplicatedGroup } from "./repeated-group.ts";
import { duplicatedTiles, evenTiles } from "./tile-rows.ts";
import { withLineBetween, withoutSpareLine } from "./lined-rows.ts";
import { acrossPlaces } from "./place-moves.ts";
import { dropTarget, duplicateAt, insertAt, nodeAt, removeAt, samePath, treeRows, updateAt, type Drop, type Path, type TreeRow } from "./tree.ts";
import { componentName } from "./component-type.ts";

/** 余白を自分の内側に取る部品（地や枠があるもの・決まった大きさで描くもの。padding では端から離れないか、絵が縮む）。外側に余白だけの箱を置く。 */
export const BOXED: ReadonlySet<string> = new Set(["button", "textField", "toggle", "picker", "datePicker", "slider", "progress", "qrCode", "barcode"]);

/** 枠か塗りのある、角の丸いまとまり（テンプレのカードなど）。ボタンと同じく、余白は外側に取る。 */
export function isCard(node: Json | undefined): boolean {
  if (!isObject(node) || node.type !== "column" || !isObject(node.props)) return false;
  const { border, background, cornerRadius } = node.props;
  const set = (value: Json | undefined): boolean => value !== undefined && value !== null;
  return set(cornerRadius) && (set(border) || set(background));
}

/** 画面の端との間（左右）と、前後の部品との間（上下）。余白だけの箱に付ける。 */
export const EDGE: JsonObject = { horizontal: 16, vertical: 8 };

/** 余白だけの箱が持ってよい props。塗りも枠線も無いので、角丸は書いてあっても見えない。 */
const BOX_PROPS: ReadonlySet<string> = new Set(["padding", "width", "height", "alignment", "cornerRadius"]);

/** 余白だけの箱が持ってよいキー。読み込み・動き・名前などを持つ枠は、消したり隠したりすると役目まで失うので、箱とみなさない。 */
const BOX_KEYS: ReadonlySet<string> = new Set(["type", "props", "children", "visible", "transition"]);

/**
 * 余白だけの箱か（ボタン・入力欄・コードが 1 つだけ入り、余白と寄せ方のほかに何も決めていない column）。
 * 人が並べるために作った枠（間隔 spacing を持つ）は、店のコンポーネント・カード・ページ送りが 1 つだけ入っていても箱とみなさない。
 */
export function isMarginBox(node: Json | null): boolean {
  if (!isObject(node) || node.type !== "column" || !isObject(node.props) || !isObject(node.props.padding)) return false;
  if (!Array.isArray(node.children) || node.children.length !== 1) return false;
  // 上だけの余白は、重ねたヘッダーの下を空ける枠（hiding-header.ts）。箱とみなすと、中のボタンを消したときに本文の枠ごと消える。
  if (Object.keys(node.props.padding).join() === "top") return false;
  const child = node.children[0];
  if (!isObject(child) || typeof child.type !== "string" || !Object.keys(node.props).every((key) => BOX_PROPS.has(key))) return false;
  if (BOXED.has(child.type)) return true;
  return node.props.width === "fill" && Object.keys(node).every((key) => BOX_KEYS.has(key)) && (componentName(child.type) !== null || child.type === "pager" || isCard(child));
}

/** エディタが置いたままの余白か。 */
const sameEdge = (box: JsonObject | null): boolean => isObject(box?.props) && isObject(box.props.padding) && box.props.padding.horizontal === EDGE.horizontal && box.props.padding.vertical === EDGE.vertical;

/** ひとまとまりで扱うときのパス。余白だけの箱の中の部品なら箱、ほかはそのまま。 */
export function unitPath(root: Json, path: Path): Path {
  // 根が箱のときは、箱ごと動かせないのでそのまま。
  if (path.length < 2) return path;
  const parent = path.slice(0, -1);
  // 一覧の 1 件の形（template）・読み込みの中身（content）など、部品が 1 つしか入らない所の箱は、消すと枠ごと無くなるので箱で扱わない。
  if (parent[parent.length - 1]?.index === undefined) return path;
  const box = nodeAt(root, parent);
  if (!isMarginBox(box)) return path;
  // スクロールの中身がこの枠 1 つだけなら、画面の本文の枠。中の部品と一緒に消すと、本文の余白まで無くなる。
  const outer = nodeAt(root, parent.slice(0, -1));
  const body = outer?.type === "scroll" && Array.isArray(outer.children) && outer.children.length === 1 && !BOXED.has(String(nodeAt(root, path)?.type)) && !sameEdge(box);
  return body ? path : parent;
}

/** `unitPath` の逆。余白だけの箱なら中の部品、ほかはそのまま（動かした後に選ぶもの）。 */
export function innerPath(root: Json, path: Path): Path {
  return isMarginBox(nodeAt(root, path)) ? [...path, { slot: "children", index: 0 }] : path;
}

/** 左の一覧の行。余白だけの箱は出さず、中の部品の 1 行にまとめる（その下の段も 1 つ浅くする）。箱に動きがあれば、直せるように残す。 */
export function layerRows(root: Json): TreeRow[] {
  const boxes: Path[] = [];
  return treeRows(root).flatMap((row) => {
    const step = row.path.at(-1);
    const box = nodeAt(root, row.path);
    const inner = innerPath(root, row.path);
    if (step?.index !== undefined && inner !== row.path && unitPath(root, inner) !== inner && (box?.onTap === undefined || isButtonMargin(box))) {
      boxes.push(row.path);
      return [];
    }
    const above = boxes.filter((path) => path.length < row.path.length && samePath(path, row.path.slice(0, path.length))).length;
    return [{ ...row, depth: row.depth - above }];
  });
}

/**
 * レイヤーで [selected]（最後に押した部品が最後）を選んでいて、Shift を押しながら行 [path] を押したときに選ぶ部品。同じ枠に並んでいれば、間も全部
 * （区切りをまとめて消すのに、1 つずつ押さなくてよいように）。同じ枠に無い・もう選んである行なら null（その 1 つだけを足す・外す）。
 */
export function rangeTo(root: Json, selected: readonly Path[], path: Path): Path[] | null {
  const last = selected.at(-1);
  if (last === undefined || selected.some((one) => samePath(one, path))) return null;
  const [from, to] = [unitPath(root, last), unitPath(root, path)];
  const [a, b] = [from.at(-1), to.at(-1)];
  if (a?.index === undefined || b?.index === undefined || a.slot !== b.slot || !samePath(from.slice(0, -1), to.slice(0, -1))) return null;
  const between: Path[] = [];
  for (let index = Math.min(a.index, b.index) + 1; index < Math.max(a.index, b.index); index++) between.push(innerPath(root, [...from.slice(0, -1), { slot: a.slot, index }]));
  return [...selected, ...between.filter((one) => !selected.some((other) => samePath(one, other))), path];
}

/** 左の一覧の行 [path] に落としたときの置き場所。余白だけの箱の中の部品の前後なら、箱の前後（箱の中に入れると、余白まで一緒に使ってしまう）。 */
export function layerDrop(root: Json, path: Path, ratio: number): Drop {
  const drop = dropTarget(root, path, ratio);
  const unit = unitPath(root, path);
  const step = unit.at(-1);
  if (drop === null || unit === path || step?.index === undefined || !samePath(drop.parent, unit)) return drop;
  return { parent: unit.slice(0, -1), slot: step.slot, index: step.index + (drop.index > 0 ? 1 : 0) };
}

const hasTap = ({ onTap }: JsonObject): boolean => (onTap ?? null) !== null && !(Array.isArray(onTap) && onTap.length === 0);

/** ボタンだけが入った余白の箱で、まだ動きが付いていないもの。タップはボタンが受けるので、箱に動きを付けても働かない。 */
export function isButtonMargin(node: Json | null): boolean {
  if (!isMarginBox(node)) return false;
  const [child] = childrenOf(node);
  return !hasTap(node as JsonObject) && isObject(child) && child.type === "button";
}

/** タップできる枠が 1 つだけ入った、自分は動かない枠か（◆ のボタンを切り離したものなど）。 */
function wrapsTap(node: Json | null): boolean {
  if (!isObject(node) || !["column", "row", "stack"].includes(String(node.type)) || hasTap(node)) return false;
  const [child, ...rest] = childrenOf(node);
  return rest.length === 0 && isObject(child) && hasTap(child);
}

/** タップしたときの動きを付ける部品。ボタンのまわりの余白の箱・タップできる枠を 1 つだけ入れた枠なら中のもの、ほかはそのまま（箱にもう動きがあれば、直せるように箱）。 */
export function tapPath(root: Json, path: Path): Path {
  const node = nodeAt(root, path);
  if (isButtonMargin(node)) return innerPath(root, path);
  return wrapsTap(node) ? [...path, { slot: "children", index: 0 }] : path;
}

/** 枠でまとめるときのパス。いくつも選んでいれば、余白だけの箱ごとまとめる（ボタンと文字は、箱の分だけ深さが違う）。 */
export function groupPaths(root: Json, paths: readonly Path[]): Path[] {
  return paths.length > 1 ? paths.map((path) => unitPath(root, path)) : [...paths];
}

type Edited = { root: JsonObject; path: Path } | null;

/** 動かした・複製したもののうち、もとと同じ深さのもの（箱の中を選んでいたなら中）を選ぶ。 */
function selected(edited: Edited, path: Path, unit: Path): Edited {
  return edited === null || unit === path ? edited : { root: edited.root, path: innerPath(edited.root, edited.path) };
}

/** 複製してすぐ後ろに置く（余白だけの箱ごと）。画面の中のタブのボタンは、中身ごと写して別のタブにする。 */
export function duplicateUnit(root: Json, path: Path, components: readonly Json[] = []): Edited {
  const tabs = innerTabsAt(root, path);
  const tab = tabs === null ? -1 : innerTabIndex(tabs, path);
  // 上限まであって写せないときも、ボタンだけは写さない（中身の無い、2 つ目の同じタブになる）。
  if (tabs !== null && tab >= 0) return withInnerTab(root, tabs, tab, true, components);
  const unit = unitPath(root, path);
  return selected(duplicateAt(root, unit, components), path, unit);
}

/** タップできるカードの中身が写真 1 枚と文字 1 つだけなら、その 2 つの種類と場所。 */
function photoCaption(root: Json, path: Path): Path[] | null {
  const card = nodeAt(root, path);
  if (card === null || !hasTap(card)) return null;
  const parts = treeRows(card).filter(({ type }) => !["column", "row", "stack", "spacer"].includes(type));
  return parts.length === 2 && ["image", "text"].every((type) => parts.some((part) => part.type === type)) ? parts.map((part) => [...path, ...part.path]) : null;
}

/** 「写真＋名前」のカードが並ぶ所（カテゴリなど）で、写真か名前だけを選んでいるときの、そのカード。無ければ null。 */
function captionedCard(root: Json, path: Path): Path | null {
  for (let length = path.length - 1; length > 0; length--) {
    const card = path.slice(0, length);
    const parts = photoCaption(root, card);
    if (parts === null) continue;
    const row = card.slice(0, -1);
    const alike = childrenOf(nodeAt(root, row) ?? {}).filter((_, index) => photoCaption(root, [...row, { slot: "children", index }]) !== null);
    return alike.length > 1 && parts.some((part) => samePath(part, path)) ? card : null;
  }
  return null;
}

/** 選んだ部品を複製する。質問と答えのように組でくり返す所なら、組ごと。並んだ「写真＋名前」のカードの写真か名前なら、カードごと。区切り線で並ぶ行なら、写しとの間にも線を足す。何枚かずつ段に並べたタイルなら、段の枚数をそろえる（日時で入れ替わる次のものを作るときは、線が余るので duplicateUnit を使う）。 */
export function copyUnit(root: Json, path: Path, components: readonly Json[] = []): Edited {
  const group = duplicatedGroup(root, path, components);
  if (group !== null) return group;
  // 質問の文・答えだけを写すと、1 つの答えが 2 つの質問で開く。
  const item = questionItemAt(root, path);
  if (item !== null && item.length < path.length) return copyUnit(root, item, components);
  const card = captionedCard(root, path);
  if (card !== null) return copyUnit(root, card, components);
  const copied = duplicateUnit(root, path, components);
  const unit = unitPath(root, path);
  return copied === null ? null : (selected(withLineBetween(root, unit, copied.root) ?? evenTiles(root, unit, copied.root, 1), path, unit) ?? copied);
}

/**
 * いくつも複製して、いちばん後ろのもののすぐ後ろに、同じ順で並べる（余白だけの箱ごと）。
 * 何枚かずつ段に並べたタイルなら、段の枚数をそろえる。ほかの、別々の枠の中にあれば null（どこに並べるかが決まらない）。
 */
export function duplicateUnits(root: JsonObject, paths: readonly Path[], components: readonly Json[] = []): { root: JsonObject; paths: Path[] } | null {
  const outer = outermost(root, paths.map((path) => unitPath(root, path)));
  return duplicatedTiles(root, outer, (from, node) => withOwnBinds(from, node, { inputsOnly: true, components })) ?? duplicateRow(root, outer, components) ?? acrossPlaces(root, outer, (from, units) => (isObject(from) ? duplicateRow(from, units, components) : null));
}

function duplicateRow(root: JsonObject, units: readonly Path[], components: readonly Json[]): { root: JsonObject; paths: Path[] } | null {
  const last = units[units.length - 1];
  const step = last?.[last.length - 1];
  if (last === undefined || step?.index === undefined) return null;
  const parent = last.slice(0, -1);
  if (!units.every((unit) => samePath(unit.slice(0, -1), parent) && unit[unit.length - 1]?.slot === step.slot)) return null;
  let next = root;
  let after = last;
  const copies: Path[] = [];
  for (const unit of units) {
    const node = nodeAt(next, unit) as JsonObject;
    const placed = insertAt(next, parent, step.slot, (after.at(-1)?.index ?? 0) + 1, withOwnBinds(next, structuredClone(node), { inputsOnly: true, components }));
    if (placed === null) return null;
    // 線で区切って並ぶ同じ種類の行なら、間にも線を足す。
    const lined = nodeAt(next, after)?.type === node.type ? withLineBetween(next, after, placed.root) : null;
    next = lined?.root ?? placed.root;
    after = lined?.path ?? placed.path;
    copies.push(after);
  }
  return { root: next, paths: copies.map((path) => innerPath(next, path)) };
}

/**
 * 消す（余白だけの箱ごと）。path は、消した後に選ぶ所: 同じ並びの次の部品（最後を消したら前の部品）、無ければ親。
 * 並びが残っているのに親を選ぶと、続けて消したときに、画面の中身を包む枠ごと全部消えてしまう。
 */
export function removeUnit(root: Json, path: Path): Edited {
  // 画面の中のタブのボタンは、中身ごと外す（中身だけが残ると、どのタブからも出ないのに気づけない）。
  const tabs = innerTabsAt(root, path);
  const tab = tabs === null ? -1 : innerTabIndex(tabs, path);
  const cut = tabs === null || tab < 0 ? null : withoutInnerTab(root, tabs, tab);
  if (tabs !== null && cut !== null) {
    // 隣のタブを選ぶ（まとまりを選ぶと、続けて消したときに全部のタブが消える）。
    const next = [...path.slice(0, -1), { slot: "children", index: Math.min(tab, tabs.tabs.length - 2) }];
    return { root: cut, path: innerTabsAt(cut, next) === null ? tabs.group : next };
  }
  const unit = unitPath(root, path);
  // 隠れるヘッダーを消したら、本文のスクロールだけの画面に戻す。
  const outer = unit.slice(0, -1);
  const stack = unit.length > 0 && unit[unit.length - 1]?.index === 1 ? nodeAt(root, outer) : null;
  const plain = stack === null ? null : withoutHeader(stack as Json);
  if (plain !== null) {
    const unwrapped = updateAt(root, outer, () => plain);
    if (unwrapped !== null) return { root: unwrapped, path: outer };
  }
  const removed = removeAt(root, unit);
  if (removed === null) return null;
  // 画面に重ねた紙吹雪を消したら、重ねるための枠も外す。
  const bare = unstrewn(nodeAt(root, outer) as Json, nodeAt(removed.root, outer) as Json);
  const freed = bare === null ? null : updateAt(removed.root, outer, () => bare);
  if (freed !== null) return { root: freed, path: outer };
  const parent = unit.slice(0, -1);
  const step = unit[unit.length - 1];
  const siblings = nodeAt(removed.root, parent)?.children;
  if (step?.slot !== "children" || step.index === undefined || !Array.isArray(siblings) || siblings.length === 0) return { root: removed.root, path: parent };
  return { root: removed.root, path: [...parent, { slot: "children", index: Math.min(step.index, siblings.length - 1) }] };
}

/** 選んだ部品を消す。区切り線で並ぶ行なら、余った線も外す。何枚かずつ段に並べたタイルなら、後ろから詰める（置いた物を外して元に戻すときは、線が変わらないよう removeUnit を使う）。 */
export function deleteUnit(root: Json, path: Path): Edited {
  const removed = removeUnit(root, path);
  const unit = unitPath(root, path);
  const even = removed === null ? null : evenTiles(root, unit, removed.root, 0);
  if (even !== null) return even;
  if (removed === null || removed.path.length !== unit.length) return removed;
  const tidy = withoutSpareLine(root, unit, removed.root);
  if (tidy === removed.root) return removed;
  const parent = unit.slice(0, -1);
  const last = childrenOf(nodeAt(tidy, parent) ?? {}).length - 1;
  return { root: tidy, path: [...parent, { slot: "children", index: Math.min(unit[unit.length - 1]?.index ?? 0, last) }] };
}

/** 並べるためだけの枠か（地・枠線・動き・名前などを持たない column・row）。中身が無くなると、余白だけが残る。 */
export const isPlainFrame = (node: Json | null): boolean =>
  isObject(node) && (node.type === "column" || node.type === "row") && Object.keys(node).every((key) => ["type", "props", "children"].includes(key)) && Object.keys(propsOf(node)).every((key) => ["padding", "width", "alignment", "spacing"].includes(key));

/** まとめて消す部品 [units] のうち、消すと空になる並べるだけの枠があれば、枠ごとにする。ほかの部品と並んでいない枠（画面の中身を入れる枠など）は残す。 */
export function withEmptiedFrames(root: Json, units: readonly Path[]): Path[] {
  const frame = units.map((unit) => unit.slice(0, -1)).find((parent) => {
    const children = childrenOf(nodeAt(root, parent) ?? {});
    const [step, beside] = [parent.at(-1), childrenOf(nodeAt(root, parent.slice(0, -1)) ?? {})];
    return step?.slot === "children" && beside.length > 1 && isPlainFrame(nodeAt(root, parent)) && children.every((_, index) => units.some((unit) => samePath(unit, [...parent, { slot: "children", index }])));
  });
  return frame === undefined ? [...units] : withEmptiedFrames(root, [...units.filter((unit) => !samePath(unit.slice(0, -1), frame)), frame]);
}

/**
 * 消した部品のあった所。消した後は隣の部品が選ばれるので、代わりに置く部品を「選んでいる部品の中」に足すと、隣のまとまり（カウントダウンなど）の
 * 中に入ってしまう。並びが残っていないとき（親が選ばれる）は null。
 */
export function gapOf(before: Json, path: Path, removed: NonNullable<Edited>): NonNullable<Drop> | null {
  const unit = unitPath(before, path);
  const step = unit[unit.length - 1];
  // タブのボタンの間には、部品を足さない（隣のタブの中身に足す）。
  const tabs = innerTabsAt(before, path);
  if (tabs !== null && innerTabIndex(tabs, path) >= 0) return null;
  if (step?.index === undefined || removed.path.length !== unit.length) return null;
  return { parent: unit.slice(0, -1), slot: step.slot, index: step.index };
}

/** 余白だけの箱に付けるもの（中の部品に付けると、出ないときに余白だけが残る）。 */
const SHOWN = ["visible", "transition"] as const;

/** 右の欄で見せる部品。余白だけの箱に入っていれば、箱に付けた出す条件・出入りの動きを、部品のものとして見せる。 */
export function shownNode<T extends JsonObject>(root: Json, path: Path, node: T): T {
  const unit = unitPath(root, path);
  const box = unit === path ? null : nodeAt(root, unit);
  // 両方に付いているのは開発する人が書いたもの。混ぜずに、部品のものだけを見せる。
  if (box === null || SHOWN.some((key) => node[key] !== undefined && box[key] !== undefined)) return node;
  const outer = Object.fromEntries(SHOWN.flatMap((key) => (box[key] === undefined ? [] : [[key, box[key] as Json]])));
  return { ...node, ...outer };
}

/** `shownNode` で見せた部品を直した [next] を書く。出す条件・出入りの動きは、余白だけの箱へ移す。 */
export function withShownNode(root: Json, path: Path, next: JsonObject): JsonObject | null {
  const unit = unitPath(root, path);
  const box = unit === path ? null : nodeAt(root, unit);
  const node = nodeAt(root, path);
  if (box === null || node === null || SHOWN.some((key) => node[key] !== undefined && box[key] !== undefined)) return updateAt(root, path, () => next);
  const inner = { ...next };
  const outer: JsonObject = { ...box };
  // 直した部品が、余白だけの箱に入るものでなくなった（ボタンを文字に変えたなど）ら、右の欄で見えるように部品へ戻す。
  const stays = isMarginBox({ ...box, children: [next] });
  for (const key of SHOWN) {
    delete outer[key];
    if (stays) delete inner[key];
    if (stays && next[key] !== undefined) outer[key] = next[key] as Json;
  }
  const moved = updateAt(root, unit, () => outer);
  return moved === null ? null : updateAt(moved, path, () => inner);
}
