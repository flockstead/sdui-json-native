// 入力の置き場所（bind）の名前。置いた入力がどれも同じ名前だと、1 つに打った文字がほかの欄にも出るので、画面の中で重ならない名前にする。React に触れない。

import { isObject, type Json, type JsonObject, visitObjects } from "./json.ts";
import { withOwnIds } from "./own-ids.ts";

/** 値を入れてもらう部品（bind に書く）。 */
export const INPUTS: ReadonlySet<string> = new Set(["textField", "toggle", "picker", "datePicker", "calendar", "slider"]);

/** エディタが付けた名前（tree.ts の newNode とテンプレ）。人が決めた名前は、わざと同じにしていることがあるので変えない。 */
const AUTO = /^(form\.(?:textField|toggle|picker|datePicker|calendar|slider)|ui\.panel|settings\.notifications|tab|faq)(\d*)$/;

/**
 * [value] の中のページ送りが、今のページを書く置き場所の名前。ページの番号だけなので、人が決めた名前でも、写したものは別にする
 * （同じままだと、片方を払うともう片方も動く）。
 */
function pagerPlaces(value: Json, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const child of value) pagerPlaces(child, found);
  else if (isObject(value)) {
    const place = value.type === "pager" && isObject(value.props) ? value.props.bind : undefined;
    if (typeof place === "string" && /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(place)) found.add(place);
    for (const child of Object.values(value)) pagerPlaces(child as Json, found);
  }
  return found;
}

/** 番号を除いた名前。 */
const numberless = (place: string): string => AUTO.exec(place)?.[1] ?? place.replace(/\d+$/, "");

/** 式の中の `state.<パス>` を読む所（`state.tab.x` のような、その中を読むものも）。`tab2` は別の物。 */
const readerOf = (path: string, flags = "") => new RegExp(`(?<![\\w.])state\\.${path.replaceAll(".", "\\.")}(?!\\w)`, flags);

/** [value] の中の `bind`・`path`（setState の書き先）に書いた置き場所の名前。 */
function placesIn(value: Json, inputsOnly = false, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const child of value) placesIn(child, inputsOnly, found);
  else if (isObject(value)) {
    const input = typeof value.type === "string" && INPUTS.has(value.type) && isObject(value.props) ? value.props.bind : undefined;
    if (typeof input === "string") found.add(input);
    for (const [key, child] of Object.entries(value)) {
      if (typeof child === "string") {
        if (!inputsOnly && (key === "bind" || key === "path")) found.add(child);
      } else placesIn(child as Json, inputsOnly, found);
    }
  }
  return found;
}

/** [value] の中で、タブ・押すと開く質問の組（書き先と、それで出し分ける中身の両方がある）とパネルがまるごと入っているものの名前。 */
function wholeTabs(value: Json): string[] {
  const conditions: string[] = [];
  const panels = new Set<Json | undefined>();
  visitObjects(value, (node) => {
    if (typeof node.visible === "string") conditions.push(node.visible);
    if (node.type === "panel" && isObject(node.props)) panels.add(node.props.bind);
  });
  return [...placesIn(value)].filter((place) => panels.has(place) || (/^(?:tab|faq)\d*$/.test(place) && conditions.some((visible) => readerOf(place).test(visible))));
}

/** 名前を付け替えた写し（`bind`・`path` と、式の中の `state.<名前>`）。 */
function renamed(value: Json, names: ReadonlyMap<string, string>, key = ""): Json {
  if (typeof value === "string") {
    if (key === "bind" || key === "path") return names.get(value) ?? value;
    if (!value.includes("${")) return value;
    return [...names].reduce((text, [from, to]) => text.replace(readerOf(from, "g"), `state.${to}`), value);
  }
  if (Array.isArray(value)) return value.map((child) => renamed(child, names));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k, child]) => [k, renamed(child as Json, names, k)]));
}

/**
 * [root] に足す部品 [added] の、エディタが付けた置き場所の名前を、[root] で使っていない名前にした写し（重ならなければそのまま返す）。
 * [inputsOnly] なら入力の値だけ（複製・貼り付け。タブのボタンを 1 つ複製したときに、別のタブの組にしない。中身ごと複製した組は、別々に切り替わるようにする）。
 * 部品の名前（id）も重ならないものにする（own-ids.ts）。
 * [components] は一緒に出るコンポーネントの定義（画面のものと店の共通のもの）。中の入力も画面の置き場所に書くので、名前を避ける。
 */
export function withOwnBinds(root: Json, added: JsonObject, options: { inputsOnly?: boolean; components?: readonly Json[] } = {}): JsonObject {
  const names = ownNames(root, added, options);
  return withOwnIds(root, names.size === 0 ? added : (renamed(added, names) as JsonObject));
}

