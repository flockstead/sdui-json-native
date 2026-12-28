// 公開する画面に残っている、部品を置いたときのままの文字（「ボタン」「見出し」「項目 1」など）と、入れてもらった内容をどこにも
// 使わない入力欄を見つけて、知らせる文にする。どちらも画面は正しく描けるので、公開の前の検査に掛からない。React に触れない。

import { definitionsOf, withOpenTemplate } from "./open-template.ts";
import { BAR_BUTTON_KEYS } from "./screen-bar.ts";
import { screenTitleAt } from "./component-labels.ts";
import { componentsOf, usedArgs } from "./components.ts";
import { withoutHidden } from "./hidden-visible.ts";
import { isUnusedInput } from "./input-bind.ts";
import { escapeToken, isObject, type Json, type JsonObject, objectOf, propsOf, visitObjects } from "./json.ts";
import { isTextKey } from "./locale-texts.ts";
import type { Leftover } from "./release-leftovers.ts";
import { isPlaceholder } from "./placeholders.ts";
import { untouchedItemTexts } from "./repeat-items.ts";
import { placedNode } from "./tree.ts";
import { findingKey } from "./unfinished-parts.ts";
import { NEW_SCREEN_TITLE } from "./workspace.ts";
import { componentName } from "./component-type.ts";

/** ふつうの言葉でもあるはじめの文字は、テンプレの文字の大きさのままのときだけ数える（項目の名前の「タイトル」などを数えない）。 */
const SIZED: ReadonlyMap<string, number> = new Map([["タイトル", 22], ["本文", 17], ["名前", 17], ["ひとこと", 14], ["説明", 14]]);
/** まるごと見本の文章・表・グラフ・コード・地図の場所。文字でなく、部品の呼び名で知らせる。 */
const SAMPLES: ReadonlyArray<{ type: string; key: string; label: string }> = [
  { type: "markdown", key: "text", label: "Markdown の見本" },
  { type: "html", key: "text", label: "HTML の見本" },
  { type: "table", key: "rows", label: "表の見本" },
  { type: "chart", key: "items", label: "グラフの見本" },
  { type: "qrCode", key: "value", label: "QR コードの見本" },
  { type: "barcode", key: "value", label: "バーコードの見本" },
  { type: "map", key: "pins", label: "地図の見本の場所" },
];

/** 流れる帯の案内の文。 */
const MARQUEE_TEXT = propsOf((placedNode("marquee").children as Json[])[0]).text;

/** 地図のはじめのピンの名前。 */
const PIN_TITLE = ((placedNode("map").props as JsonObject).pins as JsonObject[])[0]?.title as string;

/** 見本 [sample] のままか。表・グラフ・地図のように並びなら、後ろに足しただけで見本が全部残っているものも含む。 */
function isSample(sample: Json | undefined, value: Json | undefined): boolean {
  const kept = Array.isArray(sample) && Array.isArray(value) ? value.slice(0, sample.length) : value;
  return JSON.stringify(sample) === JSON.stringify(kept);
}

