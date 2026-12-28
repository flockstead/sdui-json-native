// 「スクロールで隠れるヘッダー」を置くとき、今ある画面の本文を、ヘッダーの下で動くスクロールにする。React に触れない。
// テンプレは本文のスクロールごと持っていて、画面のスクロールの中にそのまま置くと、スクロールが二重になり、ヘッダーも本文と一緒に流れていく。
// 消したら足す前に戻せるように、画面の中身は書き換えず、上の余白だけの枠と、重ねる枠で外から包む。

import { strewnPage } from "./confetti-page.ts";
import { childrenOf, isObject, type Json, type JsonObject, propsOf, unset } from "./json.ts";
import { nodeAt, samePath, updateAt, type Path } from "./tree.ts";

/** テンプレの type。 */
export const HIDING_HEADER = "template:scrollHeader";

/** 置けないときに出す文。 */
export const HIDING_HEADER_NOTICE = "この画面には「スクロールで隠れるヘッダー」を付けられません（もう付いているか、画面全体が 1 つのスクロールになっていません）";

/** スクロールの様子を書く名前。画面がほかのことに使っていそうな名前（page など）を避ける。エディタが付けたヘッダーの目印にもする。 */
const SCROLL_STATE = "headerScroll";

/** 題を選んでいないヘッダーの題（templates.ts）。 */
const DEFAULT_TITLE = "タイトル";

const onlyKeys = (value: JsonObject, keys: readonly string[]): boolean => Object.keys(value).every((key) => keys.includes(key));

/** 新しい画面の見出し（workspace.ts の blankScreen）。文字だけが違うものを、ヘッダーの題へ移せる見出しとみなす。 */
export const headingNode = (text: string): JsonObject => ({ type: "text", props: { text, fontSize: 24, fontWeight: "bold", padding: { horizontal: 16, top: 16 } } });
const headingText = (node: Json | undefined): string | null => {
  const { text } = propsOf(node);
  return typeof text === "string" && !text.includes("${") && JSON.stringify(node) === JSON.stringify(headingNode(text)) ? text : null;
};

/** テンプレのヘッダーの題（初めの行の初めの文字）。 */
function headerTitle(header: Json | undefined): string | null {
  const { text } = propsOf(childrenOf(childrenOf(header)[0])[0]);
  return typeof text === "string" ? text : null;
}

/** 題を書き換えた写し。 */
function titled(header: JsonObject, title: string): JsonObject {
  const [row, ...others] = childrenOf(header) as JsonObject[];
  const [text, ...rest] = childrenOf(row) as JsonObject[];
  if (row === undefined || text === undefined) return header;
  return { ...header, children: [{ ...row, children: [{ ...text, props: { ...propsOf(text), text: title } }, ...rest] }, ...others] };
}

/**
 * エディタがヘッダーを重ねた画面の形。inset（上の余白だけの枠）の後ろに、行き先にする子が scroll のすぐ中に並ぶこともある（page-places.ts）。
 * 人が作った、スクロールとボタンを重ねた枠などは当てない（消すときに枠ごと外すため）。
 */
export function headedPage(node: Json | null | undefined): { page: JsonObject; inset: JsonObject; header: JsonObject } | null {
  if (!isObject(node) || node.type !== "stack" || !onlyKeys(node, ["type", "props", "children"]) || !onlyKeys(propsOf(node), ["width", "height", "alignment", "background"])) return null;
  const [page, header, ...others] = childrenOf(node);
  if (others.length > 0 || !isObject(page) || !isObject(header) || page.type !== "scroll" || propsOf(page).scrollState !== SCROLL_STATE) return null;
  const inset = childrenOf(page)[0];
  if (!isObject(inset) || inset.type !== "column" || !onlyKeys(inset, ["type", "props", "children"])) return null;
  const { padding, ...rest } = propsOf(inset);
  return isObject(padding) && onlyKeys(padding, ["top"]) && onlyKeys(rest, ["width", "alignment"]) ? { page, inset, header } : null;
}

