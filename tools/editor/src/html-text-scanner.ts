// `html` の見本（html-text.ts）が読む HTML の字句: 文字とタグに分ける。コアの `SduiHtmlScanner` を写したもの。React に触れない。

import { namedReference, numberedReference } from "./html-text-entities.ts";

/** `&` から `;` までの長さの上限。 */
const MAX_REFERENCE = 32;

/** 中を文字のまま読み、丸ごと捨てるタグ。 */
const RAW = new Set(["script", "style", "title", "textarea", "iframe", "noembed", "noframes", "xmp"]);
/** 中のタグごと捨てるタグ。 */
const DROPPED = new Set(["svg", "math", "template", "object", "applet", "select", "datalist", "video", "audio", "canvas"]);
/** 中身を持たないタグ（`br`・`hr`・`img` は別に読む）。 */
const VOID = new Set(["meta", "link", "input", "wbr", "col", "area", "base", "embed", "param", "source", "track"]);

const isLetter = (c: string | undefined): boolean => c !== undefined && /^[a-zA-Z]$/.test(c);
/** HTML の空白（全角の空白・改行しない空白は文字のまま残す）。 */
export const isWhite = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f";
export const lower = (text: string): string => text.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** タグ 1 つ。`isClosing` は `</…>`。 */
export interface HtmlTag {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly isClosing: boolean;
}

/** HTML の文字を前から読み、文字とタグに分ける。コメントと、中身を出さないタグは読み飛ばす。 */
export class HtmlScanner {
  readonly #cps: readonly string[];
  /** 次に読む位置。 */
  #p = 0;

  constructor(cps: readonly string[]) {
    this.#cps = cps;
  }

  get isAtEnd(): boolean {
    return this.#p >= this.#cps.length;
  }

  /** 今の `<` が、文字でなく、タグかコメントの始まりか。 */
  get startsMarkup(): boolean {
    const next = this.#cps[this.#p + 1];
    return this.#cps[this.#p] === "<" && (isLetter(next) || next === "/" || next === "!" || next === "?");
  }

  /** 最後に読んだ 2 文字が、文字のまま書いた CRLF か。 */
  get endsWithCrlf(): boolean {
    return this.#cps[this.#p - 1] === "\n" && this.#cps[this.#p - 2] === "\r";
  }

  /** 文字を 1 つ読む（文字参照は、指す文字にする）。`end` は読んでよい終わり。 */
  character(end = this.#cps.length): string {
    return this.#cps[this.#p] === "&" ? this.#reference(end) : (this.#cps[this.#p++] ?? "");
  }

