// 公開の前の検査のうち、式のつもりで書いたのに、ただの文字として読まれる所を見つける純粋な関数（release-check.ts から呼ぶ）。
// どれもスキーマに通り、効かないか、書いたままの文字が出る。
//
// - 値を書く先のパスに `state.` を付けた: `bind: "state.name"`・setState の `path: "state.name"` は、state の中の state.name に書く。
// - 値を書く先を `[ ]` で指した: `path: "lines[0].qty"` は、lines[0] という名前の所に書く（読む式は `state.lines[0].qty` でよい）。
// - state の初めの値に式を書いた: `"colors": "${env.route.colors}"` は、`${…}` の文字のまま入る。
// - 値を書く先に、今の値の式を書いた: `bind: "${state.name}"` は、name の値を名前とするパスに書く。
// - 出し分け・if の条件の式に ${} を付け忘れた: `visible: "state.open"` は偽にならないので、いつも出る。`"!${state.open}"` も文字になる。
// - ほかの道具の埋め込み: `{{state.name}}`・`{state.name}` は、そのままの文字が出る。
// - 文字を出す所に、パスだけを書いた: `text: "state.name"`。
// - 項目のキーに `item.` を付けた: list の `key: "item.id"` は、項目の中の item.id を引く。
//
// 1 件でも出ると公開の前に止まるので、わざと書いたとも読めるもの（画面に無い名前・アプリの部品の props・書く先を state に持つ画面）は黙って通す。

import { rootNames } from "./expression-reads.ts";
import { escapeToken, isObject, type Json, objectOf } from "./json.ts";
import { BUILTIN_COMPONENTS, walkDocument } from "./release-types.ts";
import { segments } from "./embedded-text.ts";
import { parseExpression } from "./expression.ts";

export interface LiteralIssue {
  path: string;
  message: string;
}

/** 式の中で読むパスの形（`state.name`・`item['price']`）。1 つ目の組が根、2 つ目が初めの段。 */
const READ = "([A-Za-z_][A-Za-z0-9_]*)(?:\\.([A-Za-z_][A-Za-z0-9_]*)|\\['([^'{}]*)'\\])(?:\\.[A-Za-z0-9_]+|\\[[^\\]{}]*\\])*";
/** `{{…}}`・`{…}`。`$${` で書き出した `${…}` の文字は除く。 */
const BRACES = new RegExp(`(?<!\\$)(?:\\{\\{\\s*(${READ})\\s*\\}\\}|\\{\\s*(${READ})\\s*\\})`, "g");
const BARE_NAME = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const ONLY_PATH = new RegExp(`^\\s*(${READ})\\s*$`);
const WHOLE_STATE = /^\s*\$\{\s*state\.([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)\s*\}\s*$/;
/** 文字の中に式を置いたつもりのない、演算子だけの文字（`!${state.open}`・`${a} && ${b}`）。 */
const OPERATORS = /^[\s!&|()=<>?:]+$/;
/** 文字・URL を出す props（パスだけの文字をわざと書くことがまず無い）。 */
const SHOWN: ReadonlySet<string> = new Set(["text", "title", "label", "placeholder", "url", "alt", "value"]);
/** 中のアクションを別に見るキー。 */
const NESTED: ReadonlySet<string> = new Set(["then", "else", "do", "finally"]);
const EVENT_KEY = /^on[A-Z]/;
const MAX_DEPTH = 64;

/** 式の書き方にした文字（`${…}`）。 */
const expression = (inner: string): string => `"\${${inner}}"`;

/** パスの配列の添字（0 か、0 で始まらない 9 桁までの数字。仕様 2 節）。 */
const INDEX = /^(?:0|[1-9][0-9]{0,8})$/;

/**
 * `[ ]` で中を指した、書く先のパス（`lines[0].qty`・`lines[${index}].qty`）を読む。[before] は初めの `[` の前のパス、[step] はそのまま
 * 読んだときの、`[` を含む段の名前（`lines[0]`）、[path] はドットだけの書き方（決められなければ null）。式（`${…}`）の中の `[ ]` は
 * 見ない。`[ ]` で指していなければ null。
 */
function bracketed(value: string): { before: string; step: string; path: string | null } | null {
  const embedded: string[] = [];
  const plain = segments(value).map((part) => (part.kind === "text" ? part.text : `\u0000${embedded.push(`\${${part.source}}`) - 1}\u0000`)).join("");
  const before = /^([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*)\[[^[\]]*\]/.exec(plain)?.[1];
  if (before === undefined) return null;
  const restore = (text: string): string => text.replace(/\u0000(\d+)\u0000/g, (_, i) => embedded[Number(i)] ?? "");
  let readable = true;
  const path = plain.replace(/\[(?:'([^'\]]*)'|"([^"\]]*)"|([^'"[\]]+))\]/g, (_, single, double, bare) => {
    const name: string | undefined = single ?? double;
    if (name !== undefined) {
      if (name === "" || name.includes(".")) readable = false;
      return `.${name}`;
    }
    const inner = String(bare).trim();
    if (INDEX.test(inner) || /^\u0000\d+\u0000$/.test(inner)) return `.${inner}`;
    // `[index]`・`[item.id]` は式のつもり。パスの中では ${…} で包む。負の添字は書けない。
    const ast = inner.includes("\u0000") || inner.startsWith("-") ? null : parseExpression(inner);
    if (ast === null || ast.kind === "lit") readable = false;
    return `.\${${inner}}`;
  });
  const parents = before.split(".").length - 1;
  return { before, step: restore(plain.split(".")[parents] ?? ""), path: readable && !/[[\]]/.test(path) ? restore(path) : null };
}

