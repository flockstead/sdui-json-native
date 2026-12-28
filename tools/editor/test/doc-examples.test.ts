// 文書（README・変更履歴・ガイド・仕様・設計）に載せた JSON と式の例が、今のライブラリで動くこと。
// 囲みと文の中の例を全部取り出し、部品の一部だけの例は画面に包んで、公開の前の検査にかける。画面まるごとの例は guide-documents.test.ts も見る。
//
// 見ないもの: 読めない例（`"name": 文字列` のように形だけを見せるもの）と、画面の JSON でないもの（API の応答など）。
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { checkForRelease } from "../src/release-gate.ts";
import { segments } from "../src/embedded-text.ts";
import { createReleaseValidators } from "../src/validate.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const read = (path: string): string => readFileSync(join(repo, path), "utf8");
const schema = JSON.parse(read("schema/sdui.schema.json")) as { $defs: Record<string, { properties: JsonObject }> };
const validators = createReleaseValidators(schema as unknown as Json);
const definedKeys = (name: string): Set<string> => new Set(Object.keys((schema.$defs[name] as { properties: JsonObject }).properties));
const capabilities = JSON.parse(read("schema/capabilities.json")) as { components: Array<{ type: string; props: string[] }>; actions: Array<{ type: string }> };
const actionTypes = new Set(capabilities.actions.map((action) => action.type));

/** 例の中に出てくる、アプリが登録する名前。 */
const appComponents = new Set(["rating", "nativeBadge", "myapp.stars"]);
const appFunctions = new Set(["appCompactNumber"]);

/** 一部だけの例では必ず出る知らせ（読む state・データソース・指す先・一時スコープが、例の外にある）。 */
const outside = new Set(["state", "data", "args", "target", "empty", "loading", "branch", "route", "result", "layout"]);

interface Example {
  at: string;
  source: string;
}

