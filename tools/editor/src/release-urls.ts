// 公開の前の検査のうち、利用者が打った文字を、そのまま URL の `?` より後ろに入れているものを見つける純粋な関数（release-check.ts から
// 呼ぶ）。
//
// 「T&C」と打つと `&` から後ろが別の値になり、「50%」と打つと URL が読めなくなる。英数字だけで試すと動くので、見つけにくい。
// 知らせるのは、openURL・share の `url` の文字の中で、`?` より後ろに、`textField` か検索欄の `bind` の値をそのまま（`trim`・`??`・`? :` を通しただけの
// ものも）書いた所に限る。決まった値・サーバの値は、もう変えてあるかもしれないので黙って通す。URL の全体を 1 つの式で組むもの
// （`${'…?q=' + state.x}`）と、欄と URL が画面と部品の束に分かれているものは見ない。

import { isObject, type Json } from "./json.ts";
import capabilities from "../../../schema/capabilities.json" with { type: "json" };
import { compareLibraryVersions } from "./release-library.ts";
import { walkDocument } from "./release-types.ts";
import { segments } from "./embedded-text.ts";
import { parseExpression, pathText, type ExpressionAst } from "./expression.ts";

export interface UrlIssue {
  path: string;
  message: string;
}

/** URL を取るアクション。 */
const URL_ACTIONS: ReadonlySet<string> = new Set(["openURL", "share"]);

/** 式の結果が打った値のままになりうるか。 */
function yieldsTyped(ast: ExpressionAst, typed: ReadonlySet<string>): boolean {
  switch (ast.kind) {
    case "name":
    case "member":
      return typed.has(pathText(ast) ?? "");
    case "call":
      return ast.name === "trim" && ast.args[0] !== undefined && yieldsTyped(ast.args[0], typed);
    case "binary":
      return ast.op === "??" && (yieldsTyped(ast.left, typed) || yieldsTyped(ast.right, typed));
    case "cond":
      return yieldsTyped(ast.then, typed) || yieldsTyped(ast.else, typed);
    default:
      return false;
  }
}

/**
 * 画面ドキュメント（か部品の束）の中の、打った文字を変えずに URL に入れている所を返す。`library` は届けるアプリの一番古い版で、
 * `encodeURL` より古ければ直しようが無いので何も知らせない。
 */
export function checkUrls(document: Json, library: string | null = null): UrlIssue[] {
  const since = capabilities.functions.find((f) => f.name === "encodeURL")?.since;
  if (library !== null && since !== undefined && compareLibraryVersions(library, since) < 0) return [];
  const typed = new Set<string>();
  const type = (bind: Json | undefined) => {
    if (typeof bind === "string") typed.add(`state.${bind}`);
  };
  const navigation = isObject(document) ? document.navigation : null;
  if (isObject(navigation) && isObject(navigation.search)) type(navigation.search.bind);
  const found = new Map<string, { path: string; source: string }>();
  walkDocument(document, {
    node: (node) => {
      if (node.type === "textField" && isObject(node.props)) type(node.props.bind);
    },
    action: (action, path) => {
      if (!URL_ACTIONS.has(String(action.type)) || typeof action.url !== "string") return;
      let query = false;
      for (const part of segments(action.url)) {
        if (part.kind === "text") query ||= part.text.includes("?");
        else if (query) found.set(`${path} ${part.source.trim()}`, { path: `${path}/url`, source: part.source.trim() });
      }
    },
  });
  return [...found.values()]
    .filter(({ source }) => {
      const ast = parseExpression(source);
      return ast !== null && yieldsTyped(ast, typed);
    })
    .map(({ path, source }) => ({
      path,
      message: `打った文字をそのまま URL に入れている（\${${source}}）。「&」「%」「#」「+」や空白が入ると、途中で切れた値が届くか、URL を開けない。\${encodeURL(${source})} と書く（仕様 5.4 節）`,
    }));
}
