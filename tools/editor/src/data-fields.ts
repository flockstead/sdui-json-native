// 式の `data.<名前>` のすぐ下のキーの綴り違いと、paging を書いていないデータソースのページ送りのキー。

import { expressionsIn } from "./embedded-text.ts";
import { memberChains } from "./expression-reads.ts";
import { isObject, type Json, visitObjects } from "./json.ts";
import { forEachExpressionString } from "./release-expressions.ts";
import { suggestion } from "./release-names.ts";

/** `data.<名前>` の直後に来るキー（11 節。ページ送りの 3 つは paging を書いたデータソースだけ。11.2 節）。 */
const DATA_FIELDS = new Set(["status", "value", "error"]);
const PAGING_FIELDS = new Set(["loadingMore", "hasMore", "moreError"]);
const ALL_FIELDS: ReadonlySet<string> = new Set([...DATA_FIELDS, ...PAGING_FIELDS]);
/** data.<名前> のすぐ下に無いキーの直し方。綴り違いでなければ、応答の中身を value を挟まずに読んでいる。 */
function fieldHint(source: string, key: string): string {
  if (["data", "body", "response", "result"].includes(key)) return `（応答の中身は data.${source}.value）`;
  return suggestion(key, ALL_FIELDS) || `（応答の中身は data.${source}.value の下。data.${source}.value.${key} と書く）`;
}

/**
 * 式の `data.<名前>.<キー>` のキーの綴り違い（`moreErorr`）と、paging を書いていないデータソースのページ送りのキー。
 * どちらも式の値はいつも null で、描画も検査も黙る。名前で引けない（式のキー）所・名前のデータソースが画面に無い所は見ない
 * （無い名前は公開の前の検査の data が知らせる）。同じ名前のデータソースが画面に何個かあれば、どれかが paging を書いていればよい。
 */
export function checkDataFields(document: Json): Array<{ path: string; message: string }> {
  if (!isObject(document)) return [];
  const paging = new Map<string, boolean>();
  visitObjects(document, (value, path) => {
    if ((path !== "" && typeof value.type !== "string") || !isObject(value.data)) return;
    for (const [name, source] of Object.entries(value.data)) paging.set(name, (paging.get(name) ?? false) || (isObject(source) && isObject(source.paging)));
  });
  const out: Array<{ path: string; message: string }> = [];
  const seen = new Set<string>();
  forEachExpressionString(document, (value, path) => {
    for (const source of expressionsIn(value)) {
      for (const chain of memberChains(source, ["data"])) {
        const [name, field] = chain.steps;
        if (!name || !("key" in name) || !field || !("key" in field) || !paging.has(name.key)) continue;
        const where = `data.${name.key}.${field.key}`;
        let message: string | null = null;
        if (PAGING_FIELDS.has(field.key)) {
          if (paging.get(name.key) !== true) message = `${where} を読んでいるが、データソース ${name.key} は paging を書いていないので ${field.key} は無い（いつも null）`;
        } else if (!DATA_FIELDS.has(field.key)) {
          message = `${where} を読んでいるが、data.<名前> の下は status・value・error（paging を書いたデータソースは loadingMore・hasMore・moreError も）だけ（いつも null）${fieldHint(name.key, field.key)}`;
        }
        if (message === null || seen.has(`${path}\n${message}`)) continue;
        seen.add(`${path}\n${message}`);
        out.push({ path, message });
      }
    }
  });
  return out;
}