/** 画面にある名前。式のつもりで書いたかを、名前が本当にあるかで見分ける。 */
interface Names {
  state: Readonly<Record<string, Json>>;
  data: ReadonlySet<string>;
  /** setState が書くパス。 */
  written: ReadonlySet<string>;
}

function namesOf(document: Json): Names {
  const data = new Set<string>();
  const written = new Set<string>();
  const sources = (value: Json | undefined): void => {
    if (isObject(value ?? null)) for (const name of Object.keys(value as Record<string, Json>)) data.add(name);
  };
  if (isObject(document)) sources(document.data);
  walkDocument(document, {
    node: (node) => sources(node.data),
    action: (action) => {
      if (action.type === "setState" && typeof action.path === "string") written.add(action.path);
    },
  });
  return { state: objectOf(objectOf(document).state), data, written };
}

/** state の `a.b` の初めの値。途中で切れていれば undefined。 */
function initial(state: Readonly<Record<string, Json>>, path: string): Json | undefined {
  let at: Json | undefined = state;
  for (const step of path.split(".")) {
    if (Array.isArray(at)) at = at[Number(step)];
    else if (isObject(at ?? null) && Object.hasOwn(at as object, step)) at = (at as Record<string, Json>)[step];
    else return undefined;
  }
  return at;
}

