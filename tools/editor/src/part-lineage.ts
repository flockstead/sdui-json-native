// 直した後の部品それぞれが、直す前のどの部品か（同じ部品の続きか、新しく足したものか）を追う。React・通信に触れない。
// 画面の JSON の部品には決まった名前が無い。中身だけで見分けると、消して足した部品を「直した」と取り違え、2 人の変更を合わせるときに
// 別の部品へ色が付いたり、部品が二重になったりする。そこで、部品に番号を振った写しを作り、1 回の操作ごとに番号を引き継ぐ。

import { isObject, put, type Json, type JsonObject } from "./json.ts";

/** 番号を入れるキー（画面の JSON には出てこない名前。`withoutNumbers` で外す）。 */
const NUMBER = "\u0000part";

/** 番号の振り方。新しい部品には、誰とも重ならない番号を順に付ける。 */
export class Numbers {
  private last = 0;
  /** これまでに見た部品（番号 → 最後に見た姿）。消したものを取り消しで戻したとき、同じ番号に戻す。 */
  seen = new Map<number, JsonObject>();
  /** 直して別物に見えるようになったのか、消して似たものを足したのかを決められない、元の部品の番号。 */
  doubtful = new Set<number>();
  /**
   * 番号を振った元の部品（写しでないもの）→ 番号。エディタの操作は変えない部品をそのまま使い回すので、同じ物が残っていれば、
   * 中身を比べなくても、どこへ動いたかが分かる。
   */
  readonly origin = new WeakMap<JsonObject, number>();
  /** 元の物 → 番号を振った写し。使い回された物は写しも使い回す（作り直しと、文字列にし直すのを省く）。 */
  readonly copies = new WeakMap<object, Json>();

  next(): number {
    return (this.last += 1);
  }
}

const isPart = (value: Json | undefined): value is JsonObject => isObject(value) && Object.hasOwn(value, "type") && typeof value.type === "string";

/** 部品の番号。振っていない・部品でなければ null。 */
export function numberOf(value: Json | undefined): number | null {
  const number = isObject(value) && Object.hasOwn(value, NUMBER) ? value[NUMBER] : null;
  return typeof number === "number" ? number : null;
}

/** 番号を外した写し。 */
export function withoutNumbers(value: Json): Json {
  if (Array.isArray(value)) return value.map(withoutNumbers);
  if (!isObject(value)) return value;
  const result: JsonObject = {};
  for (const key of Object.keys(value)) if (key !== NUMBER) put(result, key, withoutNumbers(value[key] as Json));
  return result;
}

/** 物ごとに 1 度だけ作った文字列（どの画面も書き換えないので、同じ物なら同じ。何度も見比べるので覚えておく）。 */
const texts = { plain: new WeakMap<object, string>(), numbered: new WeakMap<object, string>() };

function textOf(value: Json, known: WeakMap<object, string>, skip: string | null): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  const before = known.get(value);
  if (before !== undefined) return before;
  const text = Array.isArray(value)
    ? `[${value.map((child) => textOf(child, known, skip)).join(",")}]`
    : `{${Object.keys(value).filter((key) => key !== skip).map((key) => `${JSON.stringify(key)}:${textOf(value[key] as Json, known, skip)}`).join(",")}}`;
  known.set(value, text);
  return text;
}

/** 番号を見ない JSON の文字列。 */
export const plainText = (value: Json | undefined): string | undefined => (value === undefined ? undefined : textOf(value, texts.plain, NUMBER));

/** 番号も入れた JSON の文字列。 */
export const numberedText = (value: Json | undefined): string | undefined => (value === undefined ? undefined : textOf(value, texts.numbered, null));

/** 直す元の全部の部品に、番号を振った写し。 */
export function numbered(document: Json, numbers: Numbers): Json {
  return remembered(write(unshared(document), new Map(), numbers), numbers);
}