/** ```json の囲みと、文の中の `{…}`・`[…]`・`"key": …`。 */
function jsonExamples(path: string, text: string): Example[] {
  const out: Example[] = [];
  const line = (offset: number): number => text.slice(0, offset).split("\n").length;
  const prose = text.replace(/^ *```(\w*)[^\n]*\n([\s\S]*?)^ *```/gm, (whole, language: string, body: string, offset: number) => {
    if (language === "json") out.push({ at: `${path}:${line(offset)}`, source: body });
    return whole.replace(/[^\n]/g, " ");
  });
  for (const match of prose.matchAll(/(`+)([^\n]+?)\1/g)) {
    const source = (match[2] as string).trim();
    if (/^[{[].*"/.test(source) || /^"[\w$]+": /.test(source)) out.push({ at: `${path}:${line(match.index)}`, source });
  }
  return out;
}

/** 省略した所に置くノード。 */
const omitted = '{"type":"text"}';

/** 省略の印（`…`・`{…}`・`写真` のような言葉）を、置いてよい値にして読む。形だけの例は null。 */
function parseExample(source: string): Json[] | null {
  const filled = source
    .trim()
    .replace(/,$/, "")
    .replace(/\[\s*(…|\.\.\.)\s*\]/g, "[]")
    .replace(/\{\s*(…|\.\.\.)[^{}"]*\}/g, omitted)
    .replace(/,\s*(…|\.\.\.)\s*(?=[}\]])/g, "")
    .replace(/(?<=[[,]\s*)[\p{Script=Han}\p{Script=Katakana}ー]+(?=\s*[,\]])/gu, omitted);
  for (const candidate of [filled, `{${filled}}`]) {
    try {
      return [JSON.parse(candidate) as Json];
    } catch {
      // 次の読み方を試す。
    }
  }
  try {
    return filled.split("\n").map((row) => JSON.parse(row) as Json);
  } catch {
    return null;
  }
}

const text: JsonObject = { type: "text", props: { text: "x" } };
const button = (events: JsonObject): Json => ({ version: 1, body: { type: "button", props: { title: "x" }, ...events } });
const documentKeys = new Set(["$schema", "version", "state", "data", "actions", "navigation", "components", "body"]);
const appKeys = definedKeys("app");
const themeKeys = definedKeys("theme");
const commonProps = definedKeys("props");
/** 部品の props の名前。props の一部だけの例を、API の応答などと見分ける。 */
const componentProps = capabilities.components.map(({ type, props }) => ({ type, props: new Set([...commonProps, ...props]) }));
const navigationKeys = new Set(["title", "titleImage", "bar", "back", "search", "confirmLeave", "appearance"]);
const nodeKeys = new Set(["let", "visible", "id", "key"]);
const listKeys = new Set(["items", "template", "reorder", "keepPosition"]);

/** 例を画面に包む。どれか 1 つが検査を通ればよい（props の一部だけの例は、どの部品のものか書いていない）。包み方が無ければ空。 */
function wraps(value: Json): Json[] {
  if (Array.isArray(value)) {
    if (value.length === 0 || !value.every((item) => isObject(item) && typeof item.type === "string")) return [];
    return actionTypes.has((value[0] as JsonObject).type as string) ? [button({ onTap: value })] : [{ version: 1, body: { type: "column", children: value } }];
  }
  if (!isObject(value)) return [];
  const keys = Object.keys(value);
  const all = (test: (key: string) => boolean): boolean => keys.length > 0 && keys.every(test);
  if (typeof value.type === "string") {
    // 知らない type は、部品の例かアクションの例か決まらない。部品として見れば、どちらの書き間違いでも赤になる。
    return actionTypes.has(value.type) ? [button({ onTap: value })] : [{ version: 1, body: value }];
  }
  if (all((key) => key === "do" || key === "finally" || key === "concurrency" || key === "debounceMs")) return [button({ onTap: value })];
  if (all((key) => documentKeys.has(key))) return [{ version: 1, body: text, ...value }];
  if (all((key) => /^on[A-Z]/.test(key))) return [button(value), { version: 1, body: { type: "textField", props: { bind: "x" }, ...value } }, { version: 1, body: { type: "list", props: { items: [] }, template: text, ...value } }];
  if (all((key) => navigationKeys.has(key))) return [{ version: 1, navigation: value, body: text }];
  if (all((key) => nodeKeys.has(key))) return [{ version: 1, body: { ...text, ...value } }];
  if (all((key) => listKeys.has(key))) {
    const { template = text, reorder, ...rest } = value;
    // 画面のテストの手順の reorder（id・from・to）は、props の reorder ではない。
    if (isObject(reorder) && typeof reorder.bind !== "string") return [];
    const moving: JsonObject = isObject(reorder) ? { items: `\${state.${reorder.bind as string}}`, key: "${item.id}", reorder } : { items: [] };
    return [{ version: 1, body: { type: "list", props: { ...moving, ...rest }, template } }];
  }
  // データソース 1 つか、いくつか。
  if (all((key) => isObject(value[key]) && isObject((value[key] as JsonObject).request))) return [{ version: 1, data: value, body: text }];
  // props の一部だけの例は、その名前を持つ部品のどれか。入力の部品には、要る bind を足した形も試す。
  return componentProps.filter(({ props }) => all((key) => props.has(key))).flatMap(({ type }) => [value, { bind: "x", ...value }].map((props) => ({ version: 1, body: { type, props } })));
}

async function problems(document: Json): Promise<string[]> {
  const report = await checkForRelease({ screens: [{ name: "example", document }] }, { validators, explore: false, check: { checkRoutes: false, components: appComponents, functions: appFunctions } });
  return report.issues.filter((issue) => !outside.has(issue.kind)).map((issue) => `${issue.kind} ${issue.path} ${issue.message}`);
}

/** 骨格（tabs・links）・テーマ・部品の引数の例は、それぞれのスキーマで見る。そのどれでもなければ null。 */
function schemaProblems(value: Json): string[] | null {
  if (!isObject(value)) return null;
  const only = (known: Set<string>): boolean => Object.keys(value).length > 0 && Object.keys(value).every((key) => known.has(key));
  if ("tabs" in value && only(appKeys)) return validators.app(value).map((issue) => `app ${JSON.stringify(issue)}`);
  if ("links" in value && only(appKeys)) return validators.app({ version: 1, tabs: [{ id: "x", label: "x", icon: "house", route: "x" }], ...value }).map((issue) => `app ${JSON.stringify(issue)}`);
  if (("colors" in value || "styles" in value || "defaults" in value) && only(themeKeys)) return validators.theme(JSON.parse(JSON.stringify(value).replaceAll(omitted, "{}")) as Json).map((issue) => `theme ${JSON.stringify(issue)}`);
  if ("argTypes" in value) return validators.componentLibrary({ components: { example: { body: text, ...value } } }).map((issue) => `components ${JSON.stringify(issue)}`);
  return null;
}

const files = [
  "README.md",
  "README.en.md",
  "CHANGELOG.md",
  ...["docs/guide", "docs/spec", "docs/design"].filter((folder) => existsSync(join(repo, folder))).flatMap((folder) => readdirSync(join(repo, folder)).filter((name) => name.endsWith(".md")).map((name) => `${folder}/${name}`)),
].filter((path) => existsSync(join(repo, path)));

test("文書の JSON の例は、画面に包むと検査を通る", async () => {
  const wrong: string[] = [];
  let checked = 0;
  for (const path of files) {
    for (const { at, source } of jsonExamples(path, read(path))) {
      for (const value of parseExample(source) ?? []) {
        const bySchema = schemaProblems(value);
        if (bySchema !== null) {
          checked += 1;
          for (const problem of bySchema) wrong.push(`${at} ${problem}`);
          continue;
        }
        const documents = wraps(value);
        if (documents.length === 0) continue;
        checked += 1;
        let fewest: string[] | null = null;
        for (const document of documents) {
          const found = await problems(document);
          if (fewest === null || found.length < fewest.length) fewest = found;
          if (found.length === 0) break;
        }
        for (const problem of fewest ?? []) wrong.push(`${at} ${problem}`);
      }
    }
  }
  assert.deepEqual(wrong, []);
  // 取り出し方か包み方が壊れて何も見なくなったら落とす。
  assert.ok(checked >= 100, `見た例が ${checked} 個しか無い`);
});

/** 式の形だけを見せるもの（`${式}`・`${条件 ? 値 : 値}`・`${...}`）と、説明の文をまたいだもの。文字の中の日本語は含めない。 */
function isPlaceholder(source: string): boolean {
  const code = source.replace(/'(?:[^'\\]|\\.)*'/g, "''");
  return code.trim() === "" || /[^\x20-\x7e]|\.\.\.|`|</.test(code) && !/^[\x20-\x7e]+ < [\x20-\x7e]+$/.test(code);
}

test("文書の ${} の式は読めて、データソースの value・status などを読む", async () => {
  // 検査が知らせる書き間違いの見本として載せている式。
  const mistakes = new Set(["state.flag && 'あり'", "state.n > 0 ? 'あと ${state.n} 点' : ''"]);
  const wrong: string[] = [];
  let checked = 0;
  for (const path of files) {
    for (const [index, line] of read(path).split("\n").entries()) {
      if (!line.includes("${")) continue;
      for (const part of segments(line)) {
        if (part.kind !== "expression" || isPlaceholder(part.source) || mistakes.has(part.source)) continue;
        checked += 1;
        const at = `${path}:${index + 1} \${${part.source}}`;
        for (const problem of await problems({ version: 1, body: { type: "text", props: { text: `\${${part.source}}` } } })) wrong.push(`${at} ${problem}`);
        if (/(?<![\w.])data\.\w+(?!\w|\.(?:value|status|error|loadingMore|hasMore|moreError)\b)/.test(part.source)) wrong.push(`${at} データソースの下の value・status・error などを読んでいない`);
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(checked >= 100, `見た式が ${checked} 個しか無い`);
});

test("文書の Kotlin の例のコメントは閉じている", () => {
  // Kotlin のコメントは入れ子になるので、コメントの中に `screens/*.json` と書くと、そこから新しいコメントが始まって閉じない。
  const open: string[] = [];
  for (const path of files) {
    for (const match of read(path).matchAll(/^ *```kotlin\n([\s\S]*?)^ *```/gm)) {
      const code = (match[1] as string).replace(/"""[\s\S]*?"""|"(?:[^"\\\n]|\\.)*"/g, '""').replace(/\/\/.*$/gm, "");
      if ((code.match(/\/\*/g) ?? []).length !== (code.match(/\*\//g) ?? []).length) open.push(`${path}: ${code.trim().slice(0, 80)}`);
    }
  }
  assert.deepEqual(open, []);
});
