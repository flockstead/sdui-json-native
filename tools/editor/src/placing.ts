// 部品の一覧から部品を置く。文字・ボタンなどをそのまま置くと、余白の無い画面では端にぴったり付き、ボタンは OS 標準の青になる。
// 運営の人がこれに気づいて直すのは難しいので、置くときに画面の端の余白と、店のボタンの見た目を付ける。React に触れない。

import { canonicalJson } from "./canonical-json.ts";
import { withoutLostFrames } from "./flat-rows.ts";
import { withGapBeside } from "./gap-moves.ts";
import { inStrewn, strewn, strewnPage } from "./confetti-page.ts";
import { withOpenLinks } from "./text-links.ts";
import { splits } from "./page-places.ts";
import { BOX_PART, boxOf } from "./box.ts";
import { childrenOf, copyObject, isObject, objectOf, type Json, type JsonObject, propsOf, put, unset, visitObjects } from "./json.ts";
import { componentsOf, declaredArgs } from "./components.ts";
import { besidePage, headedPage, headedPart, HIDING_HEADER, insideHeaded, pageFrame, underHeader } from "./hiding-header.ts";
import { withOwnBinds } from "./input-bind.ts";
import { innerTabPane, innerTabsAt } from "./inner-tabs.ts";
import { BOXED, EDGE, innerPath, isCard, isMarginBox, unitPath } from "./margin-box.ts";
import { panelStep } from "./panel-steps.ts";
import { switchFrame } from "./panel-frame.ts";
import { isWholeSet, templateTypeOf } from "./part-names.ts";
import { localOf, stampIn } from "./period.ts";
import { collapsed } from "./release-layout.ts";
import { withOwnItemText } from "./repeat-items.ts";
import { COUNTDOWN_END, TEMPLATE_PREFIX, templateOf } from "./templates.ts";
import { dropTarget, insertAt, nodeAt, placedNode, updateAt, type Drop, type Path } from "./tree.ts";
import { INPUT_TYPES } from "./explore-inputs.ts";
import { isVideoLink } from "./video-link.ts";
import { keepSeconds, replaceDate } from "./written-dates.ts";
import { componentName } from "./component-type.ts";

/** 中に足していくテンプレ（ほかのテンプレは、枠や地が付いていても中身がそろっている）。 */
const CARD_TEMPLATE = `${TEMPLATE_PREFIX}card`;
const STEPS_TEMPLATE = `${TEMPLATE_PREFIX}steps`;

/** 地の無い部品。画面の端に置くとき、自分の padding で端から離す（地のあるものは余白の箱で包む。BOXED）。 */
const PADDED: ReadonlySet<string> = new Set(["text", "markdown", "html", "table", "chart", "icon"]);

/** `placeNew` がボタンの見た目としてそろえるキー（幅・押せない条件など、そのボタンだけのものは写さない）。 */
const LOOK = ["background", "color", "cornerRadius", "fontSize", "fontWeight", "padding"] as const;

/** 画面・カードの地に使う色の名前（bg・shopSurface など）。 */
const GROUND = /^@color\/.*(?:bg|background|surface|card)/i;

/** 左右のどちらかに余白を取っているか。上下だけなら端に付く。式など読めない形は、取っているとみなす。 */
function padsSides(padding: Json | undefined): boolean {
  if (padding === undefined || padding === null || padding === 0) return false;
  if (!isObject(padding)) return true;
  return ["horizontal", "start", "end"].some((key) => padding[key] !== undefined && padding[key] !== null && padding[key] !== 0);
}

/** 画面の端に付く並び [parent] に置く部品の余白。左右は、並んでいる部品が左右の端から同じだけ離れていれば、それにそろえる（文字の左端がずれない）。 */
function edgeAt(root: Json, parent: Path): JsonObject {
  for (const child of childrenOf(nodeAt(root, parent) ?? {})) {
    const { padding, background, border } = propsOf(child);
    if (!isObject(padding) || !unset(background) || !unset(border)) continue;
    const side = padding.horizontal ?? (padding.start === padding.end ? padding.start : undefined);
    if ((typeof side === "number" && side > 0) || (typeof side === "string" && side.startsWith("@"))) return { ...EDGE, horizontal: side };
  }
  return { ...EDGE };
}

/** 中身をそのまま縦に並べる部品と、その置き場所（読み込みの中身・縦の一覧の上下と 0 件のときの中も、画面の端に付く）。 */
const STACKED: ReadonlySet<string> = new Set(["column", "scroll", "async", "list", "grid"]);
const STACKED_SLOTS: ReadonlySet<string> = new Set(["children", "content", "loading", "error", "header", "footer", "empty"]);

/** この枠の中に置くと画面の端に付くか（根からの枠がどれも縦に並べるだけで、余白を取っていない）。 */
export function touchesEdge(root: Json, parent: Path): boolean {
  for (let depth = 0; depth <= parent.length; depth++) {
    const step = parent[depth - 1];
    // 縦の一覧の 1 件の形も、横幅いっぱいに出る（グリッドのマスは違う）。
    const row = step?.slot === "template" && nodeAt(root, parent.slice(0, depth - 1))?.type === "list";
    if (step !== undefined && !row && !STACKED_SLOTS.has(step.slot)) return false;
    const node = nodeAt(root, parent.slice(0, depth));
    if ((headedPage(node) !== null || strewnPage(node) !== null) && parent[depth]?.index === 0) continue;
    if (node === null || !STACKED.has(node.type)) return false;
    const props = propsOf(node);
    if (props.axis !== undefined && props.axis !== null && props.axis !== "vertical") return false;
    if (padsSides(props.padding)) return false;
    // 名前付きのスタイルが余白を取っているかもしれないので、付けない（余白が二重になるより、端に付くほうが直しやすい）。
    if (props.style !== undefined && props.style !== null) return false;
    // 幅が決まった枠は、画面の端に付くとは限らない。
    if (props.width !== undefined && props.width !== null && props.width !== "fill") return false;
  }
  return true;
}

/**
 * ほかの画面のボタンにいちばん多い見た目（テーマの色で塗ったもの）。2 つ以上で使っていなければ null（標準の見た目のまま）。
 * 枠線のあるボタンと、地の色で塗ったボタンは「キャンセル」「すべて見る」などの脇役なので数えない。画面に写っているコンポーネントの定義も数えない（同じボタンを画面の数だけ数えるため）。
 */
