// 見本 tools/editor/samples の一覧・読み取りと、部品・アクションを使う見本の切り抜き。MCP に触らない。

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NODE_SLOTS } from "../../editor/src/catalog.ts";
import { isObject, type Json, type JsonObject } from "../../editor/src/json.ts";
import { fail, ok, type Result } from "../../editor/src/result.ts";
import type { ReferenceSources } from "./reference-sources.ts";

/** 見本 1 つを返す上限（詰めた JSON の文字）。超えるものは pointer で一部を読ませる（客が結果を切らない大きさ）。 */
export const MAX_EXAMPLE_CHARS = 50_000;

// ---- 正本の読み込み ----

/** 見本の 1 組（アプリ 1 つ）。 */
export interface ExampleSet {
  name: string;
  /** 骨格・テーマ・部品の束があれば、read_sdui_example で読む名前。 */
  app: string | null;
  theme: string | null;
  components: string | null;
  screens: string[];
  tests: string[];
}

/** 見本の組を並べる。 */
export function exampleSets(sources: ReferenceSources): ExampleSet[] {
  const files = new Set(readdirSync(sources.samplesDir));
  const dirs = [...files].filter((name) => statSync(join(sources.samplesDir, name)).isDirectory()).sort();
  return dirs.map((name) => {
    const screens = jsonNames(join(sources.samplesDir, name));
    const testsDir = join(sources.testsDir, name);
    let tests: string[] = [];
    try {
      tests = jsonNames(testsDir).map((t) => `tests/${name}/${t}`);
    } catch (e) {
      // テストの無い組（フォルダが無い）だけを空にする。ほかの失敗は投げる。
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
    const has = (suffix: string): string | null => (files.has(`${name}.${suffix}.json`) ? `${name}.${suffix}` : null);
    return { name, app: has("app"), theme: has("theme"), components: has("components"), screens: screens.map((s) => `${name}/${s}`), tests };
  });
}

/** データの契約の見本（名前 contract）の当てる request と説明。 */
export function contractSummary(sources: ReferenceSources): { name: string; responses: Array<{ match: Json; description: string }> } {
  const contract = JSON.parse(readFileSync(sources.contractPath, "utf8")) as { responses?: Array<{ match?: Json; description?: unknown }> };
  return {
    name: "contract",
    responses: (contract.responses ?? []).map((r) => ({ match: r.match ?? null, description: typeof r.description === "string" ? r.description : "" })),
  };
}

function jsonNames(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

/** 読める見本の名前 → ファイルのパス。名前は exampleSets が出したものと、データの契約の見本 `contract` だけ（パスを組み立てさせない）。 */
export function examplePaths(sources: ReferenceSources): Map<string, string> {
  const paths = new Map<string, string>();
  for (const set of exampleSets(sources)) {
    for (const name of [set.app, set.theme, set.components]) if (name !== null) paths.set(name, join(sources.samplesDir, `${name}.json`));
    for (const screen of set.screens) paths.set(screen, join(sources.samplesDir, `${screen}.json`));
    for (const test of set.tests) paths.set(test, join(sources.testsDir, `${test.slice("tests/".length)}.json`));
  }
  paths.set("contract", sources.contractPath);
  return paths;
}

export type ExampleRead = Result<{ name: string; pointer: string; json: Json; note?: string }>;

/**
 * 見本を 1 つ読む。pointer（JSON Pointer。/body/children/0 など）を渡すとその部分だけ。
 * 大きすぎるときは、上の段のキー（配列なら数）を添えて断り、pointer で分けて読ませる。
 */
export function readExample(sources: ReferenceSources, name: string, pointer = ""): ExampleRead {
  const path = examplePaths(sources).get(name.trim());
  if (path === undefined) return fail(`見本「${name}」は無い（list_sdui_examples の名前を使う）`);
  let whole: Json;
  try {
    whole = JSON.parse(readFileSync(path, "utf8")) as Json;
  } catch (e) {
    return fail(`見本「${name}」を読めない: ${e instanceof Error ? e.message : String(e)}`);
  }
  const json = atPointer(whole, pointer);
  if (json === undefined) return fail(`見本「${name}」に ${pointer} は無い`);
  const size = JSON.stringify(json).length;
  if (size > MAX_EXAMPLE_CHARS) {
    const parts = Array.isArray(json) ? `要素 ${json.length} 個（${pointer}/0 から）` : json !== null && typeof json === "object" ? `キー ${Object.keys(json).join("・")}` : "";
    return fail(`見本「${name}」${pointer === "" ? "" : ` の ${pointer}`}は大きい（${size} 文字）。pointer で一部を読む: ${parts}`);
  }
  const note = testsNote(sources, name.trim());
  return ok({ name: name.trim(), pointer, json, ...(note === null ? {} : { note }) });
}

/**
 * 画面のテストの見本を回すのに要るもの。見本のテストはデータの契約の見本から始まる（無いと data を読む画面のテストが落ちる）。
 * 部品の束のある組は束も渡す。テストでないものは null。
 */
export function testsNote(sources: ReferenceSources, name: string): string | null {
  const match = /^tests\/([^/]+)\//.exec(name);
  if (match === null) return null;
  const set = exampleSets(sources).find((s) => s.name === match[1]);
  const library = set?.components ?? null;
  return `このテストは run_sdui_screen_tests に data としてデータの契約の見本（read_sdui_example の contract）を${library === null ? "" : `、componentLibrary として ${library} を`}渡して回す（渡さないと data を読む画面のテストが落ちる）。`;
}

/** JSON Pointer（RFC 6901）で引く。無ければ undefined。 */
export function atPointer(value: Json, pointer: string): Json | undefined {
  if (pointer === "") return value;
  if (!pointer.startsWith("/")) return undefined;
  let current: Json | undefined = value;
  for (const raw of pointer.slice(1).split("/")) {
    const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
    if (Array.isArray(current)) current = /^(0|[1-9]\d*)$/.test(key) ? current[Number(key)] : undefined;
    else if (current !== null && typeof current === "object") current = Object.hasOwn(current, key) ? current[key] : undefined;
    else return undefined;
    if (current === undefined) return undefined;
  }
  return current;
}

/** 部品・アクションの type → それを使う見本の画面の名前。 */
interface Usage {
  components: Map<string, string[]>;
  actions: Map<string, string[]>;
}

const usageCache = new WeakMap<ReferenceSources, Usage>();

export function usage(sources: ReferenceSources): Usage {
  const cachedUsage = usageCache.get(sources);
  if (cachedUsage !== undefined) return cachedUsage;
  const componentTypes = new Set(sources.capabilities.components.map((c) => c.type));
  const actionTypes = new Set(sources.capabilities.actions.map((a) => a.type));
  const result: Usage = { components: new Map(), actions: new Map() };
  for (const set of exampleSets(sources)) {
    for (const screen of set.screens) {
      const document = readScreen(sources, screen);
      if (document === null) continue;
      const seen = new Set<string>();
      walk(document, (object) => {
        const type = object.type;
        if (typeof type !== "string" || seen.has(type)) return;
        const map = componentTypes.has(type) ? result.components : actionTypes.has(type) ? result.actions : null;
        if (map === null) return;
        seen.add(type);
        map.set(type, [...(map.get(type) ?? []), screen]);
      });
    }
  }
  usageCache.set(sources, result);
  return result;
}

/** 見本の画面を読む。読めない画面は飛ばす（1 つ壊れていても、ほかの部品の説明は返す）。 */
function readScreen(sources: ReferenceSources, screen: string): Json | null {
  try {
    return JSON.parse(readFileSync(join(sources.samplesDir, `${screen}.json`), "utf8")) as Json;
  } catch (e) {
    console.error(`sdui-mcp: 見本 ${screen} を読めない`, e);
    return null;
  }
}

/** 文書の順（前から・深さ優先）にオブジェクトをたどる。 */
function walk(value: Json, visit: (object: JsonObject) => void): void {
  const stack: Json[] = [value];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    if (Array.isArray(item)) stack.push(...[...item].reverse());
    else if (item !== null && typeof item === "object") {
      visit(item);
      stack.push(...Object.values(item).reverse());
    }
  }
}

/** 見本の中で type の部品を最初に使った所を、深さを抑えて切り出す（子は 2 段まで、それより下は数だけ）。 */
export function snippetOf(sources: ReferenceSources, screens: readonly string[], type: string): { screen: string; node: Json } | null {
  for (const screen of catalogFirst(screens, type).slice(0, 5)) {
    const document = readScreen(sources, screen);
    if (document === null) continue;
    let found: JsonObject | null = null;
    walk(document, (object) => {
      if (found === null && object.type === type) found = object;
    });
    if (found !== null) return { screen, node: pruneNode(found, 2) };
  }
  return null;
}

/** 子の部品を持つキー（children と、list の template などのスロット）。 */
const CHILD_KEYS: ReadonlySet<string> = new Set(["children", ...Object.values(NODE_SLOTS).flat()]);

/**
 * 部品カタログ（1 画面 1 部品の見本）を先に並べる。その部品の名前の画面（qrCode なら catalog/catalog-qr-code）を一番先にする。
 */
export function catalogFirst(screens: readonly string[], type: string): string[] {
  const own = `catalog/catalog-${type.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  const rank = (screen: string): number => (screen === own ? 0 : screen.startsWith(`${own}-`) ? 1 : screen.startsWith("catalog/") ? 2 : 3);
  return [...screens].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * 部品の木を depth 段まで残す。props・アクションはそのまま残し（写してもスキーマに合う形のまま）、それより下の子は
 * children を [] に、スロットを消して、省いた数を omittedChildren に書く。子の並びは 6 個まで。
 */
function pruneNode(node: JsonObject, depth: number): JsonObject {
  const result: JsonObject = {};
  let omitted = 0;
  for (const [key, value] of Object.entries(node)) {
    if (!CHILD_KEYS.has(key)) {
      result[key] = value;
      continue;
    }
    const children = Array.isArray(value) ? value : [value];
    const nodes = children.filter(isObject);
    if (depth <= 0) {
      omitted += nodes.length;
      if (key === "children") result[key] = [];
      continue;
    }
    const kept = nodes.slice(0, 6).map((c) => pruneNode(c, depth - 1));
    omitted += nodes.length - kept.length;
    result[key] = Array.isArray(value) ? kept : (kept[0] ?? value);
  }
  if (omitted > 0) result.omittedChildren = omitted;
  return result;
}

// ---- 一覧と詳しい説明 ----
