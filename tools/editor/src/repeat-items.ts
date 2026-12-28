// 一覧・グリッド・ページ送りに、画面の JSON へ直に書いた中身（`items` の配列）を、右の「内容」の欄で直す読み書き。
// 商品など、アプリが読み込む中身を並べるものは対象にしない。React に触れない。

import { movedTo } from "./reorder.ts";
import { dataLabel } from "./arg-labels.ts";
import { itemRouteName } from "./screen-links.ts";
import { typedAmount } from "./field-value.ts";
import { copyObject, isObject, type Json, type JsonObject, propsOf, put, unset, visitObjects } from "./json.ts";
import { isUnchosenMedia, SAMPLE_IMAGE } from "./sample-media.ts";
import { nodeAt, REPEATING, updateAt, type Path } from "./tree.ts";

/** 欄で足せる数。 */
export const MAX_REPEAT_ITEMS = 50;

/** 1 件の中の欄。image は写真（template の image・video の url）、text は見える文字、number は文字の中に見える数（値段など。数のまま書き戻す）、alt は写真の説明（読み上げ用）、color は色、route はタップすると移る画面、link はタップすると開く Web ページ・電話・メール、param はその画面へ渡す値（どの商品かなど）、other はほか（色・行き先など）に使っているもの。 */
export interface RepeatField {
  key: string;
  label: string;
  use: "image" | "text" | "number" | "alt" | "route" | "link" | "param" | "color" | "other";
}

export interface Repeat {
  fields: RepeatField[];
  rows: JsonObject[];
  /** 件を見分ける値の名前（props の key。無ければ undefined）。 */
  keyName?: string;
}

/** `items` の項目ごとに `template` を描く部品。 */
export const REPEATERS: ReadonlySet<string> = new Set(["list", "grid", "pager", "swipeCards", ...REPEATING]);

