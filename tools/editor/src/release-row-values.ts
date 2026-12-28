// 公開の前の検査のうち、一覧の行の中の入力で、onChange が 1 回前の値を使っている所を見つける純粋な関数（release-check.ts から呼ぶ）。
//
// `onChange` の列では、`state` は `bind` に書いた後の値、`item` は描いたときの値のまま（仕様 1.1 節）。`items` が `state.rows` で
// `bind` が `rows.${index}.qty` の入力の `onChange` で `item.qty` を読むと、いつも 1 回前の値を送ることになる。
// 列の中で `state.rows` か `let` の名前も読んでいれば、前と後を比べるなどのわざとの書き方かもしれないので見ない。

import { readPaths } from "./expression-reads.ts";
import { type Json, propsOf } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface RowValueIssue {
  path: string;
  message: string;
}

const ITEMS = /^\$\{\s*state\.([\w.]+)\s*\}$/;
const ROW_BIND = /^([\w.]+)\.\$\{\s*index\s*\}\.([\w.]+)$/;

/** `onFailure` を除いた列が読むパス（`onFailure` で `item` の値に戻すのは、正しい書き方）。 */
function pathsRead(list: Json | undefined): string[] {
  const kept = JSON.stringify(list ?? null, (key, value: unknown) => (key === "onFailure" ? undefined : value));
  return [...readPaths(JSON.parse(kept) as Json)];
}

/** 画面ドキュメント（か部品の束）の中の、行の入力の onChange が 1 回前の値を読む所を返す。 */
export function checkRowValues(document: Json): RowValueIssue[] {
  const issues: RowValueIssue[] = [];
  // 親から先にたどるので、前に足していくと、場所が前から一致する最初のものが、すぐ外の template。
  const templates: { at: string; items: string | undefined }[] = [];
  walkDocument(document, {
    node: (node, path) => {
      const props = propsOf(node);
      if (node.template !== undefined) templates.unshift({ at: `${path}/template`, items: typeof props.items === "string" ? ITEMS.exec(props.items)?.[1] : undefined });
      const row = typeof props.bind === "string" ? ROW_BIND.exec(props.bind) : null;
      if (row === null) return;
      const [, rows = "", field = ""] = row;
      if (templates.find(({ at }) => path.startsWith(at))?.items !== rows) return;
      const paths = pathsRead(node.onChange);
      const reads = (name: string): boolean => paths.some((read) => read === name || read.startsWith(`${name}.`) || read.startsWith(`${name}[`));
      if (!reads(`item.${field}`) || reads(`state.${rows}`) || reads("let")) return;
      issues.push({
        path: `${path}/onChange`,
        message: `${String(node.type)} の onChange で読む item.${field} は、変える前の値（item は描いたときの値のまま。仕様 1.1 節）。変えた後の値は state.${rows}[index].${field} で読む`,
      });
    },
  });
  return issues;
}
