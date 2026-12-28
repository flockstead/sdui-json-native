// コンポーネントの解除（Figma の「インスタンスの切り離し」）。使う所 `{"type": "@component/名前", "args": {…}}` を、
// 引数を埋めたコンポーネントの中身（body）に置き換える。React に触らない。
// 中身の式が読む `args.<名前>` は、使う側が渡した値（`"${式}"` なら `(式)`。名前をたどるだけなら括弧なし）か既定値のリテラルに書き換える（仕様 1.6・3・5.1 節）。
// 書き換えると意味が変わる所（式の中で使えない値・args を名前で引かない式・中の一覧の項目と重なる式）は解除せずに理由を返す。

import { copyObject, isObject, type Json, type JsonObject, objectOf, put } from "./json.ts";
import { nodeAt, rootOf, updateAt, type Path } from "./tree.ts";
import { argLabels } from "./arg-labels.ts";
import { argTypesOf } from "./arg-types.ts";
import { routeArgsOf } from "./screen-links.ts";
import { callerLocals, mapExpressions, memberAfter, REBINDING_SLOTS, replaceNames } from "./caller-locals.ts";
import { definesLet, readsOuterLet } from "./let-names.ts";
import { componentsOf, declaredArgs } from "./components.ts";
import { withOwnBinds } from "./input-bind.ts";
import { usesOf } from "./linked-uses.ts";
import { fail, ok, type Result } from "./result.ts";
import { embedText, segments } from "./embedded-text.ts";
import { evaluate } from "./evaluate.ts";
import { componentName } from "./component-type.ts";

/** 使う側にあればそちらを使うキー（仕様 1.6 節）。 */
const OVERRIDE_KEYS = ["id", "transition", "appear"] as const;
/** 使う側のものだけを使うキー（中身のルートのものは読まれない）。 */
const USE_ONLY_KEYS = ["visible", "sticky", "swipeActions"] as const;

/** 引数 1 つの埋め方。 */
interface Filler {
  /** 文字列全体が `${args.名前}` の所に置く値。 */
  raw: Json;
  /** 式の中の `args.名前` に置く式（式の中で使えない値なら null）。 */
  expression: string | null;
  /** 使う側の一時スコープ（item・index）を読むか（中の一覧の項目の置き場所では意味が変わる）。 */
  readsCaller: boolean;
  /** 文字とデータの値を混ぜた値の、決まった文字（空でも null でもないことが分かっている）。 */
  mixed?: string;
}

/** 混ざった値の文字を並べる所の印（式には書けない文字）。 */
const EMBEDDED = "\u0000";

/** 宣言していない引数（中身の式が読んでも null）。 */
const UNDECLARED: Filler = { raw: null, expression: "null", readsCaller: false };

/** 切り離せない理由。key があれば、`{欄}` を欄の呼び名に替えて見せる。 */
class DetachError extends Error {
  readonly key: string | null;
  constructor(message: string, key: string | null = null) {
    super(message);
    this.key = key;
  }
}
/** エディタの欄からは直せない理由（中身の式の書き方による）。 */
const WRITTEN_WAY = "このコンポーネントは中身の書き方のため、切り離せません。開発する人に見てもらってください。";

/** 式の文字列リテラル（仕様 5.1 節。エスケープは \' \\ \n \t）。 */
function stringLiteral(text: string): string {
  return `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\t/g, "\\t")}'`;
}

/** 文字列が 1 つの `${式}` だけなら、その式。 */
function wholeExpression(text: string): string | null {
  if (!text.startsWith("${") || !text.endsWith("}")) return null;
  let found: string | null = null;
  let count = 0;
  const rest = mapExpressions(text, (expression) => {
    count += 1;
    found = expression;
    return "";
  });
  return count === 1 && rest === "${}" ? found : null;
}

/** 値を式のリテラルにする。式で書けない値（配列・オブジェクト・指数表記の数）は null。 */
function literal(value: Json): string | null {
  if (value === null) return "null";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    const text = String(Object.is(value, -0) ? 0 : value);
    return /e/i.test(text) ? null : text;
  }
  if (typeof value === "string") return stringLiteral(value);
  return null;
}

