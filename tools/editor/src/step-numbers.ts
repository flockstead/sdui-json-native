// 番号の付いた手順（テンプレ「番号の付いた手順」など）を、複製・削除・並べ替えの後も 1 から順の番号に保つ。
// 番号はただの文字なので、そのままだと「3」が 2 つ並ぶ。もともと 1 から順に並んでいた所だけを直し、React に触れない。

import { isObject, type Json, type JsonObject } from "./json.ts";

/** 番号の札の文字（1・2.・STEP 3・手順 4）。「1月」「1位」のように、番号が中身そのものを言うものは数えない。 */
const NUMBER = /^((?:step|ステップ|手順|point|ポイント|no\.?)?\s*)(\d{1,2})([.)）]?)$/i;

interface Badge {
  /** 札の文字を持つ text までの、子の番号。 */
  depth: number;
  head: string;
  number: string;
  tail: string;
}

/** 1 行の頭（子の 1 つ目をたどった先）の番号。並びの中の、ただの文字の行は手順とみなさない。 */
function badgeOf(row: Json): Badge | null {
  let node = row;
  for (let depth = 0; depth < 8; depth++) {
    if (!isObject(node)) return null;
    if (node.type === "text") {
      const text = isObject(node.props) ? node.props.text : undefined;
      const found = depth > 0 && typeof text === "string" ? NUMBER.exec(text) : null;
      return found === null ? null : { depth, head: found[1] as string, number: found[2] as string, tail: found[3] as string };
    }
    if (!Array.isArray(node.children) || node.children.length === 0 || (depth === 0 && node.children.length < 2)) return null;
    node = node.children[0] as Json;
  }
  return null;
}

/** 札の文字を [index] 番目のものにした行。 */
function numbered(row: Json, badge: Badge, index: number): Json {
  const text = `${badge.head}${String(index + 1).padStart(badge.number.startsWith("0") ? badge.number.length : 1, "0")}${badge.tail}`;
  const visit = (node: JsonObject, depth: number): JsonObject => {
    if (depth === 0) return { ...node, props: { ...(node.props as JsonObject), text } };
    const [first, ...rest] = node.children as JsonObject[];
    return { ...node, children: [visit(first as JsonObject, depth - 1), ...rest] };
  };
  return visit(row as JsonObject, badge.depth);
}

/** 子が 2 つ以上あり、どれも同じ書き方の番号が 1 から順に付いているか。 */
function counts(children: readonly Json[]): boolean {
  const badges = children.map(badgeOf);
  const [first] = badges;
  return children.length >= 2 && first !== null && first !== undefined && badges.every((badge, i) => badge !== null && Number(badge.number) === i + 1 && badge.head === first.head && badge.tail === first.tail);
}

/** [before] から [after] への変更で、手順の並びが変わった所の番号を 1 から付け直す。変えるものが無ければ [after] をそのまま返す。 */
export function withStepNumbers(before: Json, after: Json, depth = 0): Json {
  if (before === after || depth > 256) return after;
  if (Array.isArray(before) && Array.isArray(after)) {
    const next = after.map((value, i) => (i < before.length ? withStepNumbers(before[i] as Json, value, depth + 1) : value));
    return next.every((value, i) => value === after[i]) ? after : next;
  }
  if (!isObject(before) || !isObject(after)) return after;
  if (Array.isArray(before.children) && Array.isArray(after.children) && counts(before.children)) {
    const badges = after.children.map(badgeOf);
    // 数が変わったか、番号も含めて同じ行のまま順だけが変わったとき（複製したばかりで中身が同じ行も、番号の違いで分かる）。中の文字や番号を打ち直しただけのときは触らない。
    const moved = after.children.length !== before.children.length || sameSet(before.children, after.children);
    if (moved && badges.every((badge) => badge !== null) && !counts(after.children)) return { ...after, children: after.children.map((row, i) => numbered(row, badges[i] as Badge, i)) };
  }
  let changed = false;
  const next = Object.fromEntries(
    Object.entries(after).map(([key, value]) => {
      const made = Object.hasOwn(before, key) ? withStepNumbers(before[key] as Json, value as Json, depth + 1) : (value as Json);
      if (made !== value) changed = true;
      return [key, made];
    }),
  );
  return changed ? next : after;
}

/** 順を気にせず、同じ行がそろっているか。 */
function sameSet(a: readonly Json[], b: readonly Json[]): boolean {
  const sorted = (rows: readonly Json[]) => rows.map((row) => JSON.stringify(row)).sort().join("\n");
  return a.length === b.length && sorted(a) === sorted(b);
}

/** 1 から順に並ぶ手順の、番号の札（text の部品）。番号は並びで決まるので、書き換える文字とは別に扱う。 */
export function stepBadges(children: readonly Json[]): Json[] {
  if (!counts(children)) return [];
  return children.map((row) => {
    let node = row as JsonObject;
    while (node.type !== "text") node = (node.children as JsonObject[])[0] as JsonObject;
    return node;
  });
}
