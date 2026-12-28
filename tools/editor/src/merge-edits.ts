// 2 人が同じ画面を同時に直したときに、両方の変更を 1 つに合わせる。React・通信に触れない。
// 別々の所を直していれば合わせられる。同じ所を違う形に直していたら合わせず、呼ぶ側が人に聞く（黙ってどちらかを捨てない）。
// 部品は番号（part-lineage.ts）で追い、合わせた後に「消えていない・二重でない・直した値が残っている」を確かめてから返す。

import { isObject, keysOfBoth, put, type Json, type JsonObject } from "./json.ts";
import { common, eachPart, inherited, numbered, numberedText as text, numberOf, Numbers, plainText, sameKind, withoutNumbers } from "./part-lineage.ts";

/** 合わせた結果。clashes は同じ所を違う形に直していた数（document のその所は、残す側 keep のほう）。 */
export interface Merged {
  document: Json;
  clashes: number;
  /** 同じ所を違う形に直していた所。人がどちらかを選べば、ほかの所は両方の変更が残るときだけ入る（並びごと食い違うなどで選べなければ無い）。 */
  spots?: readonly ClashSpot[];
}

/** 2 人が違う形に直していた所 1 つ。 */
export interface ClashSpot {
  /** その部品（直す元の姿）。画面そのものの欄なら null。 */
  part: Json | null;
  /** 部品の中の欄（`props.text` など）。部品ごと（片方が消し、もう片方が直した）なら null。 */
  field: string | null;
  /** 無ければ、消していた（書いていなかった）。 */
  mine: Json | undefined;
  theirs: Json | undefined;
}

/** 無い所（キーが無い・消された）。null は「空の値」なので分ける。 */
type Maybe = Json | undefined;

/** 手元の中身が変わった 1 歩。single は 1 回の操作か（ほかの人の変更を合わせた後など、いくつもの操作が混ざった 1 歩は false）。 */
export interface EditStep {
  document: Json;
  single: boolean;
}

export interface MergeOptions {
  /**
   * 同じ所を違う形に直していたときに残す側（取り消しの段に当てるときは theirs。並びごと手元の古い形にすると、ほかの人が足した部品まで
   * 消える）。
   */
  keep?: "mine" | "theirs";
  /** 手元が [base] から今までに通った中身（古い順）。無ければ、1 回で直したものとみなす。 */
  steps?: readonly EditStep[];
}

/** 直す元 [base] から、手元の [mine] とほかの人の [theirs] への変更を合わせる。 */
export function mergeEdits(base: Json, mine: Json, theirs: Json, { keep = "mine", steps }: MergeOptions = {}): Merged {
  const [a, b, c] = [plainText(base), plainText(mine), plainText(theirs)];
  if (b === c || a === c) return { document: mine, clashes: 0 };
  if (a === b) return { document: theirs, clashes: 0 };
  const { numbers, from, other } = prepared(base, a as string, theirs);
  let ours = from;
  for (const { document, single } of steps ?? []) ours = inherited(ours, document, numbers, single);
  if (plainText(ours) !== b) ours = inherited(ours, mine, numbers, keep === "mine" && steps === undefined);
  const merged = new Merging(from, ours, other, keep).run(numbers.doubtful);
  if (merged.clashes > 0) {
    const spots = merged.doubted || merged.whole || !once(from, ours, other, merged.document, merged.dropped) ? undefined : merged.spots;
    return { document: withoutNumbers(merged.document), clashes: merged.clashes, ...(spots === undefined ? {} : { spots }) };
  }
  if ((merged.doubted || !faithful(from, ours, other, merged.document))) return { document: keep === "mine" ? mine : theirs, clashes: 1 };
  return { document: withoutNumbers(merged.document), clashes: 0 };
}

/** 番号を振った元と相手の中身。取り消しの段を 1 つずつ合わせるときは元と相手が同じなので、相手ごとに最後の 1 つを覚えておく。 */
interface Prepared {
  base: string;
  numbers: Numbers;
  from: Json;
  other: Json;
  /** 元にあった部品だけ（相手が足した部品を、自分が消して戻した部品とみなさない）。 */
  seen: ReadonlyMap<number, JsonObject>;
  doubtful: ReadonlySet<number>;
}
const preparations = new WeakMap<object, Prepared>();