/** 文字をそのまま文字として埋め込む（`${` を `$${` に。仕様 3 節）。 */
export function asText(text: string): string {
  return text.replace(/\$\{/g, () => "$${");
}

function fillerOf(value: Json, given: boolean): Filler {
  if (!given) {
    // 既定値の `${}` は評価しない（仕様 1.6 節）。文字のまま。
    return { raw: typeof value === "string" ? asText(value) : value, expression: literal(value), readsCaller: false };
  }
  const readsCaller = callerLocals(value).length > 0;
  if (typeof value === "string") {
    const whole = wholeExpression(value);
    // 名前をたどるだけの式は、括弧で包まない（`(item).title` になると、1 件ごとに変わる文字だと見分けられず、右の欄で直せない）。
    if (whole !== null) return { raw: value, expression: PLAIN_CHAIN.test(whole) ? whole.trim() : `(${whole})`, readsCaller };
    if (!value.includes("${")) return { raw: value, expression: literal(value), readsCaller };
    // `${}` と文字が混ざった値は文字列になるが、式の中で同じ文字列を作れない。空かどうかを見るだけの所には、決まった文字を置ける。
    const written = mapExpressions(value, () => "").replaceAll("${}", "").trim();
    return { raw: value, expression: null, readsCaller, ...(written === "" ? {} : { mixed: written }) };
  }
  return { raw: value, expression: literal(value), readsCaller };
}

function check(name: string, filler: Filler, inSlot: boolean): Filler {
  if (inSlot && filler.readsCaller) throw new DetachError("「{欄}」に一覧の 1 件ごとの値を入れていて、コンポーネントの中にも一覧があるので、切り離せません。「{欄}」を決まった文字にすると切り離せます。", name);
  return filler;
}

/** 名前をたどるだけの式（`item`・`state.a.b`）。値そのもの（`true` など）は含めない。 */
const PLAIN_CHAIN = /^\s*(?!(?:true|false|null)\b)[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\s*$/;

/** 式の [before] と [after] の間の値を、空か・null かだけで見ているか（`isEmpty(…)`・`… != null`・`… == ''`）。 */
const asksIfEmpty = (before: string, after: string): boolean =>
  (/(?:^|[^\w.])isEmpty\s*\(\s*$/.test(before) && /^\s*\)/.test(after)) || (/(?:^|&&|\|\||\?|:|\()\s*$/.test(before) && /^\s*[!=]=\s*(?:null|'')\s*(?:$|&&|\|\||\?|:|\))/.test(after));

/** 式全体が `args.名前 ?? 代わり` なら、その名前（代わりの後ろに `? :` が続くと、名前の値だけでは決まらないので null）。 */
function withFallback(expression: string): string | null {
  const [head, name] = /^\s*args\s*\.\s*([A-Za-z_]\w*)\s*\?\?/.exec(expression) ?? [];
  if (head === undefined || name === undefined) return null;
  let depth = 0;
  for (const [part] of expression.slice(head.length).matchAll(/'(?:\\.|[^'\\])*'|\?\?|[?()[\]]/g)) {
    if (part === "(" || part === "[") depth++;
    else if (part === ")" || part === "]") depth--;
    else if (part === "?" && depth === 0) return null;
  }
  return name;
}

/** 式の中の `args.名前` を埋める。 */
function fillExpression(expression: string, fillers: ReadonlyMap<string, Filler>, inSlot: boolean): string {
  return replaceNames(expression, (name, start, end) => {
    if (name !== "args") return null;
    // args は `args.名前` でだけ戻せる（`args` 丸ごと・`args[式]` は戻せない）。
    const arg = memberAfter(expression, end);
    if (arg === null) throw new DetachError(WRITTEN_WAY);
    const filler = check(arg.name, fillers.get(arg.name) ?? UNDECLARED, inSlot);
    const asked = filler.expression === null && filler.mixed !== undefined && asksIfEmpty(expression.slice(0, start), expression.slice(arg.end)) ? stringLiteral(filler.mixed) : filler.expression;
    if (asked === null) throw new DetachError("「{欄}」の今の値のままでは切り離せません。文字とデータの値を一緒に入れているときは、どちらか片方だけにすると切り離せます。", arg.name);
    return { text: asked, end: arg.end };
  });
}

/** 中身の値を埋める。inSlot は一覧などの項目の置き場所（item・index を決め直す所）の中か。 */
function fill(value: Json, fillers: ReadonlyMap<string, Filler>, inSlot: boolean, depth = 0): Json {
  if (depth > 256) throw new DetachError(WRITTEN_WAY);
  if (typeof value === "string") {
    const whole = wholeExpression(value);
    const named = whole === null ? null : /^\s*args\s*\.\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/u.exec(whole);
    if (named !== null) {
      // 文字列全体が 1 つの args.名前 なら、値をそのまま置く（型を保つ）。
      const arg = named[1] as string;
      return check(arg, fillers.get(arg) ?? UNDECLARED, inSlot).raw;
    }
    // 文字とデータの値を混ぜた値は null にならないので、`args.名前 ?? 代わり` はその値になる。
    const kept = whole === null ? null : withFallback(whole);
    const mixed = kept === null ? undefined : fillers.get(kept);
    if (kept !== null && mixed?.mixed !== undefined) return check(kept, mixed, inSlot).raw;
    // 文字の中に埋め込むだけなら、混ざった値の文字をそのまま並べる（式の中では書けない）。
    const embedded: string[] = [];
    const filled = mapExpressions(value, (expression) => {
      const [, arg] = /^\s*args\s*\.\s*([A-Za-z_]\w*)\s*$/.exec(expression) ?? [];
      const filler = arg === undefined ? undefined : fillers.get(arg);
      if (arg === undefined || filler === undefined || filler.expression !== null || typeof filler.raw !== "string") return fillExpression(expression, fillers, inSlot);
      embedded.push(check(arg, filler, inSlot).raw as string);
      return EMBEDDED;
    });
    return filled.split("${" + EMBEDDED + "}").reduce((before, after, i) => before + (embedded[i - 1] ?? "") + after);
  }
  if (Array.isArray(value)) return value.map((entry) => fill(entry, fillers, inSlot, depth + 1));
  if (!isObject(value)) return value;
  const slots = typeof value.type === "string" && Object.hasOwn(REBINDING_SLOTS, value.type) ? (REBINDING_SLOTS[value.type] ?? []) : [];
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) put(out, key, fill(child ?? null, fillers, inSlot || slots.includes(key), depth + 1));
  return out;
}