/** 複製で同じ物が 2 か所にあれば、2 つ目からを写しにしたもの（別の部品として番号を振れるように）。 */
function unshared(value: Json, met = new Set<Json>()): Json {
  if (value === null || typeof value !== "object") return value;
  const again = met.has(value);
  met.add(value);
  if (Array.isArray(value)) {
    const items = value.map((child) => unshared(child, met));
    return again || items.some((child, i) => child !== value[i]) ? items : value;
  }
  const result: JsonObject = {};
  let changed = again;
  for (const key of Object.keys(value)) {
    const child = unshared(value[key] as Json, met);
    changed ||= child !== value[key];
    put(result, key, child);
  }
  return changed ? result : value;
}

function remembered(document: Json, numbers: Numbers): Json {
  eachPart(document, (part) => void numbers.seen.set(numberOf(part) ?? 0, part));
  return document;
}

/** 部品に [known] の番号（無ければ新しい番号）を書いた写し。 */
function write(value: Json, known: ReadonlyMap<Json, number>, numbers: Numbers): Json {
  if (value === null || typeof value !== "object") return value;
  const before = numbers.copies.get(value);
  if (Array.isArray(value)) {
    const items = value.map((child) => write(child, known, numbers));
    if (Array.isArray(before) && items.every((item, i) => item === before[i])) return before;
    numbers.copies.set(value, items);
    return items;
  }
  const result: JsonObject = {};
  if (isPart(value)) {
    const number = known.get(value) ?? numbers.next();
    if (!numbers.origin.has(value)) numbers.origin.set(value, number);
    put(result, NUMBER, number);
  }
  for (const key of Object.keys(value)) put(result, key, write(value[key] as Json, known, numbers));
  if (isObject(before) && Object.keys(result).every((key) => result[key] === before[key])) return before;
  numbers.copies.set(value, result);
  return result;
}

/** 種類が同じか（名前 id の付け替えは、別の部品とみなす）。 */
export const sameKind = (from: JsonObject, next: JsonObject): boolean => JSON.stringify([from.type, own(from, "id")]) === JSON.stringify([next.type, own(next, "id")]);

const own = (value: JsonObject, key: string): Json | undefined => (Object.hasOwn(value, key) ? value[key] : undefined);

/** 部品とその中の部品の、欄と値の組。似ているかを比べるのに使う。 */
function entries(part: JsonObject): Set<string> {
  const found = new Set<string>();
  const visit = (value: Json, key: string): void => {
    if (Array.isArray(value) && value.some(isObject)) return value.forEach((child) => visit(child, key));
    if (!isObject(value)) return void found.add(`${key} ${JSON.stringify(value)}`);
    for (const name of Object.keys(value)) if (name !== NUMBER && !(name === "type" && isPart(value))) visit(value[name] as Json, isObject(value[name]) ? key : name);
  };
  visit(part, "");
  return found;
}

/** 2 つの部品の、同じ値の割合（種類が違えば 0）。 */
function likeness(from: JsonObject, next: JsonObject): number {
  if (!sameKind(from, next)) return 0;
  const [a, b] = [entries(from), entries(next)];
  return [...a].filter((entry) => b.has(entry)).length / Math.max(1, new Set([...a, ...b]).size);
}

/** 文字列にした部品それぞれが、[document] に何個あるか。 */
function tally(document: Json): Map<string, number> {
  const counts = new Map<string, number>();
  eachPart(document, (part) => void counts.set(plainText(part) as string, (counts.get(plainText(part) as string) ?? 0) + 1));
  return counts;
}

/** 直した後も同じ部品と言えるか（種類が同じで、中身の半分以上が同じ値）。 */
const similar = (from: JsonObject, next: JsonObject): boolean => likeness(from, next) >= 0.5;

/** 中身を入れる部品（並べる枠など）で、枠の見た目が同じか。中身がすっかり入れ替わっていても、枠は同じものとみなす。 */
function sameShell(from: JsonObject, next: Json | undefined): boolean {
  if (!isPart(next) || !sameKind(from, next) || !Array.isArray(own(from, "children"))) return false;
  const shell = (part: JsonObject): string | undefined => plainText(Object.fromEntries(Object.entries(part).filter(([key]) => key !== "children").sort(([a], [b]) => (a < b ? -1 : 1))));
  return shell(from) === shell(next);
}

