// 知らせを押して部品を選んだあと、右の欄の「直す欄」までカーソルを運ぶ（部品だけ選ぶと、長い欄のどこを直すのかを自分で探すことになる）。
// どの欄かを決める所（fixTarget）は、欄の様子だけを受け取る純粋な関数。

import { afterPaint, focusAndSelect, scrollInPanel } from "./dom-refs.ts";
import { COPY_SUFFIX } from "./copy-suffix.ts";
import { isPlaceholderText } from "./placeholders.ts";
import { isTemplateText } from "./templates.ts";
import { NEW_SCREEN_TITLE } from "./workspace.ts";

/** 直す欄の種類。tap: タップしたときの動きを足す。route: 移る画面を選ぶ。opened: もう選んである移る画面を変える（「タップしたとき」の初めの選ぶ欄）。words: 文字を書く。media: 写真・動画を選ぶ。
 * step: 手順の中の、書いていない欄。content・size・spoken: 「内容」「サイズ」「読み上げの名前」の欄。note: 右の欄に出ている知らせの、直すボタン。top: いちばん上の文字の欄。date: 日時。 */
export type Fix = "tap" | "route" | "opened" | "words" | "media" | Spot;
type Spot = "step" | "content" | "size" | "spoken" | "note" | "top" | "date";

/** 決まった場所にある欄。前にあるものほど先に探す。 */
const SPOTS: Readonly<Record<Spot, readonly string[]>> = {
  step: ['[aria-invalid="true"]', "input, textarea, select"],
  content: [':is([aria-label="選べるもの"], [aria-label="並べるもの"]) :is(input, textarea, button)', 'section[aria-label="内容"] :is(input, textarea)', 'section[aria-label="内容"] button'],
  size: ['section[aria-label="サイズ"] :is(select, input)'],
  spoken: ['section[aria-label="読み上げの名前"] input'],
  note: ['[role="status"] ~ button, [role="status"] ~ * button', '[aria-invalid="true"]'],
  top: [':is(textarea, input:not([type]), input[type="text"])'],
  date: ['input[type="datetime-local"]'],
};
const ROWS = ':is([aria-label="選べるもの"], [aria-label="並べるもの"], .sheet-cells) :is(input, textarea)';
const TAP_TAB: ReadonlySet<Fix> = new Set(["tap", "route", "opened", "step"]);

/** 欄の決まっていない知らせの、行き先。場所（JSON Pointer）が手順の中なら、手順の欄。 */
export const fixAt = (pointer: string): Fix => (/\/on[A-Z]\w*(\/|$)/.test(pointer) ? "step" : "note");

/** 右の欄の 1 つの欄の様子。text: 文字の欄の値、選ぶ欄なら今選んでいるものの呼び名。 */
export interface FieldLook {
  kind: "input" | "select" | "pick" | "steps";
  text: string;
  hint: string;
}

/** まだ選んでいない欄に出す文字。 */
const UNCHOSEN = "まだ選んでいません";
/** 文字を書く欄ではないもの（色・写真の URL・数）の薄い文字。 */
const NOT_WORDS = /^#|URL|標準|指定なし|^\d/;

/** 置いたとき・作ったとき・複製したときのままの文字か。 */
const isUntouched = (text: string): boolean => isPlaceholderText(text) || text === NEW_SCREEN_TITLE || text.endsWith(COPY_SUFFIX);

/** 上の帯の中の場所（JSON Pointer）なら、右の欄の「画面の上の帯」の欄の名前（showBarField に渡す）。 */
export function barFieldAt(pointer: string): string | null {
  if (pointer.startsWith("/navigation/title")) return "title";
  const button = /^\/navigation\/(actions|leadingActions)\/(\d+)/.exec(pointer);
  return button === null ? null : `${button[1]} ${button[2]}`;
}

