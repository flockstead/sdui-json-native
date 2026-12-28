// 右の欄の「アプリの骨格」（仕様 18 節の JSON。下のタブの並び・名前・アイコン・最初の画面・バッジ・バーの色）の読み書き。
// React に触れない。どの関数も新しい値を返し、渡した値は変えない。キーの順は元のまま（足すキーは後ろ）。

import { movedTo } from "./reorder.ts";
import { themeInUse } from "./appearance.ts";
import { copyObject, isObject, put, type Json, type JsonObject } from "./json.ts";
import { checkContrast } from "./release-contrast.ts";
import { COPY_SUFFIX } from "./copy-suffix.ts";

/** タブの数の上限（スキーマの tabs の maxItems）。 */
export const MAX_TABS = 5;

/** アプリ名の決まり（配信の Worker の SCREEN_NAME と同じ）。 */
export const APP_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** 色を書けるバー。 */
export type Bar = "tabBar" | "navigationBar";

/** バーごとに書ける色のキー（スキーマの tabBar・navigationBar）。 */
export const BAR_COLORS: Readonly<Record<Bar, readonly string[]>> = {
  tabBar: ["tint", "background"],
  navigationBar: ["background", "tint", "title"],
};

/** バーと、その色の呼び名。 */
export const BAR_LABELS: Readonly<Record<Bar, string>> = { tabBar: "下のタブのバー", navigationBar: "上のバー" };
export const BAR_COLOR_LABELS: Readonly<Record<Bar, Readonly<Record<string, string>>>> = {
  tabBar: { tint: "選んでいるタブの色", background: "背景" },
  navigationBar: { background: "背景", tint: "ボタンの色", title: "題の色" },
};

/** タブの欄で直せるキー（id は renameTab で直す）。 */
export type TabField = "label" | "icon" | "route" | "badge";

/** 名前を聞かずに作るときの、アプリの名前（ふつうアプリは 1 つなので、運営の人に英数字の名前を考えさせない）。 */
export const MAIN_APP = "main";

/** 公開の窓などでの呼び名。ふつうの名前なら、英数字の名前は添えない。 */
export function appLabel(name: string): string {
  return name === MAIN_APP ? "アプリ全体の設定" : `アプリ全体の設定「${name}」`;
}

/** 新しく作るアプリの骨格。最初のタブの画面は `route`。 */
export function newApp(route: string): JsonObject {
  return { version: 1, tabs: [{ id: "home", label: "ホーム", icon: "home", route }] };
}

/** タブの並び（配列でなければ空。タブでない要素はそのまま数に入れる）。 */
export function tabsOf(app: Json | null | undefined): Json[] {
  return isObject(app) && Array.isArray(app.tabs) ? app.tabs : [];
}

/** `id` の文字（文字列でなければ空）。 */
export function tabId(tab: Json | undefined): string {
  return isObject(tab) && typeof tab.id === "string" ? tab.id : "";
}

function withTabs(app: JsonObject, tabs: Json[]): JsonObject {
  const next = copyObject(app);
  put(next, "tabs", tabs);
  return next;
}

/**
 * `index` のタブの `key` を `value` にする。`value` が空の文字（必須でない icon・badge）か `undefined` ならキーを消す。
 * label・route は必須なので空の文字でも消さずに書く（検査が知らせる）。タブが無ければ元のまま。
 */
export function setTabField(app: JsonObject, index: number, key: TabField, value: Json | undefined): JsonObject {
  const tabs = tabsOf(app);
  const tab = tabs[index];
  if (!isObject(tab)) return app;
  const nextTab = copyObject(tab);
  const optional = key === "icon" || key === "badge";
  if (value === undefined || (optional && value === "")) delete nextTab[key];
  else put(nextTab, key, value);
  return withTabs(app, tabs.map((t, i) => (i === index ? nextTab : t)));
}

/** アイコンの画像のキー（スキーマの iconImage）。 */
export type IconImageField = "url" | "selectedUrl";

/** タブのアイコンの画像の URL（書いていなければ空）。 */
export function tabIconImage(tab: Json | undefined, key: IconImageField): string {
  const image = isObject(tab) ? tab.iconImage : undefined;
  const value = isObject(image) ? image[key] : undefined;
  return typeof value === "string" ? value : "";
}