/**
 * 番号を振った [before] を直した [next]（番号なし）に、番号を引き継いだ写し。
 * [oneStep] は 1 回の操作の前と後か（同じ場所の 1 つだけが変わったなら、中身が全部違っても同じ部品を直したもの）。そうでなければ、似ていない
 * 部品は「消して、別のものを足した」とみなす（取り違えて別の部品に混ぜるより、人に聞くほうがよい）。
 */
export function inherited(before: Json, next: Json, numbers: Numbers, oneStep: boolean): Json {
  const after = unshared(next);
  const known = new Map<Json, number>();
  const used = new Set<number>();
  const pair = (from: JsonObject, next: JsonObject): void => {
    const number = numberOf(from);
    if (number === null || used.has(number) || known.has(next)) return;
    used.add(number);
    known.set(next, number);
  };
  /** 中身が同じ 2 つの、中の部品を全部そろえる。 */
  const same = (from: Json | undefined, next: Json | undefined): void => {
    if (Array.isArray(from) && Array.isArray(next)) return next.forEach((child, i) => same(from[i], child));
    if (!isObject(from) || !isObject(next)) return;
    if (isPart(next)) pair(from, next);
    for (const key of Object.keys(next)) same(from[key], next[key]);
  };
  const walk = (from: Json | undefined, next: Json | undefined): void => {
    if (from === undefined || next === undefined) return;
    if (plainText(from) === plainText(next)) return same(from, next);
    if (Array.isArray(from) && Array.isArray(next)) return walkList(from, next);
    if (!isObject(from) || !isObject(next)) return;
    if (isPart(from) && isPart(next) && sameKind(from, next)) pair(from, next);
    for (const key of Object.keys(next)) if (Object.hasOwn(from, key)) walk(from[key], next[key]);
  };
  const [had, has] = [tally(before), tally(after)];
  /**
   * 違う場所にある同じ中身の箱を、動いた同じ箱と言えるか。空の箱や、よそにもある部品だけの箱は、どれも同じに見えるので言えない
   * （中身が入れ替わって、たまたま同じになった箱と取り違える）。
   */
  const telling = (item: Json | undefined): boolean => {
    if (!isObject(item) || !Array.isArray(item.children)) return true;
    let found = false;
    eachPart(item.children, (part) => void (found ||= had.get(plainText(part) as string) === 1 && has.get(plainText(part) as string) === 1));
    return found;
  };
  // 使い回された同じ部品を先にそろえる（消したものを取り消しで戻したときも）。
  const kept = new Set<Json>();
  eachPart(after, (part) => {
    const number = numbers.origin.get(part);
    if (number === undefined || used.has(number)) return;
    used.add(number);
    known.set(part, number);
    kept.add(part);
  });
  /** 並びの項目を見比べる文字列。使い回しのある直し方なら、部品は同じ物かどうかで比べる（たまたま中身が同じ箱と取り違えない）。 */
  const keyOf = (item: Json, i: number, side: "from" | "next"): string | undefined => {
    if (!oneStep || kept.size === 0 || !isPart(item)) return plainText(item);
    const number = side === "from" ? numberOf(item) : kept.has(item) ? known.get(item) : undefined;
    return number === undefined ? `${side} ${i}` : `同じ物 ${number}`;
  };
  const walkList = (from: Json[], next: Json[]): void => {
    const places = common(from.map((item, i) => keyOf(item, i, "from")), next.map((item, i) => keyOf(item, i, "next")));
    let [start, taken] = [0, 0];
    for (let i = 0; i <= from.length; i++) {
      const place = i === from.length ? next.length : (places[i] ?? null);
      if (place === null) continue;
      if (i < from.length && place !== i && next.length - place !== from.length - i && !telling(from[i])) continue;
      if (i < from.length) same(from[i], next[place]);
      walkGap(from.slice(start, i), next.slice(taken, place));
      [start, taken] = [i + 1, place + 1];
    }
  };
  /** 残った項目の間の、変わった項目どうし。順番を保って、似ているものを組にする。 */
  const walkGap = (before: Json[], after: Json[]): void => {
    const from = kept.size === 0 ? before : before.filter((item) => !used.has(numberOf(item) ?? 0));
    const next = kept.size === 0 ? after : after.filter((item) => !kept.has(item));
    if (from.length === next.length && from.every((item, k) => oneStep || !isPart(item) || sameShell(item, next[k]))) return from.forEach((item, k) => walk(item, next[k]));
    let taken = 0;
    for (const item of from) {
      const place = next.findIndex((other, k) => k >= taken && (isPart(item) && isPart(other) ? similar(item, other) : !isPart(item) && !isPart(other)));
      if (place < 0) continue;
      walk(item, next[place]);
      taken = place + 1;
    }
  };
  walk(before, after);

  // 別の並びへ動かした・箱で包んだ部品。中身が同じものを先に、次に似ているもの（動かして直した）を、外側から順にそろえる。
  const left: JsonObject[] = [];
  eachPart(before, (part) => void left.push(part));
  const rest = (): JsonObject[] => left.filter((part) => !used.has(numberOf(part) ?? 0));
  const texts = new Map<string, JsonObject[]>();
  for (const part of rest()) texts.set(plainText(part) as string, [...(texts.get(plainText(part) as string) ?? []), part]);
  eachPart(after, (part) => {
    if (known.has(part)) return;
    const from = texts.get(plainText(part) as string)?.find((item) => !used.has(numberOf(item) ?? 0));
    if (from !== undefined) same(from, part);
  });
  eachPart(after, (part) => {
    if (known.has(part)) return;
    const from = rest().find((item) => similar(item, part));
    if (from !== undefined) walk(from, part);
  });
  // 前に消した部品を、取り消しで戻した。
  if (oneStep) {
    const present = new Set(known.values());
    const gone = [...numbers.seen].filter(([number]) => !present.has(number) && !left.some((part) => numberOf(part) === number)).map(([, part]) => part);
    eachPart(after, (part) => {
      const from = known.has(part) ? undefined : gone.find((item) => !used.has(numberOf(item) ?? 0) && plainText(item) === plainText(part));
      if (from !== undefined) same(from, part);
    });
  } else {
    const fresh: JsonObject[] = [];
    eachPart(after, (part) => void (known.has(part) || fresh.push(part)));
    for (const part of rest()) if (fresh.some((item) => likeness(part, item) > 0)) numbers.doubtful.add(numberOf(part) ?? 0);
  }
  return remembered(write(after, known, numbers), numbers);
}