/** 本文に重ねたヘッダーか（自分の塗りか、すぐ中の行の出し入れが、スクロールの様子を読む）。 */
export const isHidingHeader = (node: JsonObject): boolean =>
  node.type === "column" && JSON.stringify([propsOf(node), childrenOf(node).map((child) => (isObject(child) ? (child.visible ?? null) : null))]).includes(`state.${SCROLL_STATE}.`);

/** ヘッダーを重ねた画面の、形を保つのに要る部品。frame は重ねた枠、page は本文のスクロール、inset は上の余白だけの枠。 */
export type HeadedPart = "frame" | "page" | "inset" | "header";

/** [path] が、ヘッダーを重ねた画面の形を保つのに要る部品なら、その役。動かす・包む・複製すると、ヘッダーが隠れなくなり、消しても元に戻せない。 */
export function headedPart(root: Json, path: Path): HeadedPart | null {
  if (headedPage(nodeAt(root, path)) !== null) return "frame";
  const last = path[path.length - 1];
  if (last?.slot !== "children" || last.index === undefined) return null;
  if (headedPage(nodeAt(root, path.slice(0, -1))) !== null) return last.index === 0 ? "page" : "header";
  const outer = path[path.length - 2];
  return last.index === 0 && outer?.slot === "children" && outer.index === 0 && headedPage(nodeAt(root, path.slice(0, -2))) !== null ? "inset" : null;
}

/** ヘッダーを重ねた枠の中や、上の余白だけの枠の前に置くときは、本文の中の場所にする。ほかはそのまま。 */
export function insideHeaded<T extends { parent: Path; slot: string; index: number }>(root: Json, drop: T): { parent: Path; slot: string; index: number } {
  if (drop.slot !== "children") return drop;
  const first = { slot: "children", index: 0 };
  const part = headedPart(root, drop.parent);
  if (part === "page") return drop.index > 0 ? drop : { parent: [...drop.parent, first], slot: "children", index: 0 };
  if (part !== "frame") return drop;
  const page = [...drop.parent, first];
  const inset = [...page, first];
  if (drop.index <= 0) return { parent: inset, slot: "children", index: 0 };
  // 行き先にする子が並んでいれば、その後ろ。
  const parts = childrenOf(nodeAt(root, page)).length;
  return parts > 1 ? { parent: page, slot: "children", index: parts } : { parent: inset, slot: "children", index: childrenOf(nodeAt(root, inset)).length };
}

/** 画面の呼び名にするヘッダーの題。付いていない・まだ書いていないなら null。 */
export function headedTitle(node: Json): string | null {
  const title = headerTitle(headedPage(node)?.header);
  return title === DEFAULT_TITLE ? null : title;
}

/**
 * 画面の本文を動かす縦の scroll の場所。読み込み（async）の中身と、下に動かない帯のある縦の枠の中も探す。
 * 大きさの決まった scroll（規約の枠など）・上に別の部品がある scroll は、画面の本文ではない。
 * [headed] なら、ヘッダーを重ねた画面の本文と、上に動かない部品のある画面の本文（残りの高さを取る scroll が 1 つだけのとき）も探す。
 */
export function pageScroll(node: Json | undefined, path: Path = [], headed = false): Path | null {
  if (!isObject(node) || !unset(node.visible) || path.length > 8) return null;
  const strewnOver = strewnPage(node);
  if (strewnOver !== null) return pageScroll(strewnOver, [...path, { slot: "children", index: 0 }], headed);
  if (headed && headedPage(node) !== null) return [...path, { slot: "children", index: 0 }];
  if (node.type === "scroll") {
    const { axis, width, height } = propsOf(node);
    return (unset(axis) || axis === "vertical") && [width, height].every((size) => unset(size) || size === "fill") ? path : null;
  }
  if (node.type === "async") return pageScroll(node.content, [...path, { slot: "content" }], headed);
  if (node.type !== "column") return null;
  // 上に固定した部品の中にも scroll があることがあるので、残りの高さを取る scroll が先。
  const pages = headed ? childrenOf(node).flatMap((child, index) => (headedPage(child) !== null || (isObject(child) && child.type === "scroll" && propsOf(child).height === "fill") ? [index] : [])) : [];
  const index = pages.length === 1 ? (pages[0] as number) : 0;
  return pageScroll(childrenOf(node)[index], [...path, { slot: "children", index }], headed);
}

