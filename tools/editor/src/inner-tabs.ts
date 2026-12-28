// 画面の中のタブ（テンプレ「画面の中のタブ」の形）を、タブ 1 つずつ足す・外す・並べ替える。ボタンと中身と「選んでいる印」の式が
// ばらばらの部品なので、手で複製すると同じタブが 2 つ選ばれたままになる。形が違うもの（開発する人が書いたものなど）には触らない。React に触れない。

import { movedTo } from "./reorder.ts";
import { withOwnBinds } from "./input-bind.ts";
import { childrenOf, isObject, type Json, type JsonObject, objectOf, propsOf, put } from "./json.ts";
import { LOOK_KEYS } from "./many-look.ts";
import { insertAt, nodeAt, removeAt, samePath, setProps, updateAt, type Path } from "./tree.ts";

export interface InnerTab {
  value: string;
  title: string;
  /** 中身の部品の、まとまりの中の番号。無ければ -1。 */
  pane: number;
}

export interface InnerTabs {
  /** タブの列と中身を縦に並べた枠。 */
  group: Path;
  /** ボタンを並べた列（横にスクロールするものは、包んでいる scroll）の、枠の中の番号。 */
  strip: number;
  /** ボタンの列が、横にスクロールするか。 */
  scrolls: boolean;
  /** 選んだタブを書く置き場所。 */
  place: string;
  tabs: InnerTab[];
}

export const MAX_INNER_TABS = 8;
const PLACE = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;
const VALUE = /^[\w-]+$/;

const child = (index: number) => ({ slot: "children", index });

/** ボタンを並べた列の場所。 */
const rowPath = ({ group, scrolls, strip }: InnerTabs, at = strip): Path => [...group, child(at), ...(scrolls ? [child(0)] : [])];

/** 横にスクロールする枠なら、その中のただ 1 つの列。 */
function scrolledRow(node: Json): Json | null {
  if (!isObject(node) || node.type !== "scroll" || !isObject(node.props) || node.props.axis !== "horizontal") return null;
  const children = childrenOf(node);
  return children.length === 1 ? (children[0] as Json) : null;
}

/** ボタンを押したときに書く置き場所と値（1 つだけ書くもの）。 */
function writes(node: Json): { path: string; value: string } | null {
  if (!isObject(node) || node.type !== "button") return null;
  const found = (Array.isArray(node.onTap) ? node.onTap : [node.onTap ?? null]).filter((action): action is JsonObject => isObject(action) && action.type === "setState");
  const [one] = found;
  return found.length === 1 && typeof one?.path === "string" && PLACE.test(one.path) && typeof one.value === "string" && VALUE.test(one.value) ? { path: one.path, value: one.value } : null;
}

/** 式の中の「このタブを選んでいる」。初めのタブの書き方（?? 'all'）があってもなくてもよい。 */
const picked = (place: string, value: string): RegExp => new RegExp(`(?<![\\w.])state\\.${place.replaceAll(".", "\\.")}(?: \\?\\? '[\\w-]+'\\))? == '${value}'`);

/** [group] の枠がタブのまとまりなら、その中身。 */
export function tabsIn(root: Json, group: Path): InnerTabs | null {
  const children = childrenOf(nodeAt(root, group));
  for (const [strip, part] of children.entries()) {
    const scrolled = scrolledRow(part);
    const row = scrolled ?? part;
    if (!isObject(row) || row.type !== "row" || !Array.isArray(row.children) || row.children.length < 2) continue;
    const buttons = row.children.map(writes);
    const place = buttons[0]?.path;
    if (place === undefined || buttons.some((button) => button?.path !== place)) continue;
    const values = buttons.map((button) => (button as { value: string }).value);
    if (new Set(values).size !== values.length) continue;
    const tabs = values.map((value, i): InnerTab => {
      const props = (row.children as JsonObject[])[i]?.props;
      const pane = children.findIndex((part) => isObject(part) && typeof part.visible === "string" && picked(place, value).test(part.visible));
      return { value, title: isObject(props) && typeof props.title === "string" ? props.title : "", pane };
    });
    // 中身が 1 つも無いもの（絞り込みのボタンなど）は、タブとして扱わない。
    if (tabs.some(({ pane }) => pane >= 0)) return { group, strip, scrolls: scrolled !== null, place, tabs };
  }
  return null;
}

