// 公開の前の検査のうち、部品（`@component/<名前>`）と名前付きのアクション（`call`）の引数の食い違いを見つける
// （release-check.ts から呼ぶ）。React・D1 に触れない純粋な関数。
//
// 部品の中と `actions.<名前>` の中は `args` だけを一時スコープにして動く（仕様 1.6 節・`call`）。次の所は両 OS で黙って null か何もしない:
// - 部品の中で、宣言していない引数 `args.<キー>` を読む（宣言していない引数は渡しても除かれる）。
// - 部品を使う所で、部品が宣言していない引数を渡す（報告して除かれ、中身からは見えない）。
// - 使う部品が画面の components にも部品の束にも無い（読み飛ばされる。束を渡したときだけ。束を渡さないと、束の部品か分からない）。
// - `call` の name が画面の `actions` に無い（何もしない）。
// - `actions.<名前>` の中で `args.<キー>` を読むのに、その名前を呼ぶ `call` のどれも args にそのキーを渡さない。
//   呼ぶ所が無い・args を式 1 つで渡す所がある・部品の束の中から呼ぶ名前は見ない。
// - 部品の中でも `actions` の中でもない所で `args` を読む（いつも null）。
// - 引数の種類の宣言（argTypes）があるとき、使う所の固定の値と既定値が宣言に合わない・必須の値が空・宣言の相手の引数が無い。
// `args` を丸ごと・式の添字で読む部品・アクションは、どのキーも読むとみなす。部品の引数の既定値の `${}` は評価しないので見ない。

import { argTypesOf, argValueProblem, missingArg } from "./arg-types.ts";
import { escapeToken, isObject, type Json, objectOf, visitValues } from "./json.ts";
import { expressionsIn } from "./embedded-text.ts";
import { memberChains } from "./expression-reads.ts";
import { componentName } from "./component-type.ts";

export interface ArgsIssue {
  path: string;
  message: string;
}

/** `args` を読む所の持ち主。 */
type Owner = { kind: "component"; name: string } | { kind: "action"; name: string } | { kind: "none" };

interface Reads {
  /** キー → 最初に読んだ場所。 */
  keys: Map<string, string>;
  whole: boolean;
}

interface Collected {
  reads: Map<string, Reads>;
  /** 部品・アクションの外で args を読む場所。 */
  stray: string[];
  uses: Array<{ name: string; args: Json | undefined; path: string }>;
  calls: Array<{ name: string; keys: string[] | null; path: string }>;
}

const ownerKey = (owner: Owner): string => (owner.kind === "none" ? "" : `${owner.kind}:${owner.name}`);

function readsOf(collected: Collected, owner: Owner): Reads {
  const key = ownerKey(owner);
  let found = collected.reads.get(key);
  if (found === undefined) {
    found = { keys: new Map(), whole: false };
    collected.reads.set(key, found);
  }
  return found;
}

function walk(within: Json, at: string, owner: Owner, out: Collected): void {
  visitValues(within, (value, path) => {
    if (typeof value === "string") {
      for (const source of expressionsIn(value)) {
        for (const chain of memberChains(source, ["args"])) {
          if (owner.kind === "none") {
            out.stray.push(path);
            continue;
          }
          const reads = readsOf(out, owner);
          const first = chain.steps[0];
          if (first === undefined || first === null || !("key" in first)) reads.whole = true;
          else if (!reads.keys.has(first.key)) reads.keys.set(first.key, path);
        }
      }
      return;
    }
    const name = componentName(value.type);
    if (name !== null) out.uses.push({ name, args: value.args, path });
    if (value.type === "call" && typeof value.name === "string") {
      const args = value.args;
      out.calls.push({ name: value.name, keys: args === undefined || args === null ? [] : isObject(args) ? Object.keys(args) : null, path });
    }
  }, undefined, at);
}