/** 本文が画面いっぱいの縦の一覧（list・grid）の画面の、一覧の場所。2 つ以上あれば、どれが本文か決まらないので null。 */
export function pageList(node: Json | undefined, path: Path = []): Path | null {
  if (!isObject(node) || !unset(node.visible) || path.length > 8) return null;
  if (node.type === "list" || node.type === "grid") return propsOf(node).height === "fill" && propsOf(node).axis !== "horizontal" ? path : null;
  if (node.type === "async") return pageList(node.content, [...path, { slot: "content" }]);
  if (node.type !== "column" && strewnPage(node) === null) return null;
  const [only = null, more] = childrenOf(node).map((child, index) => pageList(child, [...path, { slot: "children", index }])).filter((at) => at !== null);
  return more === undefined ? only : null;
}

/** 画面の本文（隠れるヘッダーを重ねてあれば、重ねた枠ごと）の場所。この前に並ぶ部品は画面の上に、後ろに並ぶ部品は画面の下に固定される。 */
export function pageFrame(root: Json): Path | null {
  const at = pageScroll(root, [], true);
  if (at === null) return pageList(root);
  const outer = at.slice(0, -1);
  return at.length > 0 && headedPage(nodeAt(root, outer)) !== null ? outer : at;
}

/** [parent] の子の [index] 番目が、画面の上・下に固定される所か、本文そのものか。本文と並ぶ所でなければ null。 */
export function besidePage(root: Json, parent: Path, index: number): "above" | "page" | "below" | null {
  const frame = pageFrame(root);
  const last = frame?.[frame.length - 1];
  if (frame === null || last?.index === undefined || !samePath(parent, frame.slice(0, -1))) return null;
  return index < last.index ? "above" : index > last.index ? "below" : "page";
}

/** 「縦の scroll のすぐ中の子」でないと効かない指定。包むと効かなくなるので、これのある画面には付けない。 */
const DIRECT_KEYS = ["sticky", "scrollEffect", "key", "section"] as const;