/** withOwnBinds が変える置き場所の名前（元の名前 → 新しい名前）。 */
export function ownNames(root: Json, added: JsonObject, { inputsOnly = false, components = [] }: { inputsOnly?: boolean; components?: readonly Json[] } = {}): Map<string, string> {
  const taken = placesIn(root);
  for (const table of components) placesIn(table, false, taken);
  const names = new Map<string, string>();
  const own = placesIn(added);
  const pagers = pagerPlaces(added);
  for (const place of new Set([...placesIn(added, inputsOnly), ...(inputsOnly ? wholeTabs(added) : []), ...pagers])) {
    if (!(AUTO.test(place) || pagers.has(place)) || !taken.has(place)) continue;
    const base = numberless(place);
    let n = 2;
    while (taken.has(`${base}${n}`) || own.has(`${base}${n}`)) n++;
    names.set(place, `${base}${n}`);
    taken.add(`${base}${n}`);
  }
  return names;
}

/** 入力の部品 [node] に入れた値を、画面のどこも読まず、変わったときの動きも無いか（公開しても、お客さんが入れた値は捨てられる）。 */
export function isUnusedInput(document: Json, node: JsonObject, library: JsonObject = {}): boolean {
  if (typeof node.type !== "string" || !INPUTS.has(node.type) || !isObject(node.props) || typeof node.props.bind !== "string" || node.props.disabled === true) return false;
  // 休みなどの文字を書いたカレンダーは、見せるためのもの。
  if (node.type === "calendar" && node.props.labels !== undefined && node.props.labels !== null) return false;
  if ([node.onChange, node.onSubmit].some((action) => action !== undefined && action !== null)) return false;
  const bind = node.props.bind;
  // 開発する人が名前を付けた置き場所は、アプリの側で読むことがある（通知の設定など）ので、何も言わない。
  if (!AUTO.test(bind)) return false;
  // 値そのもの（か、その中・それを含む親）を読む式か、同じ置き場所を使うほかの部品（ページ送りなど）があれば、使っている。
  const parts = bind.split(".");
  const own = readerOf(bind);
  const parents = ["", ...parts.slice(0, -1).map((_, i) => `.${parts.slice(0, i + 1).join(".")}`)].map((path) => new RegExp(`(?<![\\w.])state${path.replaceAll(".", "\\.")}(?![\\w.])`));
  let places = 0;
  const reads = (value: Json): boolean => {
    if (typeof value === "string") return value.includes("${") && (own.test(value) || parents.some((parent) => parent.test(value)));
    if (Array.isArray(value)) return value.some(reads);
    if (!isObject(value)) return false;
    if (value.bind === bind || value.path === bind) places++;
    return Object.values(value).some((child) => reads(child as Json));
  };
  return !reads(document) && !reads(library) && places <= 1;
}

/** [part] を同じ画面にいくつも置くと一緒に変わってしまうものの置き場所の名前（入力の値・ページ送りの番号と、中身ごと入ったタブ・押すと開く質問・パネル）。 */
export function sharedPlaces(part: Json): string[] {
  const pagers = pagerPlaces(part);
  return [...new Set([...placesIn(part, true), ...wholeTabs(part), ...pagers])].filter((place) => AUTO.test(place) || pagers.has(place));
}

/** [part] の、画面のほかの所 [outside] が読みも書きもしない置き場所の名前（ほかの画面へ移しても、[part] だけで動く）。 */
export function selfContainedPlaces(part: Json, outside: Json): string[] {
  const written = placesIn(outside);
  const mentions = (value: Json, reads: readonly RegExp[]): boolean =>
    typeof value === "string" ? value.includes("${") && reads.some((read) => read.test(value)) : typeof value === "object" && value !== null && Object.values(value).some((child) => mentions(child as Json, reads));
  return sharedPlaces(part).filter((place) => {
    const [root = place, ...rest] = place.split(".");
    // 通知の設定は、アプリの側が読むことがある。
    if (root === "settings") return false;
    // 初めの値が画面に書いてあれば、移した先では違う値から始まる。
    if (isObject(outside) && isObject(outside.state) && Object.hasOwn(outside.state, root)) return false;
    const parents = rest.length === 0 ? [] : [new RegExp(`(?<![\\w.])state\\.${root}(?![\\w.])`)];
    return !written.has(place) && !mentions(outside, [readerOf(place), /(?<![\w.])state(?![\w.])/, ...parents]);
  });
}

/** [part] の置き場所 [places] を、[others]（店の画面・コンポーネントの全部）のどこにも無い名前に変えた写し。 */
export function withFreshPlaces(part: Json, places: readonly string[], others: Iterable<Json>): Json {
  const taken = placesIn(part);
  for (const other of others) placesIn(other, false, taken);
  const names = new Map<string, string>();
  for (const place of places) {
    const base = numberless(place);
    let n = 2;
    while (taken.has(`${base}${n}`)) n++;
    names.set(place, `${base}${n}`);
    taken.add(`${base}${n}`);
  }
  return names.size === 0 ? part : renamed(part, names);
}

/** 置き場所の名前だけが違うものを同じとみなすための、出てくる順の名前にした写し（比べるときだけ使う）。 */
export function withNumberedPlaces(part: Json): Json {
  return renamed(part, new Map(sharedPlaces(part).map((place, i) => [place, `place_${i}`])));
}