/** 端末や時刻で答えの変わらない関数。中の値が決まっていれば、答えも決まる。 */
const STEADY: ReadonlySet<string> = new Set(["isEmpty", "length", "contains"]);

/** 値を埋めて、もう決まった答えしか出ない式か（名前を使わない。ほかの関数は端末の言葉などで変わることがある）。 */
const isSettled = (expression: string): boolean => (expression.replace(/'(?:\\.|[^'\\])*'/g, "").match(/[A-Za-z_]\w*/g) ?? []).every((word) => word === "true" || word === "false" || word === "null" || STEADY.has(word));

/** 決まった答えしか出ない式を、その答えに置き換えた写し（`${null ?? 'PICK UP'}` を「PICK UP」に）。式のままだと、右の欄で文字として直せない。 */
function settled(value: Json): Json {
  if (typeof value === "string") {
    const whole = wholeExpression(value);
    // 文字に埋め込んだ式（`${'PICK UP'}、${'夏の新作'}`）は、全部の答えが決まるときだけ。
    if (whole === null) {
      const parts = value.includes("${") ? segments(value).map((part) => (part.kind === "text" ? part.text : isSettled(part.source) ? evaluate(part.source, {}) : null)) : [];
      return parts.length === 0 || parts.includes(null) ? value : asText(parts.map(embedText).join(""));
    }
    if (!isSettled(whole)) return value;
    const answer = evaluate(whole, {});
    // 読めない式も null になる。書いた人が直せるように、そのまま残す。
    if (answer === null) return value;
    return typeof answer === "string" ? asText(answer) : answer;
  }
  if (Array.isArray(value)) return value.map(settled);
  if (!isObject(value)) return value;
  const out: JsonObject = {};
  for (const [key, child] of Object.entries(value)) {
    const next = settled(child ?? null);
    // いつも出すと決まった部品は、出す条件を持たない部品と同じ。
    if (key === "visible" && next === true && typeof value.type === "string") continue;
    put(out, key, next);
  }
  return out;
}

