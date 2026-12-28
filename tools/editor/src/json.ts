// JSON の値の型と、キーを安全に書く小さな道具。React に触れない。

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

/**
 * キーを自分のプロパティとして書く。`obj[key] = v` は `__proto__` のときにプロトタイプを差し替えてしまい、
 * そのキーが消える（JSON はどの名前のキーも持てる）。
 */
export function put(object: JsonObject, key: string, value: Json): void {
  Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
}

/**
 * 配列でないオブジェクトか。JsonObject に絞るが、中の値が Json かは見ない（浅い判定）。
 * もとから JSON と分かっている値（JSON.parse の結果・Json の中の値）に使う。外から来た unknown を 1 段ずつ読むときは isRecord。
 */
export function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 配列でないオブジェクトか。中の値は unknown のまま（外から来た値を 1 段ずつ読むとき）。 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * [make] の結果を JSON のオブジェクトごとに覚えて、同じオブジェクトなら作り直さない。画面のドキュメントのように、直すときは必ず
 * 新しいオブジェクトを作る（中を書き換えない）値にだけ使う。画面が多いと、1 文字打つたびに全部の画面で作り直すのが重い。
 */
export function perDocument<T>(make: (document: Json) => T): (document: Json) => T {
  const made = new WeakMap<object, { value: T }>();
  return (document) => {
    if (typeof document !== "object" || document === null) return make(document);
    let found = made.get(document);
    if (found === undefined) made.set(document, (found = { value: make(document) }));
    return found.value;
  };
}

/** `perDocument` と同じ覚え方を、店の共通のコンポーネントの表 [library]（これも書き換えない）ごとにする。表が変わったら作り直す。 */
export function perDocumentIn<L extends object, T>(make: (document: Json, library: L | null) => T): (document: Json, library: L | null) => T {
  const none = perDocument((document) => make(document, null));
  const by = new WeakMap<L, (document: Json) => T>();
  return (document, library) => {
    if (library === null) return none(document);
    let read = by.get(library);
    if (read === undefined) by.set(library, (read = perDocument((given) => make(given, library))));
    return read(document);
  };
}

/** 書き換えない JSON の文字列（JSON.stringify と同じ）。 */
export const jsonText: (document: Json) => string = perDocument((document) => JSON.stringify(document));

/** キーの順を保ったまま、オブジェクトを写す（`__proto__` の名前のキーも、ほかのキーと同じに自分のプロパティとして写す）。 */
export function copyObject(object: JsonObject): JsonObject {
  const result: JsonObject = {};
  for (const key of Object.keys(object)) put(result, key, object[key] as Json);
  return result;
}

/** JSON Pointer（RFC 6901）の 1 区切りの書き方にする。 */
export function escapeToken(key: string): string {
  return key.replace(/~/g, "~0").replace(/\//g, "~1");
}

/** オブジェクトならそのまま、ほかの値・無いものなら空のオブジェクト。 */
export const objectOf = (value: unknown): JsonObject => (isObject(value) ? value : {});

/** 部品の props（無ければ空）。 */
export const propsOf = (node: Json | undefined): JsonObject => objectOf(objectOf(node).props);

/** 部品の子（無ければ空）。 */
export const childrenOf = (node: Json | undefined): Json[] => (isObject(node) && Array.isArray(node.children) ? node.children : []);

/** 書いていないか（null は書いていないのと同じ）。 */
export const unset = (value: Json | undefined): boolean => value === undefined || value === null;

/** 式（`${…}`）を含む文字か。 */
export const isExpression = (value: Json | undefined): boolean => typeof value === "string" && value.includes("${");

/** [a] と [b] のどちらかにあるキー（[a] の順、続けて [b] だけのもの）。 */
export const keysOfBoth = (a: JsonObject, b: JsonObject): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])];

/** [a] と [b] で中身の違うキー（片方にだけあるものも）。 */
export const changedKeys = (a: JsonObject, b: JsonObject): string[] => keysOfBoth(a, b).filter((key) => JSON.stringify(a[key]) !== JSON.stringify(b[key]));

/** 名前の順（ロケールに依らず、UTF-16 の順）。 */
export const byUtf16 = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** オブジェクトのキーを、UTF-16 の順に。 */
export const sortedKeys = (value: JsonObject): string[] => Object.keys(value).sort(byUtf16);

/** キーの中（場所は at。node はそのキーを持つオブジェクト）を見るか。 */
type Into = (key: string, at: string, node: JsonObject) => boolean;

/** 中の文字とオブジェクトを上から順に見る。`at` は JSON Pointer。visit が false を返したオブジェクトの中・into が false を返すキーの中・深すぎる所（256 段より下）は見ない。 */
export function visitValues(value: Json, visit: (value: string | JsonObject, at: string) => boolean | void, into: Into = () => true, at = "", depth = 0): void {
  if (depth > 256) return;
  if (Array.isArray(value)) return value.forEach((child, i) => visitValues(child, visit, into, `${at}/${i}`, depth + 1));
  if (typeof value === "string") return void visit(value, at);
  if (!isObject(value) || visit(value, at) === false) return;
  for (const [key, child] of Object.entries(value)) {
    const inner = `${at}/${escapeToken(key)}`;
    if (into(key, inner, value)) visitValues(child as Json, visit, into, inner, depth + 1);
  }
}

/** `visitValues` と同じ見方で、オブジェクトだけを見る。 */
export function visitObjects(value: Json, visit: (node: JsonObject, at: string) => boolean | void, into?: Into, at?: string): void {
  visitValues(value, (part, place) => (typeof part === "string" ? undefined : visit(part, place)), into, at);
}

/** `==` の等しさ（数は値、配列・オブジェクトは中まで）。 */
export function jsonEqual(a: Json, b: Json): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a !== "object" || typeof b !== "object") return a === b;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => jsonEqual(v, b[i] as Json));
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && jsonEqual(a[k] as Json, b[k] as Json));
}

/** 高さや幅をそろえるために、見えなくして置いてある部品か（透明で、読み上げもしない）。中の文字は、お客さんには出ない。 */
export const isUnseenFiller = (node: Json | undefined): boolean => isObject(node) && isObject(node.props) && node.props.opacity === 0 && node.props.accessibilityHidden === true;
