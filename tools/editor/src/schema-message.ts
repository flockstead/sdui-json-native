// JSON Schema の検査（Ajv）の誤りを、画面を書く人が直す所の分かる日本語にする純粋な関数（validate.ts から呼ぶ）。
//
// Ajv は、いくつかの形のどれか（anyOf・oneOf）や、type で選ぶ決まり（if・then）の値が合わないと、形ごとの誤りを全部並べる。
// ここでは場所ごとにまとめ、1 つの間違いを 1 つの文にする。

import type { ErrorObject } from "ajv/dist/2020.js";
import { escapeToken, isObject, type Json } from "./json.ts";

export interface SchemaProblem {
  /** 問題のある場所（`/body/children/0/props` のような JSON Pointer）。 */
  path: string;
  message: string;
  /** 決まった値から選ぶ所の、使える値（式の分かれ道の検査が並べる）。 */
  allowed?: string[];
}

/** 値の形・決まった値が合わない誤り（書ける形を並べて 1 つの文にする）。 */
const SHAPE_KEYWORDS: ReadonlySet<string> = new Set(["type", "enum", "const", "pattern"]);
/** ほかの誤りをまとめただけで、直す所を言わない誤り。 */
const WRAPPER_KEYWORDS: ReadonlySet<string> = new Set(["if", "anyOf", "oneOf"]);

const TYPE_NAMES: Readonly<Record<string, string>> = {
  number: "数",
  integer: "整数",
  string: "文字",
  boolean: "true・false",
  object: "オブジェクト { … }",
  array: "配列 [ … ]",
};
const SCALAR_TYPES = ["boolean", "integer", "number", "string"];
const CONTAINER_TYPES = ["object", "array"];

/** スキーマの pattern の頭 → 書ける形の言い方。 */
const PATTERN_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["\\$\\{", "${…} の式"],
  ["^#(", '"#RRGGBB" の形の色'],
  ["^(?!0000)[0-9]{4}-", '"2026-01-31" の形の日付'],
  ["^[a-z][A-Za-z0-9]*(?:\\.fill)", '"heart"・"heart.fill" のようなアイコンの名前'],
  ["^[^.]+(", '"form.email" のように点でつないだ名前'],
  ["^([^.]+(", '"form.email" のように点でつないだ名前'],
  ["^(state|env)", '"state.名前"・"env.名前"'],
  ["^(?:[Ee][Nn]|", '"ja"・"en"・"ko"・"zh-Hant"・"zh-Hans"'],
  ["^(?:[^A-Za-z']|y", '"yyyy/MM/dd" のような日付の書き方'],
  ["^(?=/)", '"/items/{id}" のような / で始まるパス'],
  ["^[A-Za-z_][A-Za-z0-9_]*", '"salePrice" のような英字・数字・_ の名前（数字からは始めない）'],
];

/** 書ける形の言い方。[PATTERN_NAMES] に無いものは pattern をそのまま見せる（schema-message.test.ts が、スキーマに足した pattern の足し忘れを見る）。 */
function describePattern(pattern: string): string {
  const known = PATTERN_NAMES.find(([head]) => pattern.startsWith(head));
  if (known !== undefined) return known[1];
  const tokens = /^\^@(?:\(\?:([a-z|]+)\)|([a-z]+))\//.exec(pattern);
  if (tokens !== null) {
    const names = (tokens[1] ?? tokens[2] ?? "").split("|");
    return names.map((name) => (name === "component" ? '"@component/部品の名前"' : `"@${name}/テーマの名前"`)).join("・");
  }
  return `${pattern} に合う文字`;
}

/** 値を文の中に見せる形（長ければ切る。絵文字の途中で切らないようにコードポイントで数える）。中身のある値は、深い入れ子でも落ちないように種類だけを言う。 */
function show(value: unknown): string {
  if (typeof value === "object" && value !== null) return Array.isArray(value) ? "配列 [ … ]" : "オブジェクト { … }";
  const text = [...(JSON.stringify(value) ?? "")];
  return text.length > 40 ? `${text.slice(0, 40).join("")}…` : text.join("");
}