/** 宣言した引数 [declared] に、使う側の値 [given]（無ければ既定値）を入れた埋め方。 */
function fillersOf(declared: JsonObject, given: JsonObject): Map<string, Filler> {
  return new Map(Object.entries(declared).map(([key, value]) => [key, Object.hasOwn(given, key) ? fillerOf(given[key] ?? null, true) : fillerOf(value ?? null, false)]));
}

/** 使う側の値 [given] を埋めた、コンポーネント [definition] の中身（検査で見るだけの写し）。埋められなければ null。 */
export function filledBody(definition: Json | undefined, given: JsonObject): JsonObject | null {
  const body = isObject(definition) ? definition.body : undefined;
  if (!isObject(body)) return null;
  try {
    return fill(copyObject(body), fillersOf(declaredArgs(definition), given), false) as JsonObject;
  } catch (error) {
    if (error instanceof DetachError) return null;
    throw error;
  }
}

/**
 * [path] のコンポーネントの使う所を、引数を埋めた中身に置き換える。定義は画面の components、無ければ [library]（配信の束）から引く。
 * 定義は残す（ほかの所で使っていなくても。Figma と同じ）。解除できなければ理由。
 */
export function detachComponent(document: Json, path: Path, library: JsonObject = {}): Result<{ document: JsonObject; path: Path }> {
  const found = rootOf(document);
  if (found === null || found.form !== "document" || !isObject(document)) return fail("画面のドキュメントでない");
  const use = nodeAt(found.node, path);
  const name = use === null ? null : componentName(use.type);
  if (use === null || name === null) return fail("コンポーネントの使う所でない");
  const table = componentsOf(document);
  const definition = Object.hasOwn(table, name) ? table[name] : Object.hasOwn(library, name) ? library[name] : undefined;
  const body = isObject(definition) ? definition.body : undefined;
  if (!isObject(body) || typeof body.type !== "string") return fail(`コンポーネント「${name}」の中身がありません`);
  const declared = declaredArgs(definition);
  const given = objectOf(use.args);
  // 使う側の let の名前を読む引数を、別の let のある中身に埋めると、同じ名前が入れ替わりうる。
  if (definesLet(body) && Object.values(given).some((value) => readsOuterLet(value ?? null))) return fail(WRITTEN_WAY);
  let filled: JsonObject;
  try {
    filled = fill(copyObject(body), fillersOf(declared, given), false) as JsonObject;
  } catch (error) {
    if (error instanceof DetachError) {
      const label = error.key === null ? "" : (argLabels(Object.keys(declared), new Set(routeArgsOf(definition)), argTypesOf(definition)).get(error.key) ?? error.key);
      return fail(error.message.replaceAll("{欄}", () => label));
    }
    throw error;
  }
  filled = settled(filled) as JsonObject;
  for (const key of USE_ONLY_KEYS) {
    if (Object.hasOwn(filled, key)) filled = withoutKey(filled, key);
    if (Object.hasOwn(use, key)) put(filled, key, use[key] ?? null);
  }
  for (const key of OVERRIDE_KEYS) {
    if (Object.hasOwn(use, key) && use[key] !== null) put(filled, key, use[key] ?? null);
  }
  // 同じコンポーネントがほかにも残るなら、タブ・入力欄の置き場所を分ける（分けないと、切り離しても一緒に切り替わる）。
  // 1 つだけなら、画面のほかの所が値を読んでいるかもしれないので、名前を変えない。
  if (usesOf(found.node, name).length > 1) filled = withOwnBinds(found.node, filled, { inputsOnly: true, components: [table, library] });
  const root = updateAt(found.node, path, () => filled);
  if (root === null) return fail("置き換える所が見つからない");
  const next = copyObject(document);
  put(next, "body", root);
  return ok({ document: next, path });
}

function withoutKey(value: JsonObject, key: string): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(value)) if (k !== key) put(out, k, v ?? null);
  return out;
}
