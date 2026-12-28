// キャンバスで部品をタップしたとき・キーで動かしたときに、どの部品を選ぶか（Figma の選び方にならう）。
// - 押す: 今いる深さ（選んでいる部品の親。何も選んでいなければ画面のすぐ下）で、押した所を含む部品を選ぶ。
//   画面のすぐ下から選ぶときは、ただ 1 つの子として画面いっぱいを包むだけの部品（読み込み・スクロール・縦に並べるの重なり）は
//   飛ばして、その中の区切りを選ぶ（包みを選んでも画面全体が選ばれるだけで、押した物に届かない）。押した所が ◆ コンポーネントの
//   中なら、いちばん外側のコンポーネント（バナー・商品の段など）を選ぶ。縦のスクロール・一覧は、上の帯や下のボタンと並んでいても飛ばす
//   余白だけの箱（margin-box.ts）は、見えない包みなので、中のボタン・バナーを選ぶ（消す・動かすは箱ごと）
//   画面の中のタブのボタンは、まとまりでなくそのタブを選ぶ（押したタブの中身がキャンバスに出て、次に足す部品がその中に入る）
//   「押すと開く質問」も、まとまりでなく押した質問の 1 組を選ぶ
// - ダブルクリック・Enter: 選んでいる部品の 1 つ内側へ入る
// - ⌘・Ctrl を押しながら押す: いちばん内側の部品を選ぶ
// - Shift+Enter: 親へ出る。Tab・Shift+Tab: 同じ親の中の次・前へ
// React に触れない（Node のテストで確かめる）。

import { childrenOf, isObject, type Json, type JsonObject, propsOf, unset } from "./json.ts";
import { innerTabIndex, innerTabsAt } from "./inner-tabs.ts";
import { innerPath, isMarginBox, unitPath } from "./margin-box.ts";
import { isMark } from "./placing.ts";
import { nodeAt, samePath, treeRows, type Path } from "./tree.ts";
import { componentName } from "./component-type.ts";
import { questionItemAt } from "./question-items.ts";

export type ClickKind = "click" | "enter" | "deep";

/** 画面いっぱいを包むだけになりうる部品（タップしたときに飛ばしてよい）。 */
const WRAPPERS: ReadonlySet<string> = new Set(["async", "scroll", "list", "column", "row", "stack"]);

/** 一覧がくり返すひな形の置き場所（中の 1 つを押しても、一覧を選ぶ）。 */
const REPEATED: ReadonlySet<string> = new Set(["template", "sectionHeader"]);

function sameStep(a: Path[number] | undefined, b: Path[number] | undefined): boolean {
  return a !== undefined && b !== undefined && a.slot === b.slot && a.index === b.index;
}

/** 押した部品（いちばん内側）のパスから、選ぶ部品のパス。root（画面の木）を渡すと、画面のすぐ下の包みを飛ばし、画面の中のタブはそのタブを選ぶ。 */
export function clickTarget(clicked: Path, selected: Path | null, kind: ClickKind, root: Json | null = null): Path {
  const target = depthTarget(clicked, selected, kind, root);
  if (root === null) return target;
  const tabs = innerTabsAt(root, clicked);
  // 「押すと開く質問」のまとまりを選ぶ所では、押した質問の 1 組を選ぶ（答えが開いて見え、そのまま複製・並べ替えができる）。
  const item = questionItemAt(root, clicked);
  if (item !== null && target.length === item.length - 1) return item;
  return tabs !== null && target.length >= tabs.group.length && innerTabIndex(tabs, clicked) >= 0 ? clicked : target;
}