  /** タグかコメントを 1 つ読む（`startsMarkup` のときに呼ぶ）。中身を出さないもの・閉じていないタグは null。 */
  markup(): HtmlTag | null {
    const isClosing = this.#cps[this.#p + 1] === "/";
    if (!isLetter(this.#cps[this.#p + (isClosing ? 2 : 1)])) {
      this.#skipDeclaration();
      return null;
    }
    this.#p += isClosing ? 2 : 1;
    const name = this.#name();
    const attributes = this.#attributes();
    if (attributes === null) return null;
    if (isClosing) return { name, attributes, isClosing };
    if (RAW.has(name)) this.#skipRaw(name);
    else if (DROPPED.has(name)) {
      if (this.#cps[this.#p - 2] !== "/") this.#skipNested(name);
    } else if (!VOID.has(name)) return { name, attributes, isClosing };
    return null;
  }

  /** コメントか、`<!…>`・`<?…>`・`</…>` を読み飛ばす。 */
  #skipDeclaration(): void {
    const cps = this.#cps;
    if (cps[this.#p + 1] !== "!" || cps[this.#p + 2] !== "-" || cps[this.#p + 3] !== "-") return this.#skipTag();
    let q = this.#p + 2;
    while (q < cps.length && !(cps[q] === "-" && cps[q + 1] === "-" && cps[q + 2] === ">")) q++;
    this.#p = Math.min(q + 3, cps.length);
  }

  #skipTag(): void {
    while (this.#p < this.#cps.length && this.#cps[this.#p] !== ">") this.#p++;
    if (this.#p < this.#cps.length) this.#p++;
  }

  /** 今の所から始まる `&…;` を読んで進める。文字参照でなければ `&` だけを進める。`end` は読んでよい終わり。 */
  #reference(end: number): string {
    const cps = this.#cps;
    let q = this.#p + 1;
    const limit = Math.min(end, this.#p + MAX_REFERENCE);
    while (q < limit && /^[a-zA-Z0-9#]$/.test(cps[q] ?? "")) q++;
    if (q < limit && cps[q] === ";") {
      const name = cps.slice(this.#p + 1, q).join("");
      const hex = /^#[xX]([0-9a-fA-F]+)$/.exec(name)?.[1];
      const decimal = /^#([0-9]+)$/.exec(name)?.[1];
      const found =
        hex !== undefined
          ? numberedReference(Number.parseInt(hex, 16))
          : decimal !== undefined
            ? numberedReference(Number.parseInt(decimal, 10))
            : namedReference(name);
      if (found !== undefined) {
        this.#p = q + 1;
        return String.fromCodePoint(found);
      }
    }
    this.#p++;
    return "&";
  }

  #name(): string {
    const from = this.#p;
    while (this.#p < this.#cps.length && !isWhite(this.#cps[this.#p]) && this.#cps[this.#p] !== "/" && this.#cps[this.#p] !== ">") this.#p++;
    return lower(this.#cps.slice(from, this.#p).join(""));
  }

  /** タグの名前の後から `>` までの属性。同じ名前は先のもの。閉じていなければ（文の終わりまで来たら）null。 */
  #attributes(): Map<string, string> | null {
    const cps = this.#cps;
    const out = new Map<string, string>();
    const skipWhite = () => {
      while (isWhite(cps[this.#p])) this.#p++;
    };
    for (;;) {
      while (isWhite(cps[this.#p]) || cps[this.#p] === "/") this.#p++;
      if (this.#p >= cps.length) return null;
      if (cps[this.#p] === ">") {
        this.#p++;
        return out;
      }
      const from = this.#p++; // 先頭の `=` も名前の文字（HTML の決まり）。
      while (this.#p < cps.length && !isWhite(cps[this.#p]) && !["/", ">", "="].includes(cps[this.#p] ?? "")) this.#p++;
      const name = lower(cps.slice(from, this.#p).join(""));
      skipWhite();
      let value = "";
      if (cps[this.#p] === "=") {
        this.#p++;
        skipWhite();
        const quote = cps[this.#p];
        if (quote === '"' || quote === "'") {
          const end = cps.indexOf(quote, ++this.#p);
          if (end < 0) {
            this.#p = cps.length;
            return null;
          }
          value = this.#value(end);
          this.#p = end + 1;
        } else {
          let end = this.#p;
          while (end < cps.length && !isWhite(cps[end]) && cps[end] !== ">") end++;
          value = this.#value(end);
        }
      }
      if (!out.has(name)) out.set(name, value);
    }
  }

  /** `end` までの属性の値（文字参照を読む）。 */
  #value(end: number): string {
    let s = "";
    while (this.#p < end) s += this.character(end);
    return s;
  }

  /** `</name` まで（中は文字のまま）捨てる。閉じが無ければ最後まで。 */
  #skipRaw(name: string): void {
    const cps = this.#cps;
    for (; this.#p < cps.length; this.#p++) {
      if (cps[this.#p] !== "<" || cps[this.#p + 1] !== "/") continue;
      const end = this.#p + 2 + name.length;
      if (end > cps.length || lower(cps.slice(this.#p + 2, end).join("")) !== name) continue;
      if (end < cps.length && !isWhite(cps[end]) && cps[end] !== "/" && cps[end] !== ">") continue;
      this.#p = end;
      this.#skipTag();
      return;
    }
  }

  /** 同じ名前の入れ子を数えて、対の閉じまで捨てる。閉じが無ければ最後まで。 */
  #skipNested(name: string): void {
    const cps = this.#cps;
    let depth = 1;
    while (this.#p < cps.length && depth > 0) {
      if (cps[this.#p] !== "<") {
        this.#p++;
        continue;
      }
      const end = cps[this.#p + 1] === "/";
      if (isLetter(cps[this.#p + (end ? 2 : 1)])) {
        this.#p += end ? 2 : 1;
        const inner = this.#name();
        if (this.#attributes() === null) return;
        if (inner === name) {
          if (end) depth--;
          else if (cps[this.#p - 2] !== "/") depth++;
        } else if (!end && RAW.has(inner)) this.#skipRaw(inner);
      } else if (cps[this.#p + 1] === "!") this.#skipDeclaration();
      else this.#p++;
    }
  }
}