/** 選んでいる部品 [path] が、タブのまとまり・タブの列・タブのボタン・中身のどれかなら、そのタブ。 */
export function innerTabsAt(root: Json, path: Path): InnerTabs | null {
  for (let length = path.length; length >= Math.max(0, path.length - 3); length--) {
    const found = tabsIn(root, path.slice(0, length));
    if (found === null) continue;
    const below = path[length];
    if (below === undefined) return found;
    if (below.slot !== "children") return null;
    if (below.index === found.strip || (path.length === length + 1 && found.tabs.some(({ pane }) => pane === below.index))) return found;
  }
  return null;
}

/** [path] がタブの中身なら、タブの名前を付けた呼び名（「初級」の中身）。どれも「縦に並べる」では、どのタブに足すのか分からない。 */
export function tabPaneLabel(root: Json, path: Path): string | null {
  const last = path[path.length - 1];
  if (last?.slot !== "children") return null;
  const title = tabsIn(root, path.slice(0, -1))?.tabs.find(({ pane }) => pane === last.index)?.title.trim() ?? "";
  return title === "" || title.includes("${") ? null : `「${title}」の中身`;
}

/** ボタンの [path] が、タブの何番目か。ボタンでなければ -1。 */
export const innerTabIndex = (tabs: InnerTabs, path: Path): number => {
  const row = rowPath(tabs);
  return path.length === row.length + 1 && samePath(path.slice(0, -1), row) ? (path[path.length - 1]?.index ?? -1) : -1;
};

/** タブのボタンか、タブの中身を選んで部品を足す・貼るときの置き場所（そのタブの中身の最後。中身の後ろに置くと、どのタブでも出る）。ボタンの列に入れると、タブの間に写真などが挟まる。 */
export function innerTabPane(root: Json, path: Path): { parent: Path; slot: string; index: number } | null {
  const tabs = innerTabsAt(root, path);
  // ボタンの列を選んでいるときは、初めに出るタブの中身。
  const chosen = innerTabPart(root, path);
  const index = chosen?.part === "strip" ? 0 : chosen !== null ? chosen.index : tabs === null ? -1 : innerTabIndex(tabs, path);
  const pane = tabs?.tabs[index]?.pane ?? -1;
  if (tabs === null || pane < 0) return null;
  const parent = [...tabs.group, child(pane)];
  const node = nodeAt(root, parent);
  return node?.type === "column" ? { parent, slot: "children", index: childrenOf(node).length } : null;
}

/**
 * [path] が、タブの列（"strip"）か、あるタブの中身（"pane"。[index] はタブの番号）なら、そのまとまりと役。
 * 同じタブの中身が 2 つ以上に分かれているときは、1 つを消しても残りが出るので、ふつうの部品として扱う。
 */
export function innerTabPart(root: Json, path: Path): { tabs: InnerTabs; part: "strip" | "pane"; index: number } | null {
  for (const depth of [1, 2]) {
    const tabs = path.length < depth ? null : tabsIn(root, path.slice(0, path.length - depth));
    if (tabs === null) continue;
    if (samePath(path, rowPath(tabs)) || samePath(path, [...tabs.group, child(tabs.strip)])) return { tabs, part: "strip", index: -1 };
    const at = path[path.length - 1];
    const index = depth === 1 && at?.slot === "children" ? tabs.tabs.findIndex(({ pane }) => pane === at.index) : -1;
    const value = tabs.tabs[index]?.value;
    if (value === undefined) continue;
    const shown = childrenOf(nodeAt(root, tabs.group)).filter((part) => isObject(part) && typeof part.visible === "string" && picked(tabs.place, value).test(part.visible));
    if (shown.length === 1) return { tabs, part: "pane", index };
  }
  return null;
}

