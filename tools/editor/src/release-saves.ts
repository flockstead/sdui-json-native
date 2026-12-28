// 公開の前の検査のうち、入力を変えるたびに保存する onChange の連打の扱いの書き忘れを見つける純粋な関数（release-check.ts から呼ぶ）。
//
// アクション列の `concurrency` の既定は `drop`（仕様 10 節）。入力の `onChange` で `request`（保存）を送ると、送っている途中に
// もう一度切り替えた・動かしたとき、`bind` は変わるのに 2 回目の `onChange` は捨てられ、画面とサーバの値が食い違ったままになる。
// スキーマにも合い、画面のテストもゲートを扱わないので通る。`onChange` の列に `request` があり（`if` の枝・`do`・`finally`、
// 名前付きのアクションの `call` の先も見る）、列に `concurrency` を書いていないものを知らせる。`concurrency: "drop"` と書いてあれば、
// 捨てるのを選んだものとして見ない。

import { shownInputValue } from "./explore-inputs.ts";
import { isObject, type Json, type JsonObject, objectOf, propsOf } from "./json.ts";
import { walkDocument } from "./release-types.ts";

export interface SaveIssue {
  path: string;
  message: string;
}

/** たどる深さの上限（壊れた JSON・call の輪で止まるように）。 */
const MAX_DEPTH = 64;
const NESTED_LISTS = ["then", "else", "do", "finally"] as const;

/** 列（アクション 1 つ・配列・{do, finally, …}）の中に request があるか。call は名前付きのアクションの先も見る。 */
function sendsRequest(list: Json | undefined, actions: JsonObject, seen: Set<string>, depth: number): boolean {
  if (depth > MAX_DEPTH || list === undefined || list === null) return false;
  if (Array.isArray(list)) return list.some((item) => sendsRequest(item, actions, seen, depth + 1));
  if (!isObject(list)) return false;
  if (list.type === "request") return true;
  if (list.type === "call" && typeof list.name === "string" && !seen.has(list.name)) {
    seen.add(list.name);
    if (sendsRequest(actions[list.name] as Json | undefined, actions, seen, depth + 1)) return true;
  }
  return NESTED_LISTS.some((key) => sendsRequest(list[key] as Json | undefined, actions, seen, depth + 1));
}

/** 画面ドキュメント（か部品の束）の中の、request を送る onChange で concurrency を書いていないものを返す。 */
export function checkSaves(document: Json): SaveIssue[] {
  const issues: SaveIssue[] = [];
  const actions = objectOf(objectOf(document).actions);
  walkDocument(document, {
    node: (node, path) => {
      const list = node.onChange;
      if (list === undefined || list === null) return;
      if (isObject(list) && list.concurrency !== undefined && list.concurrency !== null) return;
      if (!sendsRequest(list, actions, new Set(), 0)) return;
      // value で値を映す入力は、捨てられた操作では見た目も変わらない（仕様 13.1 節）。
      const lost = shownInputValue(String(node.type), propsOf(node)) !== undefined
        ? "2 回目の操作は捨てられ、元の表示のまま変わらない（仕様 13.1 節）"
        : "bind は変わるのに 2 回目の onChange が捨てられ、画面とサーバの値が食い違う（仕様 10 節）";
      issues.push({
        path: `${path}/onChange`,
        message: `${String(node.type)} の onChange で request を送るが、列に concurrency が無い。既定の drop では、送っている途中にもう一度変えると ${lost}。{ "do": […], "concurrency": "replace" } で書く（捨てるのを選ぶなら "drop" と書く）`,
      });
    },
  });
  return issues;
}