/** 中の部品を、外側から順に。 */
export function eachPart(value: Json, visit: (part: JsonObject) => void): void {
  if (Array.isArray(value)) return value.forEach((child) => eachPart(child, visit));
  if (!isObject(value)) return;
  if (isPart(value)) visit(value);
  for (const key of Object.keys(value)) eachPart(value[key] as Json, visit);
}

/**
 * 元の項目それぞれが、直した後の何番目に同じものとして残っているか（無ければ null）。順番を保つ、いちばん長い組。
 * 同じ長さの組がいくつもあれば（空の箱が並ぶときなど）、終わりから・初めから数えて同じ場所のものを選ぶ。
 */
export function common<T>(a: readonly T[], b: readonly T[]): Array<number | null> {
  const length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const at = (i: number, j: number): number => length[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) (length[i] as number[])[j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  }
  const result = new Array<number | null>(a.length).fill(null);
  let tail = 0;
  while (tail < Math.min(a.length, b.length) && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  for (let k = 1; k <= tail; k++) result[a.length - k] = b.length - k;
  for (let i = 0, j = 0; i < a.length - tail && j < b.length - tail; ) {
    if (j < i && i < b.length - tail && a[i] === b[i] && at(i, i) === at(i, j)) j = i;
    if (a[i] === b[j]) result[i++] = j++;
    else if (at(i + 1, j) >= at(i, j + 1)) i += 1;
    else j += 1;
  }
  return result;
}
