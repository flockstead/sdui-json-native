// 古いライブラリのアプリに配る画面と部品の束の組み合わせを食い違わせない。
// 画面が使う束の部品（画面の components に無い "@component/名前"）と、束が持つ部品の名前を本文から読む。
// 公開の時には記録しない（古いライブラリのアプリで何かが古い版に戻るときだけ要るので、そのときに本文から読む）。

import { libraryComponentsUsedBy as usedBy } from "../../editor/src/component-type.ts";
import { isRecord, type Json } from "../../editor/src/json.ts";

/** 読めない本文は null（中身の検査を通して置いた本文なので、ふつうは起きない）。 */
function parse(body: string): Json {
  try {
    return JSON.parse(body) as Json;
  } catch {
    return null;
  }
}

/**
 * 画面の本文が部品の束から使う部品の名前。画面の `components` が持つ名前は画面の中で片づくので入れない
 * （画面の部品の定義の中から束の部品を使うものは入る）。ノード単体の JSON も同じ。読めない本文は null（制約なし）。
 */
export function libraryComponentsUsedBy(body: string): Set<string> | null {
  const parsed = parse(body);
  return parsed === null ? null : usedBy(parsed);
}

/** 部品の束の本文が持つ部品の名前。読めない本文は null。 */
export function componentNamesOf(body: string): Set<string> | null {
  const parsed = parse(body);
  if (!isRecord(parsed) || !isRecord(parsed.components)) return null;
  return new Set(Object.keys(parsed.components));
}