function prepared(base: Json, text: string, theirs: Json): Prepared {
  const key = isObject(theirs) ? theirs : null;
  let ready = key === null ? undefined : preparations.get(key);
  if (ready?.base !== text) {
    const numbers = new Numbers();
    const from = numbered(base, numbers);
    const seen = new Map(numbers.seen);
    // 自分の中身と同じ物を使っていても、相手が足した部品と自分が足した部品を同じ番号にしない。
    const other = inherited(from, JSON.parse(JSON.stringify(theirs)) as Json, numbers, false);
    ready = { base: text, numbers, from, other, seen, doubtful: numbers.doubtful };
    if (key !== null) preparations.set(key, ready);
  }
  ready.numbers.doubtful = new Set(ready.doubtful);
  ready.numbers.seen = new Map(ready.seen);
  return ready;
}

type Parts = Map<number, JsonObject>;

function partsOf(document: Json): Parts {
  const found: Parts = new Map();
  eachPart(document, (part) => void found.set(numberOf(part) ?? 0, part));
  return found;
}

class Merging {
  private clashes = 0;
  private readonly spots: ClashSpot[] = [];
  /** 並びごとどちらかにした所があるか（相手が足した部品も消えるので、どちらかを選ぶだけでは済まない）。 */
  private whole = false;
  /** 人が選ばなかったので残さなかった、足された部品。 */
  private readonly dropped: Json[] = [];
  /** 今合わせている所（部品と、その中の欄）。 */
  private at: { part: JsonObject | null; keys: readonly string[] } = { part: null, keys: [] };
  private readonly known: { from: Parts; ours: Parts; other: Parts };
  /** それぞれが中身を変えた部品。 */
  private readonly changed: { ours: ReadonlySet<number>; other: ReadonlySet<number> };
  /** 動かした先で、今合わせている部品（互いの中へ動かし合ったものを、終わりなくたどらない）。 */
  private readonly open = new Set<number>();

  private readonly from: Json;
  private readonly ours: Json;
  private readonly other: Json;
  private readonly keep: "mine" | "theirs";

  constructor(from: Json, ours: Json, other: Json, keep: "mine" | "theirs") {
    [this.from, this.ours, this.other, this.keep] = [from, ours, other, keep];
    this.known = { from: partsOf(from), ours: partsOf(ours), other: partsOf(other) };
    this.changed = { ours: changedParts(this.known.from, this.known.ours), other: changedParts(this.known.from, this.known.other) };
  }

  /** [doubtful] は、片方が直したのか消したのか決められない部品。もう片方も触っていたら doubted。 */
  run(doubtful: ReadonlySet<number>): Merged & { doubted: boolean; whole: boolean; spots: readonly ClashSpot[]; dropped: readonly Json[] } {
    const document = this.merge(this.from, this.ours, this.other) as Json;
    const doubted = [...doubtful].some((number) => (["ours", "other"] as const).every((side) => !this.known[side].has(number) || this.changed[side].has(number)));
    return { document, clashes: this.clashes, doubted, whole: this.whole, spots: this.spots, dropped: this.dropped };
  }

  private clash(ours: Maybe, other: Maybe, part: Json | null = this.at.part, field: string | null = this.at.keys.join(".")): Maybe {
    this.clashes += 1;
    const plain = (value: Maybe): Maybe => (value === undefined ? undefined : withoutNumbers(value));
    if (Array.isArray(ours) || Array.isArray(other)) this.whole ||= [ours, other].some((side) => side !== undefined && holdsParts(side));
    this.spots.push({ part: part === null ? null : withoutNumbers(part), field, mine: plain(ours), theirs: plain(other) });
    return this.keep === "mine" ? ours : other;
  }

  private merge(from: Maybe, ours: Maybe, other: Maybe): Maybe {
    const [a, b, c] = [text(from), text(ours), text(other)];
    if (b === c) return ours;
    // 片方しか直していない所は、その直しのまま。動かしてきた部品に、もう片方が元の場所で付けた変更があれば、中まで見る。
    if (a === c && !holds(ours, this.changed.other)) return ours;
    if (a === b && !holds(other, this.changed.ours)) return other;
    if (from === undefined) return ours === undefined || other === undefined ? this.placed((ours ?? other) as Json) : this.added(ours, other);
    // 2 人がそれぞれ同じものを足していた（番号だけが違う）。
    if (plainText(ours) === plainText(other)) return ours;
    if (isObject(from) && isObject(ours) && isObject(other)) {
      // 別の部品・別の種類に替えていたら、もう片方の細かい変更は当てられない。
      const alike = [ours, other].every((next) => numberOf(from) === numberOf(next) && sameKind(from, next));
      return alike ? this.mergeObjects(from, ours, other) : this.clash(ours, other);
    }
    if (Array.isArray(from) && Array.isArray(ours) && Array.isArray(other)) return this.mergeLists(from, ours, other);
    return this.clash(ours, other);
  }