/** ドキュメント（画面か部品の束）を集める。components の中身と actions の中は、それぞれを持ち主にする。 */
function collect(document: Json): Collected {
  const out: Collected = { reads: new Map(), stray: [], uses: [], calls: [] };
  if (!isObject(document)) return out;
  for (const [key, child] of Object.entries(document)) {
    const path = `/${escapeToken(key)}`;
    if (key === "components" && isObject(child)) {
      for (const [name, definition] of Object.entries(child)) {
        if (isObject(definition) && definition.body !== undefined) {
          walk(definition.body as Json, `${path}/${escapeToken(name)}/body`, { kind: "component", name }, out);
        }
      }
      continue;
    }
    if (key === "actions" && isObject(child)) {
      for (const [name, list] of Object.entries(child)) walk(list as Json, `${path}/${escapeToken(name)}`, { kind: "action", name }, out);
      continue;
    }
    walk(child as Json, path, { kind: "none" }, out);
  }
  return out;
}

/** 部品の定義の宣言した引数の名前（args が無い・null なら空。オブジェクトでなければ null＝分からない）。 */
function declared(components: Json | undefined, name: string): Set<string> | null | undefined {
  if (!isObject(components) || !Object.hasOwn(components, name)) return undefined;
  const definition = components[name];
  if (!isObject(definition)) return null;
  const args = definition.args;
  if (args === undefined || args === null) return new Set();
  return isObject(args) ? new Set(Object.keys(args)) : null;
}

/** 部品の中の読みと、使う所で渡す引数を、宣言と比べる。lookup は使う所の名前から宣言を引く（無ければ undefined）。 */
function componentIssues(
  found: Collected,
  own: Json | undefined,
  lookup: (name: string) => Set<string> | null | undefined,
  libraryKnown: boolean,
  prefix: string,
): ArgsIssue[] {
  const issues: ArgsIssue[] = [];
  for (const [key, reads] of found.reads) {
    if (!key.startsWith("component:") || reads.whole) continue;
    const name = key.slice("component:".length);
    const names = declared(own, name);
    if (names === undefined || names === null) continue;
    for (const [arg, path] of reads.keys) {
      if (!names.has(arg)) issues.push({ path: `${prefix}${path}`, message: `部品 ${name} は引数 ${arg} を宣言していないので、args.${arg} はいつも null` });
    }
  }
  for (const use of found.uses) {
    const names = lookup(use.name);
    if (names === undefined) {
      if (libraryKnown) issues.push({ path: `${prefix}${use.path}/type`, message: `部品 ${use.name} が components にも部品の束にも無い（読み飛ばされる）` });
      continue;
    }
    if (names === null || !isObject(use.args)) continue;
    for (const arg of Object.keys(use.args)) {
      if (!names.has(arg)) issues.push({ path: `${prefix}${use.path}/args/${escapeToken(arg)}`, message: `部品 ${use.name} は引数 ${arg} を宣言していない（渡しても中身からは見えない）` });
    }
  }
  return issues;
}