const missingOf = (error: ErrorObject): string => String((error.params as { missingProperty?: unknown }).missingProperty);
/** 「どれか 1 つがあればよい」の枝の中の誤りか（schemaPath の anyOf/0・oneOf/3）。 */
const inBranch = (error: ErrorObject): boolean => /\/(?:anyOf|oneOf)\/\d+\/[a-zA-Z]+$/.test(error.schemaPath);

/** 足りないキーの文。 */
function missingMessages(errors: readonly ErrorObject[], deeper: boolean): string[] {
  const required = errors.filter((e) => e.keyword === "required");
  const direct = [...new Set(required.filter((e) => !inBranch(e)).map(missingOf))];
  if (direct.length > 0) return [`${direct.join("・")} が無い`];
  // type で選んだ決まり（then）の枝があれば、どのアクションにも並ぶ do・finally の形は勧めない。
  const ruled = required.filter((e) => e.schemaPath.includes("/then/"));
  if (ruled.length === 0 && deeper) return [];
  const choices = [...new Set((ruled.length > 0 ? ruled : required).map(missingOf))];
  if (choices.length === 0) return [];
  return [choices.length === 1 ? `${choices[0]} が無い` : `${choices.join("・")} のどれかが要る`];
}

/** 書ける形（型・決まった値・式・トークン）を並べる。値を消すときの null は言わない（ほかに書ける形が無いときだけ言う）。 */
function shapesOf(errors: readonly ErrorObject[]): string[] {
  const types = new Set<string>();
  const values: string[] = [];
  const patterns: string[] = [];
  for (const error of errors) {
    const params = error.params as { type?: string | string[]; allowedValues?: unknown[]; allowedValue?: unknown; pattern?: string };
    if (error.keyword === "enum") values.push(...(params.allowedValues ?? []).map((v) => JSON.stringify(v)));
    else if (error.keyword === "const") values.push(JSON.stringify(params.allowedValue));
    else if (error.keyword === "pattern") patterns.push(describePattern(params.pattern ?? ""));
    else {
      const parent = error.parentSchema as { pattern?: unknown; enum?: unknown[] } | undefined;
      if (Array.isArray(parent?.enum)) values.push(...parent.enum.map((v) => JSON.stringify(v)));
      else if (typeof parent?.pattern === "string") patterns.push(describePattern(parent.pattern));
      else for (const type of [params.type ?? []].flat()) types.add(type);
    }
  }
  if (types.has("number")) types.delete("integer");
  const shapes = [
    ...SCALAR_TYPES.filter((type) => types.has(type)),
    ...values,
    ...patterns,
    ...CONTAINER_TYPES.filter((type) => types.has(type)),
  ].map((shape) => TYPE_NAMES[shape] ?? shape);
  return shapes.length > 0 ? [...new Set(shapes)] : ["null"];
}

/** ほかの書き方の癖（CSS など）で書いた値の直し方。 */
function valueHint(value: unknown, errors: readonly ErrorObject[]): string {
  if (typeof value !== "string") return "";
  const takesNumber = errors.some((e) => e.keyword === "type" && [(e.params as { type?: string | string[] }).type ?? []].flat().some((t) => t === "number" || t === "integer"));
  const number = /^\s*(-?\d+(?:\.\d+)?)\s*(?:px|pt|dp|sp)?\s*$/.exec(value)?.[1];
  if (takesNumber && number !== undefined) return `。単位も引用符も付けずに ${Number(number)} と書く`;
  const fills = errors.some((e) =>
    e.keyword === "const" ? (e.params as { allowedValue?: unknown }).allowedValue === "fill" : e.keyword === "enum" && ((e.params as { allowedValues?: unknown[] }).allowedValues ?? []).includes("fill"));
  if (fills && value.trim() === "100%") return '。親いっぱいに広げるなら "fill" と書く';
  return "";
}