/** `index` のタブのアイコンの画像の URL を書く。空ならキーを消し、`url`（必須）が無くなれば iconImage ごと消す。 */
export function setTabIconImage(app: JsonObject, index: number, key: IconImageField, url: string): JsonObject {
  const tabs = tabsOf(app);
  const tab = tabs[index];
  if (!isObject(tab)) return app;
  const image = isObject(tab.iconImage) ? copyObject(tab.iconImage) : {};
  if (url === "") delete image[key];
  else put(image, key, url);
  const nextTab = copyObject(tab);
  if (image.url === undefined) delete nextTab.iconImage;
  else put(nextTab, "iconImage", image);
  return withTabs(app, tabs.map((t, i) => (i === index ? nextTab : t)));
}

/** ほかのタブと重ならない id（`tab`・`tab2`・`tab3`…）。 */
export function nextTabId(app: JsonObject): string {
  const used = new Set(tabsOf(app).map(tabId));
  if (!used.has("tab")) return "tab";
  for (let n = 2; ; n += 1) if (!used.has(`tab${n}`)) return `tab${n}`;
}

/** 新しいタブが初めに開く画面。まだタブに無い画面のうち先のもの（同じ画面を開くタブを 2 つ作らない）。無ければ先頭の画面。 */
export function newTabRoute(app: JsonObject, screens: readonly string[]): string {
  const used = new Set(tabsOf(app).map((tab) => (isObject(tab) ? tab.route : undefined)));
  return screens.find((screen) => !used.has(screen)) ?? screens[0] ?? "home";
}

/** タブの開く画面を変える。名前が前の画面の呼び名のまま（人が付けていない）なら、新しい画面の呼び名に合わせる。
 * 今の画面を複製したもの（「ホームのコピー」）に替えるときは、入れ替えるだけなので名前はそのまま（お客さんに「ホームのコピー」と見せない）。 */
export function setTabRoute(app: JsonObject, index: number, route: string, labelOf: (screen: string) => string): JsonObject {
  const tab = tabsOf(app)[index];
  const next = setTabField(app, index, "route", route);
  const untouched = isObject(tab) && (tab.label === "タブ" || (typeof tab.route === "string" && tab.label === labelOf(tab.route)));
  const name = labelOf(route);
  return untouched && name !== `${String(tab.label)}${COPY_SUFFIX}` ? setTabField(next, index, "label", name) : next;
}

/** 末尾にタブを足す（最初の画面は `route`、名前は `label`）。もう上限なら null。 */
export function addTab(app: JsonObject, route: string, label = "タブ"): JsonObject | null {
  const tabs = tabsOf(app);
  if (tabs.length >= MAX_TABS) return null;
  return withTabs(app, [...tabs, { id: nextTabId(app), label, icon: "star", route }]);
}

/** `index` のタブを消す。最後の 1 つは消せない（null）。最初に選ぶタブ（initialTab）だったら、それも消す（最初のタブになる）。 */
export function removeTab(app: JsonObject, index: number): JsonObject | null {
  const tabs = tabsOf(app);
  if (tabs.length <= 1 || index < 0 || index >= tabs.length) return null;
  const removed = tabId(tabs[index]);
  const next = withTabs(app, tabs.filter((_, i) => i !== index));
  if (removed !== "" && next.initialTab === removed) delete next.initialTab;
  return next;
}

/** `from` のタブを `gap` 番目の前へ動かす。動かないなら null。 */
export function moveTab(app: JsonObject, from: number, gap: number): JsonObject | null {
  const tabs = movedTo(tabsOf(app), from, gap);
  return tabs === null ? null : withTabs(app, tabs);
}

/**
 * `index` のタブの id を `to` にする。空・ほかのタブと重なるなら null（id はアプリの中で一意）。
 * 最初に選ぶタブ（initialTab）が古い id なら、新しい id に書き換える。
 */
