// キャンバスの上の帯（状態バーとナビゲーションバー。仕様 1.4 節）と、画面・アプリの設定で決まる見た目（ライト・ダーク）を決める。
// React に触れない（描くのは PreviewNavBar.tsx・ScreenPreview.tsx）。

import { rootOf } from "./tree.ts";
import { isObject, type Json, type JsonObject, objectOf, propsOf } from "./json.ts";
import { color } from "./preview-paint.ts";
import { tabsOf } from "./app-skeleton.ts";
import { barOf, type BarSettings } from "./screen-bar.ts";
import { withThemeColors, type Scheme } from "./theme.ts";

/** 「いつもライト・いつもダーク」に固定した見た目。固定していなければ null。 */
export function fixedScheme(value: Json | undefined): Scheme | null {
  return value === "light" || value === "dark" ? value : null;
}

/** 画面の `navigation.appearance` で決まる見た目。固定していなければ [scheme]（アプリ・テーマ・端末の見た目）。 */
export function screenScheme(document: Json | null, scheme: Scheme): Scheme {
  const navigation = objectOf(objectOf(document).navigation);
  return fixedScheme(navigation.appearance) ?? scheme;
}

/** アプリ全体の設定（`navigationBar`。18 節）の上のバーの色。書いていない・読めない色は undefined。 */
export interface BarLook {
  background?: string;
  tint?: string;
  title?: string;
}

export function barLook(app: Json | null | undefined, colors: ReadonlyMap<string, string>): BarLook {
  const bar = objectOf(objectOf(app).navigationBar);
  const read = (value: Json | undefined) => (value === undefined ? undefined : color(withThemeColors(value, colors)));
  return { background: read(bar.background), tint: read(bar.tint), title: read(bar.title) };
}

const upTo = (value: Json | undefined): boolean => value === "top" || value === "all";

/**
 * 画面の上端に接する部品が、バーの下まで広がるか（`ignoresSafeArea`）。見るのは、いちばん外の枠と、縦の並びの先頭にあるスクロール
 * （中の大きさが決まった部品だけを広げるときは、後ろの部品が動かないので、帯を重ねる形では描けない）。
 */
function reachesTop(document: Json): boolean {
  let node: Json | undefined = rootOf(document)?.node;
  for (let depth = 0; depth < 64 && isObject(node); depth++) {
    const scrolls = node.type === "scroll" || node.type === "list" || node.type === "grid";
    if (isObject(node.props) && upTo(node.props.ignoresSafeArea) && (depth === 0 || scrolls)) return true;
    if (node.type !== "column") return false;
    node = Array.isArray(node.children) ? node.children[0] : undefined;
  }
  return false;
}

/**
 * 描くバーの設定。描かないなら null。navigation の無い画面も、アプリはバーの場所を空けて題の無いバーを出す（仕様 1.4 節）ので描く。
 * 消すのは `"bar": "hidden"` だけ。部品 1 つの見本（body の無いもの）は画面ではない。
 */
export function drawnBar(document: Json | null): BarSettings | null {
  const bar = isObject(document) && document.body !== undefined ? barOf(document) : null;
  return bar?.bar === "visible" ? bar : null;
}

/** 画面 [name] のバーに戻るボタンを描くか。下のタブの最初の画面と、アプリ全体の設定が無くてタブかどうか分からない画面には描かない。 */
export const hasBackButton = (app: Json | null | undefined, name: string): boolean =>
  isObject(app) && !tabsOf(app).some((tab) => isObject(tab) && tab.route === name);

/** 上の帯の描き方。overlaid なら、帯を透かして画面の中身の上に重ねる。background は帯の塗り（無ければ画面の地）。 */
export interface TopBand {
  overlaid: boolean;
  background?: string;
}

export function topBand(document: Json | null, look: BarLook): TopBand {
  const bar = document === null ? null : barOf(document);
  if (document === null || bar === null) return { overlaid: false };
  const clear = bar.barStyle === "transparent" || bar.barStyle === "scrollEdge";
  if (bar.bar === "hidden") {
    if (reachesTop(document)) return { overlaid: true };
    // バーを隠した画面の状態バーの帯は、画面のいちばん外の枠の塗りと同じにする。
    const root = rootOf(document)?.node;
    const props: JsonObject = propsOf(root);
    const covered = ["cornerRadius", "blur", "opacity"].some((key) => props[key] !== undefined && props[key] !== null);
    return { overlaid: false, background: clear || covered ? undefined : color(props.background) };
  }
  if (clear) return { overlaid: reachesTop(document) };
  return { overlaid: false, background: look.background };
}

/** バーのボタンのバッジに出す文字（1.4 節・18 節）。空文字は印（点）だけ、null は出さない。 */
export function badgeText(value: Json | undefined): string | null {
  if (value === true) return "";
  if (typeof value === "string") return value === "" ? null : value;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return null;
  return value > 99 ? "99+" : String(value);
}

/** バーの下の大きなタイトル（`titleDisplay: large`）で描くか。題の画像があれば小さいまま。 */
export function hasLargeTitle(document: Json | null): boolean {
  if (!isObject(document) || !isObject(document.navigation)) return false;
  return document.navigation.titleDisplay === "large" && barOf(document)?.titleImage.url === "";
}

/** バーの検索欄（`search`）。無い・指す先（bind）が書いていなければ null。 */
export function barSearch(document: Json | null): JsonObject | null {
  const search = isObject(document) && isObject(document.navigation) ? document.navigation.search : undefined;
  return isObject(search) && typeof search.bind === "string" && search.bind !== "" ? search : null;
}

