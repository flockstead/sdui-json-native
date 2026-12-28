// 画面ドキュメント（骨格・部品の束・テーマも）が使う能力から「この JSON に要るライブラリの版」を出す純粋な関数。
//
// 能力表 schema/capabilities.json の since（その能力が入ったライブラリの版）を、画面が使うものについて集め、最大を取る。
// - 部品の type・アクションの type・組み込みの関数（式の中の呼び出し）。
// - 追加（additions）: type より細かい能力。props のキー（component "*" は共通の見た目）、値の形（shape）、アクションのパラメータ、
//   列挙の値（value）、画面のバー（navigation）のキー、関数の引数の型（function・arg）。仕様 17 節の「版を上げずに足したもの」。
// 古いライブラリは、知らないものを読み飛ばす・報告して既定で描く・アプリに渡す（17 節）ので、画面は落ちずに黙って崩れる。
// 配信（tools/hosting）は公開のときにこの版を記録し、古いライブラリのアプリには読める版を返す。
//
// アプリの部品・アクション・関数（表に無い名前）は版を決めない（アプリの能力宣言 #1069 で見る）。描き方だけを直したもの
// （textAlign の置き場所など）は JSON から見分けられないので、表にも無い。React に触れない。

import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { escapeToken, isObject, type Json, type JsonObject } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { branchLiterals, visitIcons, visitTabIcons } from "./icon-places.ts";
import { walkDocument } from "./release-types.ts";
import { inferTypes } from "./infer-types.ts";
import { stateTypes, type StateTypes } from "./state-types.ts";
import { T_NULL, T_NUMBER, T_STRING } from "./value-types.ts";
import { expressionsIn } from "./embedded-text.ts";
import { type ExpressionAst, expressionCalls } from "./expression.ts";
import { componentName } from "./component-type.ts";

/**
 * focus に、行き先の前の名前 id を target と同じ値で添えているか。0.3 までのアプリは id を、新しいアプリは target を読むので、どちらでも動く。
 * 部品の中の欄（使う側の id/中の id）は、id で書いても 0.3 までのアプリは指せない。
 */
export function hasOldFocusName(action: JsonObject): boolean {
  if (action.type !== "focus" || action.id === undefined || action.id !== action.target) return false;
  return typeof action.target !== "string" || !action.target.includes("/");
}

/** 能力表の追加（type より細かい能力）。 */
export interface Addition {
  component?: string;
  action?: string;
  prop?: string;
  param?: string;
  /** 画面のバー（ドキュメントの navigation）のキー。 */
  navigation?: string;
  /** ノードの直下のキー（`let` など）。どの部品にも書ける。 */
  node?: string;
  /** データソースの paging のキー（`items` など。shape で値の形を決める）。 */
  paging?: string;
  /** 式の組み込みの関数と、その引数の番号（0 から。shape の型が来うると分かる引数に当たる。型は release-values.ts の推し方）。 */
  function?: string;
  arg?: number;
  value?: string;
  /** 値の形。 */
  shape?: "object" | "array" | "string" | "number";
  /** null にも意味があり、書けば当たるもの（`focus` の `target: null` はフォーカスを外す）。無ければ、null は書かないのと同じ。 */
  nullable?: boolean;
  /** 値が言語のタグのとき、先頭の言語（`zh`・`ko`）がこの中にあれば当たる（`zh-TW` のような地域・文字付きも。大文字小文字は区別しない）。 */
  languages?: string[];
  since: string;
  older?: string;
}

/** 要る版を決めた能力 1 つ。 */
export interface LibraryNeed {
  /** 場所（JSON Pointer）。 */
  path: string;
  /** 能力の名前（`component:calendar`・`action:navigate.presentation=root`・`function:formatDate`・`prop:*.offset`）。 */
  feature: string;
  since: string;
  /** それより古いライブラリでの読まれ方（表に書いてあれば）。 */
  older?: string;
}