  /** 元は無かった所に、両方が足したもの。 */
  private added(ours: Json, other: Json): Maybe {
    return plainText(ours) === plainText(other) ? ours : this.clash(ours, other);
  }

  private mergeObjects(from: JsonObject, ours: JsonObject, other: JsonObject): JsonObject {
    const result: JsonObject = {};
    const outside = this.at;
    for (const key of keysOfBoth(ours, other)) {
      this.at = numberOf(from) === null ? { part: outside.part, keys: [...outside.keys, key] } : { part: from, keys: [key] };
      const value = this.merge(own(from, key), own(ours, key), own(other, key));
      if (value !== undefined) put(result, key, value);
    }
    this.at = outside;
    return result;
  }

  private mergeLists(from: Json[], ours: Json[], other: Json[]): Maybe {
    const left = align(from, ours);
    const right = align(from, other);
    const result: Json[] = [];
    for (let i = 0; i <= from.length; i++) {
      // i 番目の前に、それぞれが足したもの。両方が同じものを足していたら 1 つだけ。
      const [added, others] = [left.added[i] ?? [], right.added[i] ?? []];
      const both = plainText(added) === plainText(others);
      // 一部だけが同じなら、同じものを足した（取り消しで戻した）のか、別々に足したのか決められない。
      if (!both && added.some((item) => isObject(item) && !this.isKnown(item) && others.some((one) => !this.isKnown(one) && plainText(one) === plainText(item)))) return this.clash(ours, other);
      result.push(...others.map((item) => this.placed(item)), ...(both ? [] : added.map((item) => this.placed(item))));
      if (i === from.length) break;
      const [b, c] = [left.items[i], right.items[i]];
      if (b !== undefined && c !== undefined) {
        const outside = this.at;
        // 部品の外の並び（下のタブなど）は、項目を「どこか」にする（部品の中の表の行などは、その部品のまま）。
        const item = from[i];
        if (outside.part === null && isObject(item)) this.at = { part: item, keys: [] };
        result.push(this.merge(item, b, c) as Json);
        this.at = outside;
        continue;
      }
      const number = numberOf(from[i]);
      const [inOurs, inOther] = number === null ? [b !== undefined, c !== undefined] : [this.known.ours.has(number), this.known.other.has(number)];
      // 片方が別の所へ動かした部品。動かした先で、もう片方の直しも合わせて置く（placed）。
      if (inOurs && inOther && (b === undefined) !== (c === undefined)) continue;
      const rest = b ?? c;
      // 両方がここから外していても、どちらかが代わりを置いた・別の所へ動かしたなら決められない。片方が消したものを、もう片方が直していたときも。
      const together = number !== null && inOurs && inOther && left.added.some((items, at) => items.some((item) => numberOf(item) === number) && plainText(items) === plainText(right.added[at]));
      const moved = rest === undefined && !together && (inOurs || inOther || (number === null && (left.rewritten.has(i) || right.rewritten.has(i))));
      if (!moved && (rest === undefined || plainText(rest) === plainText(from[i]))) continue;
      // 項目 1 つの重なりなら、並びのほかの所は合わせたままにする。
      if (moved) return this.clash(ours, other);
      const change = this.replacement(from, i, b === undefined ? left : right);
      if (change === undefined) {
        const kept = this.clash(b, c, from[i] as Json, null);
        if (kept !== undefined) result.push(kept);
        continue;
      }
      // 代わりに置いたものを、もう片方の直しと並べて選ぶ。選ばなかったほうは残さない（両方残すと、同じ見出しが 2 つになる）。
      const kept = this.clash(b ?? change, c ?? change, from[i] as Json, null) as Json;
      const placed = result.findIndex((item) => numberOf(item) === numberOf(change));
      if (kept === change || placed < 0) continue;
      this.dropped.push(change);
      result.splice(placed, 1, kept);
    }
    return result;
  }

  /**
   * [from] の [i] 番目を消した側が、代わりに置いたもの（文字を大きく書き直すと、消して置いたのと見分けられない）。無ければ undefined。
   * 続けていくつも置き換えていたら、数と種類が同じときだけ、並びの順で組にする。
   */
  private replacement(from: Json[], i: number, { added, rewritten }: Alignment): Json | undefined {
    if (!rewritten.has(i)) return undefined;
    let start = i;
    while (start > 0 && (added[start] ?? []).length === 0) start -= 1;
    const fresh = added[start] ?? [];
    let end = start + 1;
    while (rewritten.has(end) && (added[end] ?? []).length === 0) end += 1;
    const paired = fresh.length === end - start && fresh.every((next, k) => {
      const item = from[start + k] as Json;
      return isObject(item) && isObject(next) && !this.isKnown(next) && sameKind(item, next);
    });
    if (paired) return fresh[i - start];
    // どれがどれの代わりか決められない。
    this.whole = true;
    return undefined;
  }

