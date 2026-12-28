// 翻訳の画面の見せ方の判定（#1689 の作り直し）。訳すものの呼び名と、文言の「場所」（どの部品のどの文字か）を、
// 運営の人が読める言葉にする。EC の管理画面の翻訳のアプリにならい、行ごとに「場所・元の文・訳」を並べるために使う。React に触れない。

import { argLabel } from "./arg-labels.ts";
import { componentLabel, screenLabel } from "./component-labels.ts";
import { partInfo } from "./catalog.ts";
import { isObject, type Json } from "./json.ts";
import { at } from "./locale-texts.ts";
import type { TranslateResource, TranslateRow } from "./translate.ts";
import { componentName } from "./component-type.ts";

/** 訳すものの種類（選ぶ欄の並び順）。 */
export const RESOURCE_KINDS: ReadonlyArray<{ kind: TranslateResource["kind"]; label: string }> = [
  { kind: "screen", label: "画面" },
  { kind: "components", label: "店の共通の部品" },
  { kind: "app", label: "アプリ全体（タブなど）" },
];

/** 訳すものの呼び名（画面は題、無ければ画面の名前）。 */
export function resourceName(resource: TranslateResource): string {
  if (resource.kind === "app") return "アプリ全体（タブなど）";
  if (resource.kind === "components") return "店の共通の部品";
  return screenLabel(resource.base, resource.document);
}

/** 同じ呼び名のものがほかにもあれば、名前を添えた呼び名（「新しい画面（screen2）」）。選ぶ所で、どれか分かるようにする。 */
export function distinctResourceName(resource: TranslateResource, all: readonly TranslateResource[]): string {
  const name = resourceName(resource);
  return name !== resource.base && all.some((other) => other.base !== resource.base && other.kind === resource.kind && resourceName(other) === name) ? `${name}（${resource.base.replace(/^_(?:components|app)\./, "")}）` : name;
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  text: "文字",
  title: "題",
  subtitle: "小見出し",
  label: "文字",
  placeholder: "入力の見本",
  message: "文",
  accessibilityLabel: "読み上げの名前",
  accessibilityHint: "読み上げの説明",
  description: "説明",
  confirmLabel: "決めるボタンの文字",
  cancelLabel: "やめるボタンの文字",
  badge: "バッジ",
  caption: "添え書き",
  helperText: "入力の助けの文",
  errorText: "間違いの知らせ",
  emptyText: "0 件のときの文",
  alt: "説明（読み上げ）",
  leftLabel: "左へ払う操作の名前（読み上げ）",
  rightLabel: "右へ払う操作の名前（読み上げ）",
  valuePrefix: "数の前に付ける文字",
  valueSuffix: "数の後ろに付ける文字",
};

/** 部品の一覧に無い、文言を持つアクションなどの呼び名。 */
const OWNER_NAMES: Readonly<Record<string, string>> = {
  alert: "確認の窓",
  toast: "短い知らせ",
  sheet: "下から出る窓",
  share: "共有",
  menu: "メニュー",
  navigate: "開く画面",
};

/** 画面を閉じる前の確認（confirm-leave.ts）の文の呼び名。右の欄と同じ。 */
const LEAVE_NAMES: Readonly<Record<string, string>> = { title: "聞く文", message: "説明", leave: "閉じるボタン", stay: "残るボタン" };

/** 部品の上の文字（ボタンの title・label など）は「文字」と呼ぶ。 */
const CAPTION_KEYS = new Set(["title", "label", "text"]);

/** 中の値のキーでは呼べない文言（表のセル・グラフの項目など。locale-texts.ts の unnamedTexts）の呼び名。[inner] は props の下の場所。 */
function unnamedPlace(type: string, inner: ReadonlyArray<string | number>): string | null {
  const [group, at] = inner;
  const last = inner[inner.length - 1];
  if (type === "table" && group === "columns") return "表の列の名前";
  if (type === "table" && group === "rows" && typeof at === "number") return `表の ${at + 1} 行目${last === "alt" ? "の説明（読み上げ）" : ""}`;
  if (type === "chart" && group === "items") return "グラフの項目の名前";
  if (type === "chart" && group === "series") return "グラフの色分けの名前";
  return type === "calendar" && group === "labels" ? `カレンダーの ${String(last)} の文字` : null;
}

/** JSON Pointer を JSON の中の場所にする（数だけの段は番号）。 */
export function pathOf(pointer: string): Array<string | number> {
  if (pointer === "") return [];
  return pointer
    .slice(1)
    .split("/")
    .map((step) => step.replace(/~1/g, "/").replace(/~0/g, "~"))
    .map((step) => (/^(0|[1-9][0-9]*)$/.test(step) ? Number(step) : step));
}