export interface LibraryRequirement {
  /** 要るライブラリの版（使う能力の since の最大）。能力を何も使わなければ表の最初の版。 */
  version: string;
  /** 版を決めた能力（since の新しい順。同じ版は、部品・アクションを木の順に、式の関数をその後に）。同じ能力は最初の場所だけ。 */
  needs: LibraryNeed[];
}

/** 能力表の最初の版（0.1.0 のタグより前に入ったものはこの版）。 */
export const BASE_LIBRARY_VERSION = "0.1.0";

/** 能力表のうち、版を決めるのに読む所（テストは小さな表を渡す）。 */
export interface LibraryTable {
  components: ReadonlyArray<{ type: string; since: string }>;
  actions: ReadonlyArray<{ type: string; since: string }>;
  functions: ReadonlyArray<{ name: string; since: string }>;
  additions: readonly Addition[];
}

const DEFAULT_TABLE: LibraryTable = {
  components: capabilities.components,
  actions: capabilities.actions,
  functions: capabilities.functions,
  additions: capabilities.additions as Addition[],
};

/** `x.y.z` の版を数の組にする。読めない版は null。 */
export function parseLibraryVersion(version: string): [number, number, number] | null {
  const m = /^(\d{1,9})\.(\d{1,9})\.(\d{1,9})$/.exec(version.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** 版を比べる（a が新しければ正）。読めない版は一番古いものとして扱う。 */
export function compareLibraryVersions(a: string, b: string): number {
  const x = parseLibraryVersion(a) ?? [-1, -1, -1];
  const y = parseLibraryVersion(b) ?? [-1, -1, -1];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

const shapeOf = (value: Json): Addition["shape"] | null =>
  Array.isArray(value) ? "array" : isObject(value) ? "object" : typeof value === "string" ? "string" : typeof value === "number" ? "number" : null;

/** 値が追加の条件（値・形）に当たるか。null（書かないのと同じ）と空の配列（空のアクション列）は当たらない。 */
const matches = (addition: Addition, value: Json): boolean =>
  (value !== null || addition.nullable === true) &&
  !(Array.isArray(value) && value.length === 0) &&
  (addition.value === undefined || value === addition.value || (typeof value === "string" && value.includes("${") && branchLiterals(value).includes(addition.value))) && (addition.shape === undefined || shapeOf(value) === addition.shape) &&
  (addition.languages === undefined || (typeof value === "string" && addition.languages.includes((value.split(/[-_]/)[0] ?? "").toLowerCase())));

/** 能力の新しい順の並びから、要る版（since の最大）を決める。 */
const requirementOf = (needs: LibraryNeed[]): LibraryRequirement => {
  needs.sort((a, b) => compareLibraryVersions(b.since, a.since));
  return { version: needs.reduce((max, n) => (compareLibraryVersions(n.since, max) > 0 ? n.since : max), BASE_LIBRARY_VERSION), needs };
};

/** 部品の props の追加の名前（`prop:*.weight`・`prop:*.width=hug`）。 */
const propFeature = (a: Addition): string =>
  `prop:${a.component}.${a.prop}${a.value !== undefined ? `=${a.value}` : ""}${a.shape !== undefined ? `(${a.shape})` : ""}${a.languages !== undefined ? `(${a.languages.join("・")})` : ""}`;

/**
 * テーマに要るライブラリの版と、それを決めた能力（名前付きのスタイル `styles` に書いた共通の見た目）。古いライブラリはスタイルの中の
 * 知らないキーも `invalidTheme` を報告して外す（仕様 17 節）ので、`@style/` を使う画面の見た目が、画面の側に何も書いていなくても変わる。
 */
export function requiredThemeLibrary(theme: Json, table: LibraryTable = DEFAULT_TABLE): LibraryRequirement {
  const needs: LibraryNeed[] = [];
  const seen = new Set<string>();
  for (const [name, style] of isObject(theme) && isObject(theme.styles) ? Object.entries(theme.styles) : []) {
    if (!isObject(style)) continue;
    const places = new Set<string>();
    for (const a of table.additions) {
      if (a.component !== "*" || a.prop === undefined) continue;
      const value = style[a.prop];
      const feature = propFeature(a);
      if (value === undefined || seen.has(feature) || !matches(a, value)) continue;
      seen.add(feature);
      // キーと値の形が同じ版で入ったもの（stackAlignment とそのオブジェクト）は、キーごと外れるので先の 1 件だけ。
      if (places.has(`${a.prop} ${a.since}`)) continue;
      places.add(`${a.prop} ${a.since}`);
      // 表の「報告せずに」は画面に書いたときのこと（テーマでは invalidTheme を報告する）。
      const older = a.older?.replace(/^報告せずに/, "");
      needs.push({ path: `/styles/${escapeToken(name)}/${escapeToken(a.prop)}`, feature, since: a.since, ...(older === undefined ? {} : { older }) });
    }
  }
  return requirementOf(needs);
}

/** 画面ドキュメント（か骨格・部品の束）に要るライブラリの版と、それを決めた能力。 */
export function requiredLibrary(document: Json, table: LibraryTable = DEFAULT_TABLE): LibraryRequirement {
  const COMPONENT_SINCE = new Map(table.components.map((c) => [c.type, c.since]));
  const ACTION_SINCE = new Map(table.actions.map((a) => [a.type, a.since]));
  const FUNCTION_SINCE = new Map(table.functions.map((f) => [f.name, f.since]));
  const ADDITIONS = table.additions;
  const needs: LibraryNeed[] = [];
  const seen = new Set<string>();
  const need = (path: string, feature: string, since: string | undefined, older?: string): void => {
    if (since === undefined || seen.has(feature)) return;
    seen.add(feature);
    needs.push(older === undefined ? { path, feature, since } : { path, feature, since, older });
  };
  const additionFeature = (a: Addition): string =>
    a.paging !== undefined
      ? `paging:${a.paging}${a.shape !== undefined ? `(${a.shape})` : ""}`
      : a.navigation !== undefined
      ? `navigation:${a.navigation}`
      : a.node !== undefined
      ? `node:${a.node}`
      : a.function !== undefined
      ? `function:${a.function}#${(a.arg ?? 0) + 1}${a.value !== undefined ? `=${a.value}` : ""}${a.shape !== undefined ? `(${a.shape})` : ""}`
      : a.component !== undefined
      ? propFeature(a)
      : `action:${a.action}.${a.param}${a.value !== undefined ? `=${a.value}` : ""}${a.shape !== undefined ? `(${a.shape})` : ""}${a.languages !== undefined ? `(${a.languages.join("・")})` : ""}`;

  if (isObject(document) && isObject(document.navigation)) {
    for (const a of ADDITIONS) {
      if (a.navigation === undefined) continue;
      const value = document.navigation[a.navigation];
      if (value !== undefined && matches(a, value)) need(`/navigation/${escapeToken(a.navigation)}`, additionFeature(a), a.since, a.older);
    }
  }
  // データソースの paging（画面の data と、ノードに書いた data）。
  const pagingOf = (data: Json | undefined, path: string): void => {
    if (!isObject(data)) return;
    for (const [name, source] of Object.entries(data)) {
      if (!isObject(source) || !isObject(source.paging)) continue;
      for (const a of ADDITIONS) {
        const value = a.paging === undefined ? undefined : source.paging[a.paging];
        if (a.paging !== undefined && value !== undefined && matches(a, value)) need(`${path}/${escapeToken(name)}/paging/${escapeToken(a.paging)}`, additionFeature(a), a.since, a.older);
      }
    }
  };
  if (isObject(document)) pagingOf(document.data, "/data");
  walkDocument(document, {
    node: (node, path) => {
      const type = node.type as string;
      pagingOf(node.data, `${path}/data`);
      need(`${path}/type`, `component:${type}`, COMPONENT_SINCE.get(type));
      for (const a of ADDITIONS) {
        const value = a.node === undefined ? undefined : node[a.node];
        if (a.node !== undefined && value !== undefined && matches(a, value)) need(`${path}/${escapeToken(a.node)}`, additionFeature(a), a.since, a.older);
      }
      const props = node.props;
      // 画面の部品（@component/）の props は部品への引数で、見た目の props として読まない（1.6 節）。
      if (!isObject(props) || componentName(type) !== null) return;
      for (const a of ADDITIONS) {
        if (a.prop === undefined || (a.component !== "*" && a.component !== type)) continue;
        const value = props[a.prop];
        if (value !== undefined && matches(a, value)) need(`${path}/props/${escapeToken(a.prop)}`, additionFeature(a), a.since, a.older);
      }
    },
    action: (action, path) => {
      const type = action.type as string;
      need(`${path}/type`, `action:${type}`, ACTION_SINCE.get(type));
      for (const a of ADDITIONS) {
        if (a.action !== type || a.param === undefined || (a.param === "target" && hasOldFocusName(action))) continue;
        const value = action[a.param];
        if (value !== undefined && matches(a, value)) need(`${path}/${escapeToken(a.param)}`, additionFeature(a), a.since, a.older);
      }
    },
  });

  // アイコンの名前は、icon のノードのほか、メニュー・画面のバー・骨格のタブなどにも書く。
  const ICONS = ADDITIONS.filter((a) => a.component === "icon" && a.prop === "name");
  const icon = (name: Json | undefined, path: string): void => {
    for (const a of ICONS) if (name !== undefined && matches(a, name)) need(path, additionFeature(a), a.since, a.older);
  };
  visitIcons(document, icon);
  visitTabIcons(document, icon);

  // state の型は、関数の引数の追加がある式に当たったときだけ推す。
  let state: StateTypes | null = null;
  // 数が来うると分かる引数だけを数える。型の決まらない値（data・item・部品の args）と、文字・数・真偽のどれにもなりうる値
  // （選択肢が式の picker の bind）は、ふつうは日付の文字なので数えない（要る版を上げすぎない）。
  const takesNumber = (ast: ExpressionAst): boolean => {
    state ??= stateTypes(document);
    const { types } = inferTypes(ast, state);
    return (types & T_NUMBER) !== 0 && (types & ~(T_NUMBER | T_STRING | T_NULL)) === 0;
  };
  // 引数に書いた文字（出し分けの両方も見る）。
  const literals = (ast: ExpressionAst): unknown[] => (ast.kind === "lit" ? [ast.value] : ast.kind === "cond" ? [...literals(ast.then), ...literals(ast.else)] : []);
  // 式の中の組み込みの関数（式として読まない所は、式の検査と同じく見ない）。
  forEachExpressionString(document, (value, path) => {
    for (const source of expressionsIn(value)) {
      for (const call of expressionCalls(source) ?? []) {
        need(path, `function:${call.name}`, FUNCTION_SINCE.get(call.name));
        for (const a of ADDITIONS) {
          const arg = a.function === call.name ? call.argAsts[a.arg ?? 0] : undefined;
          if (arg !== undefined && (a.shape === undefined || (a.shape === "number" && takesNumber(arg))) && (a.value === undefined || literals(arg).includes(a.value))) need(path, additionFeature(a), a.since, a.older);
        }
      }
    }
  });

  return requirementOf(needs);
}

/** library より新しい能力を使う所を、公開の前の検査の知らせの形で返す（library が読めない版なら空）。 */
export function newerNeeds(requirement: LibraryRequirement, library: string): Array<{ path: string; message: string }> {
  if (parseLibraryVersion(library) === null) return [];
  return requirement.needs
    .filter((need) => compareLibraryVersions(need.since, library) > 0)
    .map((need) => ({ path: need.path, message: `${need.feature} はライブラリ ${need.since} から（届けるアプリは ${library} から）${need.older ? `。古いライブラリでは${need.older}` : ""}` }));
}

/** library の版のライブラリで読めない能力（since が library より新しいもの）。library が読めない版なら null。 */
export function unsupportedFeatures(document: Json, library: string, table: LibraryTable = DEFAULT_TABLE): LibraryNeed[] | null {
  if (parseLibraryVersion(library) === null) return null;
  return requiredLibrary(document, table).needs.filter((n) => compareLibraryVersions(n.since, library) > 0);
}