  /** 元からあった部品か（別の所から動かしてきたもの）。 */
  private isKnown(item: Json): boolean {
    return this.known.from.has(numberOf(item) ?? 0);
  }

  /** 足された [item]。元からあった部品を動かしてきたもの（新しい箱の中に入れたものも）なら、もう片方がその部品に付けた変更も合わせる。 */
  private placed(item: Json): Json {
    if (Array.isArray(item)) return item.map((child) => this.placed(child));
    if (!isObject(item)) return item;
    const number = numberOf(item);
    if (number === null || !this.known.from.has(number)) {
      const copy: JsonObject = {};
      for (const key of Object.keys(item)) put(copy, key, this.placed(item[key] as Json));
      return copy;
    }
    if (this.open.has(number)) return item;
    const [from, ours, other] = [this.known.from.get(number), this.known.ours.get(number), this.known.other.get(number)];
    if (from === undefined || ours === undefined || other === undefined) return item;
    this.open.add(number);
    const merged = this.merge(from, ours, other) as Json;
    this.open.delete(number);
    return merged;
  }
}

function holdsParts(value: Json): boolean {
  let found = false;
  eachPart(value, () => void (found = true));
  return found;
}

/** 重なった所をどちらかにした [merged] で、部品が二重にならず、どちらも消していない部品は残っているか（選ばれなかった [dropped] は除く）。 */
function once(from: Json, ours: Json, other: Json, merged: Json, dropped: readonly Json[]): boolean {
  const [a, b, c, all] = [placements(from), placements(ours), placements(other), placements(merged)];
  if ([...all.values()].some((places) => places.length > 1)) return false;
  const unpicked = new Set(dropped.flatMap((part) => [...placements(part).keys()]).filter((number) => !a.has(number)));
  return [...new Set([...a.keys(), ...b.keys(), ...c.keys()])].every((number) => {
    if (all.has(number) || unpicked.has(number)) return true;
    if (a.has(number)) return !b.has(number) || !c.has(number);
    return twin(number, b.has(number) ? b : c, b.has(number) ? c : b, a);
  });
}

/** 元から中身（中の部品も含めて）が変わった部品。 */
function changedParts(from: Parts, next: Parts): Set<number> {
  return new Set([...next].filter(([number, part]) => from.has(number) && text(part) !== text(from.get(number))).map(([number]) => number));
}

/** [value] の中に、[numbers] のどれかの部品があるか。 */
function holds(value: Maybe, numbers: ReadonlySet<number>): boolean {
  let found = false;
  if (value !== undefined && numbers.size > 0) eachPart(value, (part) => void (found ||= numbers.has(numberOf(part) ?? 0)));
  return found;
}

const own = (value: JsonObject, key: string): Maybe => (Object.hasOwn(value, key) ? value[key] : undefined);

/** 部品の置き場所（外側の部品の番号と、その中の欄）と、中の部品を除いた値。 */
interface Placed {
  place: string;
  own: Json;
}

/** 番号を振った写し 1 つごとの、中の部品を除いた値（使い回された物は 1 度だけ作る）。 */
const owned = new WeakMap<JsonObject, Json>();

function ownOf(part: JsonObject): Json {
  const value = owned.get(part) ?? withoutParts(part, true);
  owned.set(part, value);
  return value;
}

function placements(document: Json): Map<number, Placed[]> {
  const found = new Map<number, Placed[]>();
  const visit = (value: Json, place: string): void => {
    if (Array.isArray(value)) return value.forEach((child) => visit(child, place));
    if (!isObject(value)) return;
    const number = numberOf(value);
    if (number !== null) found.set(number, [...(found.get(number) ?? []), { place, own: ownOf(value) }]);
    for (const key of Object.keys(value)) visit(value[key] as Json, number === null ? `${place}/${key}` : `${number}/${key}`);
  };
  visit(document, "");
  return found;
}

/** 中の部品を除いた写し（[top] はその部品自身）。キーの順は見ない。 */
function withoutParts(value: Json, top = false): Json {
  if (Array.isArray(value)) return value.filter((child) => numberOf(child) === null).map((child) => withoutParts(child));
  if (!isObject(value)) return value;
  if (!top && numberOf(value) !== null) return null;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, withoutParts(value[key] as Json)]));
}

