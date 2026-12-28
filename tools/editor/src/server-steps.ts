// 「タップしたとき」の、サーバに頼む手順（request アクション。API を呼ぶ）を、JSON を書かずに組むための決まり。React に触れない。
// request の中身はライブラリが解釈せず、アプリの fetcher が読む。エディタは、よく使う形 { endpoint: 名前, params: { … } } だけを欄にし、
// ほかの形（アプリごとの書き方）は変えずに残す。選べる名前は、ほかの画面・コンポーネントで使っているものから集める。

import { argPickKind, dataLabel } from "./arg-labels.ts";
import { copyObject, isObject, type Json, type JsonObject, put, visitObjects } from "./json.ts";
import { passesTyped } from "./lost-partner.ts";
import type { DeclaredJob, DeclaredParam } from "./embed.ts";

const FAILED = "うまくいきませんでした。時間をおいて、もう一度お試しください";

/** 頼む処理 1 つ。params は、使っている所が渡している値の名前（重ならず、出てきた順）。 */
export interface ServerJob {
  endpoint: string;
  params: string[];
  /** 埋め込み先が宣言した呼び名（宣言の無い処理は無し）。 */
  label?: string;
  /** 埋め込み先が宣言した渡す値（呼び名・型・要るか）。 */
  declared?: DeclaredParam[];
}

/** 選べる処理: 埋め込み先が頼みごとを宣言していれば、その一覧だけ（並びも宣言の順）。無ければ、ほかの画面で使っているもの。 */
export function jobChoices(declared: readonly DeclaredJob[] | null, inferred: readonly ServerJob[]): ServerJob[] {
  if (declared === null) return [...inferred];
  return declared.map(({ endpoint, label, params }) => ({ endpoint, label, params: params.map(({ key }) => key), declared: params }));
}

/** よくある処理の呼び名（名前の終わりの形で見る。`store.` などの頭はアプリごとに違う）。 */
const JOB_WORDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(^|\.)cart\.add$/i, "カートに入れる"],
  [/(^|\.)cart\.update$/i, "カートの数を変える"],
  [/(^|\.)cart\.remove$/i, "カートから外す"],
  [/(^|\.)cart\.discount$/i, "クーポン（割引コード）を使う"],
  [/(^|\.)favorites?\.toggle$/i, "お気に入りに入れる・外す"],
  [/(^|\.)locale\.set$/i, "国と言語を変える"],
];
/** 選ばせない処理: 画面が開いたときの記録や、ほかの手順と組で動くログインの途中など、1 つだけ足しても意味の無いもの。 */
const HIDDEN = /(^|\.)(track|cart\.forget|login\.\w+|logout)$/i;

/** 処理の短い呼び名（手順の見出し）。よくあるもののほかは名前のまま。 */
export function jobWord(endpoint: string): string {
  return JOB_WORDS.find(([pattern]) => pattern.test(endpoint))?.[1] ?? endpoint;
}

/** 選ぶときの呼び名。jobs の中に同じ呼び名の処理がほかにもあれば、名前を添える。 */
export function jobLabel(endpoint: string, jobs: readonly ServerJob[]): string {
  const own = jobs.find((job) => job.endpoint === endpoint)?.label;
  if (own !== undefined) return own;
  const word = jobWord(endpoint);
  return jobs.some((job) => job.endpoint !== endpoint && jobWord(job.endpoint) === word) ? `${word}（${endpoint}）` : word;
}

const EDITED_KEYS: ReadonlySet<string> = new Set(["endpoint", "params"]);

/** 頼む処理の名前と渡す値。欄で直せる形（{ endpoint, params }）でなければ null。 */
export function serverJob(action: Json): { endpoint: string; params: JsonObject } | null {
  if (!isObject(action) || action.type !== "request" || !isObject(action.request)) return null;
  const { endpoint, params } = action.request;
  if (typeof endpoint !== "string" || endpoint.includes("${") || !Object.keys(action.request).every((key) => EDITED_KEYS.has(key))) return null;
  return params === undefined || params === null ? { endpoint, params: {} } : isObject(params) ? { endpoint, params } : null;
}

type Job = NonNullable<ReturnType<typeof serverJob>>;

/** 画面・コンポーネントの中の、サーバに頼む手順の全部。 */
function jobsIn(documents: Iterable<Json | null | undefined>): Job[] {
  const found: Job[] = [];
  const visit = (node: JsonObject): void => {
    const job = serverJob(node);
    if (job !== null) found.push(job);
  };
  for (const document of documents) if (document !== null && document !== undefined) visitObjects(document, visit);
  return found;
}

/** 画面・コンポーネントが頼んでいる処理（呼び名の順）。 */
export function serverJobs(documents: Iterable<Json | null | undefined>): ServerJob[] {
  const found = new Map<string, Set<string>>();
  for (const { endpoint, params } of jobsIn(documents)) {
    if (endpoint.trim() !== "" && !HIDDEN.test(endpoint)) found.set(endpoint, new Set([...(found.get(endpoint) ?? []), ...Object.keys(params)]));
  }
  // 日本語の呼び名があるものを先に並べる（英字の名前だけのものは、何をするか読み取りにくい）。
  const unnamed = (endpoint: string) => Number(jobWord(endpoint) === endpoint);
  return [...found].map(([endpoint, params]) => ({ endpoint, params: [...params] })).sort((a, b) => unnamed(a.endpoint) - unnamed(b.endpoint) || jobWord(a.endpoint).localeCompare(jobWord(b.endpoint), "ja") || a.endpoint.localeCompare(b.endpoint, "en"));
}