function limitMessage(error: ErrorObject): string | null {
  const limit = (error.params as { limit?: number }).limit;
  switch (error.keyword) {
    case "minimum": return `${limit} 以上の数にする`;
    case "exclusiveMinimum": return `${limit} より大きい数にする`;
    case "maximum": return `${limit} 以下の数にする`;
    case "exclusiveMaximum": return `${limit} より小さい数にする`;
    case "multipleOf": return `${(error.params as { multipleOf?: number }).multipleOf} の倍数にする`;
    case "minLength": return limit === 1 ? "空の文字は書けない" : `${limit} 文字以上にする`;
    case "maxLength": return `${limit} 文字以下にする`;
    case "minItems": return `${limit} 個以上並べる`;
    case "maxItems": return `${limit} 個以下にする`;
    default: return null;
  }
}

function otherMessage(error: ErrorObject): string {
  if (error.keyword === "additionalProperties") {
    const parent = error.parentSchema as { properties?: Json } | undefined;
    const keys = isObject(parent?.properties ?? null) ? Object.keys(parent?.properties as Record<string, Json>) : [];
    const name = String((error.params as { additionalProperty?: unknown }).additionalProperty);
    return `知らないキー ${name} がある${keys.length > 0 ? `（使えるキー: ${keys.join("・")}）` : ""}`;
  }
  if (error.keyword === "not") {
    const denied = (error.schema ?? {}) as { type?: unknown; pattern?: unknown };
    if (denied.type === "null") return "null は書けない";
    if (denied.pattern === "\\$\\{") return "${…} の式は書けない";
    return "この組み合わせは書けない";
  }
  if (error.keyword === "contains") return "この組み合わせは書けない";
  return limitMessage(error) ?? `${error.message ?? "不正"}${Object.keys(error.params ?? {}).length > 0 ? ` ${JSON.stringify(error.params)}` : ""}`;
}

/** 1 つの場所の誤りを文にする。[deeper] は、その場所の中にも誤りがあるか。 */
function messagesAt(errors: readonly ErrorObject[], deeper: boolean): string[] {
  const value: unknown = errors[0]?.data;
  const container = typeof value === "object" && value !== null;
  const shapes = errors.filter((e) => SHAPE_KEYWORDS.has(e.keyword));
  const wrappers = errors.filter((e) => WRAPPER_KEYWORDS.has(e.keyword));
  // どれかの形の枝の中の not（{ do, … } の形に type を書いた）は、その枝を選ばなかっただけ。
  const others = errors.filter((e) => !SHAPE_KEYWORDS.has(e.keyword) && !WRAPPER_KEYWORDS.has(e.keyword) && e.keyword !== "required" && !(e.keyword === "not" && inBranch(e)));
  const found = [...(container ? missingMessages(errors, deeper) : []), ...others.map(otherMessage)];
  if (found.length > 0) return found;
  // 中の誤りがあるなら、その入れ物の形は合っている（枝を選ぶだけの誤り）。
  if (deeper && container) return [];
  if (shapes.length > 0 && shapesOf(shapes).join() === "null") return [`${show(value)} は、ほかのキーと一緒には書けない（どれかを外す）`];
  if (shapes.length > 0) return [`${show(value)} は書けない（書けるのは ${shapesOf(shapes).join("、")}）${valueHint(value, shapes)}`];
  const both = wrappers.find((e) => e.keyword === "oneOf" && Array.isArray((e.params as { passingSchemas?: unknown }).passingSchemas));
  if (both !== undefined) {
    const keys = ((both.schema ?? []) as Array<{ required?: string[] }>).flatMap((s) => s.required ?? []);
    return [keys.length > 0 ? `${[...new Set(keys)].join("・")} は 1 つだけ書く` : "2 つの形に当てはまる（どちらか 1 つの形で書く）"];
  }
  return wrappers.slice(0, 1).map(otherMessage);
}

/**
 * アクションの列の { do, finally } の形で書いた値の誤りか。1 つのアクション（type で選ぶ）の形の誤りも一緒に並ぶ。
 * アクションの列でない所（menu・navigation.actions の項目など）に書いた do は数えない。列の所には、形を選ぶ oneOf の誤りがある。
 */
function isActionSequence(errors: readonly ErrorObject[]): boolean {
  const data = errors[0]?.data as Json;
  if (!isObject(data) || Object.hasOwn(data, "type") || !(Object.hasOwn(data, "do") || Object.hasOwn(data, "finally"))) return false;
  return errors.some((e) => e.keyword === "oneOf" && e.schemaPath === "#/oneOf");
}