/**
 * 合わせた [merged] に、どちらの変更も残っているか。両方が残した部品とどちらかが足した部品はちょうど 1 つ、消した部品は無く、
 * 片方だけが変えた値・置き場所はその変えたとおり。
 */
function faithful(from: Json, ours: Json, other: Json, merged: Json): boolean {
  const [a, b, c, all] = [placements(from), placements(ours), placements(other), placements(merged)];
  if ([...all.values()].some((places) => places.length > 1)) return false;
  for (const number of new Set([...a.keys(), ...b.keys(), ...c.keys()])) {
    const [was, mine, theirs, now] = [a, b, c, all].map((side) => side.get(number)?.[0]) as [Placed | undefined, Placed | undefined, Placed | undefined, Placed | undefined];
    if (was === undefined) {
      // 足した部品。2 人が同じ所に同じものを足したときは、片方だけを残している。
      const added = mine ?? theirs;
      if (now === undefined ? !twin(number, mine === undefined ? c : b, mine === undefined ? b : c, a) : text(now.own) !== text(added?.own)) return false;
      continue;
    }
    if (mine === undefined || theirs === undefined) {
      const rest = mine ?? theirs;
      if (now !== undefined || (rest !== undefined && (text(rest.own) !== text(was.own) || rest.place !== was.place))) return false;
      continue;
    }
    if (now === undefined) return false;
    if (!kept(was.place, mine.place, theirs.place, now.place) || !kept(was.own, mine.own, theirs.own, now.own)) return false;
  }
  return true;
}

/** 片方だけが変えた値は変えたとおり、両方が変えた値は同じ値か。並びは、項目ごとに合わせてあるので見ない。 */
function kept(was: Maybe, mine: Maybe, theirs: Maybe, now: Maybe): boolean {
  const [a, b, c, d] = [text(was), text(mine), text(theirs), text(now)];
  if (b === a) return d === c;
  if (c === a || b === c) return d === b;
  if (isObject(was) && isObject(mine) && isObject(theirs)) {
    return isObject(now) && [...new Set([was, mine, theirs, now].flatMap((side) => Object.keys(side)))].every((key) => kept(own(was, key), own(mine, key), own(theirs, key), own(now, key)));
  }
  return Array.isArray(was) && Array.isArray(mine) && Array.isArray(theirs);
}

/** 足した部品 [number] と同じものを、もう片方も足しているか。 */
function twin(number: number, side: Map<number, Placed[]>, opposite: Map<number, Placed[]>, from: Map<number, Placed[]>): boolean {
  const added = side.get(number)?.[0];
  return [...opposite].some(([other, places]) => !from.has(other) && places.some((place) => plainText(place.own) === plainText(added?.own)));
}

/** 並びの直し方：元の項目それぞれが今どうなったか（消えたら undefined）と、元の i 番目の前（最後は終わり）に足したもの。rewritten は、消えて代わりに別の数のものが置かれた項目。 */
interface Alignment {
  items: Maybe[];
  added: Json[][];
  rewritten: Set<number>;
}

/** 部品は番号で、ほかの値は中身で見分ける。 */
const identity = (value: Json): string => {
  const number = numberOf(value);
  return number === null ? `=${JSON.stringify(value)}` : String(number);
};

/** 元の並びと直した並びを突き合わせる。番号の無い値は、残った項目の間で減った数と増えた数が同じなら、その場で直したものとみなす。 */
function align(from: Json[], next: Json[]): Alignment {
  const places = common(from.map(identity), next.map(identity));
  const items: Maybe[] = places.map((place) => (place === null ? undefined : next[place]));
  const added: Json[][] = Array.from({ length: from.length + 1 }, () => []);
  const rewritten = new Set<number>();
  let start = 0;
  let taken = 0;
  for (let i = 0; i <= from.length; i++) {
    const place = i === from.length ? next.length : places[i];
    if (place === null || place === undefined) continue;
    const fresh = next.slice(taken, place);
    const values = [...from.slice(start, i), ...fresh].every((item) => numberOf(item) === null);
    if (values && fresh.length === i - start) fresh.forEach((item, k) => (items[start + k] = item));
    else {
      added[start] = fresh;
      if (fresh.length > 0) for (let k = start; k < i; k++) rewritten.add(k);
    }
    start = i + 1;
    taken = place + 1;
  }
  return { items, added, rewritten };
}