/** 今いる深さで選ぶ部品のパス。 */
function depthTarget(clicked: Path, selected: Path | null, kind: ClickKind, root: Json | null = null): Path {
  if (kind === "deep" || clicked.length === 0) return clicked;
  if (kind === "enter" && selected !== null && clicked.length > selected.length && selected.every((step, i) => sameStep(step, clicked[i]))) {
    return clicked.slice(0, selected.length + 1);
  }
  // 今いる深さ: 選んでいる部品の親。押した所がその外なら、共通の祖先の深さまで戻る。
  const context = selected === null ? [] : selected.slice(0, -1);
  let depth = 0;
  while (depth < context.length && depth < clicked.length - 1 && sameStep(context[depth], clicked[depth])) depth++;
  if (root !== null) {
    const rows = treeRows(root);
    // 同じ親・同じ置き場所の部品の数（読み込みの content と loading・error のように、置き場所が違えば同時には出ない）。
    const siblings = (path: Path) => {
      const parent = path.slice(0, -1);
      const slot = path[path.length - 1]?.slot;
      return rows.filter((r) => r.path.length === path.length && r.path[r.path.length - 1]?.slot === slot && parent.every((step, i) => sameStep(step, r.path[i]))).length;
    };
    const key = (path: Path) => JSON.stringify(path);
    const types = new Map(rows.map((r) => [key(r.path), r.type]));
    // 押した所が ◆ コンポーネント（バナー・商品の段など、運営の人が置いて直す単位）の中なら、いちばん外側のコンポーネントを選ぶ。
    // ほかのコンポーネントを選んだ後も同じ（枠や中の部品を選んでいる間は、今の深さで選ぶ）。
    const fresh = depth === 0 || (selected !== null && componentName(types.get(key(selected))) !== null);
    for (let d = depth; fresh && d < clicked.length; d++) {
      if (componentName(types.get(key(clicked.slice(0, d + 1)))) !== null) return clicked.slice(0, d + 1);
    }
    // 画面のすぐ下から、置き場所の中のただ 1 つの子（親と同じ広さの包み）である間は 1 つ内側へ入る。
    // 飛ばすのは並べる・包む部品だけ（一覧の行・区切りの見出しのひな形の中へは入らない）。包みそのもの（画面いっぱいの一覧など）を
    // 選んでいるときも同じ（一覧の行を押した後に、一覧の下に置いた欄を押せるように）。
    const wrapper = (path: Path) => WRAPPERS.has(types.get(key(path)) ?? "") && !REPEATED.has(clicked[path.length]?.slot ?? "");
    // 縦のスクロール・一覧は、上の帯や下のボタンと並んでいても画面の中身を入れる包みなので、押した中の部品を選ぶ。
    // 高さいっぱいの中身を読み込む部品も同じ（上に「通信できません」の帯が並んでいる画面）。
    const pane = (path: Path) => {
      const node = nodeAt(root, path);
      const props = isObject(node) && node.type === "async" && isObject(node.content) ? node.content.props : null;
      if (isObject(props) && props.height === "fill") return true;
      return (node?.type === "scroll" || node?.type === "list") && !(isObject(node.props) && node.props.axis === "horizontal");
    };
    let skipped = 0;
    for (; skipped < clicked.length - 1; skipped++) {
      const path = clicked.slice(0, skipped + 1);
      if (!wrapper(path) || (siblings(path) !== 1 && !pane(path))) break;
    }
    depth = Math.max(depth, skipped);
    if (depth + 1 < clicked.length && isMarginBox(nodeAt(root, clicked.slice(0, depth + 1)))) depth++;
  }
  return clicked.slice(0, depth + 1);
}

/** つかむ部品: 選んでいる部品（一緒に選んだ [others] も）の上をつかんだら、それごと（中の部品を押しても）。ほかは今いる深さの部品（タブのボタンをつかんだら、まとまりごと）。 */
export function dragTarget(clicked: Path, selected: Path | null, kind: "click" | "deep", root: Json | null = null, others: readonly Path[] = []): Path {
  const held = [selected, ...others].find((path) => path !== null && path.length > 0 && path.every((step, i) => sameStep(step, clicked[i])));
  const target = kind === "click" && held !== undefined && held !== null ? held : depthTarget(clicked, selected, kind, root);
  // いくつも選んでいるときは、選んだとおりに動かす。
  return others.length > 0 ? target : withFrame(root, target);
}