/** この値で選ばれていない形の誤りを外す。[inside] は、その場所の中で誤りのある場所。 */
function chosen(errors: readonly ErrorObject[], inside: (path: string) => boolean): ErrorObject[] {
  const { data, instancePath: path } = errors[0] as ErrorObject;
  if (!isObject((data ?? null) as Json)) return [...errors];
  if (isActionSequence(errors)) return errors.filter((e) => e.keyword !== "required");
  // 中まで見て誤りを見つけたキーは、ほかの形では知っているキー（linear の中の誤りと一緒に出る、radial の形の「知らないキー linear」）。
  const passed = new Set(
    errors
      .filter((e) => e.keyword === "additionalProperties" && inside(`${path}/${escapeToken(String((e.params as { additionalProperty?: unknown }).additionalProperty))}`))
      .map((e) => e.parentSchema),
  );
  return passed.size === 0 ? [...errors] : errors.filter((e) => !passed.has(e.parentSchema));
}

/**
 * type の無いノード・アクションの場所。type で選ぶ決まり（if・then）が全部当たって関係の無い誤りが並ぶので、そこは「type が無い」だけを言う。
 */
function withoutType(byPath: ReadonlyMap<string, readonly ErrorObject[]>): Set<string> {
  const out = new Set<string>();
  for (const [path, errors] of byPath) {
    if (errors.some((e) => e.keyword === "required" && missingOf(e) === "type" && !inBranch(e)) && !isActionSequence(errors)) out.add(path);
  }
  return out;
}

/** type の無い所の中か（子のノードは、親の type に関係なく見られるので外す）。 */
function underUntyped(path: string, untyped: ReadonlySet<string>): boolean {
  const children = path.lastIndexOf("/children/");
  for (let cut = path.lastIndexOf("/"); cut > children; cut = path.lastIndexOf("/", cut - 1)) {
    if (untyped.has(path.slice(0, cut))) return true;
    if (cut <= 0) break;
  }
  return false;
}

/** Ajv の誤り（`allErrors`・`verbose`）を、場所ごとにまとめた問題の列にする。並びは初めに見つかった順。 */
export function problemsOf(errors: readonly ErrorObject[]): SchemaProblem[] {
  const byPath = new Map<string, ErrorObject[]>();
  for (const error of errors) {
    const here = byPath.get(error.instancePath);
    if (here === undefined) byPath.set(error.instancePath, [error]);
    else here.push(error);
  }
  const untyped = withoutType(byPath);
  if (untyped.size > 0) for (const path of [...byPath.keys()]) if (underUntyped(path, untyped)) byPath.delete(path);
  // 中に誤りがある場所（自分より上の場所を全部入れる。場所の数 × 深さで済む）。
  const parents = new Set<string>();
  for (const path of byPath.keys()) {
    for (let cut = path.lastIndexOf("/"); cut >= 0; cut = path.lastIndexOf("/", cut - 1)) {
      const parent = path.slice(0, cut);
      if (parents.has(parent)) break;
      parents.add(parent);
      if (cut === 0) break;
    }
  }
  const out: SchemaProblem[] = [];
  const inside = (path: string): boolean => byPath.has(path) || parents.has(path);
  for (const [path, all] of byPath) {
    if (untyped.has(path)) {
      out.push({ path, message: "type が無い" });
      continue;
    }
    const here = chosen(all, inside);
    if (here.length === 0) continue;
    const values = here.filter((e) => e.keyword === "enum").flatMap((e) => (e.params as { allowedValues?: unknown[] }).allowedValues ?? []);
    const allowed = [...new Set(values.filter((v): v is string => typeof v === "string"))];
    for (const message of new Set(messagesAt(here, parents.has(path)))) out.push({ path, message, ...(allowed.length > 0 ? { allowed } : {}) });
  }
  // まとめ方の見落としで、合わない文書を合うことにしない。
  const first = errors[0];
  if (out.length === 0 && first !== undefined) out.push({ path: first.instancePath, message: otherMessage(first) });
  return out;
}
