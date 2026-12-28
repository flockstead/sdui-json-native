// 画面に重ねて出すパネルの開け閉め。開くボタンを付ける・画面を開いたときに出す・どこからも開かないパネルを知らせる。React に触れない。
// パネルは bind の置き場所が true の間だけ開く（仕様 13 節）ので、手順は setState で true / false を書くものにする。

import { withoutHidden } from "./hidden-visible.ts";
import { copyObject, isObject, type Json, type JsonObject, put, visitObjects } from "./json.ts";
import { firstWords } from "./layer-words.ts";
import type { Leftover } from "./release-leftovers.ts";
import type { StepMenuItem } from "./tap-choices.ts";

/** 式などでない、そのまま書いた置き場所の名前。 */
const PLACE = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;

/** 画面の中のパネル 1 つ。 */
export interface PanelPlace {
  /** 開いているかの置き場所。 */
  bind: string;
  /** 「パネル「お知らせ」」のような呼び名。 */
  label: string;
  /** 中に何も無い。 */
  empty: boolean;
  node: JsonObject;
  /** 場所（JSON Pointer）。 */
  at: string;
}

/** パネルの置き場所の名前。パネルでない・式で書いてあるなら null。 */
export function panelBind(node: Json | undefined): string | null {
  const bind = isObject(node) && node.type === "panel" && isObject(node.props) ? node.props.bind : null;
  return typeof bind === "string" && PLACE.test(bind) ? bind : null;
}

/** 画面 [root] の中のパネル（上から順）。同じ置き場所のパネルは一緒に開くので、初めの 1 つだけ。 */
export function panelsOf(root: Json): PanelPlace[] {
  const found = new Map<string, PanelPlace>();
  visitObjects(root, (node, at) => {
    const bind = panelBind(node);
    if (bind === null || found.has(bind)) return;
    const words = firstWords(node);
    const short = words === null ? null : [...words].length > 16 ? `${[...words].slice(0, 16).join("")}…` : words;
    found.set(bind, { bind, node, at, empty: !Array.isArray(node.children) || node.children.length === 0, label: short === null ? "パネル" : `パネル「${short}」` });
  });
  const panels = [...found.values()];
  // 呼び名が同じものは、何番目かを添えて見分ける。
  return panels.map((panel) => {
    const same = panels.filter(({ label }) => label === panel.label);
    return same.length === 1 ? panel : { ...panel, label: `${panel.label}（${same.indexOf(panel) + 1} つ目）` };
  });
}

/** パネルを開く・閉じる手順。 */
export const panelStep = (bind: string, open: boolean): JsonObject => ({ type: "setState", path: bind, value: open });

/** 「＋ 手順を足す」に並べる、パネルの開け閉め。[node] がパネルの中にあれば、そのパネルは閉じるほうを出す。 */
export function panelMenu(root: Json, node: Json): StepMenuItem[] {
  return panelsOf(root).map(({ bind, label, node: panel }) => {
    let inside = false;
    visitObjects(panel, (child) => void (inside ||= child === node && child !== panel));
    return inside
      ? { id: `panel:close:${bind}`, label: "このパネルを閉じる", make: () => panelStep(bind, false) }
      : { id: `panel:open:${bind}`, label: `${label}を開く`, make: () => panelStep(bind, true) };
  });
}

/** 手順がパネルの開け閉めなら、その言葉。ほかは null。 */
export function panelStepWords(root: Json, action: Json): string | null {
  if (!isObject(action) || action.type !== "setState" || typeof action.value !== "boolean") return null;
  const panel = panelsOf(root).find(({ bind }) => bind === action.path);
  return panel === undefined ? null : `${panel.label}を${action.value ? "開く" : "閉じる"}`;
}

/** 画面を開いたときに、パネルが出ているか（画面の初めの値が true）。 */
export function opensAtStart(document: Json, bind: string): boolean {
  let value: Json | undefined = isObject(document) ? document.state : undefined;
  for (const key of bind.split(".")) value = isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  return value === true;
}

/** 画面を開いたときにパネルを出す（出さない）ようにした画面。初めの値が書けない形なら null。 */
export function withOpenAtStart(document: Json, bind: string, open: boolean): JsonObject | null {
  if (!isObject(document) || document.body === undefined) return null;
  const write = (value: Json | undefined, [key, ...rest]: string[]): JsonObject | null => {
    if (key === undefined || (value !== undefined && value !== null && !isObject(value))) return null;
    const next = isObject(value) ? copyObject(value) : {};
    if (rest.length === 0) {
      if (open) put(next, key, true);
      else delete next[key];
      return next;
    }
    const inner = write(Object.hasOwn(next, key) ? next[key] : undefined, rest);
    if (inner === null) return null;
    if (Object.keys(inner).length === 0) delete next[key];
    else put(next, key, inner);
    return next;
  };
  const state = write(document.state, bind.split("."));
  if (state === null) return null;
  const next = copyObject(document);
  if (Object.keys(state).length === 0) delete next.state;
  else next.state = state;
  return next;
}

/**
 * パネル [bind] を開く手順のある所（場所）。その置き場所か、それを含むまとまりへ、閉じる値（false・null）以外を書くもの。
 * 式で書く値は、開くことがあるとみなす。
 */
export function panelOpeners(value: Json, bind: string): string[] {
  const found: string[] = [];
  visitObjects(value, (node, at) => {
    if (node.type !== "setState" || typeof node.path !== "string") return;
    const path = node.path;
    if (node.value === false || node.value === null || node.value === undefined) return;
    if (path === bind || bind.startsWith(`${path}.`) || path.includes("${")) found.push(at);
  });
  return found;
}

/** パネル [bind] が、この画面のどこからも開かないか。同じ置き場所を使うスイッチなどがあれば、それで開く。 */
export function neverOpens(document: Json, bind: string, library: JsonObject = {}): boolean {
  if (opensAtStart(document, bind)) return false;
  if (panelOpeners(document, bind).length > 0 || panelOpeners(library, bind).length > 0) return false;
  let shared = false;
  for (const value of [document, library]) visitObjects(value, (node) => void (shared ||= node.type !== "panel" && isObject(node.props) && node.props.bind === bind));
  return !shared;
}

/** どこからも開かない・中身の無いパネルの知らせ。 */
export function idlePanels(screens: ReadonlyArray<{ name: string; draft: Json | null }>, library: JsonObject, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name: screen, draft: written }) => {
    if (written === null) return [];
    const draft = withoutHidden(written);
    const whole = isObject(draft) && draft.body !== undefined;
    const root = whole ? (draft.body as Json) : draft;
    return panelsOf(root).flatMap(({ bind, label, empty, at }): Leftover[] => {
      const place = whole ? `/body${at}` : at;
      if (neverOpens(draft, bind, library)) return [{ screen, at: place, text: `画面「${labelOf(screen)}」の${label}は、開くボタンが無いので、お客さんには出ません。ボタンの「タップしたとき」に、このパネルを開く手順を足してください` }];
      return empty ? [{ screen, at: place, text: `画面「${labelOf(screen)}」の${label}は、中身がまだありません` }] : [];
    });
  });
}
