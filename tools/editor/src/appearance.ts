// アプリの見た目（ライト・ダーク）をどちらかに決めているか。公開の前の検査も使うので、React にもキャンバスの描き方にも触れない。

import { isObject, type Json, type JsonObject, objectOf } from "./json.ts";

/** テーマの `appearance`（仕様 15.3 節）。 */
export type Appearance = "system" | "light" | "dark";

/** テーマの `appearance`。書いていない・読めない値は `system`（ライブラリと同じ）。 */
export function appearanceOf(theme: Json | null): Appearance {
  const value = isObject(theme) ? theme.appearance : undefined;
  return value === "light" || value === "dark" ? value : "system";
}

/** アプリの見た目の固定。アプリ全体の設定（骨格の `appearance`。18 節）が先で、書いていなければテーマ。 */
export function appAppearance(app: Json | null | undefined, theme: Json | null): Appearance {
  return isObject(app) && (app.appearance === "system" || app.appearance === "light" || app.appearance === "dark") ? app.appearance : appearanceOf(theme);
}

/** 画面 [document] を描くテーマ。画面で決めた見た目（navigation.appearance）が、アプリの見た目に勝つ。 */
export function themeOnScreen(theme: Json | null, document: Json | null): Json | null {
  const fixed = isObject(document) && isObject(document.navigation) ? document.navigation.appearance : undefined;
  return fixed === "light" || fixed === "dark" ? { ...objectOf(theme), appearance: fixed } : theme;
}

/** 色を比べるときのテーマ。見た目の固定は、アプリ全体の設定も合わせたもの（骨格がいくつもあって違うなら、両方の見た目で比べる）。 */
export function themeInUse(theme: Json | null, apps: ReadonlyArray<Json | null>): JsonObject {
  const used = new Set((apps.length === 0 ? [null] : apps).map((app) => appAppearance(app, theme)));
  return { ...objectOf(theme), appearance: used.size === 1 ? ([...used][0] ?? "system") : "system" };
}
