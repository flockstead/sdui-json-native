// 日付と時刻の整形（仕様 5.4 節の formatDate）。コアの SduiDateFunctions・SduiDateFormat と同じ規則で、見本の評価器が使う。
// 端末のロケール・タイムゾーンは使わない（Date も使わない。暦の計算は下の整数の式だけ）。
import { DATE_WORDS, dateLanguage, type DateLanguage } from "./date-words.ts";
import type { Json } from "./json.ts";

/** 書式の字ごとの、続けて書ける数の上限。 */
const LIMITS: Readonly<Record<string, number>> = { y: 4, M: 4, d: 2, E: 4, H: 2, h: 2, m: 2, s: 2, a: 1 };
const MOMENT = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** 書式の 1 つ分。そのまま出す文字か、続けて書いた字。 */
export type PatternToken = string | { letter: string; count: number };
export interface Civil {
  year: number;
  month: number;
  day: number;
}

/** 数の値（エポックからのミリ秒）の絶対値の上限（`timestamp` と同じ）。 */
const MAX_MILLIS = 1e15;

/** `formatDate(値, 書式)`・`formatDate(値, 書式, 言語)`・`formatDate(値, 書式, 言語, 時差)`。値が数なら時差が要る。読めなければ null。 */
export function formatDate(args: readonly Json[]): Json {
  const [value, pattern, tag, zone] = args;
  if (args.length < 2 || args.length > 4 || typeof pattern !== "string") return null;
  let lang: DateLanguage = "en";
  if (args.length >= 3 && tag !== null) {
    if (typeof tag !== "string") return null;
    lang = dateLanguage(tag);
  }
  let target: number | undefined;
  if (args.length === 4 && zone !== null) {
    const read = typeof zone === "string" ? offset(zone) : null;
    if (read === null) return null;
    target = read;
  }
  const moment = momentOf(value ?? null, target);
  const tokens = patternTokens(pattern);
  if (moment === null || tokens === null || !tokens.every((t) => typeof t === "string" || t.count <= (LIMITS[t.letter] ?? 0))) return null;
  return render(tokens, moment.date, Math.floor(moment.minutes / 60), moment.minutes % 60, moment.second, lang);
}

/** 整形する値の日時を、時差 target（分。書いていなければ undefined）の時刻で。読めない・暦の外なら null。 */
function momentOf(value: Json, target: number | undefined): Pick<Moment, "date" | "minutes" | "second"> | null {
  if (typeof value === "string") {
    const moment = parseMoment(value);
    if (moment === null || target === undefined || moment.offset === undefined) return moment;
    return at((daysFrom(moment.date) * 1440 + moment.minutes - moment.offset + target) * 60 + moment.second);
  }
  // 数は時差を持たない。時差が無いと、どの日か決まらない。
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > MAX_MILLIS || target === undefined) return null;
  return at(Math.floor(value / 1000) + target * 60);
}

/** 1970-01-01 の 0 時からの秒（その時差の時計）の日時。暦の外なら null。 */
function at(total: number): Pick<Moment, "date" | "minutes" | "second"> | null {
  const day = Math.floor(total / 86400);
  const date = fromDays(day);
  const rest = total - day * 86400;
  return date === null ? null : { date, minutes: Math.floor(rest / 60), second: rest % 60 };
}

/** 読んだ日時。offset は値に書いてあった時差（分。無ければ undefined）。millisecond は小数の秒の上 3 桁。 */
export interface Moment {
  date: Civil;
  minutes: number;
  second: number;
  millisecond: number;
  offset: number | undefined;
}

/** `YYYY-MM-DD`、または `YYYY-MM-DDTHH:mm`（`:ss`・小数の秒・`Z` か `±HH:MM` を続けてよい）。読めなければ null。 */
export function parseMoment(value: string): Moment | null {
  const m = MOMENT.exec(value);
  if (m === null) return null;
  const date = civil(Number(m[1]), Number(m[2]), Number(m[3]));
  const hour = Number(m[4] ?? 0);
  const minute = Number(m[5] ?? 0);
  const second = Number(m[6] ?? 0);
  if (date === null || hour > 23 || minute > 59 || second > 59) return null;
  const own = m[8] === undefined ? undefined : offset(m[8]);
  if (own === null || m[8] === "UTC") return null;
  return { date, minutes: hour * 60 + minute, second, millisecond: Number((m[7] ?? "").padEnd(3, "0").slice(0, 3)), offset: own };
}

function offset(zone: string): number | null {
  if (zone === "Z" || zone === "UTC") return 0;
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(zone);
  if (m === null || Number(m[2]) > 23 || Number(m[3]) > 59) return null;
  return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]));
}

function civil(year: number, month: number, day: number): Civil | null {
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = month === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(month) ? 30 : 31;
  return day <= days ? { year, month, day } : null;
}

/** 1970-01-01 からの日数（H. Hinnant の days_from_civil）。 */
export function daysFrom({ year, month, day }: Civil): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function fromDays(days: number): Civil | null {
  const z = days + 719468;
  if (z < 0) return null;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return civil(yoe + era * 400 + (month <= 2 ? 1 : 0), month, day);
}

/** 書式を、そのまま出す文字と、続けて書いた字の並びにする。空・閉じていない `'` は null（使える字と数は呼ぶ側が見る）。 */
export function patternTokens(pattern: string): PatternToken[] | null {
  const parts = pattern.match(/''|'(?:[^']|'')+'|([A-Za-z])\1*|[^]/gu);
  if (parts === null || parts.includes("'")) return null;
  return parts.map((part) => {
    if (part === "''") return "'";
    if (part.startsWith("'")) return part.slice(1, -1).replaceAll("''", "'");
    return /^[A-Za-z]/.test(part) ? { letter: part.charAt(0), count: part.length } : part;
  });
}

const pad = (n: number, width: number) => String(n).padStart(width, "0");

function render(tokens: readonly PatternToken[], date: Civil, hour: number, minute: number, second: number, lang: DateLanguage): string {
  // 曜日（0 が日曜）。1970-01-01 は木曜。
  const weekday = (((daysFrom(date) + 4) % 7) + 7) % 7;
  const words = DATE_WORDS[lang];
  return tokens
    .map((t) => {
      if (typeof t === "string") return t;
      const n = t.count;
      switch (t.letter) {
        case "y":
          return n === 2 ? pad(date.year % 100, 2) : pad(date.year, n);
        case "M":
          return n <= 2 ? pad(date.month, n) : ((n === 4 ? words.longMonths : words.months)[date.month - 1] ?? "");
        case "d":
          return pad(date.day, n);
        case "E":
          return (n === 4 ? words.longWeekdays : words.weekdays)[weekday] ?? "";
        case "H":
          return pad(hour, n);
        case "h":
          return pad(hour % 12 === 0 ? 12 : hour % 12, n);
        case "m":
          return pad(minute, n);
        case "s":
          return pad(second, n);
        default:
          return words.half[hour < 12 ? 0 : 1];
      }
    })
    .join("");
}