/** タブ [index] の中身を空にする（タブは残す）。もう空か、中に部品を入れられない中身なら null。 */
export function clearedInnerTab(root: Json, tabs: InnerTabs, index: number): JsonObject | null {
  const at = [...tabs.group, child(tabs.tabs[index]?.pane ?? -1)];
  const pane = nodeAt(root, at);
  return pane?.type === "column" && childrenOf(pane).length > 0 ? updateAt(root, at, (node) => ({ ...node, children: [] })) : null;
}

/** 中の式・手順の値を [from] から [to] に付け替えた写し。 */
function revalued(node: Json, place: string, from: string, to: string): Json {
  if (typeof node === "string") return node.includes("${") ? node.replace(new RegExp(picked(place, from).source, "g"), (text) => `${text.slice(0, -from.length - 1)}${to}'`) : node;
  if (Array.isArray(node)) return node.map((part) => revalued(part, place, from, to));
  if (!isObject(node)) return node;
  const next = Object.fromEntries(Object.entries(node).map(([key, part]) => [key, revalued(part as Json, place, from, to)])) as JsonObject;
  return node.type === "setState" && node.path === place && node.value === from ? { ...next, value: to } : next;
}

/** 初めに選んでおくタブを [first]（言わなければ、列の 1 つ目）に合わせる。 */
function withFirst(root: Json, { group, place }: InnerTabs, first = tabsIn(root, group)?.tabs[0]?.value): JsonObject | null {
  if (first === undefined) return null;
  const pattern = new RegExp(`((?<![\\w.])state\\.${place.replaceAll(".", "\\.")} \\?\\? ')[\\w-]+(?=')`, "g");
  const visit = (node: Json): Json => {
    if (typeof node === "string") return node.includes("${") ? node.replace(pattern, (_, head: string) => `${head}${first}`) : node;
    if (Array.isArray(node)) return node.map(visit);
    return isObject(node) ? (Object.fromEntries(Object.entries(node).map(([key, part]) => [key, visit(part as Json)])) as JsonObject) : node;
  };
  return updateAt(root, group, (node) => visit(node) as JsonObject);
}

/** タブを 1 つ、[after] 番目の後ろに足す。[copy] なら、名前と中身を [after] 番目から写す。path は足したボタン。 */
export function withInnerTab(root: Json, tabs: InnerTabs, after = tabs.tabs.length - 1, copy = false, components: readonly Json[] = []): { root: JsonObject; path: Path } | null {
  const from = tabs.tabs[after];
  const row = rowPath(tabs);
  const button = nodeAt(root, [...row, child(after)]);
  if (from === undefined || button === null || tabs.tabs.length >= MAX_INNER_TABS) return null;
  const used = new Set(tabs.tabs.map(({ value }) => value));
  let n = tabs.tabs.length + 1;
  while (used.has(`tab${n}`)) n++;
  const value = `tab${n}`;
  const made = revalued(structuredClone(button), tabs.place, from.value, value) as JsonObject;
  const named = copy ? made : { ...made, props: { ...propsOf(made), title: "新しいタブ" } };
  const placed = insertAt(root, row, "children", after + 1, named);
  if (placed === null) return null;
  // 中身は、写す元（無ければ、ほかの中身）の後ろに置く。出す条件は、その中身のものを付け替える。
  const model = from.pane >= 0 ? from : [...tabs.tabs].reverse().find(({ pane }) => pane >= 0);
  const pane = model === undefined ? null : nodeAt(placed.root, [...tabs.group, child(model.pane)]);
  if (model === undefined || pane === null) return null;
  // 中身が枠なら、新しいタブも同じ枠にする（続けて写真などを足せる）。
  const text: JsonObject = { type: "text", props: { fontSize: 15, text: "新しいタブの中身" } };
  const visible = pane.visible as Json;
  const body = copy ? structuredClone(pane) : pane.type === "column" ? { type: "column", props: pane.props ?? {}, visible, children: [text] } : { ...text, visible };
  const last = Math.max(...tabs.tabs.map((tab) => tab.pane));
  // 写した中身の入力は、別の置き場所に書く（同じだと、片方のタブで入れた文字がもう片方にも出る）。
  const own = withOwnBinds(placed.root, revalued(body, tabs.place, model.value, value) as JsonObject, { inputsOnly: true, components });
  const next = insertAt(placed.root, tabs.group, "children", (copy ? model.pane : last) + 1, own);
  // 中身が列より前にあると、列の番号がずれる。
  const strip = next !== null && (copy ? model.pane : last) + 1 <= tabs.strip ? tabs.strip + 1 : tabs.strip;
  return next === null ? null : { root: next.root, path: [...rowPath(tabs, strip), child(after + 1)] };
}