/** 引数の種類の宣言（argTypes）と、既定値・使う所で渡す固定の値を比べる。own はこの JSON の部品、definitionOf は使う所の名前から定義を引く。 */
function typeIssues(found: Collected, own: Json | undefined, definitionOf: (name: string) => Json | undefined, prefix: string): ArgsIssue[] {
  const issues: ArgsIssue[] = [];
  const defaults = (definition: Json | undefined) => objectOf(objectOf(definition).args);
  const shown = (name: string, label: string | undefined) => (label === undefined ? name : `${name}（${label}）`);
  for (const [name, definition] of Object.entries(objectOf(own))) {
    const args = defaults(definition as Json);
    for (const [arg, type] of argTypesOf(definition as Json)) {
      const at = `${prefix}/components/${escapeToken(name)}`;
      if (!Object.hasOwn(args, arg)) {
        issues.push({ path: `${at}/argTypes/${escapeToken(arg)}`, message: `部品 ${name} の args に引数 ${arg} が無い（種類だけを宣言しても、渡した値は中身から見えない）` });
        continue;
      }
      const problem = args[arg] === "" ? null : argValueProblem(type, args[arg]);
      if (problem !== null) issues.push({ path: `${at}/args/${escapeToken(arg)}`, message: `部品 ${name} の引数 ${shown(arg, type.label)} の既定値が、宣言した種類に合わない：${problem}` });
    }
  }
  for (const use of found.uses) {
    const definition = definitionOf(use.name);
    // args が式 1 つなど、オブジェクトでない使い方は見ない（読み飛ばされて既定値になることは、パースの報告に出る）。
    if (definition === undefined || (use.args !== undefined && use.args !== null && !isObject(use.args))) continue;
    const given = objectOf(use.args);
    const args = defaults(definition);
    for (const [arg, type] of argTypesOf(definition)) {
      if (!Object.hasOwn(args, arg)) continue;
      const value = Object.hasOwn(given, arg) ? given[arg] : undefined;
      const problem = missingArg(type, value, args[arg]) ? "必須なのに空のまま" : argValueProblem(type, value);
      if (problem === null) continue;
      const path = value === undefined ? use.path : `${use.path}/args/${escapeToken(arg)}`;
      issues.push({ path: `${prefix}${path}`, message: `部品 ${use.name} の引数 ${shown(arg, type.label)}：${problem}` });
    }
  }
  return issues;
}

/** 部品の定義（無ければ undefined）。 */
const definitionIn = (components: Json | undefined, name: string): Json | undefined => (isObject(components) && Object.hasOwn(components, name) ? components[name] : undefined);

/**
 * 画面の部品・名前付きのアクションの引数の食い違いを見つける。library は部品の束の JSON（`{ components }`）か null。
 * 束を渡したときだけ、無い部品を知らせる。
 */
export function checkArgs(document: Json, library: Json | null = null): ArgsIssue[] {
  if (!isObject(document)) return [];
  const found = collect(document);
  const libraryComponents = isObject(library) ? library.components : undefined;
  const lookup = (name: string): Set<string> | null | undefined => declared(document.components, name) ?? declared(libraryComponents, name);
  const issues = componentIssues(found, document.components, lookup, isObject(library), "");
  issues.push(...typeIssues(found, document.components, (name) => definitionIn(document.components, name) ?? definitionIn(libraryComponents, name), ""));
  for (const path of found.stray) issues.push({ path, message: "部品の中でも actions の中でもない所で args を読んでいる（いつも null）" });
  const actions = objectOf(document.actions);
  const libraryCalls = new Set(isObject(library) ? collect(library).calls.map((c) => c.name) : []);
  for (const call of found.calls) {
    if (!Object.hasOwn(actions, call.name)) issues.push({ path: `${call.path}/name`, message: `call の ${call.name} が画面の actions に無い（何もしない）` });
  }
  for (const [key, reads] of found.reads) {
    if (!key.startsWith("action:") || reads.whole) continue;
    const name = key.slice("action:".length);
    const callers = found.calls.filter((c) => c.name === name);
    if (callers.length === 0 || libraryCalls.has(name) || callers.some((c) => c.keys === null)) continue;
    const passed = new Set(callers.flatMap((c) => c.keys ?? []));
    for (const [arg, path] of reads.keys) {
      if (!passed.has(arg)) issues.push({ path, message: `actions.${name} は args.${arg} を読むが、呼ぶ call（${callers.length} か所）のどれも args に ${arg} を渡さない（いつも null）` });
    }
  }
  return issues;
}

/** 部品の束そのものの引数の食い違い（束の部品の中で使う部品は束の中だけから探す）。場所は `(束)` から始める。 */
export function checkLibraryArgs(library: Json): ArgsIssue[] {
  if (!isObject(library)) return [];
  const found = collect({ components: library.components ?? null });
  return [
    ...componentIssues(found, library.components, (name) => declared(library.components, name), true, "(束)"),
    ...typeIssues(found, library.components, (name) => definitionIn(library.components, name), "(束)"),
  ];
}