export function commonButtonLook(documents: Iterable<Json | null>): JsonObject | null {
  /** 塗り・文字・角の組ごとの、見た目と数。 */
  const groups = new Map<string, { count: number; looks: Map<string, { count: number; look: JsonObject }> }>();
  const count = (props: JsonObject): void => {
    if (typeof props.background !== "string" || !props.background.startsWith("@color/") || GROUND.test(props.background)) return;
    if (props.border !== undefined && props.border !== null) return;
    const look: JsonObject = {};
    for (const key of LOOK) {
      const value = props[key];
      if (value !== undefined && value !== null && !JSON.stringify(value).includes("${")) look[key] = value;
    }
    const key = JSON.stringify([look.background, look.color ?? null, look.cornerRadius ?? null]);
    const group = groups.get(key) ?? { count: 0, looks: new Map() };
    groups.set(key, group);
    group.count += 1;
    const lookKey = JSON.stringify(look);
    const same = group.looks.get(lookKey);
    if (same === undefined) group.looks.set(lookKey, { count: 1, look });
    else same.count += 1;
  };
  for (const document of documents) {
    if (isObject(document)) visitObjects(document.body ?? document, (node) => { if (node.type === "button" && isObject(node.props)) count(node.props); });
  }
  // 同じ数なら先に出たもの（画面の並びで決まる）。
  const most = <T extends { count: number }>(items: Iterable<T>): T | null => [...items].reduce<T | null>((best, item) => (best === null || item.count > best.count ? item : best), null);
  const group = most(groups.values());
  if (group === null || group.count < 2) return null;
  return structuredClone(most(group.looks.values())?.look ?? null);
}

const OUTER_KEYS = ["visible", "transition", "sticky", "scrollEffect", "swipeActions"] as const;

/** 部品を、余白だけの箱で包む。幅いっぱいの部品は、包んでも幅いっぱいのままにする。 */
export function withOuterMargin(node: JsonObject, padding: Json = EDGE, extra: JsonObject = {}): JsonObject {
  const props = propsOf(node);
  const fill: JsonObject = {};
  if (props.width === "fill") fill.width = "fill";
  if (props.height === "fill") fill.height = "fill";
  const box: JsonObject = { type: "column", props: { ...fill, ...extra, padding: structuredClone(padding) }, children: [node] };
  // 出す条件（出さないときに余白だけが残らないように）と、親が子のすぐ下だけを見て読むもの（貼り付き・払うボタンなど）は箱へ移す。
  const inner: JsonObject = { ...node };
  // 重ねる枠の中の置き場所も、枠のすぐ中の子（箱）に書かないと効かない。
  if (props.stackAlignment !== undefined) {
    box.props = { ...(box.props as JsonObject), stackAlignment: props.stackAlignment };
    const { stackAlignment: _, ...rest } = props;
    inner.props = rest;
  }
  for (const key of OUTER_KEYS) {
    if (node[key] === undefined) continue;
    box[key] = node[key] as Json;
    delete inner[key];
  }
  return { ...box, children: [inner] };
}

/** 縦の枠の中で、残り全部を取って縦にスクロールする、いつも出る本文か（scroll・一覧と、それを出す読み込み）。 */
function isBody(node: Json): boolean {
  if (headedPage(node) !== null) return true;
  if (!isObject(node) || (node.visible ?? null) !== null) return false;
  if (node.type === "async") return stackOf(node).some((_, depth, inner) => isDownward(nodeAt(node, inner.slice(0, depth + 1))));
  return isDownward(node) && propsOf(node).height === "fill";
}

/** 縦にスクロールする部品か。 */
const isDownward = (node: JsonObject | null): boolean => node !== null && ["scroll", "list", "grid"].includes(String(node.type)) && propsOf(node).axis !== "horizontal";

/**
 * 画面を選んでいるときに足す枠。縦の scroll の中が、部品を縦に並べる column 1 つだけならその column（部品の間の空きが効くように）。
 * 余白・地のある column は、画面の一部のまとまり（見出しなど）なので入れず、根に足す。
 * 縦の column の根に、残り全部を取る本文（isBody）が 1 つあるとき（下に動かない帯のある画面）は、その中に足す
 * （根に足すと、動かない帯の下に貼り付き、スクロールする所が狭くなる）。隠れるヘッダーを重ねた本文も同じ。
 * 読み込み（async）は、読み込んだ後に出る中身の中に足す（店の画面のほとんどがこの形で、根そのものには足せない）。
 */
function stackOf(root: Json): Path {
  const strewnOver = strewnPage(root);
  if (strewnOver !== null) return inStrewn(stackOf(strewnOver));
  if (isObject(root) && root.type === "async" && isObject(root.content)) return [{ slot: "content" }, ...stackOf(root.content)];
  const under = headedPage(root);
  if (under !== null) {
    // 上の余白だけの枠は、足す前には無かったもの。その中を、足す前の画面と同じに見る。
    const inset = under.inset.children as Json[];
    const inner = stackOf({ ...under.page, children: [...inset, ...(under.page.children as Json[]).slice(1)] });
    const page = { slot: "children", index: 0 };
    const [first, ...rest] = inner;
    // 枠の後ろに並んだ子（行き先のある画面）は、scroll のすぐ中にある。
    if (first?.index !== undefined && first.index >= inset.length) return [page, { slot: "children", index: first.index - inset.length + 1 }, ...rest];
    return first === undefined && inset.length === 0 ? [page] : [page, { slot: "children", index: 0 }, ...inner];
  }
  if (isObject(root) && root.type === "column") {
    const bodies = childrenOf(root).flatMap((child, index) => (isBody(child) ? [index] : []));
    const index = bodies[0];
    return bodies.length === 1 && index !== undefined ? [{ slot: "children", index }, ...stackOf(childrenOf(root)[index] as Json)] : [];
  }
  if (!isObject(root) || root.type !== "scroll" || !Array.isArray(root.children) || root.children.length === 0) return [];
  // 行き先を選ぶために分けた column（page-places.ts）が並んでいれば、最後の column の続きに足す。
  const last = root.children.length - 1;
  if (last > 0 && (typeof root.id !== "string" || !root.children.every(splits))) return [];
  const only = root.children[last];
  if (!isObject(only) || only.type !== "column" || isMarginBox(only) || (only.visible !== undefined && only.visible !== null)) return [];
  if (isObject(root.props) && root.props.axis === "horizontal") return [];
  const props = propsOf(only);
  if (padsSides(props.padding) || ["background", "height", "border", "style"].some((key) => props[key] !== undefined && props[key] !== null)) return [];
  return [{ slot: "children", index: last }];
}

/**
 * 部品の一覧を押したときの置き場所。選んでいる部品の中（入らなければ後ろ）。
 * 余白だけの箱か、その中の部品を選んでいるときは、箱の後ろにする（続けて足した部品が、前のボタンの箱に入っていかないように）。
 * [fresh] は、その部品が一覧から置いたばかりのものなら、その type。テンプレ（押すと開く質問・手順など）は中身がそろっているので、続けて足した
 * 部品は中でなく後ろに置く（カードは中に足していくものなので中。ただし [adding]＝足す部品の type が、次のカード・地図・棚など、それだけで
 * 1 つのまとまりになるものなら後ろ）。
 */