/** 「アイコン・文字・>」のように並んだタップできる行の、ただ 1 つの文字か。文字だけ複製すると、1 つの行に文字が 2 つ並ぶ。 */
function isRowLabel(row: JsonObject, label: Json | null): boolean {
  const cells = childrenOf(row);
  const marks = cells.filter((cell) => isObject(cell) && (cell.type === "icon" || cell.type === "spacer"));
  return row.type === "row" && isObject(label) && label.type === "text" && marks.length === cells.length - 1 && marks.includes(cells.at(-1) as Json);
}

/** 「小計 … ¥1,000」のように、言葉と値を両端に分けた行か。 */
function isPairLine(node: Json | undefined): boolean {
  if (!isObject(node) || node.type !== "row") return false;
  const cells = childrenOf(node);
  const texts = cells.filter((cell) => isObject(cell) && cell.type === "text");
  const between = isObject(cells[1]) && cells[1].type === "spacer" && cells.length === 3;
  return texts.length === 2 && (between || (cells.length === 2 && texts.filter((text) => propsOf(text as JsonObject).width === "fill").length === 1));
}

/** 言葉と値の行（金額の内訳・仕様の表など）が、ほかにも同じ並びにあるか。 */
const inPairLines = (root: Json, frame: Path): boolean => isPairLine(nodeAt(root, frame) ?? undefined) && childrenOf(nodeAt(root, frame.slice(0, -1)) ?? {}).filter(isPairLine).length > 1;

/** 「¥654 おトク」「NEW」のような札か（塗りか枠線のある、中身の幅の枠に文字 1 つ）。横いっぱいの箱は、文字を入れ替えて使うので札とみなさない。 */
function isBadge(node: JsonObject): boolean {
  const { width, background, border } = propsOf(node);
  const [label, ...rest] = childrenOf(node);
  return ["column", "row", "stack"].includes(String(node.type)) && unset(width) && !(unset(background) && unset(border)) && rest.length === 0 && isObject(label) && label.type === "text";
}

/** タップできる枠（写真だけのカード・文字だけのボタン・メニューの行の文字）・丸いアイコン・札の、ただ 1 つの中身と、言葉と値の行の文字なら、枠ごと。中身だけ動かす・消すと、空の枠と行き先が元の所に残る。 */
export function withFrame(root: Json | null, path: Path): Path {
  const frame = path.slice(0, -1);
  const node = root === null || frame.length === 0 ? null : nodeAt(root, frame);
  const taps = node !== null && (node.onTap ?? null) !== null;
  const alone = node !== null && (((taps || isMark(node)) && childrenOf(node).length === 1) || isBadge(node) || (taps && isRowLabel(node, nodeAt(root as Json, path))) || inPairLines(root as Json, frame)) && frame[frame.length - 1]?.index !== undefined;
  return alone ? frame : path;
}

/** 部品のすぐ内側の最初の部品（無ければ null）。 */
export function firstChild(root: Json, path: Path): Path | null {
  const row = treeRows(root).find((r) => r.path.length === path.length + 1 && path.every((step, i) => sameStep(step, r.path[i])));
  return row === undefined ? null : innerPath(root, row.path);
}

/** 同じ親の中の次（delta 1）・前（-1）の部品（余白だけの箱は、中の部品と同じものとみなす）。端では反対の端へ回る。親が無い（根）・兄弟が無ければ null。 */
export function sibling(root: Json, from: Path, delta: 1 | -1): Path | null {
  const path = unitPath(root, from);
  if (path.length === 0) return null;
  const parent = path.slice(0, -1);
  const siblings = treeRows(root)
    .filter((r) => r.path.length === path.length && parent.every((step, i) => sameStep(step, r.path[i])))
    .map((r) => r.path);
  const at = siblings.findIndex((p) => samePath(p, path));
  if (at < 0 || siblings.length < 2) return null;
  const next = siblings[(at + delta + siblings.length) % siblings.length];
  return next === undefined ? null : innerPath(root, next);
}