/**
 * タブのボタン [path] の見た目を [props] に変えた [root]。変える前に同じ見た目だったほかのタブも、同じに変える（1 つだけ変わると、押すたびに色が違う）。
 * タブのボタンでなければ、[path] だけを変える。
 */
export function withTabLook(root: Json, path: Path, props: JsonObject): JsonObject | null {
  const changed = setProps(root, path, props);
  const tabs = innerTabsAt(root, path);
  const index = tabs === null ? -1 : innerTabIndex(tabs, path);
  if (changed === null || tabs === null || index < 0) return changed;
  const own = propsOf(nodeAt(root, path) as JsonObject);
  const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b);
  const keys = LOOK_KEYS.filter((key) => !same(own[key], props[key]));
  const from = (tabs.tabs[index] as InnerTab).value;
  return updateAt(changed, rowPath(tabs), (row) => ({
    ...row,
    children: childrenOf(row).map((button, i) => {
      const next = { ...propsOf(button as JsonObject) };
      const as = (value: Json | undefined) => (value === undefined ? value : revalued(value, tabs.place, from, (tabs.tabs[i] as InnerTab).value));
      for (const key of i === index ? [] : keys) {
        if (!same(next[key], as(own[key]))) continue;
        delete next[key];
        const value = as(props[key]);
        if (value !== undefined) put(next, key, value);
      }
      return { ...(button as JsonObject), props: next };
    }),
  }));
}

/** タブ [index] を、中身ごと外す。残りが 1 つになるなら null。 */
export function withoutInnerTab(root: Json, tabs: InnerTabs, index: number): JsonObject | null {
  const tab = tabs.tabs[index];
  if (tab === undefined || tabs.tabs.length <= 2) return null;
  const cut = removeAt(root, [...rowPath(tabs), child(index)])?.root ?? null;
  const next = cut === null || tab.pane < 0 ? cut : (removeAt(cut, [...tabs.group, child(tab.pane)])?.root ?? null);
  return next === null ? null : withFirst(next, tabs);
}

/** タブ [from] を、[gap] 番目の前へ。左端のタブが、画面を開いたときに選ばれる。動かないなら null。 */
export function movedInnerTab(root: Json, tabs: InnerTabs, from: number, gap: number): JsonObject | null {
  const row = nodeAt(root, rowPath(tabs));
  const children = row === null ? null : movedTo(childrenOf(row), from, gap);
  const next = children === null ? null : updateAt(root, rowPath(tabs), (old) => ({ ...old, children }));
  return next === null ? null : withFirst(next, tabs);
}

/** [order] にあるタブを、残りのタブの場所はそのままで [order] の順に置き、初めに選んでおくタブを [first] にしたもの。 */
export function reorderedInnerTabs(root: JsonObject, tabs: InnerTabs, order: readonly string[], first: string): { root: JsonObject; tabs: InnerTabs } {
  const at = (value: string) => tabs.tabs.findIndex((tab) => tab.value === value);
  const queue = order.map(at);
  const places = tabs.tabs.map(({ value }, i) => (order.includes(value) ? (queue.shift() ?? i) : i));
  const next = updateAt(root, rowPath(tabs), (row) => ({ ...row, children: places.map((i) => childrenOf(row)[i] ?? null) })) ?? root;
  return { root: withFirst(next, tabs, first) ?? next, tabs: { ...tabs, tabs: places.map((i) => tabs.tabs[i] as InnerTab) } };
}

/** タブ [index] の名前を変える。 */
export function titledInnerTab(root: Json, tabs: InnerTabs, index: number, title: string): JsonObject | null {
  return updateAt(root, [...rowPath(tabs), child(index)], (button) => ({ ...button, props: { ...propsOf(button), title } }));
}