export function addTarget(root: Json, path: Path, fresh: string | null = null, adding: string | null = null, library: JsonObject = {}): Drop {
  const wide = adding !== null && isWide(adding, library);
  // 一覧の 1 件を選んで足した棚・質問・バナーなどは、一覧の後ろ（1 件の形に入れると、商品の数だけ同じ物が並ぶ）。
  const each = path.findIndex(({ slot }) => slot === "template");
  if (each >= 0 && adding !== null && standsAlone(adding, library)) return addTarget(root, path.slice(0, each), null, adding, library);
  // 手順の説明・質問の文字など、まとまりの奥を選んでいても、横いっぱいのもの（質問・表など）は割り込ませず、まとまりの後ろ。
  const set = wide ? path.map((_, depth) => path.slice(0, depth + 1)).find((at) => isWholeSet(nodeAt(root, at))) : undefined;
  // タブのまとまりを選んで足したものは、まとまりの後ろ（中に入れると、どのタブでも出て、タブを消すと一緒に消える）。
  const tabs = path.length > 0 && innerTabsAt(root, path)?.group.length === path.length;
  const alone = fresh === CARD_TEMPLATE && (wide || adding === CARD_TEMPLATE);
  // 隠れるヘッダーの題やタブを直した後に足した写真・棚・見出しなどは、本文の最後（ヘッダーに入れると、ふくらんで本文を隠す）。
  if (adding !== null && (wide || adding === "image" || adding === CARD_TEMPLATE || isSection(adding)) && path.some((_, depth) => headedPart(root, path.slice(0, depth + 1)) === "header")) return nextTo(root, []);
  // 箱・カードの中の部品を選んで足した、次の箱・カード・見出し・店の棚などは、箱の後ろ（続けて作るうちに、画面の残りが全部 1 つの箱に入っていかないように）。
  const box = adding !== null && (isSection(adding) || (wide && componentName(adding) !== null)) ? boxAround(root, path) : null;
  const whole = tabs ? path : (set ?? (alone ? path : box));
  const near = (whole === null ? null : addAfter(root, whole)) ?? nextTo(root, path, fresh);
  // 流れる帯の中は幅が決まらないので、横いっぱいの部品を入れると見えなくなる。置いたばかりの帯は中身（お知らせの文字）がそろっているので、何を足しても後ろ。
  const band = near !== null && nodeAt(root, near.parent)?.type === "marquee" && (fresh === "marquee" || (adding !== null && !flows(adding, library)));
  const target = band && near.parent.length > 0 ? addAfter(root, near.parent) : near;
  // 写真に重ねると下の物が読めなくなる入力欄・表などと、押すと動画のページが開く画像に続けて足した部品は、写真の後ろ。
  const over = target !== null && target.parent.length > 0 ? nodeAt(root, target.parent) : null;
  // 写真に重ねた文字の並びを選んで足した写真・見出しなども、写真に重ねず、写真の後ろ。
  if (target !== null && adding !== null && (adding === "image" || INPUT_TYPES.has(adding) || wide || isSection(adding)) && overPhoto(root, target.parent)) return addAfter(root, target.parent.slice(0, -1)) ?? target;
  if (target !== null && over !== null && (isVideoLink(over) || (isPictureStack(over) && adding !== null && (INPUT_TYPES.has(adding) || wide)))) return addAfter(root, target.parent) ?? target;
  // 上・下に固定した部品を選んで足したものは、本文の最後に入れる（一緒に固定すると、本文の見える所が狭くなる）。
  return target !== null && path.length > 0 && target.slot === "children" && besidePage(root, target.parent, target.index) !== null ? (nextTo(root, []) ?? target) : target;
}

/**
 * 部品 [copied] を、選んでいる [path] のすぐ後ろに貼ると並びが崩れる所の、代わりの置き場所。崩れない所は null。
 * 質問・手順の並び（同じ 1 組を増やすのはよい）、手順の番号と説明の間、隠れるヘッダーと重なる本文。
 */
export function pasteApart(root: Json, path: Path, copied: Json): Drop {
  const unit = unitPath(root, path);
  const last = unit[unit.length - 1];
  if (last?.index === undefined) return null;
  const parent = unit.slice(0, -1);
  const type = templateTypeOf(nodeAt(root, unit));
  const twin = type !== null && type === templateTypeOf(copied) && !isWholeSet(copied);
  const holder = parent.length > 0 ? nodeAt(root, parent) : null;
  const splits = isWholeSet(holder) ? !twin : isStepRow(holder);
  return splits || besideMark(root, path) !== null || besidePage(root, parent, last.index + 1) !== null ? addTarget(root, path) : null;
}

/** 箱の中に並べて使うテンプレ。 */
const ROWS: ReadonlySet<string> = new Set([`${TEMPLATE_PREFIX}listRow`, `${TEMPLATE_PREFIX}settingRow`]);
/** それだけで画面の 1 区切りになるもの（箱と、行でないテンプレ）。箱に入れたいときは、箱そのものを選んで足す。 */
const isSection = (type: string): boolean => type === BOX_PART.type || (type.startsWith(TEMPLATE_PREFIX) && !ROWS.has(type));

/** 部品 [path] を中に持つ、いちばん内側の箱・カード（余白を取った縦の枠）。画面の中身を丸ごと包む枠は、箱とみなさない。 */
function boxAround(root: Json, path: Path): Path | null {
  for (let depth = path.length - 1; depth > 0; depth--) {
    const at = path.slice(0, depth);
    const node = nodeAt(root, at);
    if (node?.type !== "column" || isMarginBox(node) || !padsSides(propsOf(node).padding)) continue;
    const siblings = nodeAt(root, unitPath(root, at).slice(0, -1))?.children;
    // 写真に重ねた文字の並びは、写真ごと 1 つのまとまり（addTarget が写真の後ろにする）。
    return Array.isArray(siblings) && (siblings.length > 1 || isCard(node)) && !overPhoto(root, at) ? at : null;
  }
  return null;
}

/** 番号と説明を並べた、手順の 1 組か。 */
const isStepRow = (node: JsonObject | null): boolean => node?.type === "row" && Array.isArray(node.children) && node.children.some(isMark);

/** 部品 [path] を含むまとまりの後ろ。 */
const addAfter = (root: Json, path: Path): Drop => dropTarget(root, unitPath(root, path), 1);

/** 写真・動画の上に物を載せる枠か。 */
export const isPictureStack = (node: JsonObject): boolean => node.type === "stack" && Array.isArray(node.children) && node.children.some((child) => isObject(child) && (child.type === "image" || child.type === "video"));

/** 写真の上に重ねた、文字の並びか（写真を下に敷いた枠の、すぐ中の縦の枠）。 */
const overPhoto = (root: Json, path: Path): boolean => {
  const stack = path.length > 1 ? nodeAt(root, path.slice(0, -1)) : null;
  return stack !== null && isPictureStack(stack) && nodeAt(root, path)?.type === "column";
};

/** 手順の番号・丸いアイコン・ロゴ・顔写真のような、小さく大きさを決めた枠（pt）。もう中身があれば、足した部品は入らない。 */
const MARK_SIZE = 80;
export const isMark = (value: Json | undefined): boolean => {
  if (!isObject(value) || value.type !== "stack" || !Array.isArray(value.children) || value.children.length === 0) return false;
  const { width, height } = propsOf(value);
  return typeof width === "number" && typeof height === "number" && width <= MARK_SIZE && height <= MARK_SIZE;
};