/** 式の中にそのまま書ける色か。 */
const isPlainColor = (value: Json | undefined): value is string => typeof value === "string" && /^(?:@color\/[A-Za-z0-9_-]+|#[0-9A-Fa-f]{3,8})$/.test(value);

/** ほかの画面の地の色にいちばん多いもの（同じ数なら先に出たもの）。無ければ null。 */
function commonBackground(documents: Iterable<Json | null>): string | null {
  const counts = new Map<string, number>();
  for (const document of documents) {
    let node: Json | undefined = isObject(document) ? (document.body ?? document) : undefined;
    for (let depth = 0; depth < 8 && isObject(node); depth++) {
      const { background } = propsOf(node);
      if (isPlainColor(background)) {
        counts.set(background, (counts.get(background) ?? 0) + 1);
        break;
      }
      node = node.type === "async" ? node.content : childrenOf(node)[0];
    }
  }
  return [...counts].reduce<[string, number] | null>((best, item) => (best === null || item[1] > best[1] ? item : best), null)?.[0] ?? null;
}

/**
 * 画面の本文のスクロールを、テンプレ [template]（本文のスクロールとヘッダーを重ねた枠）の本文にする。新しい画面の見出しは、ヘッダーの題へ
 * 移す（同じ題が 2 つ並ばないように）。返す path はヘッダー。付けられない画面は null。
 */
export function underHeader(root: Json, template: JsonObject, documents: Iterable<Json | null> = []): { root: JsonObject; path: Path } | null {
  const at = pageScroll(root);
  const page = at === null ? null : nodeAt(root, at);
  const [body, header] = childrenOf(template);
  if (at === null || page === null || !isObject(body) || !isObject(header)) return null;
  const props = propsOf(page);
  const children = childrenOf(page);
  if (!unset(props.scrollState) || children.some((child) => isObject(child) && DIRECT_KEYS.some((key) => !unset(child[key])))) return null;
  const { scrollState: own, scrollThreshold } = propsOf(body);
  const padding = propsOf(childrenOf(body)[0]).padding;
  const top = isObject(padding) ? padding.top : undefined;
  if (typeof own !== "string" || scrollThreshold === undefined || top === undefined) return null;
  let bar = JSON.parse(JSON.stringify(header).replaceAll(`state.${own}.`, `state.${SCROLL_STATE}.`)) as JsonObject;
  // 潜った中身が透けて題と重ならないように、画面の地の色で塗る（地の色が分からなければ、テンプレの塗りのまま）。
  const background = [props.background, propsOf(children[0]).background].find(isPlainColor) ?? commonBackground(documents);
  if (background !== null) bar = { ...bar, props: { ...propsOf(bar), background: `\${state.${SCROLL_STATE}.scrolled ? '${background}' : '#00000000'}` } };
  // 新しい画面の見出しは、scroll のすぐ中か、その中の縦の枠の初めにある。
  const [first, ...rest] = children;
  const inner = isObject(first) && first.type === "column" ? headingText(childrenOf(first)[0]) : null;
  const moved = inner ?? headingText(first);
  const kept = inner !== null ? [{ ...(first as JsonObject), children: childrenOf(first).slice(1) }, ...rest] : moved !== null ? rest : children;
  const inset: JsonObject = { type: "column", props: { width: "fill", padding: { top }, ...(unset(props.alignment) ? {} : { alignment: props.alignment as Json }) }, children: kept };
  // 名前の付いた scroll は、すぐ中の子が「この画面の中の場所へ移る」の行き先になっていることがある。包むと行き先でなくなるので、枠の後ろに並べる。
  const inside = unset(page.id) ? [inset] : [{ ...inset, children: [] }, ...kept];
  // バーを隠した画面では、時計などの帯を根の地の色で塗るので、外の枠にも同じ地を書く。
  const frame: JsonObject = { ...propsOf(template), ...(at.length === 0 && !unset(props.background) ? { background: props.background as Json } : {}) };
  const scroll: JsonObject = { ...page, props: { ...props, scrollState: SCROLL_STATE, scrollThreshold }, children: inside };
  const next = updateAt(root, at, () => ({ type: "stack", props: frame, children: [scroll, moved === null ? bar : titled(bar, moved)] }));
  return next === null ? null : { root: next, path: [...at, { slot: "children", index: 1 }] };
}

/** ヘッダーを消した後の画面（足す前の本文のスクロール）。書いた題は、本文に見出しが無ければ初めの見出しに戻す。ヘッダーの付いた形でなければ null。 */
export function withoutHeader(stack: Json): JsonObject | null {
  const headed = headedPage(stack);
  if (headed === null) return null;
  const { inset } = headed;
  const { scrollState: _state, scrollThreshold: _threshold, ...props } = propsOf(headed.page);
  const page = { ...headed.page };
  if (Object.keys(props).length > 0) page.props = props;
  else delete page.props;
  const children = [...childrenOf(inset), ...childrenOf(headed.page).slice(1)];
  const title = headedTitle(stack);
  const [first, ...rest] = children;
  const into = isObject(first) && first.type === "column" ? first : null;
  const lead = into === null ? first : childrenOf(into)[0];
  if (title === null || (isObject(lead) && lead.type === "text" && Number(propsOf(lead).fontSize) >= 20)) return { ...page, children };
  const heading = headingNode(title);
  return { ...page, children: into === null ? [heading, ...children] : [{ ...into, children: [heading, ...childrenOf(into)] }, ...rest] };
}