export function renameTab(app: JsonObject, index: number, to: string): JsonObject | null {
  const tabs = tabsOf(app);
  const tab = tabs[index];
  if (!isObject(tab) || to === "") return null;
  const from = tabId(tab);
  if (from === to) return app;
  if (tabs.some((t, i) => i !== index && tabId(t) === to)) return null;
  const nextTab = copyObject(tab);
  put(nextTab, "id", to);
  const next = withTabs(app, tabs.map((t, i) => (i === index ? nextTab : t)));
  if (from !== "" && next.initialTab === from) put(next, "initialTab", to);
  return next;
}

/** 最初に選ぶタブ。`null` は最初のタブ（キーを消す）。 */
export function setInitialTab(app: JsonObject, id: string | null): JsonObject {
  const next = copyObject(app);
  if (id === null || id === "") delete next.initialTab;
  else put(next, "initialTab", id);
  return next;
}

/** アプリ全体の見た目。`null` はテーマに従う（キーを消す）。 */
export function setAppAppearance(app: JsonObject, value: "system" | "light" | "dark" | null): JsonObject {
  const next = copyObject(app);
  if (value === null) delete next.appearance;
  else put(next, "appearance", value);
  return next;
}

/** バーの色（書いていなければ null）。 */
export function barColor(app: Json | null | undefined, bar: Bar, key: string): string | null {
  if (!isObject(app)) return null;
  const holder = app[bar];
  return isObject(holder) && typeof holder[key] === "string" ? holder[key] : null;
}

/** バーの色を書く。`null` か空の文字はキーを消し、バーに何も残らなければバーごと消す（OS の既定）。 */
export function setBarColor(app: JsonObject, bar: Bar, key: string, value: string | null): JsonObject {
  const next = copyObject(app);
  const holder = isObject(next[bar]) ? copyObject(next[bar] as JsonObject) : {};
  if (value === null || value === "") delete holder[key];
  else put(holder, key, value);
  if (Object.keys(holder).length === 0) delete next[bar];
  else put(next, bar, holder);
  return next;
}

/** バーの色に書ける文字か（スキーマの app の色と同じ。`#RGB`〜`#RRGGBBAA` か `@color/名前`）。 */
export function isBarColor(value: string): boolean {
  return /^@color\/[\s\S]+/.test(value) || /^#(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(value);
}

const TAB_FIELD_WORDS: Readonly<Record<string, string>> = { id: "id", label: "名前", icon: "アイコン", iconImage: "アイコンの画像", route: "開く画面", badge: "数の印" };

/** 検査の場所（JSON Pointer）を、欄の見出しと同じ言葉にする。 */
export function problemPlace(app: JsonObject, path: string): string {
  const [head, second, third] = path.split("/").slice(1);
  if (head === "tabs" && second !== undefined && /^\d+$/.test(second)) {
    const tab = tabsOf(app)[Number(second)];
    const label = isObject(tab) && typeof tab.label === "string" ? tab.label : "";
    const place = `${Number(second) + 1} 番目のタブ${label === "" ? "" : `「${label}」`}`;
    return third === undefined ? place : `${place}の${TAB_FIELD_WORDS[third] ?? third}`;
  }
  if (head === "tabBar" || head === "navigationBar") {
    return `${BAR_LABELS[head]}の色${second === undefined ? "" : `（${BAR_COLOR_LABELS[head][second] ?? second}）`}`;
  }
  return path === "" ? "全体" : path;
}

/** 上のバー・下のタブのバーで、背景とほとんど同じ色なので見えないもの（[BAR_COLORS] のキー）。題は、色を書いていなければ OS の黒・白で比べる。 */
export function unseenBarColors(app: JsonObject, theme: Json | null, bar: Bar): Array<{ key: string; mode: "light" | "dark" | null }> {
  return ["tint", "title"].flatMap((key) => {
    const ink = barColor(app, bar, key);
    if (!BAR_COLORS[bar].includes(key) || (ink === null && key !== "title")) return [];
    const words = { type: "text", props: { text: "あ", ...(ink === null ? {} : { color: ink }) } };
    const background = barColor(app, bar, "background");
    const [issue] = checkContrast({ version: 1, body: { type: "column", props: background === null ? {} : { background }, children: [words] } }, themeInUse(theme, [app]));
    return issue === undefined ? [] : [{ key, mode: issue.mode }];
  });
}