/** template の中で `item.<名前>` と読んでいる名前（読む順）と、その使い道。`item` を丸ごと・奥まで読むものがあれば null。 */
function fieldsOf(template: Json): Map<string, RepeatField["use"]> | null {
  const found = new Map<string, RepeatField["use"]>();
  let plain = true;
  const visit = (value: Json, use: RepeatField["use"]): void => {
    if (typeof value === "string") {
      if (!value.includes("${")) return;
      const whole = /^\$\{\s*item\.\w+\s*\}$/.test(value);
      const here = use === "image" && !whole ? "other" : use;
      for (const match of value.matchAll(/(?<![\w.])item(?!\w)(?:\.(\w+))?(\s*[.[])?/g)) {
        if (match[1] === undefined || match[2] !== undefined) plain = false;
        else if (here !== "other" || !found.has(match[1])) found.set(match[1], here === "text" ? (found.get(match[1]) ?? here) : here);
      }
    } else if (Array.isArray(value)) for (const child of value) visit(child, "other");
    else if (isObject(value)) {
      if (use === "param") {
        for (const child of Object.values(value)) visit(child as Json, "param");
        return;
      }
      const isMedia = value.type === "image" || value.type === "video";
      for (const [key, child] of Object.entries(value)) {
        if (key === "route" && value.type === "navigate" && itemRouteName(child) !== null) {
          visit(child as Json, "route");
          continue;
        }
        if (key === "url" && value.type === "openURL" && itemRouteName(child) !== null) {
          visit(child as Json, "link");
          continue;
        }
        if (key === "params" && value.type === "navigate" && itemRouteName(value.route) !== null) {
          visit(child as Json, "param");
          continue;
        }
        // 中の一覧の template の item は、その一覧の 1 件。
        if (key === "template" && typeof value.type === "string" && REPEATERS.has(value.type)) continue;
        if (key === "props" && isObject(child)) for (const [prop, inner] of Object.entries(child)) visit(inner as Json, isMedia && prop === "url" ? "image" : prop === "text" || prop === "title" ? "text" : isMedia && prop === "alt" ? "alt" : "other");
        else visit(child as Json, "other");
      }
    }
  };
  visit(template, "other");
  return plain ? found : null;
}

/** 色の値。 */
const HEX = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;

const LINK_LABEL = "タップすると開く Web ページ・電話・メール";

/** 直に書いた中身の並び。読み込む中身を並べるもの・欄で直せない形なら null。 */
export function repeatOf(node: JsonObject): Repeat | null {
  if (typeof node.type !== "string" || !REPEATERS.has(node.type) || !isObject(node.props) || node.template === undefined || node.template === null) return null;
  const rows = node.props.items;
  if (!Array.isArray(rows) || rows.length > MAX_REPEAT_ITEMS || !rows.every(isObject)) return null;
  const fields = fieldsOf(node.template);
  if (fields === null || fields.size === 0) return null;
  // 見える値がどの件も数なら、数の欄にする。
  const isAbsent = (value: Json | undefined) => value === undefined || value === null;
  for (const [key, use] of fields) if (use === "text" && rows.some((row) => typeof row[key] === "number") && rows.every((row) => typeof row[key] === "number" || isAbsent(row[key]))) fields.set(key, "number");
  // 文字でない値（数と文字の混ざったもの・真偽・入れ子）は、欄で直すと型が変わるので出さない。見える文字や写真がそうなら、並べたもの全部を出さない。
  const odd = (key: string) => fields.get(key) !== "number" && rows.some((row) => !isAbsent(row[key]) && typeof row[key] !== "string");
  if ([...fields].some(([key, use]) => use !== "other" && odd(key))) return null;
  // 地の色など、どの件も色の値は、名前（from・to など）でなく「色」と呼ぶ。
  const colors = [...fields.keys()].filter((key) => fields.get(key) === "other" && rows.length > 0 && rows.every((row) => typeof row[key] === "string" && HEX.test(row[key])));
  const labelOf = (key: string, use: RepeatField["use"]) => (use === "link" ? LINK_LABEL : colors.includes(key) ? (colors.length > 1 ? `色 ${colors.indexOf(key) + 1}` : "色") : dataLabel(key));
  const shown = [...fields].filter(([key]) => !odd(key)).map(([key, use]): RepeatField => ({ key, use: colors.includes(key) ? "color" : use, label: labelOf(key, use) }));
  // 色やほかの値は、文字・写真・行き先の後ろに出す（template では地の色が先に書いてあることが多い）。
  const late = (field: RepeatField) => Number(field.use === "color" || field.use === "other");
  shown.sort((a, b) => late(a) - late(b));
  const { key: keyName } = node.props;
  return shown.length === 0 ? null : { fields: shown, rows: rows as JsonObject[], ...(typeof keyName === "string" ? { keyName } : {}) };
}

export function withItemText(repeat: Repeat, index: number, key: string, text: string | number): JsonObject {
  return {
    items: repeat.rows.map((row, i) => {
      if (i !== index) return row;
      const next = copyObject(row);
      put(next, key, text);
      return next;
    }),
  };
}

/** 貼った文字を入れる欄。画面・商品を選ぶ欄や、色の欄には入れない。 */
const PASTED: ReadonlySet<RepeatField["use"]> = new Set(["text", "number", "image", "alt", "link"]);

/**
 * 何行もの文字 [cells]（表計算ソフトのマスか、行の並び）を、[index] 件目の [key] の欄から下へ 1 行ずつ、右の列は次の欄へ入れる。
 * 足りない件は足す。上限（50 件）で入らなかった行の数も返す。
 */
export function withPastedItems(repeat: Repeat, index: number, key: string, cells: readonly (readonly string[])[]): { props: JsonObject; skipped: number } {
  const keys = repeat.fields.filter(({ use }) => PASTED.has(use)).map((field) => field.key);
  const numbers = new Set(repeat.fields.filter(({ use }) => use === "number").map((field) => field.key));
  const first = keys.indexOf(key);
  const fit = cells.slice(0, MAX_REPEAT_ITEMS - index);
  let rows = repeat.rows;
  while (rows.length < index + fit.length) {
    const grown = addRepeatItem({ ...repeat, rows })?.items;
    if (!Array.isArray(grown)) break;
    rows = grown as JsonObject[];
  }
  const items = rows.map((row, i) => {
    const line = fit[i - index];
    if (line === undefined || first < 0) return row;
    const next = copyObject(row);
    line.forEach((cell, c) => {
      const to = keys[first + c];
      if (to === undefined) return;
      // 数の欄に数でない文字は入れない（元の数を残す）。
      const amount = numbers.has(to) ? typedAmount(cell) : cell.trim();
      if (amount !== null) put(next, to, amount);
    });
    return next;
  });
  return { props: { items }, skipped: cells.length - fit.length };
}

/** 1 件を最後に足す（写真はまだ選んでいない形、見える文字は仮の文字、色・値段の数などは前の件と同じ）。いっぱいなら null。 */
export function addRepeatItem(repeat: Repeat): JsonObject | null {
  if (repeat.rows.length >= MAX_REPEAT_ITEMS) return null;
  const row: JsonObject = {};
  const last = repeat.rows.at(-1);
  for (const { key, use, label } of repeat.fields) {
    if (use !== "other" && use !== "color" && use !== "number") put(row, key, use === "route" || use === "link" || use === "alt" || use === "param" ? "" : use === "image" ? SAMPLE_IMAGE : `${typeof last?.[key] === "string" && /^項目 \d+$/.test(last[key]) ? "項目" : label} ${repeat.rows.length + 1}`);
    else if (last?.[key] !== undefined) put(row, key, last[key] as Json);
  }
  // 欄に出さない値（渡す値の入れ子など）も、前の件と同じにする。
  for (const [key, value] of Object.entries(last ?? {})) if (!Object.hasOwn(row, key) && !repeat.fields.some((field) => field.key === key)) put(row, key, value as Json);
  // 行を見分ける値（id と props の key）がほかの行にあれば、重ならない値で足す。
  for (const name of new Set(["id", repeat.keyName ?? "id"])) {
    if (repeat.fields.some(({ key, use }) => key === name && use !== "other")) continue;
    const used = new Set(repeat.rows.map((existing) => existing[name]));
    const numbers = [...used].filter((value) => typeof value === "number");
    if (numbers.length > 0) put(row, name, Math.max(...numbers) + 1);
    else if ([...used].some((value) => typeof value === "string")) {
      let n = repeat.rows.length + 1;
      while (used.has(`item${n}`)) n++;
      put(row, name, `item${n}`);
    }
  }
  return { items: [...repeat.rows, row] };
}

/** 写真 [urls] をまとめて入れる。まだ写真を選んでいない件から順に入れ、余った分は件を足す（上限を超えた分は入らない）。写真の欄が無ければ null。 */
export function withItemPhotos(repeat: Repeat, urls: readonly string[]): JsonObject | null {
  const key = repeat.fields.find(({ use }) => use === "image")?.key;
  if (key === undefined || urls.length === 0) return null;
  const left = [...urls];
  let rows = repeat.rows.map((row) => (left.length > 0 && isUnchosenMedia(row[key] ?? undefined) ? { ...row, [key]: left.shift() as string } : row));
  for (const url of left) {
    const added = addRepeatItem({ ...repeat, rows });
    if (added === null) break;
    rows = (added.items as JsonObject[]).map((row, i, all) => (i === all.length - 1 ? { ...row, [key]: url } : row));
  }
  return { items: rows };
}

export function removeRepeatItem(repeat: Repeat, index: number): JsonObject {
  return { items: repeat.rows.filter((_, i) => i !== index) };
}

/** [from] 件目を、[gap] 件目の前（件の数なら最後）へ動かす。動かないなら null。 */
export function moveRepeatItem(repeat: Repeat, from: number, gap: number): JsonObject | null {
  const items = movedTo(repeat.rows, from, gap);
  return items === null ? null : { items };
}

/** 1 件ごとに選ぶタップの行き先：画面か、Web ページ・電話・メール。 */
const ITEM_TAPS = {
  route: { type: "navigate", route: "${item.route}", presentation: "push" },
  link: { type: "openURL", url: "${item.link}" },
} as const;

/**
 * 1 件ごとにタップすると移る画面（[key] が link なら、開く Web ページ・電話・メール）を決められるようにする（template にタップの動きを足し、どの件もまだ選んでいない形にする）。
 * 写真だけのものは、読み上げで何の写真か分かるように、説明の欄も足す。
 * もうタップの動きがあるもの・template がコンポーネントのもの（コンポーネントの動きと重なる）は null。
 */
export function withItemRoutes(node: JsonObject, key: keyof typeof ITEM_TAPS = "route"): JsonObject | null {
  const repeat = repeatOf(node);
  const template = node.template;
  if (repeat === null || !isObject(template) || (template.onTap !== undefined && template.onTap !== null)) return null;
  if (typeof template.type !== "string" || template.type.startsWith("@") || repeat.fields.some((field) => field.use === key || field.key === key)) return null;
  // もう行き先を持つ行は、その値を残す。
  if (repeat.rows.some((row) => row[key] !== undefined && row[key] !== null && typeof row[key] !== "string")) return null;
  const next = copyObject(node);
  const props = propsOf(template);
  const describes = template.type === "image" && (props.alt === undefined || props.alt === null) && (props.accessibilityLabel === undefined || props.accessibilityLabel === null) && repeat.rows.every((row) => row.alt === undefined);
  put(next, "props", { ...(node.props as JsonObject), items: repeat.rows.map((row) => ({ ...row, ...(describes ? { alt: "" } : {}), [key]: row[key] ?? "" })) });
  put(next, "template", { ...template, ...(describes ? { props: { ...props, alt: "${item.alt}" } } : {}), onTap: { ...ITEM_TAPS[key] } });
  return next;
}

/** 足した文字に使う名前（まだどの件にも無いもの）。 */
const CAPTION_KEYS = ["title", "subtitle", "caption", "text"] as const;

/** 1 件ごとに違う文字を入れられるように、どの件にも仮の文字を足す。読む式（`${item.title}` など）と新しい `items`。使える名前が無ければ null。 */
function newItemText(repeat: Repeat): { text: string; items: JsonObject[] } | null {
  const key = CAPTION_KEYS.find((name) => repeat.rows.every((row) => !Object.hasOwn(row, name)) && repeat.fields.every((field) => field.key !== name));
  if (key === undefined || repeat.rows.length === 0) return null;
  return { text: `\${item.${key}}`, items: repeat.rows.map((row, i) => ({ ...row, [key]: `${dataLabel(key)} ${i + 1}` })) };
}

/** 「＋ 1 件足す」「＋ 1 件ごとに文字を足す」が入れた仮の文字（「見出し 2」など）で、まだ書き換えていないもの。並びの順。 */
export function untouchedItemTexts(node: JsonObject): string[] {
  const repeat = repeatOf(node);
  if (repeat === null) return [];
  const texts = repeat.fields.filter(({ use }) => use === "text");
  return repeat.rows.flatMap((row) => texts.flatMap(({ key, label }) => {
    const text = row[key];
    return typeof text === "string" && text.startsWith(`${label} `) && /^\d+$/.test(text.slice(label.length + 1)) ? [text] : [];
  }));
}

/** ページ送りの点のために、文字の下に空ける高さ。 */
export const DOTS = 24;

/** ページ送り [node] が、下に今どこかを示す点を重ねるか。 */
export const hasDots = (node: JsonObject | null): boolean => node?.type === "pager" && (!isObject(node.props) || (node.props.showsIndicators ?? node.props.showsIndicator) !== false);

/** 1 件の形の最後に、件ごとに違う文字を足す（写真だけの形なら、写真の下に並べる）。足せなければ null。 */
export function withItemCaption(node: JsonObject): JsonObject | null {
  const repeat = repeatOf(node);
  const template = node.template;
  const added = repeat === null ? null : newItemText(repeat);
  if (added === null || !isObject(template)) return null;
  const props = propsOf(template);
  const caption = (padding: Json | undefined, color: Json | undefined): JsonObject => ({ type: "text", props: { text: added.text, ...(unset(color) ? {} : { color }), ...(unset(padding) ? {} : { padding }) } });
  const next = copyObject(node);
  put(next, "props", { ...(node.props as JsonObject), items: added.items });
  if (template.type === "column" && Array.isArray(template.children)) {
    // 前からある文字と、左と色をそろえる。
    const last = template.children.at(-1);
    const { padding, color } = isObject(last) && last.type === "text" ? propsOf(last) : {};
    put(next, "template", { ...template, children: [...template.children, caption(padding, color)] });
    return next;
  }
  // 端まで広がる写真の下では、文字だけ端から離す。文字の行の下では、上の文字と左をそろえる。
  const side = isObject(props.padding) && typeof props.padding.horizontal === "number" ? props.padding.horizontal : node.type === "pager" || node.type === "swipeCards" ? 16 : null;
  // ページ送りの下には、今どこかを示す点が重なる。
  const dots = hasDots(node);
  // 重ねたカードは、地の色が無いと、後ろのカードの文字が透けて重なる。端末が夜の見た目でも読めるように、文字の色も決める。
  const stacked = node.type === "swipeCards";
  const { onTap, ...inner } = template;
  put(next, "template", {
    type: "column",
    props: { width: "fill", ...(props.height === "fill" ? { height: "fill" } : {}), ...(side === null ? { spacing: 4 } : {}), ...(dots ? { padding: { bottom: DOTS } } : {}), ...(stacked ? { background: "#FFFFFF" } : {}) },
    // 文字の所をタップしても、写真と同じ画面へ移るようにする。
    ...(onTap === undefined ? {} : { onTap }),
    children: [inner, caption(side === null ? undefined : { horizontal: side, vertical: dots ? 4 : 8 }, stacked ? "#1C1C1E" : undefined)],
  });
  return next;
}

/** 一覧の部品 [node] に [withPastedItems] と同じく入れ、右に余る列は、1 件ごとの文字を足して入れる（「商品名・値段」の表の値段を捨てない）。cut は、それでも入らなかった列の数。[shown] は欄に出している並び（1 件の形がコンポーネントなら、中身を開いて読んだもの）。 */
export function withPastedNode(node: JsonObject, index: number, key: string, cells: readonly (readonly string[])[], shown: Repeat | null = repeatOf(node)): { node: JsonObject; skipped: number; cut: number } | null {
  // どの行も空の右の列は、無いものとみなす。
  const width = cells.reduce((most, line) => line.reduce((end, cell, c) => (cell.trim() === "" ? end : Math.max(end, c + 1)), most), 0);
  const lines = cells.map((line) => line.slice(0, width));
  const room = (repeat: Repeat): number => {
    const keys = repeat.fields.filter(({ use }) => PASTED.has(use)).map((field) => field.key);
    return keys.length - Math.max(0, keys.indexOf(key));
  };
  let ready = node;
  let repeat = shown;
  while (repeat !== null && room(repeat) < width) {
    const wider = withItemCaption(ready);
    const grown = wider === null ? null : repeatOf(wider);
    if (wider === null || grown === null || room(grown) <= room(repeat)) break;
    ready = wider;
    repeat = grown;
  }
  if (repeat === null) return null;
  const pasted = withPastedItems(repeat, index, key, lines);
  return { node: { ...ready, props: { ...propsOf(ready), ...pasted.props } }, skipped: pasted.skipped, cut: Math.max(0, width - room(repeat)) };
}

/** 1 件の形の中に置いた文字 [path] を、件ごとに違う文字にする（そのままだと、どの件にも同じ文字が出る）。1 件の形の中でなければそのまま。 */
export function withOwnItemText(root: JsonObject, path: Path): JsonObject {
  const at = path.map((step) => step.slot).lastIndexOf("template");
  const owner = at < 0 ? null : nodeAt(root, path.slice(0, at));
  const repeat = owner === null ? null : repeatOf(owner);
  const added = repeat === null ? null : newItemText(repeat);
  if (added === null) return root;
  const bound = updateAt(root, path, (text) => ({ ...text, props: { ...propsOf(text), text: added.text } }));
  return (bound === null ? null : updateAt(bound, path.slice(0, at), (list) => ({ ...list, props: { ...propsOf(list), items: added.items } }))) ?? root;
}

/** 直に書いた中身のうち、タップすると画面を移る写真なのに、説明の欄が空のものの場所（一覧の部品の JSON Pointer。写真 1 枚に 1 つ）。 */
export function unnamedPhotos(document: Json | null): string[] {
  const found: string[] = [];
  const visit = (value: JsonObject, at: string): void => {
    const repeat = repeatOf(value);
    const alt = repeat?.fields.find((field) => field.use === "alt")?.key;
    if (repeat !== null && alt !== undefined && isObject(value.template) && value.template.type === "image" && (Array.isArray(value.template.onTap) ? value.template.onTap.length > 0 : isObject(value.template.onTap))) {
      for (const row of repeat.rows) if (typeof row[alt] !== "string" || row[alt].trim() === "") found.push(at);
    }
  };
  if (document !== null) visitObjects(document, visit);
  return found;
}
