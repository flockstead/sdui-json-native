// 店のアシスタントが付ける「だれに・どの曜日に・どの一覧で出すか」の条件を、1 つずつの言葉に読む。エディタは言葉で見せて、1 つずつ外せるだけにする。
// 決まった形だけを読み、1 つでも違う形が混ざれば読まない（間違った言い換えをしない）。React に触れない。

import { audienceWords } from "./audience-choices.ts";
import { onlyCollections } from "./collection-condition.ts";
import type { Json } from "./json.ts";
import { periodOf, visibleOf } from "./period.ts";

export interface WrittenCondition {
  /** 「ログインしている人にだけ」「毎週 土・日だけ」のような、後ろに「出す」と続く言葉。 */
  words: string;
  /** どの一覧に出すかの条件なら、コレクションの gid。 */
  collections: string[] | null;
  /** この条件だけを外した visible（期間とほかの条件は残す）。 */
  without: Json | undefined;
}

const DAY = 86_400_000;
/** `env.now` の 0 は木曜（1970-01-01）。 */
const DAYS = ["木", "金", "土", "日", "月", "火", "水"];
const WEEK = ["月", "火", "水", "木", "金", "土", "日"];
const RANGE = /^((?:env\.now|\(env\.now [+-] \d+\)) % 604800000) >= (\d+) && (.+) < (\d+)$/;

/** 週の始まりからの時間で比べる曜日の条件なら、「毎週 土・日だけ」。 */
function weekdayWords(source: string): string | null {
  const days = new Set<string>();
  let time: string | null = null;
  for (const range of source.split(" || ")) {
    const [, left, from, right, to] = RANGE.exec(range) ?? [];
    const [start, end] = [Number(from) / DAY, Number(to) / DAY];
    if (left === undefined || left !== right || (time !== null && time !== left) || !Number.isInteger(start) || !Number.isInteger(end) || start >= end || end > DAYS.length) return null;
    time = left;
    for (const day of DAYS.slice(start, end)) days.add(day);
  }
  return `毎週 ${WEEK.filter((day) => days.has(day)).join("・")}だけ`;
}

/** 全体を包むかっこを外す。 */
function bare(source: string): string {
  if (!source.startsWith("(")) return source;
  let depth = 0;
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")" && --depth === 0) return i === source.length - 1 ? bare(source.slice(1, -1)) : source;
  }
  return source;
}

/** かっこの外の ` && ` で分ける。読める形の文字（gid）にかっこは入らないので、文字の中は見分けない。 */
function parts(source: string): string[] {
  const found: string[] = [];
  let [depth, from] = [0, 0];
  for (let i = 0; i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")") depth--;
    else if (depth === 0 && source.startsWith(" && ", i)) {
      found.push(source.slice(from, i));
      from = i + 4;
    }
  }
  return [...found, source.slice(from)];
}

function conditionOf(source: string): Omit<WrittenCondition, "without"> | null {
  const text = bare(source);
  const collections = onlyCollections(`\${${text}}`);
  const words = collections !== null ? "選んだコレクションの一覧だけに" : (audienceWords(text) ?? weekdayWords(text));
  return words === null ? null : { words, collections };
}

/** 出す条件 [visible] の、期間のほかの条件。無ければ空、1 つでも読めなければ null。 */
export function writtenConditions(visible: Json | undefined): WrittenCondition[] | null {
  const period = periodOf(visible);
  if (period === null) return null;
  if (period.rest === null) return [];
  const rest = bare(period.rest);
  const sources = conditionOf(rest) === null ? parts(rest) : [rest];
  const found: WrittenCondition[] = [];
  for (const [i, source] of sources.entries()) {
    const read = conditionOf(source);
    if (read === null) return null;
    const others = sources.filter((_, at) => at !== i);
    found.push({ ...read, without: visibleOf({ ...period, rest: others.length === 0 ? null : others.length === 1 ? bare(others[0] as string) : others.join(" && ") }) });
  }
  return found;
}

/** 右の欄の「いつ出すか・だれに出すか」では選べない条件（曜日・一覧・重ねた条件）が付いていて、言葉で見せるか。 */
export const showsWritten = (visible: Json | undefined): boolean => (writtenConditions(visible) ?? []).length > 0 && audienceWords(periodOf(visible)?.rest) === null;