/**
 * 1 か所の文言の場所の呼び名（「ボタンの文字」「上の帯の題」「お知らせのバナーの題」など）。
 * すぐ上の部品の呼び名と、キーの呼び名をつなぐ。部品の呼び名が分からなければキーの呼び名だけ。
 */
export function placeName(document: Json, pointer: string): string {
  // 式の中の文字（translate.ts の spotKey の `#番号`）は、文の途中だけのことがあるので、そう添える。
  const part = /#[0-9]+$/.exec(pointer);
  if (part !== null) return `${placeName(document, pointer.slice(0, part.index))}（場合によって変わる文の一部。つなぐ空白も書けます）`;
  const path = pathOf(pointer);
  const key = [...path].reverse().find((step): step is string => typeof step === "string") ?? "";
  // 部品に渡す値は、右の欄の呼び名（「見出し」「添え書き」など）と同じに呼ぶ。
  const inArgs = path.includes("args");
  const keyName = inArgs && argLabel(key) !== key ? argLabel(key) : (KEY_NAMES[key] ?? key);
  if (path.length === 1 && key === "title") return "画面の題";
  if (path[1] === "confirmLeave") return `閉じる前の確認の${LEAVE_NAMES[key] ?? keyName}`;
  if (path[0] === "navigation") return `上の帯の${keyName}`;
  if (path[0] === "tabs") return `タブの${keyName}`;
  for (let length = path.length - 1; length >= 0; length -= 1) {
    const value = at(document, path.slice(0, length));
    if (isObject(value) && typeof value.type === "string") {
      if (value.type === "text" && key === "text") return "文";
      if (value.type === "button" && CAPTION_KEYS.has(key)) return "ボタンの文字";
      const unnamed = path[length] === "props" ? unnamedPlace(value.type, path.slice(length + 1)) : null;
      if (unnamed !== null) return unnamed;
      const owner = OWNER_NAMES[value.type] ?? partInfo(value.type)?.label ?? componentLabel(componentName(value.type) ?? value.type);
      return `${owner}の${keyName}`;
    }
  }
  if (path[0] === "components" && typeof path[1] === "string") return `${componentLabel(path[1])}の${keyName}`;
  return keyName;
}

/** 文を 1 行の中で見せる形（差し込む値は「（値）」）。 */
export const shownText = (text: string): string => sourceParts(text).map((part) => (part.expression ? "（値）" : part.text)).join("");

/** 1 行の場所の呼び名（同じ文が何か所にもあれば「ほか N か所」を足す）。 */
export function rowPlace(resource: TranslateResource, row: TranslateRow): string {
  const first = row.pointers[0];
  if (first === undefined) return "";
  const name = placeName(resource.document, first);
  return row.pointers.length > 1 ? `${name}（ほか ${row.pointers.length - 1} か所）` : name;
}

/** 前・次へ送るときの行き先（端では止まる）。 */
export function stepResource(bases: readonly string[], current: string | null, step: -1 | 1): string | null {
  const index = current === null ? -1 : bases.indexOf(current);
  const next = index + step;
  return next >= 0 && next < bases.length ? (bases[next] as string) : null;
}

/** 公開の窓で、訳の残っている言語の版に添える文。元の文が変わったものは前の訳のまま出るので、分けて言う。 */
export function leftText({ untranslated, stale }: { untranslated: number; stale: number }): string {
  return [stale === 0 ? "" : `元の文を直したのに、前の訳のまま出る文が ${stale} 個あります。`, untranslated === 0 ? "" : `まだ訳していない文が ${untranslated} 個あります（元の言語のまま出ます）。`].join("");
}

/** [current] の次に訳が残っているもの（終わりまで来たら先頭から探す）。[left] は残りの数。無ければ null。 */
export function nextUnfinished(bases: readonly string[], current: string | null, left: (base: string) => number): string | null {
  const from = current === null ? 0 : bases.indexOf(current) + 1;
  return [...bases.slice(from), ...bases.slice(0, from)].find((base) => base !== current && left(base) > 0) ?? null;
}

/** 元の文を、そのまま出す文と差し込み（`${…}`。お客さんごとに変わる値）に分ける。差し込みは訳でもそのまま残す。 */
export function sourceParts(text: string): Array<{ text: string; expression: boolean }> {
  const parts: Array<{ text: string; expression: boolean }> = [];
  let rest = text;
  for (;;) {
    const start = rest.indexOf("${");
    const end = start < 0 ? -1 : rest.indexOf("}", start);
    if (start < 0 || end < 0) break;
    if (start > 0) parts.push({ text: rest.slice(0, start), expression: false });
    parts.push({ text: rest.slice(start, end + 1), expression: true });
    rest = rest.slice(end + 1);
  }
  if (rest !== "") parts.push({ text: rest, expression: false });
  return parts;
}