/** 枠と文字 1 つで作った、ボタンの形の部品（真ん中に揃えた、タップできる枠）か。中に部品を足すと、ボタンがふくらんで崩れる。 */
export function isButtonShape(node: JsonObject | null): boolean {
  if (node === null || (node.onTap ?? null) === null || propsOf(node).alignment !== "center") return false;
  const [label, ...rest] = childrenOf(node);
  return rest.length === 0 && isObject(label) && label.type === "text";
}

/** 番号・丸いアイコンか、その中の文字を選んで足したときの置き場所：横の説明の中。説明の枠が無ければ行の後ろ、同じ印だけの行ならすぐ隣。 */
function besideMark(root: Json, path: Path): Drop {
  const depth = [path.length, path.length - 1].find((at) => at > 0 && isMark(nodeAt(root, path.slice(0, at)) ?? undefined));
  if (depth === undefined) return null;
  const mark = path.slice(0, depth);
  const holder = mark.slice(0, -1);
  const row = nodeAt(root, holder);
  if (row?.type !== "row" || !Array.isArray(row.children) || row.children.every(isMark)) return dropTarget(root, mark, 1);
  const words = row.children.findIndex((child) => isObject(child) && child.type === "column" && hasText(child));
  return words >= 0 ? dropTarget(root, [...holder, { slot: "children", index: words }], 0.5) : afterRow(root, { parent: holder, slot: "children", index: 0 });
}

/** 縦に送る一覧（list・grid）か。 */
export const isDownList = (node: JsonObject): boolean => (node.type === "list" || node.type === "grid") && propsOf(node).axis !== "horizontal";

/** 一覧 [list] の上（header）・下（footer）の最後。いつも出る縦の枠がもうあれば、その中。 */
export function listEdge(root: Json, list: Path, slot: "header" | "footer"): NonNullable<Drop> {
  const edge = nodeAt(root, [...list, { slot }]);
  if (edge?.type === "column" && (edge.visible ?? null) === null) return { parent: [...list, { slot }], slot: "children", index: childrenOf(edge).length };
  return { parent: list, slot, index: edge === null ? 0 : 1 };
}

function nextTo(root: Json, path: Path, fresh: string | null = null): Drop {
  if (path.length === 0) {
    const stack = stackOf(root);
    const node = nodeAt(root, stack);
    // 縦の list・grid が画面いっぱいなら、最後の行の下（footer）に足す。いつも出る縦の枠がもうあればその中、ほかの物（続きを
    // 読んでいる印など）があれば、それを残して後ろに足す（insertDrop・placeNew が縦の枠で包む）。
    if (node !== null && isDownList(node)) return listEdge(root, stack, "footer");
    return dropTarget(root, stack, 0.5);
  }
  // 質問・手順・カウントダウンは、選び直した後・複製した後でも、中の 1 組や質問の文字を選んでいても、まとまりの後ろに足す（手順の説明を選んだときだけ、説明の中）。
  const whole = path.map((_, i) => path.slice(0, i + 1)).find((at) => isWholeSet(nodeAt(root, at)) && (path.length - at.length <= 1 || templateTypeOf(nodeAt(root, at)) !== STEPS_TEMPLATE));
  if (whole !== undefined) return addAfter(root, whole);
  if (fresh !== null && fresh.startsWith(TEMPLATE_PREFIX) && fresh !== CARD_TEMPLATE) {
    // 隠れるヘッダーは本文に重ねてあるので、本文の最後に足す。
    return fresh === HIDING_HEADER ? nextTo(root, []) : addAfter(root, path);
  }
  const button = [path, path.slice(0, -1)].find((at) => at.length > 0 && isButtonShape(nodeAt(root, at)));
  if (button !== undefined) return addAfter(root, button);
  const pane = innerTabPane(root, path);
  if (pane !== null) return pane;
  const mark = besideMark(root, path);
  if (mark !== null) return mark;
  // パネル・スクロールの中身をまとめた、同じ向きの枠があれば、その中（間隔・余白がそろう）。
  const holder = nodeAt(root, path);
  const gathers = holder?.type === "panel" ? "column" : holder?.type === "scroll" ? (isObject(holder.props) && holder.props.axis === "horizontal" ? "row" : "column") : null;
  const held = gathers !== null && Array.isArray(holder?.children) && holder.children.length === 1 ? holder.children[0] : undefined;
  if (isObject(held) && held.type === gathers) return dropTarget(root, [...path, { slot: "children", index: 0 }], 0.5);
  // カードは、余白の箱に入っていても、選んで足せば中に入る。
  const unit = isCard(nodeAt(root, path) ?? undefined) ? path : unitPath(root, path);
  const target = dropTarget(root, unit, unit.length > 0 && isMarginBox(nodeAt(root, unit)) ? 1 : 0.5);
  if (target !== null) return target;
  // 一覧の上（header）・下（footer）の文字などを選んでいるときは、そのすぐ後ろ（insertDrop・placeNew が縦の枠で包む）。
  const own = unit[unit.length - 1];
  if (own !== undefined && EDGE_SLOTS.has(own.slot)) return { parent: unit.slice(0, -1), slot: own.slot, index: 1 };
  // 一覧の 1 件の形など、部品が 1 つしか入らない所を選んでいるときは、それを持つ部品の後ろにする。
  for (let depth = unit.length - 1; depth > 0; depth--) {
    const outer = unit.slice(0, depth);
    if (outer[depth - 1]?.index !== undefined) return dropTarget(root, outer, 1);
  }
  // それも無ければ（読み込みの中身いっぱいの list など）、画面の最後にする。
  return nextTo(root, []);
}

/**
 * drop の場所へ部品を入れる。list の上・下（header・footer）は部品が 1 つしか入らないので、縦の枠を先に置いて（もうある物は枠の初めに
 * 残して）、その中に入れる（続けて足せるように）。
 */
export function insertDrop(root: Json, drop: NonNullable<Drop>, node: JsonObject): { root: JsonObject; path: Path } | null {
  const ready = withStack(root, drop);
  return ready === null ? null : insertAt(ready.root, ready.drop.parent, ready.drop.slot, ready.drop.index, node);
}

/** 箱に初めの部品を入れるときに付ける余白と間隔。小さく作った箱（丸い地など。どちらかの大きさがこれ未満）には、余白を付けると中身の場所が無くなる。 */
const CARD = { padding: 16, spacing: 8, tooSmall: 96 } as const;

/**
 * 空の箱（子の無い stack）に初めの部品を入れる前に、縦に並べる枠にする。重ねる枠のままだと、続けて入れた文字や写真が
 * 同じ場所に重なって読めない。揃えを決めてある箱は、重ねるつもりで作ったものなので変えない。箱でなければそのまま返す。
 */
