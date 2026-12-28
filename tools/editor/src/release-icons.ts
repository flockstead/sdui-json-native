// 公開の前の検査のうち、組み込みにもアプリにも無いアイコンの名前を見つける純粋な関数（release-check.ts から呼ぶ）。
//
// 組み込みにもアプリにも無い名前は、端末では何も描かずに大きさぶん空け、報告するだけ（仕様 13.5 節）。スキーマは名前の形しか見ず、
// 絵（見本の描画）でも黙って空くので、SF Symbols の名前（`chevron.right`）を書いても誰も気づかない。式でない文字の名前を、
// 組み込みの名前（schema/icons.json。塗りつぶし版は末尾に `.fill`）とアプリの能力宣言の `icons` に比べて知らせる。
// 見る所は icon-places.ts。

import icons from "../../../schema/icons.json" with { type: "json" };
import { isObject, type Json } from "./json.ts";
import { branchLiterals, visitIcons, visitTabIcons } from "./icon-places.ts";

export interface IconIssue {
  path: string;
  message: string;
}

/** 組み込みのアイコンの名前（塗りつぶし版を含む）。 */
export const BUILTIN_ICONS: ReadonlySet<string> = new Set(Object.keys(icons.icons).flatMap((name) => [name, `${name}.fill`]));

/** 名前を語に分ける（`chevron.right`・`chevronForward` → chevron・right / chevron・forward）。 */
const words = (name: string): string[] =>
  name
    .replace(/\.fill$/, "")
    .split(/[.\-_\s]+|(?=[A-Z])/)
    .map((w) => w.toLowerCase())
    .filter((w) => w.length >= 3);

/** 語を分け合う組み込みの名前（多くて 5 つ）。 */
function nearIcons(name: string): string[] {
  const mine = new Set(words(name));
  if (mine.size === 0) return [];
  return Object.keys(icons.icons)
    .filter((candidate) => words(candidate).some((w) => mine.has(w)))
    .slice(0, 5);
}

function check(name: Json | undefined, path: string, appIcons: ReadonlySet<string> | null, issues: IconIssue[]): void {
  if (typeof name !== "string" || name.length === 0) return;
  if (name.includes("${")) {
    for (const literal of branchLiterals(name)) if (literal.length > 0 && !literal.includes("${")) check(literal, path, appIcons, issues);
    return;
  }
  if (BUILTIN_ICONS.has(name) || appIcons?.has(name) === true) return;
  const near = nearIcons(name);
  const hint = near.length > 0 ? `（近い名前: ${near.join("・")}）` : "";
  const app = appIcons === null ? "アプリが登録した名前なら、能力宣言の icons に書く" : "能力宣言の icons にも無い";
  issues.push({ path, message: `アイコンの名前 ${name} は組み込み（schema/icons.json）に無い${hint}。端末では何も描かない。${app}` });
}

/**
 * 画面ドキュメント（か部品の束）の中の、知らないアイコンの名前を返す。
 * appIcons はアプリの能力宣言の icons（宣言が無い・icons を書いていないなら null）。
 */
export function checkIcons(document: Json, appIcons: ReadonlySet<string> | null): IconIssue[] {
  const issues: IconIssue[] = [];
  visitIcons(document, (name, path) => check(name, path, appIcons, issues));
  return issues;
}

/** 骨格（app）のタブの icon・selectedIcon。画像（iconImage）だけで icon の無いタブも知らせる。 */
export function checkAppIcons(app: Json, appIcons: ReadonlySet<string> | null): IconIssue[] {
  const issues: IconIssue[] = [];
  if (!isObject(app) || !Array.isArray(app.tabs)) return issues;
  visitTabIcons(app, (name, path) => check(name, path, appIcons, issues));
  app.tabs.forEach((tab, i) => {
    if (!isObject(tab)) return;
    if (isObject(tab.iconImage) && (tab.icon === undefined || tab.icon === null)) {
      issues.push({ path: `/tabs/${i}/iconImage`, message: "icon も書く。画像を読み込むまで・読み込めないときと、iconImage を知らない前の版のアプリは icon の絵で描くので、無いと何も出ない" });
    }
  });
  return issues;
}