/** 処理ごとの、要ると思われる値の名前（値を渡している所の半分より多くが渡しているもの）。何が要るかはアプリが決めるので、ほかの使い方から推す。 */
export function neededParams(documents: Iterable<Json | null | undefined>): Map<string, string[]> {
  const uses = new Map<string, string[][]>();
  for (const { endpoint, params } of jobsIn(documents)) {
    const keys = Object.keys(params);
    if (keys.length > 0) uses.set(endpoint, [...(uses.get(endpoint) ?? []), keys]);
  }
  return new Map([...uses].map(([endpoint, all]) => [endpoint, [...new Set(all.flat())].filter((key) => all.filter((keys) => keys.includes(key)).length * 2 > all.length)]));
}

/** 頼む手順の初めの形。うまくいかなかったときのお知らせは、忘れるとお客さんに何も伝わらないので初めから入れる。 */
export function serverStep(endpoint = ""): JsonObject {
  return { type: "request", request: { endpoint }, onFailure: { type: "toast", message: FAILED } };
}

/** 頼む処理を替えた手順。渡していた値は前の処理のものなので外す（名前を打っている途中は残す）。 */
export function withEndpoint(action: JsonObject, endpoint: string, keepParams: boolean): JsonObject {
  const job = serverJob(action);
  if (job === null) return action;
  const copy = copyObject(action);
  put(copy, "request", keepParams && Object.keys(job.params).length > 0 ? { endpoint, params: job.params } : { endpoint });
  return copy;
}

/** 渡す値 [key] を書いた手順（undefined なら渡さない）。渡す値が無くなれば params ごと外す。 */
export function withJobParam(action: JsonObject, key: string, value: Json | undefined): JsonObject {
  const job = serverJob(action);
  if (job === null) return action;
  const params = copyObject(job.params);
  if (value === undefined) delete params[key];
  else put(params, key, value);
  const copy = copyObject(action);
  put(copy, "request", Object.keys(params).length === 0 ? { endpoint: job.endpoint } : { endpoint: job.endpoint, params });
  return copy;
}

/** 画面を作った人が決めた、自動で入る値（開いている商品など）の名前。画面の入力欄の答えは、運営の人が選ぶものなので入れない。 */
export function autoParams(params: JsonObject): string[] {
  return Object.keys(params).filter((key) => JSON.stringify(params[key]).includes("${") && !passesTyped(params[key]));
}

/** 渡す値の欄 1 つ。 */
export interface JobField {
  key: string;
  label: string;
  pick: "image" | "product" | "collection" | undefined;
  /** 埋め込み先の宣言で、書かないとサーバが断る値か。 */
  required?: boolean;
}

/** 渡す値 [key] を選ぶ窓。handle は商品にもコレクションにも使う名前なので、処理の名前で見分ける。 */
function paramPick(key: string, endpoint: string): JobField["pick"] {
  return argPickKind(key) ?? (key !== "handle" ? undefined : /collection/i.test(endpoint) ? "collection" : /product|favorite/i.test(endpoint) ? "product" : undefined);
}

/** 渡す値の呼び名（分からなければ名前のまま）。 */
export function jobParamLabel(key: string, endpoint: string): string {
  const word = key === "handle" && paramPick(key, endpoint) === "product" ? "商品" : dataLabel(key);
  return word === key ? key : `${word}（${key}）`;
}

/** 渡す値の欄: 今渡しているものと、ほかの所が同じ処理に渡しているもの。 */
export function jobFields(action: Json, jobs: readonly ServerJob[]): JobField[] {
  const job = serverJob(action);
  if (job === null) return [];
  const known = jobs.find(({ endpoint }) => endpoint === job.endpoint);
  const keys = new Set([...(known?.params ?? []), ...Object.keys(job.params)]);
  return [...keys].map((key) => {
    const declared = known?.declared?.find((param) => param.key === key);
    const pick = paramPick(key, job.endpoint);
    return declared === undefined ? { key, label: jobParamLabel(key, job.endpoint), pick } : { key, label: declared.label, pick, required: declared.required };
  });
}

/** 画面が取ってくるデータを読み込み直す手順（「＋ 手順を足す」に並べる）。頼んだ後に、画面の中身を新しくするのに使う。 */
export function reloadMenu(document: Json): Array<{ id: string; label: string; make(): JsonObject }> {
  if (!isObject(document) || !isObject(document.data)) return [];
  return Object.keys(document.data).map((source) => ({ id: `reload:${source}`, label: `読み込み直す：${dataLabel(source)}`, make: () => ({ type: "reload", source }) }));
}

/** 埋め込み先が頼みごとを宣言しているのに、その一覧に無い処理を頼んでいるか（押しても断られる）。宣言が無ければ分からないので false。 */
export function undeclaredJob(action: Json, declared: readonly DeclaredJob[] | null): boolean {
  const job = serverJob(action);
  return declared !== null && job !== null && job.endpoint.trim() !== "" && !declared.some(({ endpoint }) => endpoint === job.endpoint);
}