export function openedBox(root: Json, parent: Path): Json {
  const node = nodeAt(root, parent);
  if (node === null || boxOf(node)?.content !== "empty") return root;
  const props = propsOf(node);
  if (props.alignment !== undefined && props.alignment !== null) return root;
  const next = copyObject(props);
  const set = (key: string) => props[key] !== undefined && props[key] !== null;
  const small = ["width", "height"].some((key) => typeof props[key] === "number" && props[key] < CARD.tooSmall);
  // 横並び・重ねる枠の中で幅いっぱいにすると、隣の部品を押しのけ、写真の上の札が端まで広がる。高さと縦横比で幅が決まる箱もそのまま。
  const across = ["row", "stack"].includes(nodeAt(root, parent.slice(0, -1))?.type ?? "") && parent.length > 0;
  // 幅・余白を名前付きのスタイルで決めてあるかもしれないなら、上書きしない。
  if (!set("width") && !set("style") && !across && !(set("height") && set("aspectRatio"))) put(next, "width", "fill");
  if (!set("padding") && !set("style") && !small) put(next, "padding", CARD.padding);
  if (!set("spacing")) put(next, "spacing", CARD.spacing);
  return updateAt(root, parent, (box) => switchFrame({ ...box, props: next, type: "stack" }, "column")) ?? root;
}

/** 一覧の上と下。部品が 1 つしか入らないので、足すときは縦の枠で包む。 */
const EDGE_SLOTS: ReadonlySet<string> = new Set(["header", "footer"]);

/** 置く前の下ごしらえ。空の箱を縦の枠にし、list の上・下（header・footer）には縦の枠を置く。返す drop は、下ごしらえの後の置き場所。 */
export function withStack(root: Json, at: NonNullable<Drop>): { root: Json; drop: NonNullable<Drop> } | null {
  const drop = insideHeaded(root, at);
  if (!EDGE_SLOTS.has(drop.slot)) return { root: drop.slot === "children" ? openedBox(root, drop.parent) : root, drop };
  const list = nodeAt(root, drop.parent);
  const before = list?.[drop.slot];
  const children = isObject(before) ? [before] : [];
  // 包む前は行の間隔が空いていた所なので、上の文字と足した部品の間も同じだけ空ける。
  const spacing = drop.slot === "header" ? (propsOf(list).spacing ?? null) : null;
  const stacked = updateAt(root, drop.parent, (at) => ({ ...at, [drop.slot]: { type: "column", props: { width: "fill", ...(spacing === null ? {} : { spacing }) }, children } }));
  return stacked === null ? null : { root: stacked, drop: { parent: [...drop.parent, { slot: drop.slot }], slot: "children", index: Math.min(drop.index, children.length) } };
}

/** 一覧の上・下に置くために足した縦の枠（withStack）が空になっていたら、枠ごと外す（残すと、一覧の上下に間が空く）。 */
export function withoutEmptyEdge(root: JsonObject, path: Path): JsonObject {
  const depth = path.findIndex((step) => step.slot === "header" || step.slot === "footer");
  const slot = path[depth]?.slot;
  if (slot === undefined) return root;
  const list = path.slice(0, depth);
  const edge = nodeAt(root, [...list, { slot }]);
  const { spacing: _, ...props } = propsOf(edge ?? {});
  if (edge === null || canonicalJson({ ...edge, props }) !== canonicalJson({ type: "column", props: { width: "fill" }, children: [] })) return root;
  return updateAt(root, list, (holder) => Object.fromEntries(Object.entries(holder).filter(([key]) => key !== slot))) ?? root;
}

/** 画面のたたき台 [screen] の、塗りを決めていないボタンを、ほかの画面のボタンの見た目にする。 */
export function withStoreButtons(screen: JsonObject, documents: Iterable<Json | null>): JsonObject {
  const look = commonButtonLook(documents);
  return look === null || !isObject(screen.body) ? screen : { ...screen, body: withButtonLook(screen.body, look) };
}

/** 塗りを決めていないボタン（テンプレの中のものも）を、店のボタンの見た目にする。 */
function withButtonLook(node: JsonObject, look: JsonObject): JsonObject {
  const props = propsOf(node);
  if (node.type === "button") return props.background === undefined ? { ...node, props: { ...props, ...look } } : node;
  return Array.isArray(node.children) ? { ...node, children: node.children.map((child) => (isObject(child) ? withButtonLook(child, look) : child)) } : node;
}

/**
 * 画面の端に置くとき、外側に余白が要るコンポーネントか：角の丸いまとまり・ボタンや文字 1 つだけのもの・自分の幅を決めていて左右の
 * 余白を取っていないもの（商品のカードなど）。ほかの、画面いっぱいに広がるものは、中で余白を取っている。
 */
function needsMargin(type: string, library: JsonObject): boolean {
  const name = componentName(type);
  const definition = name !== null && Object.hasOwn(library, name) ? library[name] : undefined;
  const body = isObject(definition) ? definition.body : undefined;
  if (!isObject(body)) return false;
  if (isCard(body) || (typeof body.type === "string" && BOXED.has(body.type))) return true;
  if (typeof body.type === "string" && PADDED.has(body.type)) return !isObject(body.props) || !padsSides(body.props.padding);
  if (!isObject(body.props)) return false;
  const { padding } = body.props;
  // 幅を引数で受けるなら、宣言した既定値で見る（置いたときは何も渡さない）。
  const arg = typeof body.props.width === "string" ? /^\$\{\s*args\.(\w+)\s*\}$/.exec(body.props.width)?.[1] : undefined;
  const width = arg === undefined ? body.props.width : declaredArgs(definition)[arg];
  return width !== undefined && width !== null && width !== "fill" && !padsSides(padding);
}

/** 横に並べる枠を、間を空けて置く。空きも余白も無いままだと、続けて入れた写真どうしがくっつき、画面の端まで付く。 */
function withRoom(row: JsonObject, padding: JsonObject | null): JsonObject {
  const props = propsOf(row);
  return { ...row, props: { spacing: CARD.spacing, ...(padding === null ? {} : { padding }), ...props } };
}

/** 中身の無い縦の枠か。 */
const isEmpty = (root: Json): boolean => isObject(root) && root.type === "column" && (!Array.isArray(root.children) || root.children.length === 0);

/** カウントダウンの終わりを、今から 1 週間後の日の終わり（[timeZone] の 23:59:59。無ければ端末の時刻）にする。 */
function withFreshEnd(node: JsonObject, { now, timeZone }: Clock): JsonObject {
  const [year, month, date] = localOf(new Date(now).toISOString(), timeZone).slice(0, 10).split("-").map(Number);
  // 日付に足す（7 × 24 時間を足すと、夏時間の終わりの週に 6 日後になることがある）。
  const day = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + 7)).toISOString().slice(0, 10);
  const end = stampIn(`${day}T23:59`, timeZone);
  return end === null || end === undefined ? node : (replaceDate(node, COUNTDOWN_END, keepSeconds(end, COUNTDOWN_END)) as JsonObject);
}

/** 空のパネルに、見出し・文・閉じるボタンを入れる（空のままだと、キャンバスにもアプリにも何も出ない）。 */
function filledPanel(node: JsonObject): JsonObject {
  const props = propsOf(node);
  return {
    ...node,
    props: { ...props, padding: 20 },
    // パネルには間隔を書けない（アプリでは中身がくっつく）ので、間隔は中の縦の枠に書く。
    children: [
      {
        type: "column",
        props: { width: "fill", spacing: 12 },
        children: [
          { type: "text", props: { text: "見出し", fontSize: 20, fontWeight: "bold" } },
          { type: "text", props: { text: "説明の文" } },
          { type: "button", props: { title: "閉じる", width: "fill" }, onTap: panelStep(props.bind as string, false) },
        ],
      },
    ],
  };
}