/** 置いたときのままの所（見える文字と、部品の場所）。画面の中の順。[library] は店の共通のコンポーネント。 */
export function untouchedTexts(document: Json | null, library: JsonObject = {}): Array<{ text: string; at: string }> {
  const found: Array<{ text: string; at: string }> = [];
  let titled = false;
  const find = definitionsOf(document, library);
  const visit = (value: Json, at: string, depth: number): void => {
    if (depth > 128) return;
    if (Array.isArray(value)) return value.forEach((child, i) => visit(child, `${at}/${i}`, depth + 1));
    if (!isObject(value)) return;
    const props = value.props;
    // コンポーネントに渡す文字とコードの中身（渡していなければもとの値）。宣言に無い引数は画面に出ないので数えない。
    const used = componentName(value.type);
    if (used !== null) {
      const given = objectOf(value.args);
      const definition = componentsOf(document)[used] ?? (Object.hasOwn(library, used) ? library[used] : undefined);
      // 宣言が分からなければ、渡している値だけを見る。
      for (const [key, fallback] of Object.entries(definition === undefined ? given : usedArgs(definition))) {
        const text = Object.hasOwn(given, key) ? given[key] : fallback;
        const code = SAMPLES.find(({ type, key: prop }) => (type === "qrCode" || type === "barcode") && text === (placedNode(type).props as JsonObject)[prop]);
        if (code !== undefined) found.push({ text: code.label, at });
        if (isTextKey(key, true) && isPlaceholder(text)) found.push({ text: `「${text}」`, at });
      }
    }
    for (const text of untouchedItemTexts(withOpenTemplate(value, find))) found.push({ text: `「${text}」`, at });
    if (typeof value.type === "string" && isObject(props)) {
      const sample = SAMPLES.find(({ type, key }) => type === value.type && isSample((placedNode(type).props as JsonObject)[key], props[key]));
      if (sample !== undefined) found.push({ text: sample.label, at });
      if (props.text === MARQUEE_TEXT) found.push({ text: "流れる帯の見本", at });
      if (titled && props.text === NEW_SCREEN_TITLE) found.push({ text: `「${NEW_SCREEN_TITLE}」`, at });
      if (value.type === "text" && typeof props.text === "string" && SIZED.get(props.text) !== undefined && SIZED.get(props.text) === props.fontSize) found.push({ text: `「${props.text}」`, at });
      for (const key of ["text", "title", "label"]) if (isPlaceholder(props[key])) found.push({ text: `「${props[key]}」`, at });
      // 場所だけを直して、名前を直し忘れたピン。
      if (value.type === "map" && sample === undefined && Array.isArray(props.pins) && props.pins.some((pin) => isObject(pin) && pin.title === PIN_TITLE)) found.push({ text: `地図の「${PIN_TITLE}」`, at });
      const rows = value.type === "picker" ? props.options : value.type === "chart" ? undefined : props.items;
      if (Array.isArray(rows)) for (const row of rows) if (isObject(row)) for (const key of ["title", "label"]) if (isPlaceholder(row[key])) found.push({ text: `「${row[key]}」`, at });
    }
    for (const [key, child] of Object.entries(value)) if (key !== "props" && !(depth === 0 && key !== "body" && document !== null && isObject(document) && document.body !== undefined)) visit(child as Json, `${at}/${escapeToken(key)}`, depth + 1);
  };
  if (document === null) return found;
  const bar = objectOf(objectOf(document).navigation);
  for (const key of BAR_BUTTON_KEYS) {
    const buttons = bar[key];
    if (Array.isArray(buttons)) buttons.forEach((action, i) => isObject(action) && isPlaceholder(action.label) && found.push({ text: `「${action.label}」`, at: `/navigation/${key}/${i}` }));
  }
  // 題が上の帯・重ねたヘッダーなどから取れた画面では、作ったときの見出しが本文に残っていても、画面の題としては知らせない（release-leftovers.ts）ので、ここで数える。
  const title = screenTitleAt(document)?.title ?? NEW_SCREEN_TITLE;
  titled = title !== NEW_SCREEN_TITLE || (isObject(document) && isObject(document.navigation) && document.navigation.title === title);
  visit(document, "", 0);
  return found;
}

/** 入れてもらった内容をどこにも使わない入力欄の場所。 */
function unusedInputs(document: Json, library: JsonObject): string[] {
  const found: string[] = [];
  const visit = (node: JsonObject, at: string): void => {
    if (isUnusedInput(document, node, library)) found.push(at);
  };
  visitObjects(document, visit, (key) => key !== "components");
  return found;
}

/** 1 つの画面で、文字・入力欄の順に 1 行ずつ。例に出す文字は 3 つまで。 */
export function untouched(screens: ReadonlyArray<{ name: string; draft: Json | null }>, library: JsonObject, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name: screen, draft: written }) => {
    if (written === null) return [];
    const draft = withoutHidden(written);
    const out: Leftover[] = [];
    const texts = untouchedTexts(draft, library);
    const words = [...new Set(texts.map(({ text }) => text))];
    if (texts[0] !== undefined) out.push({ screen, at: texts[0].at, fix: "words", text: `画面「${labelOf(screen)}」に、置いたときのままの所が ${texts.length} か所あります（${words.slice(0, 3).join("・")}${words.length > 3 ? " など" : ""}）。お客さんにもそのまま見えます`, keys: texts.map(({ text }) => findingKey("words", text)) });
    const inputs = unusedInputs(draft, library);
    if (inputs[0] !== undefined) out.push({ screen, at: inputs[0], text: `画面「${labelOf(screen)}」に、お客さんが入れた内容をどこにも送らない・使わない入力欄が ${inputs.length} か所あります。その欄を選ぶと、右に使い方（店のサーバに送るなど）が出ます` });
    return out;
  });
}
