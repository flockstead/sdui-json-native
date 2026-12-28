import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { checkContrast, checkFills } from "../src/release-contrast.ts";

// 見本の画面の文字・アイコン・塗った印が、ライトとダークのどちらでも地に溶けないことを、描かずに JSON とテーマの色だけで確かめる
// 。1 秒で終わり、色の名前の取り違えを描くテストより先に見つける。JSON だけでは決まらない所（既定の色・グラデーション・写真や
// stack の重なりの上・部品の束の中・式で決まる色）は見ないので、ダークで描くテスト（iOS の testDarkScreens・Android）の代わりにはならない。

const samples = join(import.meta.dirname, "../samples");
const read = (path: string): Json => JSON.parse(readFileSync(path, "utf8")) as Json;
const apps = readdirSync(samples).filter((name) => statSync(join(samples, name)).isDirectory());
const names = new Set(readdirSync(samples));

/** アプリの見本のテーマ（無ければカタログのテーマ）。骨格がライトかダークに固定していれば、その色だけで見る。 */
function themeOf(app: string): JsonObject {
  const theme = read(join(samples, names.has(`${app}.theme.json`) ? `${app}.theme.json` : "catalog.theme.json"));
  assert.ok(isObject(theme));
  const skeleton = names.has(`${app}.app.json`) ? read(join(samples, `${app}.app.json`)) : null;
  return { ...theme, appearance: (isObject(skeleton) ? skeleton.appearance : undefined) ?? "system" };
}

/** わざと地に近い色で描いているもの。 */
const FAINT = new Map([
  // 5 つ星の評価の、付いていない星。画面の下の方にあり、描く方の検査は見えている所しか見ないので出ない。
  ["yukisaki-activity.json", "色 #D9D9D9 "],
]);

for (const app of apps) {
  test(`${app}: 文字・アイコン・塗った印が地に溶けない（ライト・ダーク）`, () => {
    const theme = themeOf(app);
    // 比を 100 にすると、色を比べられた所が全部出る。1 つも比べずに緑にならないように見る。
    let compared = 0;
    const found: string[] = [];
    for (const file of readdirSync(join(samples, app)).filter((name) => name.endsWith(".json"))) {
      const document = read(join(samples, app, file));
      compared += checkContrast(document, theme, 100).length;
      const issues = [...checkContrast(document, theme), ...checkFills(document, theme)];
      const faint = FAINT.get(file);
      found.push(...issues.filter((issue) => faint === undefined || !issue.message.startsWith(faint)).map((issue) => `${file} ${issue.path}: ${issue.message}`));
    }
    assert.ok(compared > 0, "比べた所が無い");
    assert.deepEqual(found, []);
  });
}