/** 置くときの時刻と、店の時間帯（無ければ端末の時刻）。 */
export interface Clock {
  now: number;
  timeZone?: string | undefined;
}

/** [path] の枠の中が、横に決まりの無い幅か（流れる帯と、横のスクロール・その中の、幅を決めていない枠）。 */
export function isOpenWide(root: Json, path: Path): boolean {
  const node = nodeAt(root, path);
  const props = isObject(node?.props) ? node.props : {};
  if (node?.type === "marquee" || (node?.type === "scroll" && props.axis === "horizontal")) return true;
  // 幅を決めていない縦の枠・重ねる枠も、中身に合わせて縮むので、「いっぱい」の幅の子しか無いと幅 0 になる。
  return (node?.type === "row" || node?.type === "column" || node?.type === "stack") && (props.width === undefined || props.width === null) && path.length > 0 && isOpenWide(root, path.slice(0, -1));
}

/**
 * ほかの所から運んで来た部品 [node] を、[parent] の中でも見える大きさにする。幅の決まりの無い所（横のスクロール・流れる帯）では、
 * 「いっぱい」の幅が中身の大きさになり、写真・動画・地図などは見えず、文字は折り返さない。余白だけの箱は、中の部品を見る。
 */
export function fittedTo(root: Json, parent: Path, node: JsonObject): JsonObject {
  if (!isOpenWide(root, parent)) return node;
  const props = propsOf(node);
  if (isMarginBox(node) && Array.isArray(node.children)) return { ...node, children: node.children.map((child) => (isObject(child) ? fittedTo(root, parent, child) : child)) };
  const spreads = typeof node.type === "string" && SPREADS.has(node.type) && (props.width === undefined || props.width === null);
  if (props.width !== "fill" && !spreads) return node;
  if (node.type !== "image") return { ...node, props: { ...props, width: 280 } };
  const size = nodeAt(root, parent)?.type === "marquee" ? 48 : 120;
  const shaped = ["height", "aspectRatio"].some((key) => props[key] !== undefined && props[key] !== null && props[key] !== "fill");
  return { ...node, props: { ...props, width: size, ...(shaped ? {} : { height: size }) } };
}

/** [path] の枠か、その外に、縦に動くものがあるか。 */
const scrollsDown = (root: Json, path: Path): boolean =>
  [path.length, ...path.map((_, i) => i)].some((depth) => {
    const node = nodeAt(root, path.slice(0, depth));
    return node !== null && ["scroll", "list", "grid"].includes(node.type) && !(isObject(node.props) && node.props.axis === "horizontal");
  });

/** 部品 [path] が、縦のスクロールと一緒に動くだけで、自分では縦に動かないか（自分か間の枠に高さを決めてあれば、自分で動く）。 */
export function movesWithPage(root: Json, path: Path): boolean {
  for (let depth = path.length; depth >= 0; depth--) {
    const node = nodeAt(root, path.slice(0, depth));
    const props = isObject(node?.props) ? node.props : {};
    if (depth < path.length && node?.type === "scroll" && props.axis !== "horizontal") return true;
    if (["height", "maxHeight"].some((key) => props[key] !== undefined && props[key] !== null)) return false;
  }
  return false;
}

/** 自分では幅の決まらない（親の幅いっぱいに使う）部品。幅の決まりの無い所では、幅を書かないと見えないか、折り返さない。 */
const SPREADS: ReadonlySet<string> = new Set(["video", "map", "pager", "swipeCards", "chart", "table", "calendar", "slider", "textField", "progress", "list", "grid", "marquee", "markdown", "html"]);

/** 大きさを [size] 四方に決めた写真。 */
function withBox(node: JsonObject, size: number): JsonObject {
  const { aspectRatio: _, ...props } = propsOf(node);
  return { ...node, props: { ...props, width: size, height: size } };
}

/** 置く所のすぐ前か後ろに、幅いっぱいのボタンがあるか（余白だけの箱は中を見る）。あれば、足すボタンの幅もそろえる。 */
function besideWideButton(root: Json, { parent, slot, index }: NonNullable<Drop>): boolean {
  const siblings = slot === "children" ? childrenOf(nodeAt(root, parent) as Json) : [];
  return [siblings[index - 1], siblings[index]].some((child) => {
    const node = isObject(child) && isMarginBox(child) ? childrenOf(child)[0] : child;
    return isObject(node) && node.type === "button" && propsOf(node).width === "fill";
  });
}

/** 新しい部品を置く。返す path は、置いた部品（余白の箱で包んだときは中の部品）。置けなければ null。 */
export function placeNew(before: Json, at: NonNullable<Drop>, type: string, documents: Iterable<Json | null>, library: JsonObject = {}, clock: Clock = { now: Date.now() }): { root: JsonObject; path: Path } | null {
  const ready = withStack(before, at);
  if (ready === null) return null;
  const { root, drop } = ready;
  const all = [...documents];
  let node = withOwnBinds(root, placedNode(type), { components: [library, ...all.map((document) => componentsOf(document))] });
  if (type === "panel") node = filledPanel(node);
  // 縦に動く画面では、すき間は決めた長さしか取らない。長さが無いと、足しても見えず、何も空かない。
  if (type === "spacer" && nodeAt(root, drop.parent)?.type !== "row") node = { ...node, props: { ...propsOf(node), minLength: 24 } };
  // 写真に重ねた文字の並びでは、隣の文字の色にそろえる（標準の黒のままだと、写真や暗い地の上で読めない）。
  if (type === "text" && overPhoto(root, drop.parent)) {
    const beside = childrenOf(nodeAt(root, drop.parent) as Json).find((child) => isObject(child) && child.type === "text" && propsOf(child).color !== undefined);
    if (beside !== undefined) node = { ...node, props: { ...propsOf(node), color: propsOf(beside).color as Json } };
  }
  // 紙吹雪は、画面いっぱいに舞わせる（重ねる枠を選んで置いたときは、その中）。コンポーネントの中身など、画面でないものはそのまま。
  if (type === "confetti" && nodeAt(root, drop.parent)?.type !== "stack" && (pageFrame(before) !== null || strewnPage(before) !== null || ["list", "grid"].includes(String((before as JsonObject).type)))) return strewn(before as JsonObject, node);
  // 横に流す・横にスクロールする並びの中は幅が決まらない。横いっぱいの写真は大きさが分からず、アプリで見えなくなる。
  if (type === "image" && drop.slot === "children" && isOpenWide(root, drop.parent)) node = withBox(node, nodeAt(root, drop.parent)?.type === "marquee" ? 48 : 120);
  else if (SPREADS.has(type) && drop.slot === "children" && isOpenWide(root, drop.parent)) node = { ...node, props: { ...propsOf(node), width: 280 } };
  // 縦に動く画面の中の縦のスクロールは、自分では動かない（ただの入れ物になる）。横に動く形にして、並べる枠も入れておく。
  if (type === "scroll" && drop.slot === "children" && scrollsDown(root, drop.parent)) node = { type, props: { axis: "horizontal", showsIndicators: false }, children: [withRoom({ type: "row", children: [] }, touchesEdge(root, drop.parent) ? edgeAt(root, drop.parent) : null)] };
  // 進み具合を決めないままだと、終わりの無い読み込みの印（動き続けるバー）になる。
  if (type === "progress") node = { ...node, props: { ...propsOf(node), value: 0.5 } };
  if (JSON.stringify(node).includes(COUNTDOWN_END)) node = withFreshEnd(node, clock);
  // 文にリンクを書いたら、そのまま開けるようにしておく（無いと、青いのにタップしても開かない文字になる）。
  if (type === "markdown" || type === "html") node = withOpenLinks(node);
  if (type === HIDING_HEADER) {
    const under = underHeader(before, node, all);
    // 空の画面には、テンプレの本文ごと置く。
    if (under !== null || !isEmpty(before)) return under;
  }
  const template = templateOf(type) !== null;
  if (template && drop.slot === "children") node = fittedTo(root, drop.parent, node);
  if (type === "button" || type === "panel" || template) {
    const look = commonButtonLook(all);
    if (look !== null) node = withButtonLook(node, look);
  }
  if (type === "button" && besideWideButton(root, drop)) node = { ...node, props: { ...propsOf(node), width: "fill" } };
  const edge = drop.slot === "children" && touchesEdge(root, drop.parent);
  if (edge && PADDED.has(type)) node = { ...node, props: { ...propsOf(node), padding: edgeAt(root, drop.parent) } };
  if (type === "row") node = withRoom(node, edge ? edgeAt(root, drop.parent) : null);
  const boxed = edge && (BOXED.has(type) || needsMargin(type, library) || (template && isCard(node)));
  if (boxed) node = inMargin(root, drop.parent, node);
  const inserted = insertAt(root, drop.parent, drop.slot, drop.index, node);
  if (inserted === null) return null;
  const placed = withGapBeside({ root: withoutLostFrames(root, inserted.root), path: inserted.path });
  if (type === "text") return { root: withOwnItemText(placed.root, placed.path), path: placed.path };
  return boxed ? { root: placed.root, path: [...placed.path, { slot: "children", index: 0 }] } : { root: placed.root, path: innerPath(placed.root, placed.path) };
}