/** [fields]（上から順）のうち、直す欄の番号。見つからなければ null。 */
export function fixTarget(fix: Exclude<Fix, Spot>, fields: readonly FieldLook[]): number | null {
  const first = (test: (field: FieldLook) => boolean): number | null => {
    const i = fields.findIndex(test);
    return i < 0 ? null : i;
  };
  switch (fix) {
    case "tap":
      return first(({ kind }) => kind === "steps");
    case "route":
      return first(({ kind, text }) => kind === "select" && (text.includes(UNCHOSEN) || text === "画面を選ぶ…"));
    case "opened":
      return first(({ kind }) => kind === "select" || kind === "steps");
    case "words":
      // 置いたままの文字 → 空の文字 → 初めの文字の欄（部品の種類や大きさで見分ける見本の文字は、値だけでは分からない）。
      return first(({ kind, text }) => kind === "input" && isUntouched(text)) ?? first(({ kind, text, hint }) => kind === "input" && text.trim() === "" && !hint.includes(UNCHOSEN) && !NOT_WORDS.test(hint)) ?? first(({ kind, hint }) => kind === "input" && !hint.includes(UNCHOSEN) && !NOT_WORDS.test(hint));
    case "media": {
      const field = first(({ kind, text, hint }) => kind === "input" && text.trim() === "" && hint.includes(UNCHOSEN));
      // 店の写真を選ぶボタンが欄のすぐ後にあれば、そちら（URL を打つ人はほとんどいない）。
      return field !== null && fields[field + 1]?.kind === "pick" ? field + 1 : field;
    }
  }
}

/** 数の欄は、直す欄にしない。 */
const FIELDS = '.inspector :is(textarea, select, input:not([type]), input[type="text"], [data-pick]):not([inputmode="decimal"])';

function lookOf(element: Element): FieldLook {
  if (element instanceof HTMLSelectElement) return { kind: element.dataset.kind === "steps" ? "steps" : "select", text: element.selectedOptions[0]?.text ?? "", hint: "" };
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return { kind: "input", text: element.value, hint: element.placeholder };
  return { kind: "pick", text: "", hint: "" };
}

function fieldFor(fix: Fix): HTMLElement | undefined {
  const seen = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => element.checkVisibility() && !element.matches(":disabled"));
  if (Object.hasOwn(SPOTS, fix)) {
    const panel = document.querySelector(".inspector");
    const found = SPOTS[fix as Spot].flatMap(seen).filter((element) => panel?.contains(element));
    // 一覧・表では、まだ書いていない欄を先に。
    return found.find((element) => element.matches(ROWS) && (element as HTMLInputElement).value === "") ?? found[0];
  }
  const elements = seen(FIELDS);
  return elements[fixTarget(fix as Exclude<Fix, Spot>, elements.map(lookOf)) ?? -1];
}

/** 押したら中を全部選ぶ文字か（置いたときのままの見本の文字。消さずに、続けて打てば置き換わる）。 */
export const replacesWhole = (text: string): boolean => isUntouched(text) || isTemplateText(text);

/** 右の欄の、置いたときのままの文字の欄に入ったら、中を全部選ぶ。押したときはカーソルを置いた後に選ぶ。 */
export function selectSample(field: EventTarget | null): void {
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || field.closest(".inspector") === null || !replacesWhole(field.value)) return;
  afterPaint(() => document.activeElement === field && field.selectionStart === field.selectionEnd && replacesWhole(field.value) && field.select());
}

/** 部品を足した直後に選んだ欄か（中が全部選ばれたまま）。まだ何も打っていないので、↑↓ などは部品に使う。 */
export function isFresh(target: EventTarget | null): target is HTMLInputElement | HTMLTextAreaElement {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return false;
  return target.dataset.fresh === target.value && target.selectionStart === 0 && target.selectionEnd === target.value.length;
}

/** 選んだ部品の、直す欄へカーソルを移す。[fresh] は、部品を足した直後か。選び直した後に描かれる欄を待つ。 */
export function showFix(fix: Fix, fresh = false): void {
  afterPaint(() => {
    // コンポーネントにはタブが無い（行き先の欄も同じ所に出る）。
    document.querySelector<HTMLElement>(`.inspector [data-tab="${TAP_TAB.has(fix) ? "prototype" : "design"}"]`)?.click();
    afterPaint(() => {
      const field = fieldFor(fix);
      if (field === undefined) return;
      scrollInPanel(field);
      // 置いたときのままの文字は、続けて打てば置き換わる。
      focusAndSelect(field, { focusVisible: true, preventScroll: true } as FocusOptions);
      if (fresh && "value" in field) field.dataset.fresh = String(field.value);
    });
  });
}
