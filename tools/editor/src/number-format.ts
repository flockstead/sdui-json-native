// 数値・金額の整形（仕様 5.4 節の formatNumber・formatCurrency）。コアの SduiNumberFormat と同じ規則で、見本の評価器が使う。
// JavaScript の Number#toString は、コアの JsonNumberFormat.canonical と同じ最短の表記（指数表記の境目も同じ）。
import type { Json } from "./json.ts";

const MAX_FRACTION = 20;

/** 通貨の記号と小数の桁数。ここに無い ISO 4217 のコードは、コードと空白を前に付け、小数 2 桁で出す。 */
const CURRENCIES: Readonly<Record<string, readonly [string, number]>> = {
  JPY: ["¥", 0],
  USD: ["$", 2],
  EUR: ["€", 2],
  GBP: ["£", 2],
  KRW: ["₩", 0],
  CNY: ["CN¥", 2],
};

/** `formatNumber(x)`・`formatNumber(x, 小数の桁数)`。読めない引数は null。 */
export function formatNumber(args: readonly Json[]): Json {
  const [x, f] = args;
  if ((args.length !== 1 && args.length !== 2) || typeof x !== "number" || !Number.isFinite(x)) return null;
  const fraction = args.length === 2 ? digitsCount(f ?? null) : undefined;
  if (fraction === null) return null;
  const [negative, body] = format(x, fraction);
  return (negative ? "-" : "") + body;
}

/** `formatCurrency(x, 通貨のコード)`。コードは ASCII の大文字 3 文字。 */
export function formatCurrency(args: readonly Json[]): Json {
  const [x, code] = args;
  if (args.length !== 2 || typeof x !== "number" || !Number.isFinite(x) || typeof code !== "string" || !/^[A-Z]{3}$/.test(code)) return null;
  const known = Object.hasOwn(CURRENCIES, code) ? CURRENCIES[code] : undefined;
  const [negative, body] = format(x, known?.[1] ?? 2);
  return (negative ? "-" : "") + (known?.[0] ?? `${code} `) + body;
}

/**
 * `round`・`floor`・`ceil`（`x`、小数の桁数）: formatNumber と同じく、最短の 10 進表記の桁で丸めた数（桁数の既定は 0）。
 * up は、残す桁の末尾を絶対値で 1 つ増やすか（負の数か、捨てる最初の桁、捨てる桁に 0 でないものがあるか）。0 になった値は -0 にしない。
 */
function rounded(args: readonly Json[], up: (negative: boolean, first: number, rest: boolean) => boolean): Json {
  const [x, f] = args;
  if ((args.length !== 1 && args.length !== 2) || typeof x !== "number" || !Number.isFinite(x)) return null;
  const fraction = args.length === 2 ? digitsCount(f ?? null) : 0;
  if (fraction === null) return null;
  const { negative, digits, point } = decimal(x);
  // 残す桁の数。負なら、捨てる最初の桁は（書いていない）0。
  const keep = point + fraction;
  if (keep >= digits.length) return x === 0 ? 0 : x;
  const whole = [0, ...digits.slice(0, Math.max(keep, 0))];
  const first = keep < 0 ? 0 : (digits[keep] ?? 0);
  if (up(negative, first, digits.slice(Math.max(keep, 0)).some((d) => d !== 0))) increment(whole, []);
  if (whole.every((d) => d === 0)) return 0;
  const n = Number(`${negative ? "-" : ""}${whole.join("")}e-${fraction}`);
  return Number.isFinite(n) ? n : null;
}

export const round = (args: readonly Json[]): Json => rounded(args, (_, first) => first >= 5);
export const floor = (args: readonly Json[]): Json => rounded(args, (negative, _, rest) => negative && rest);
export const ceil = (args: readonly Json[]): Json => rounded(args, (negative, _, rest) => !negative && rest);

function digitsCount(v: Json): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_FRACTION ? v : null;
}

/** 最短の 10 進表記を、符号・数字の並び・小数点の位置（数字の並びの頭から数えた位置）にする。 */
function decimal(x: number): { negative: boolean; digits: number[]; point: number } {
  const s = Object.is(x, -0) ? "0" : String(x);
  const negative = s.startsWith("-");
  let rest = negative ? s.slice(1) : s;
  let exponent = 0;
  const e = rest.indexOf("e");
  if (e >= 0) {
    exponent = Number(rest.slice(e + 1));
    rest = rest.slice(0, e);
  }
  const dot = rest.indexOf(".");
  const digits = [...rest.replace(".", "")].map(Number);
  return { negative, digits, point: (dot >= 0 ? dot : digits.length) + exponent };
}

/** 符号と、符号を除いた整形した文字。fraction が無ければ、最短の表記の桁をそのまま出す。四捨五入（0 から遠い方へ）。 */
function format(x: number, fraction: number | undefined): [boolean, string] {
  const { negative, digits, point } = decimal(x);
  let whole: number[];
  let frac: number[];
  if (point <= 0) {
    whole = [0];
    frac = [...Array<number>(-point).fill(0), ...digits];
  } else if (point >= digits.length) {
    whole = [...digits, ...Array<number>(point - digits.length).fill(0)];
    frac = [];
  } else {
    whole = digits.slice(0, point);
    frac = digits.slice(point);
  }
  if (fraction !== undefined) {
    if (frac.length > fraction) {
      const up = (frac[fraction] ?? 0) >= 5;
      frac = frac.slice(0, fraction);
      if (up) increment(whole, frac);
    } else {
      frac = [...frac, ...Array<number>(fraction - frac.length).fill(0)];
    }
  }
  while (whole.length > 1 && whole[0] === 0) whole.shift();
  const zero = whole.every((d) => d === 0) && frac.every((d) => d === 0);
  const w = whole.join("");
  const grouped = w.replace(/\B(?=(\d{3})+$)/g, ",");
  return [negative && !zero, frac.length > 0 ? `${grouped}.${frac.join("")}` : grouped];
}

function increment(whole: number[], frac: number[]): void {
  for (let i = frac.length - 1; i >= 0; i--) {
    if ((frac[i] ?? 0) < 9) {
      frac[i] = (frac[i] ?? 0) + 1;
      return;
    }
    frac[i] = 0;
  }
  for (let j = whole.length - 1; j >= 0; j--) {
    if ((whole[j] ?? 0) < 9) {
      whole[j] = (whole[j] ?? 0) + 1;
      return;
    }
    whole[j] = 0;
  }
  whole.unshift(1);
}

/** `min`・`max`（2 つ以上の数）: いちばん小さい・大きい数。有限の数でないものがあれば null。0 は 0（-0 にしない）。 */
const extreme = (args: readonly Json[], choose: (...numbers: number[]) => number): Json =>
  args.length >= 2 && args.every((v) => typeof v === "number" && Number.isFinite(v)) ? choose(...(args as number[])) + 0 : null;
export const min = (args: readonly Json[]): Json => extreme(args, Math.min);
export const max = (args: readonly Json[]): Json => extreme(args, Math.max);