/** パネル [path] のあった所に、押すとそのパネル [bind] が開くボタンを足した形と、ボタンの場所。重ねる枠の中など、並べて置けない所なら null。 */
export function withPanelButton(root: JsonObject, path: Path, bind: string, documents: Iterable<Json | null>): { root: JsonObject; path: Path } | null {
  const [parent, step] = [path.slice(0, -1), path.at(-1)];
  if (step?.index === undefined || step.slot !== "children" || nodeAt(root, parent)?.type === "stack") return null;
  const placed = placeNew(root, { parent, slot: step.slot, index: step.index }, "button", documents);
  const next = placed === null ? null : updateAt(placed.root, placed.path, (node) => ({ ...node, props: { ...propsOf(node), title: "開く" }, onTap: panelStep(bind, true) }));
  return placed === null || next === null ? null : { root: next, path: placed.path };
}

/** 外側に余白だけの箱を置いた部品。親の寄せ方（真ん中など）を、間に入る箱でも守る。 */
function inMargin(root: Json, parent: Path, node: JsonObject): JsonObject {
  const alignment = propsOf(nodeAt(root, parent) as Json).alignment;
  return withOuterMargin(node, edgeAt(root, parent), { width: "fill", ...(typeof alignment === "string" ? { alignment } : {}) });
}

/** 余白のある枠の中から写した部品 [node] を [parent] に貼る形。画面の端に付く所なら、足した部品と同じ余白を取る。 */
export function awayFromEdge(root: Json, parent: Path, node: JsonObject): JsonObject {
  const { padding, background, border } = propsOf(node);
  const frame = node.type === "column" || node.type === "row";
  const plain = unset(background) && unset(border);
  // すき間と、高さだけの空の枠は、端に付いていても見えない。
  if (!touchesEdge(root, parent) || node.type === "spacer" || (frame && plain && childrenOf(node).length === 0)) return node;
  if (plain && (frame || PADDED.has(String(node.type)))) {
    if (padsSides(padding)) return node;
    if (unset(padding)) return { ...node, props: { ...propsOf(node), padding: edgeAt(root, parent) } };
  }
  return isMarginBox(node) ? node : inMargin(root, parent, node);
}

/** 部品 [node] を [to] の中へ動かすとき、画面の端との間が変わらない形。[wasEdge] は動かす前の所が端に付くか。端に付く所へ出れば余白を付け、余白のある枠へ入れば足したときの余白を外す。 */
export function keepingEdge(root: Json, to: Path, node: JsonObject, wasEdge: boolean): JsonObject {
  const edge = touchesEdge(root, to);
  if (wasEdge === edge) return node;
  if (edge) return awayFromEdge(root, to, node);
  if (!padsSides(propsOf(nodeAt(root, to) ?? {}).padding)) return node;
  const [inner] = childrenOf(node);
  if (isMarginBox(node) && isObject(inner)) return inner;
  const { padding, ...props } = propsOf(node);
  const added = PADDED.has(String(node.type)) && isObject(padding) && padding.vertical === EDGE.vertical && unset(props.background) && unset(props.border);
  return added ? { ...node, props } : node;
}

/** 幅いっぱいに使う部品。文字や絵の横に並べると、細くつぶれて中身が読めない。 */
const WIDE: ReadonlySet<string> = new Set(["list", "grid", "pager", "swipeCards", "map", "table", "chart", "calendar", "video", "async"]);
/** 文字の行（見出しと「すべて見る」、ヘッダーのタブ、スイッチの付いた設定の行など）に並んでいるもの。 */
const WORDS: ReadonlySet<string> = new Set(["text", "icon", "spacer", "button", "toggle"]);

/** 店のコンポーネントが、棚・一覧のように横いっぱいに並べるものを持つか。 */
function holdsShelf(value: Json, depth = 0): boolean {
  if (depth > 32) return false;
  if (Array.isArray(value)) return value.some((child) => holdsShelf(child, depth + 1));
  if (!isObject(value)) return false;
  return (typeof value.type === "string" && (WIDE.has(value.type) || value.type === "scroll")) || Object.values(value).some((child) => holdsShelf(child as Json, depth + 1));
}

/** 部品 [type] が、幅いっぱいに使うものか（カードのほかのテンプレ・棚を持つコンポーネントも）。 */
function isWide(type: string, library: JsonObject): boolean {
  const name = componentName(type);
  const definition = name !== null && Object.hasOwn(library, name) ? library[name] : undefined;
  return WIDE.has(type) || (type.startsWith(TEMPLATE_PREFIX) && type !== CARD_TEMPLATE) || (isObject(definition) && holdsShelf(definition.body as Json));
}