/** 画面ドキュメントの中の、式のつもりの文字を返す。 */
export function checkLiterals(document: Json): LiteralIssue[] {
  const out: LiteralIssue[] = [];
  const names = namesOf(document);
  const { state } = names;
  /** 項目の中に item を持つ画面（`item.item.id`）。`item.` で始まる key が正しいことがある。 */
  let nestedItem: boolean | null = null;

  /** `lines[0]` のような、`[` の入った名前をわざと使う画面か（state にその名前があるか、`state['lines[0]']` と読む）。 */
  const namedWithBracket = (before: string): boolean => {
    const steps = before.split(".");
    const name = `${steps.pop() ?? ""}[`;
    const parent = steps.length === 0 ? state : initial(state, steps.join("."));
    if (isObject(parent ?? null) && Object.keys(parent as object).some((key) => key.startsWith(name))) return true;
    source ??= JSON.stringify(document);
    return source.includes(`['${name}`);
  };
  let source: string | null = null;

  const writePath = (value: Json | undefined, path: string, key: string): void => {
    if (typeof value !== "string") return;
    if (value.startsWith("state.") && value.length > 6) {
      if (Object.hasOwn(state, "state")) return;
      out.push({ path, message: `${key} の "${value}" は、state の中の ${value} に書く（${key} は state の下のパスなので "${bracketed(value.slice(6))?.path ?? value.slice(6)}" と書く）` });
      return;
    }
    const inside = bracketed(value);
    if (inside !== null && initial(state, inside.before) !== undefined && !namedWithBracket(inside.before)) {
      const how = inside.path === null ? "" : `。"${inside.path}" と書く`;
      out.push({ path, message: `${key} の "${value}" は、${inside.step} という名前の所に書く（${key} はドットだけで区切る${how}）` });
      return;
    }
    const target = WHOLE_STATE.exec(value)?.[1];
    if (target === undefined) return;
    const now = initial(state, target);
    // 書く先の名前を state に持つ画面（初めの値が state にあるパス・null・ほかの setState が書く）は、わざと書いている。
    if (now === undefined || now === null || names.written.has(target)) return;
    if (typeof now === "string" && now !== "" && initial(state, now) !== undefined) return;
    out.push({ path, message: `${key} の "${value}" は、${target} の今の値を名前とする所に書く（${target} に書くなら "${target}"）` });
  };

  /** 画面に本当にある名前を読むパスか。[path] は書いた場所（item は並びの項目の中、args は部品の中だけにある）。 */
  const known = (root: string, first: string, path: string): boolean => {
    if (root === "state") return Object.hasOwn(state, first);
    if (root === "data") return names.data.has(first);
    if (root === "item") return path.includes("/template");
    if (root === "args") return path.startsWith("/components/");
    return false;
  };

  /** 文字の中の `{{…}}`・`{…}` を 1 つだけ知らせる。式（`${…}`）の中の文字列は、式の値なので見ない。 */
  const braces = (value: string, path: string): void => {
    for (const part of segments(value)) {
      if (part.kind !== "text") continue;
      for (const m of part.text.matchAll(BRACES)) {
        const inner = m[1] ?? m[5] ?? "";
        const root = m[2] ?? m[6] ?? "";
        const first = m[3] ?? m[4] ?? m[7] ?? m[8] ?? "";
        if (!known(root, first, path)) continue;
        out.push({ path, message: `${m[0]} は式にならず、そのままの文字で出る（${expression(inner)} と書く）` });
        return;
      }
      for (const m of part.text.matchAll(BARE_NAME)) {
        const name = m[1] ?? "";
        if (!Object.hasOwn(state, name)) continue;
        out.push({ path, message: `${m[0]} は式にならず、そのままの文字で出る（${expression(`state.${name}`)} と書く）` });
        return;
      }
    }
  };

  const strings = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") braces(value, path);
    else if (Array.isArray(value)) value.forEach((child, index) => { strings(child, `${path}/${index}`, depth + 1); });
    else if (isObject(value)) for (const [key, child] of Object.entries(value)) strings(child, `${path}/${escapeToken(key)}`, depth + 1);
  };

  /** state の初めの値に書いた式を知らせる。state・data・env を読まないもの（見本の文など）は黙って通す。 */
  const initials = (value: Json, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (typeof value === "string") {
      for (const part of segments(value)) {
        if (part.kind === "text" || rootNames(part.source, ["state", "data", "env"]).size === 0) continue;
        out.push({ path, message: `state の初めの値は式にならず、\${${part.source.trim()}} の文字のまま入る（出すだけなら、使う所に式を直に書く。書き換える値の初めなら、onAppear の if で初めの 1 回だけ setState で写す。仕様 13.2 節の「編集のフォームの初めの値」）` });
        return;
      }
    } else if (Array.isArray(value)) value.forEach((child, index) => { initials(child, `${path}/${index}`, depth + 1); });
    else if (isObject(value)) for (const [key, child] of Object.entries(value)) initials(child, `${path}/${escapeToken(key)}`, depth + 1);
  };
  initials(state, "/state", 0);

  const shownWhen = (value: Json | undefined, path: string, key: string): void => {
    if (typeof value !== "string") return;
    const parts = segments(value);
    const texts = parts.filter((part) => part.kind === "text").map((part) => part.text).join("");
    if (parts.some((part) => part.kind === "expression") && !OPERATORS.test(texts)) return;
    if (parts.length > 0 && texts.trim() === "") return;
    const inner = value.trim();
    const wrapped = /^\{{1,2}([^{}]*)\}{1,2}$/.exec(inner)?.[1]?.trim() ?? inner;
    let right = "式全体を 1 つの ${…} で囲む";
    if (wrapped === "true" || wrapped === "false") right = `${wrapped} と書く`;
    else if (wrapped !== "" && !/[{}]/.test(wrapped)) right = `${expression(wrapped)} と書く`;
    const shown = [...value].length > 60 ? `${[...value].slice(0, 60).join("")}…` : value;
    out.push({ path, message: `${key} の ${JSON.stringify(shown)} は式でなくただの文字になり、いつも真（${right}）` });
  };

  if (isObject(document) && isObject(document.navigation)) {
    const { search, title, confirmLeave } = document.navigation;
    if (isObject(confirmLeave ?? null)) shownWhen((confirmLeave as Record<string, Json>).when, "/navigation/confirmLeave/when", "when");
    if (isObject(search ?? null)) writePath((search as Record<string, Json>).bind, "/navigation/search/bind", "bind");
    if (title !== undefined) strings(title, "/navigation/title", 0);
  }
  walkDocument(document, {
    node: (node, path) => {
      shownWhen(node.visible, `${path}/visible`, "visible");
      shownWhen(node.sticky, `${path}/sticky`, "sticky");
      // アプリの部品の props の読み方は、アプリが決める。
      if (!isObject(node.props) || !BUILTIN_COMPONENTS.has(String(node.type))) return;
      writePath(node.props.bind, `${path}/props/bind`, "bind");
      const key = node.props.key;
      if (typeof key === "string" && key.startsWith("item.") && key.length > 5) {
        nestedItem ??= /item\.item\b|item\['item'\]|"item":/.test(JSON.stringify(document));
        if (!nestedItem) out.push({ path: `${path}/props/key`, message: `key の "${key}" は、項目の中の ${key} を引く（key は項目の下のパスなので "${key.slice(5)}" と書く）` });
      }
      for (const [name, value] of Object.entries(node.props)) {
        const at = `${path}/props/${escapeToken(name)}`;
        const only = SHOWN.has(name) && typeof value === "string" ? ONLY_PATH.exec(value) : null;
        if (only !== null && known(only[2] ?? "", only[3] ?? only[4] ?? "", at)) {
          out.push({ path: at, message: `${name} の ${JSON.stringify(value)} は式でなくただの文字（値を出すなら ${expression(only[1] ?? "")} と書く）` });
        } else strings(value, at, 0);
      }
    },
    action: (action, path) => {
      if (action.type === "setState") writePath(action.path, `${path}/path`, "path");
      if (action.type === "if") shownWhen(action.condition, `${path}/condition`, "condition");
      for (const [name, value] of Object.entries(action)) {
        if (!NESTED.has(name) && !EVENT_KEY.test(name) && !(action.type === "if" && name === "condition")) strings(value, `${path}/${escapeToken(name)}`, 0);
      }
    },
  });
  return out;
}
