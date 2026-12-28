// データの契約（schema/data-contract.schema.json）を読み、データソース・request アクションに当たる見本の応答を引く。決まりは release-data.ts の頭。

import { isObject, jsonEqual, type Json, type JsonObject } from "./json.ts";
import { MAX_CANDIDATES } from "./sample-values.ts";

/** 契約の 1 つ：`request` と比べるキーと値、見本の応答、失敗の見本の data（`errors` の各 `data`。省いたものは null）。 */
export interface DataResponse {
  match: Readonly<Record<string, Json>>;
  sample: Json;
  errors?: readonly Json[];
}

export interface DataContract {
  responses: readonly DataResponse[];
}

/** 契約の JSON を読む。形が違う所は errors に場所付きで返し、読めた所だけを使う。 */
export function parseDataContract(json: Json): { contract: DataContract; errors: string[] } {
  const errors: string[] = [];
  const responses: DataResponse[] = [];
  if (!isObject(json)) return { contract: { responses }, errors: ["契約はオブジェクトで書く"] };
  for (const key of Object.keys(json)) if (key !== "responses" && key !== "$schema") errors.push(`/${key}: 知らないキー（使えるキー: responses）`);
  const raw = json.responses;
  if (!Array.isArray(raw)) {
    errors.push("/responses: 配列で書く");
    return { contract: { responses }, errors };
  }
  raw.forEach((item, i) => {
    const at = `/responses/${i}`;
    if (!isObject(item)) {
      errors.push(`${at}: オブジェクトで書く`);
      return;
    }
    for (const key of Object.keys(item)) if (key !== "match" && key !== "sample" && key !== "errors" && key !== "description") errors.push(`${at}/${key}: 知らないキー（使えるキー: match・sample・errors・description）`);
    if (Object.hasOwn(item, "errors")) {
      // 失敗の見本（状態をたどる検査が読む）。形だけ確かめる。
      if (!Array.isArray(item.errors)) errors.push(`${at}/errors: {message, data?} の配列で書く`);
      else item.errors.forEach((error, j) => {
        if (!isObject(error) || typeof error.message !== "string") errors.push(`${at}/errors/${j}: message（文字）を持つオブジェクトで書く`);
        else for (const key of Object.keys(error)) if (key !== "message" && key !== "data") errors.push(`${at}/errors/${j}/${key}: 知らないキー（使えるキー: message・data）`);
      });
    }
    if (!isObject(item.match) || Object.keys(item.match).length === 0) errors.push(`${at}/match: 1 つ以上のキーを持つオブジェクトで書く`);
    else if (!Object.hasOwn(item, "sample")) errors.push(`${at}/sample: 見本の応答が無い`);
    else {
      const failures = Array.isArray(item.errors) ? item.errors.filter((e) => isObject(e) && typeof e.message === "string").map((e) => (isObject(e) ? (e.data ?? null) : null)) : [];
      responses.push(failures.length > 0 ? { match: item.match, sample: item.sample ?? null, errors: failures } : { match: item.match, sample: item.sample ?? null });
    }
  });
  return { contract: { responses }, errors };
}

/** 契約の行 [response] が、[request]（データソースの request か request アクションの request）に当たるか。match に書いたキーの値が全部同じなら当たる。 */
const matches = (response: DataResponse, request: JsonObject): boolean =>
  Object.entries(response.match).every(([k, v]) => Object.hasOwn(request, k) && jsonEqual(request[k] ?? null, v));

/** request（データソースの request か request アクションの request）に当たる行の失敗の見本の data の全部。無ければ undefined。 */
export function errorsFor(request: Json | undefined, contract: DataContract): Json[] | undefined {
  if (!isObject(request)) return undefined;
  const out = contract.responses.filter((response) => matches(response, request)).flatMap((response) => response.errors ?? []);
  return out.length === 0 || out.length > MAX_CANDIDATES ? undefined : out;
}

/** request アクションの request に当たる行の見本の全部（同じ行き先の応答が何通りかあれば、どれかにあればよい）。無ければ null。 */
export function samplesFor(request: Json | undefined, contract: DataContract): Json[] | null {
  if (!isObject(request)) return null;
  const out = contract.responses.filter((response) => matches(response, request)).map((response) => response.sample);
  return out.length === 0 || out.length > MAX_CANDIDATES ? null : out;
}

/** データソースの宣言に当てる見本。当てる契約が無ければ undefined。 */
export function sampleFor(source: Json | undefined, contract: DataContract): Json | undefined {
  if (!isObject(source) || !isObject(source.request)) return undefined;
  const { request } = source;
  return contract.responses.find((response) => matches(response, request))?.sample;
}