/** それだけで画面の 1 区切りになり、一覧の 1 件ごとに繰り返すものではないか（テンプレと、横いっぱいに文や棚を出す店のコンポーネント。区切り線・商品のカードは 1 件の中でも使う）。 */
export function standsAlone(type: string, library: JsonObject = {}): boolean {
  if (type.startsWith(TEMPLATE_PREFIX)) return type !== CARD_TEMPLATE;
  const name = componentName(type);
  return name !== null && (isWide(type, library) || (squeezedInRow(type, library) && hasText(objectOf(library[name]).body ?? null)));
}

/** 画面にある部品 [node] が、それだけで画面の 1 区切りになるもの（棚・質問・バナー・カード・コンポーネントなど）か。 */
export const isWholeSection = (node: Json): boolean => isObject(node) && (componentName(String(node.type)) !== null || isWholeSet(node) || isCard(node) || isPictureStack(node) || holdsShelf(node));

/** 部品 [type] を横並びの中に落とすと、細くつぶれるか（幅いっぱいに作ったコンポーネントも）。 */
export function squeezedInRow(type: string, library: JsonObject = {}): boolean {
  const definition = library[componentName(type) ?? ""];
  const body = isObject(definition) && isObject(definition.body) ? definition.body : null;
  return isWide(type, library) || (body !== null && propsOf(body).width === "fill");
}

/** 流れる帯に流せる部品（中身の幅のもの）か。 */
const FLOWS: ReadonlySet<string> = new Set(["text", "icon", "image", "button", "row", "column", "stack", CARD_TEMPLATE]);
const flows = (type: string, library: JsonObject): boolean => FLOWS.has(type) || (componentName(type) !== null && !isWide(type, library));

/** [target] が文字の行の中で、置く部品 [type] が幅いっぱいに使うものなら、行の後ろに変える。並べるために作った枠（写真やカードの列）はそのまま（高さの決まらない一覧などは、入れると見えなくなるので後ろ）。 */
export function besideWords(root: Json, target: Drop, type: string, library: JsonObject = {}): Drop {
  if (target === null) return null;
  // テンプレのまとまり・店の棚やバナーは横いっぱいで作ってあるので、中身のある横並びに入れると細く潰れる。横並びが重なっていれば、外側の後ろ。
  if (standsAlone(type, library) && childrenOf(nodeAt(root, target.parent)).length > 0) {
    const across = target.parent.findIndex((_, depth) => nodeAt(root, target.parent.slice(0, depth + 1))?.type === "row");
    if (across >= 0) return afterRow(root, { ...target, parent: target.parent.slice(0, across + 1) });
  }
  // 一覧の行の見出しと説明の間に入れるのは、続きの文だけ。別の一覧の行・区切り線・写真などは、行の下。
  if (!LINES.has(type) && isRowWords(root, target.parent)) return afterRow(root, { ...target, parent: target.parent.slice(0, -1) });
  const row = nodeAt(root, target.parent);
  if (row?.type !== "row" || target.parent.length === 0) return target;
  const children = childrenOf(row);
  // 幅を分け合う写真を 2 枚以上並べた行に足す文字・ボタンは、行の下（中に入れると、写真が縮み、文字は端で切れる）。
  if (CAPTIONS.has(type) && children.length > 1 && children.every(sharesWidth)) return afterRow(root, target);
  // 一覧の行・プロフィールの頭（写真やアイコンの横に、見出しと説明）も同じ。写真を選び直した後に足した棚が、行の右端でつぶれないように。
  if (children.some((_, index) => isRowWords(root, [...target.parent, { slot: "children", index }]))) {
    const free = type === "icon" || type === "spacer" || ((type === "button" || type === "toggle") && childrenOf(children[children.length - 1] ?? null).length > 0);
    return free ? target : afterRow(root, target);
  }
  // 見出しと「すべて見る」・設定の行のような、すき間で両端に分けた文字の行に足すものは、行の下。アイコンと、右端が空いているときのボタン・スイッチは行の中。
  const parted = children.every(onlyWords) && children.some(hasText) && children.some(isSpacer);
  const inside = type === "icon" || type === "spacer" || ((type === "button" || type === "toggle") && isSpacer(children[children.length - 1] ?? null));
  if (parted && !inside) return afterRow(root, target);
  // カードは、カードや写真とだけ横に並べる。文字の行（一覧の行・お知らせの行など）に入れると、行ごと潰れる。
  if (type === CARD_TEMPLATE && children.some((child) => hasText(child) && !isCard(child))) return afterRow(root, target);
  if (!(squeezedInRow(type, library) || type === "scroll")) return target;
  const words = children.some((child) => hasText(child)) && children.every((child) => onlyWords(child));
  // 一覧などは、横に並べると高さを隣に合わせる。合わせる相手がいない行に入れると、高さが 0 になって何も見えない。
  const flat = collapsed({ ...row, children: [...children, placedNode(type)] }, "height") !== null;
  return words || flat ? afterRow(root, target) : target;
}

const isSpacer = (value: Json): boolean => isObject(value) && value.type === "spacer";

/** 一覧の行・プロフィールの頭の、アイコンや写真の横の文字だけの縦の枠か（縦の枠を並べた 2 段組みは含まない）。 */
function isRowWords(root: Json, path: Path): boolean {
  const node = nodeAt(root, path);
  const row = path.length > 1 ? nodeAt(root, path.slice(0, -1)) : null;
  return node?.type === "column" && onlyWords(node) && !isCard(node) && row?.type === "row" && Array.isArray(row.children) && row.children.length > 1 && row.children.every((child) => child === node || (isObject(child) && child.type !== "column"));
}

/** 見出しと説明の並びに続ける文。 */
const LINES: ReadonlySet<string> = new Set(["text", "markdown", "html", "spacer"]);
/** 写真の下に添えるもの。 */
const CAPTIONS: ReadonlySet<string> = new Set(["text", "markdown", "html", "button"]);
/** 横の並びで、残りの幅を分け合う写真か。 */
const sharesWidth = (value: Json): boolean => isObject(value) && value.type === "image" && propsOf(value).width === "fill";

/** 文字を直に持つか、文字だけの枠（番号の付いた手順・一覧の行の、見出しと説明）か。 */
const hasText = (value: Json): boolean => isObject(value) && (value.type === "text" || (Array.isArray(value.children) && value.children.some(hasText)));
/** 文字・アイコン・ボタン・スイッチと、それだけを入れた枠か。 */
const onlyWords = (value: Json): boolean => isObject(value) && typeof value.type === "string" && (WORDS.has(value.type) || (["row", "column", "stack"].includes(value.type) && childrenOf(value).length > 0 && childrenOf(value).every(onlyWords)));

/** 行の中の置き場所 [target] の代わりの、行の後ろ。 */
function afterRow(root: Json, target: NonNullable<Drop>): Drop {
  // 横に動くスクロールの中の行なら、行の隣も横に動く列の中なので、スクロールごと後ろへ。
  const outer = target.parent.slice(0, -1);
  const holder = nodeAt(root, outer);
  const sideways = holder?.type === "scroll" && isObject(holder.props) && holder.props.axis === "horizontal" && outer.length > 0;
  return dropTarget(root, sideways ? outer : target.parent, 1) ?? target;
}