/** テンプレの列の幅（標準のスマホの幅から、画面の端と列の余白を引いたもの）と、文字の大きさ。 */
const STRIP = { width: 353, font: 14 } as const;

/** 等分した幅に、名前が 1 行で入りきらないタブがあるか（全角を 1 文字ぶん、半角をその半分ほどとみた目安）。 */
export function crampedTabs({ scrolls, tabs }: InnerTabs): boolean {
  const room = STRIP.width / tabs.length;
  return !scrolls && tabs.some(({ title }) => [...title].reduce((sum, letter) => sum + (/[\u0000-\u00ff\uff61-\uff9f]/.test(letter) ? 0.58 : 1), 0) * STRIP.font > room);
}

/** ボタンの列を、名前の長さのまま横にスクロールする形（[on]）か、幅を等分する形にする。列に大きさのほかの決まりがあるなら null。 */
export function withScrollingTabs(root: Json, tabs: InnerTabs, on: boolean): JsonObject | null {
  const at = [...tabs.group, child(tabs.strip)];
  const row = nodeAt(root, rowPath(tabs));
  const outer = nodeAt(root, at);
  if (on === tabs.scrolls || row === null || outer === null || [row, outer].some((node) => Object.keys(node).some((key) => !["type", "props", "children"].includes(key)))) return null;
  const buttons = childrenOf(row).map((button) => {
    if (!isObject(button)) return button;
    const { width: _, ...props } = propsOf(button);
    const padding = objectOf(props.padding);
    const { horizontal: __, ...rest } = padding;
    return { ...button, props: on ? { ...props, padding: { ...rest, horizontal: 14 } } : { ...props, width: "fill", padding: rest } };
  });
  const { width: _, background, cornerRadius, ...props } = propsOf(row);
  const frame = propsOf(outer);
  const look = (from: { background?: Json | undefined; cornerRadius?: Json | undefined }) => ({ ...(from.background === undefined ? {} : { background: from.background }), ...(from.cornerRadius === undefined ? {} : { cornerRadius: from.cornerRadius }) });
  return updateAt(root, at, () =>
    on
      ? { type: "scroll", props: { axis: "horizontal", width: "fill", ...look({ background, cornerRadius }) }, children: [{ type: "row", props, children: buttons }] }
      : { type: "row", props: { ...props, width: "fill", ...look(frame) }, children: buttons },
  );
}

/** 選んでいる部品 [paths] が、どれも同じまとまりのタブのボタンなら、そのまとまりと番号（右から）。 */
export function chosenInnerTabs(root: Json, paths: readonly Path[]): { tabs: InnerTabs; indexes: number[] } | null {
  const [first] = paths;
  const tabs = first === undefined ? null : innerTabsAt(root, first);
  if (tabs === null) return null;
  const indexes = [...new Set(paths.map((path) => innerTabIndex(tabs, path)))].sort((a, b) => b - a);
  return indexes.every((index) => index >= 0) ? { tabs, indexes } : null;
}

/** タブ [indexes]（右から）を、どれも中身ごと外す・写す。1 つでもできなければ null。 */
export function eachInnerTab(root: JsonObject, { group }: InnerTabs, indexes: readonly number[], edit: "remove" | "duplicate", components: readonly Json[] = []): JsonObject | null {
  let next: JsonObject | null = root;
  for (const index of indexes) {
    const tabs: InnerTabs | null = next === null ? null : tabsIn(next, group);
    if (next === null || tabs === null) return null;
    next = edit === "remove" ? withoutInnerTab(next, tabs, index) : (withInnerTab(next, tabs, index, true, components)?.root ?? null);
  }
  return next;
}

/** タブのボタンを並べた列の場所。 */
export const innerTabRow = (tabs: InnerTabs): Path => rowPath(tabs);

/** ボタン [path] を動かした後の画面で、初めに選んでおくタブを列の 1 つ目に合わせる。タブのボタンでなければそのまま返す。 */
export function withFirstTab(root: JsonObject, path: Path): JsonObject {
  const tabs = innerTabsAt(root, path);
  return tabs === null || innerTabIndex(tabs, path) < 0 ? root : (withFirst(root, tabs) ?? root);
}
