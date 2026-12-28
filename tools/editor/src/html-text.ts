// `html`（仕様 13.7.1 節）の見本: HTML の文字列を、`markdown` と同じかたまりと部分の並びにする。
// コアの `SduiHtml` を写したもので、共有の表（schema/samples/components/html.json）で同じ結果になることを確かめる。
// 画面の DOM に流し込まない（スクリプトを動かさず、端末と同じ読み方で描くため）。React に触れない（Node のテストで確かめる）。

import { MAX_TABLE_COLUMNS, orderedRows, placeCells, type TableRow, type TableSection } from "./html-table.ts";
import { HtmlScanner, type HtmlTag, isWhite, lower } from "./html-text-scanner.ts";
import { address, alignOf, type HtmlAlign, integer, linkOf, pixels, stylePixels, trimmed } from "./html-text-values.ts";
import { MAX_INLINE_SPANS } from "./inline-markdown.ts";

/** 読む長さの上限（コードポイント）。 */
export const MAX_HTML_LENGTH = 50_000;
const MAX_DEPTH = 256;
const MAX_INDENT = 8;
/** 画像の枠の幅 ÷ 高さの上限（逆数が下限）。 */
const MAX_ASPECT_RATIO = 20;

/** 読んだ部分 1 つ。見た目の指定の無いものは undefined。 */
export interface HtmlSpan {
  text: string;
  bold?: true;
  italic?: true;
  strike?: true;
  underline?: true;
  code?: true;
  /** リンクの URL（押すとノードの onLink に link として渡る）。 */
  link?: string;
}

/** 表のマス。`row`・`column` は 0 から。`align` は書いていなければ null（ノードの textAlign）。 */
export interface HtmlTableCell {
  row: number;
  column: number;
  rowSpan: number;
  columnSpan: number;
  header: boolean;
  align: HtmlAlign | null;
  spans: HtmlSpan[];
}

/** 字下げを除いたかたまり。 */
type Body =
  | { kind: "paragraph"; spans: HtmlSpan[] }
  | { kind: "heading"; level: number; spans: HtmlSpan[] }
  | { kind: "list"; ordered: boolean; start: number; items: HtmlSpan[][] }
  | { kind: "code"; text: string }
  | { kind: "divider" }
  | { kind: "image"; url: string; alt: string | null; width: number | null; height: number | null; aspectRatio: number; link: string | null }
  | { kind: "table"; columnCount: number; rowCount: number; cells: HtmlTableCell[] };
/** 読んだかたまり 1 つ。`indent` は字下げの段（0 なら字下げなし）。 */
export type HtmlBlock = { indent: number } & Body;

/** 前後で段落を切るタグ。 */
const BLOCKS = new Set(
  (
    "p div section article header footer main nav aside figure figcaption address blockquote ul ol li menu dl dt dd pre h1 h2 h3 h4 h5 h6 " +
    "hgroup fieldset legend form details summary center table caption thead tbody tfoot tr td th html head body"
  ).split(" "),
);
const LISTS = new Set(["ul", "ol", "menu"]);
const NONE: ReadonlySet<string> = new Set();
/** 閉じを省けるタグ（開いたままの closes を閉じる）と、さかのぼって探すのをやめるタグ（stops）。 */
const IMPLIED: ReadonlyMap<string, { closes: ReadonlySet<string>; stops: ReadonlySet<string> }> = new Map([
  ["li", { closes: new Set(["li"]), stops: LISTS }],
  ["dt", { closes: new Set(["dt", "dd"]), stops: new Set(["dl"]) }],
  ["dd", { closes: new Set(["dt", "dd"]), stops: new Set(["dl"]) }],
]);
/** 表の区切りのタグ。 */
const SECTIONS: ReadonlyMap<string, TableSection> = new Map([
  ["thead", "head"],
  ["tbody", "body"],
  ["tfoot", "foot"],
]);
const CELL_TAGS = ["td", "th", "caption"];
const ROW_TAGS = ["tr", ...CELL_TAGS];
/** 表のタグと、開いたときに閉じるタグ（いちばん内側の表の中の、開いたままのものを全部）。`table` は何も閉じない。 */
const TABLE_CLOSES: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ["table", NONE],
  ...CELL_TAGS.map((t) => [t, new Set(CELL_TAGS)] as const),
  ["tr", new Set(ROW_TAGS)],
  ...[...SECTIONS.keys()].map((t) => [t, new Set([...SECTIONS.keys(), ...ROW_TAGS])] as const),
]);
const TABLE_ONLY: ReadonlySet<string> = new Set(["table"]);
/** 表のタグでない閉じ・閉じの省略が、越えて探さないタグ（マスの中から外のタグを閉じない）。 */
const TABLE_SCOPE: readonly string[] = ["table", ...CELL_TAGS];
const MARKS: ReadonlyMap<string, Omit<HtmlSpan, "text">> = new Map<string, Omit<HtmlSpan, "text">>([
  ...["b", "strong", "th"].map((t) => [t, { bold: true }] as const),
  ...["i", "em", "cite", "dfn", "var"].map((t) => [t, { italic: true }] as const),
  ...["s", "strike", "del"].map((t) => [t, { strike: true }] as const),
  ...["u", "ins"].map((t) => [t, { underline: true }] as const),
  ...["code", "kbd", "samp", "tt"].map((t) => [t, { code: true }] as const),
]);

type Look = Omit<HtmlSpan, "text">;

/** 開いたままのタグ。`before` は開く前の様子。 */
interface Frame {
  name: string;
  block: boolean;
  before: State;
}

/** タグ `name` の中の文字の見た目。`link` は `a` のときだけ使う。 */
function dressed(look: Look, name: string, link: string | undefined): Look {
  if (name !== "a") return { ...look, ...MARKS.get(name) };
  const { link: _, ...rest } = look;
  return link === undefined ? rest : { ...rest, link };
}
interface ListState {
  ordered: boolean;
  next: number;
}
interface Item {
  list: ListState;
  number: number;
  level: number;
  used: boolean;
}
/** 今いる所。タグを閉じると開く前のものに戻す。 */
interface State {
  look: Look;
  heading: number;
  pre: boolean;
  level: number;
  list: ListState | null;
  item: Item | null;
  table: TableDraft | null;
  section: TableSection;
  /** `tr` に書いた揃え。 */
  rowAlign: HtmlAlign | null;
  cell: CellDraft | null;
}
/** 読んだかたまりの置き場所（文書か、表のマス・表の外に出す文字）。 */
type Sink = { level: number; block: Body | ListDraft }[];
interface CellDraft {
  columnSpan: number;
  rowSpan: number;
  header: boolean;
  align: HtmlAlign | null;
  blocks: Sink;
}
/** 読んでいる表。 */
interface TableDraft {
  /** 並べるための表（`role`）で、表にしない。 */
  plain: boolean;
  rows: TableRow<CellDraft>[];
  /** 今の区切りの番号。区切りのタグを開く・閉じるたびに進める。 */
  group: number;
  /** 今の行。`tr` の外のマスは 1 行にまとめる。 */
  row: TableRow<CellDraft> | null;
  /** `caption` と、マスの外の文字。表の前に出す。 */
  loose: Sink;
}
/** 作りかけの箇条書き（ほかのかたまりはすぐ作る）。 */
interface ListDraft {
  list: ListState;
  start: number;
  items: HtmlSpan[][];
}

const sameLook = (a: Look, b: Look): boolean =>
  a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.underline === b.underline && a.code === b.code && a.link === b.link;

const isHeading = (name: string): boolean => /^h[1-6]$/.test(name);

/** HTML の文字列を読む（長さの上限を超えた分は捨てる）。 */
export function readHtml(text: string): HtmlBlock[] {
  return new Parser(new HtmlScanner(Array.from(text).slice(0, MAX_HTML_LENGTH))).parse();
}

class Parser {
  readonly #scanner: HtmlScanner;
  #state: State = { look: {}, heading: 0, pre: false, level: 0, list: null, item: null, table: null, section: "body", rowAlign: null, cell: null };
  readonly #frames: Frame[] = [];
  readonly #out: Sink = [];
  /** 今のかたまりの文字。 */
  #runs: { look: Look; text: string }[] = [];
  #last: string | null = null;
  /** 空白の並びの見た目（次の文字の前に、空白 1 つにして置く）。 */
  #space: Look | null = null;
  /** 今の置き場所の最後が項目で、まだほかのかたまりを挟んでいないときの、その項目。 */
  #openItem: Item | null = null;
  /** `pre` の直後の改行 1 つ（CRLF も 1 つ）を捨てるか。`#droppedReturn` は、その CR だけを捨てた後。 */
  #dropsNewline = false;
  #droppedReturn = false;
  /** `ul`・`ol` の外の `li` が使う箇条書き。 */
  readonly #orphans: ListState = { ordered: false, next: 1 };

  constructor(scanner: HtmlScanner) {
    this.#scanner = scanner;
  }

  parse(): HtmlBlock[] {
    const scanner = this.#scanner;
    while (!scanner.isAtEnd) {
      if (!scanner.startsMarkup) {
        this.#text(scanner.character());
        continue;
      }
      const tag = scanner.markup();
      if (tag !== null) this.#tag(tag);
    }
    while (this.#frames.length > 0) this.#pop();
    this.#flush();
    return this.#out.map(({ level, block }) =>
      "list" in block
        ? { indent: level, kind: "list", ordered: block.list.ordered, start: block.list.ordered ? block.start : 0, items: block.items.map(joined) }
        : { ...block, indent: level },
    );
  }

  // ---- タグ ----

  #tag({ name, attributes, isClosing }: HtmlTag): void {
    if (name === "br") this.#lineBreak();
    else if (isClosing) this.#closeTag(name);
    else if (name === "hr") {
      this.#closeParagraph();
      this.#flush();
      this.#emit(this.#state.level, { kind: "divider" });
    } else if (name === "img") this.#image(attributes);
    else this.#open(name, attributes);
  }

  #closeTag(name: string): void {
    // 開いていない p の閉じも、段落を切る（ブラウザは空の段落を作る）。
    if (name === "p" && !this.#frames.some((frame) => frame.name === "p")) this.#flush();
    else this.#close((n) => n === name || (isHeading(name) && isHeading(n)), scoped(name, IMPLIED.get(name)?.stops ?? NONE));
  }

  #open(name: string, attributes: ReadonlyMap<string, string>): void {
    const block = BLOCKS.has(name);
    if (block) this.#closeParagraph();
    const implied = IMPLIED.get(name);
    if (implied !== undefined) this.#close((n) => implied.closes.has(n), scoped(name, implied.stops));
    const part = TABLE_CLOSES.get(name) ?? NONE;
    while (part.size > 0 && this.#close((n) => part.has(n), TABLE_ONLY));
    if (name === "a") this.#close((n) => n === "a", scoped(name, NONE));
    if (block) this.#flush();
    const before = this.#state;
    const next: State = { ...before };
    next.look = dressed(before.look, name, linkOf(attributes.get("href")));
    if (isHeading(name)) next.heading = Number(name[1]);
    else if (name === "pre") {
      next.pre = true;
      this.#dropsNewline = true;
    } else if (name === "blockquote" || name === "dd") next.level = deeper(before.level);
    else if (LISTS.has(name)) {
      // 項目に入れずに、箇条書きのすぐ中に書いた箇条書きも 1 段下げる。
      if (before.list !== null && before.item === null) next.level = deeper(before.level);
      next.list = name === "ol" ? { ordered: true, next: integer(attributes.get("start")) ?? 1 } : { ordered: false, next: 1 };
      next.item = null;
    } else if (name === "li") {
      const list = before.list ?? this.#orphans;
      if (list.ordered) list.next = integer(attributes.get("value")) ?? list.next;
      next.item = { list, number: list.next++, level: before.level, used: false };
      next.level = deeper(before.level);
    }
    if (this.#frames.length >= MAX_DEPTH) return;
    if (TABLE_CLOSES.has(name)) this.#openTablePart(name, attributes, next);
    this.#frames.push({ name, block, before });
    this.#state = next;
  }

  /** 表のタグを開いた後の様子を `next` に書く。表の外の `tr`・`td` などは、段落を切るだけ。 */
  #openTablePart(name: string, attributes: ReadonlyMap<string, string>, next: State): void {
    if (name === "table") {
      const role = lower(trimmed(attributes.get("role") ?? ""));
      next.table = { plain: role === "presentation" || role === "none", rows: [], group: 0, row: null, loose: [] };
      next.section = "body";
      next.rowAlign = null;
      inside(next, null);
      return;
    }
    const table = next.table;
    if (table === null) return;
    const section = SECTIONS.get(name);
    if (section !== undefined) {
      next.section = section;
      table.group++;
      table.row = null;
    } else if (name === "tr") {
      next.rowAlign = alignOf(attributes);
      table.row = { section: next.section, group: table.group, cells: [] };
      table.rows.push(table.row);
    } else if (name !== "caption") {
      if (table.row === null) {
        table.row = { section: next.section, group: table.group, cells: [] };
        table.rows.push(table.row);
      }
      const rowSpan = integer(attributes.get("rowspan")) ?? 1;
      const cell: CellDraft = {
        columnSpan: Math.min(Math.max(integer(attributes.get("colspan")) ?? 1, 1), MAX_TABLE_COLUMNS),
        rowSpan: rowSpan < 0 ? 1 : rowSpan,
        header: name === "th",
        align: alignOf(attributes) ?? next.rowAlign,
        blocks: [],
      };
      table.row.cells.push(cell);
      inside(next, cell);
    }
  }

  /** 読み終えた表を、今の置き場所に置く。表にしない形なら、マスの中身を順に置く。 */
  #closeTable(table: TableDraft): void {
    const place = (sink: Sink) => {
      for (const { level, block } of sink) this.#emit(level, block);
    };
    place(table.loose);
    const rows = orderedRows(table.rows);
    const grid = table.plain ? null : placeCells(rows);
    const texts = new Map<CellDraft, HtmlSpan[]>();
    for (const row of rows) {
      for (const cell of row.cells) {
        const text = grid === null ? null : cellText(cell);
        if (text === null) {
          for (const { cells } of rows) for (const each of cells) place(each.blocks);
          return;
        }
        texts.set(cell, text);
      }
    }
    if (grid === null || [...texts.values()].every((text) => text.length === 0)) return;
    const cells = grid.cells.map(({ cell, ...at }) => ({ ...at, header: cell.header, align: cell.align, spans: joined(texts.get(cell) ?? []) }));
    this.#emit(this.#state.level, { kind: "table", columnCount: grid.columnCount, rowCount: grid.rowCount, cells });
  }

  /** 今の置き場所。 */
  get #sink(): Sink {
    const { cell, table } = this.#state;
    return cell?.blocks ?? table?.loose ?? this.#out;
  }

  /** 開いている `p` を閉じる（`p` の中に段落を切るタグは入らない）。中の飾りとリンクは、開いたまま次のかたまりへ引き継ぐ。 */
  #closeParagraph(): void {
    let i = this.#frames.length - 1;
    while (i >= 0 && this.#frames[i]?.block !== true) i--;
    if (this.#frames[i]?.name !== "p") return;
    this.#flush();
    this.#frames.splice(i, 1);
  }

  /** 上から探して最初に `matches` するタグまで閉じる（中に段落があれば、そのタグだけ）。`stops` に先に当たれば何もしない。閉じたか。 */
  #close(matches: (name: string) => boolean, stops: ReadonlySet<string>): boolean {
    for (let i = this.#frames.length - 1; i >= 0; i--) {
      const { name, block } = this.#frames[i] as Frame;
      if (matches(name)) {
        if (!block && this.#frames.slice(i).some((frame) => frame.block)) this.#unwrap(i);
        else this.#popTo(i);
        return true;
      }
      if (stops.has(name)) return false;
    }
    return false;
  }

  /** 文の中のタグ（`index` 番目）だけを閉じる。その中で開いたタグは、開いたままにする。 */
  #unwrap(index: number): void {
    let look = this.#frames.splice(index, 1)[0]?.before.look ?? {};
    for (const [i, frame] of this.#frames.entries()) {
      if (i < index) continue;
      const inside = (this.#frames[i + 1]?.before ?? this.#state).look;
      this.#frames[i] = { ...frame, before: { ...frame.before, look } };
      look = dressed(look, frame.name, inside.link);
    }
    this.#state = { ...this.#state, look };
  }

  #popTo(count: number): void {
    while (this.#frames.length > count) this.#pop();
  }

  #pop(): void {
    const frame = this.#frames.pop();
    if (frame === undefined) return;
    if (frame.block) this.#flush();
    const { table } = this.#state;
    this.#state = frame.before;
    if (table === null) return;
    if (frame.name === "table") this.#closeTable(table);
    else if (frame.name === "tr" || SECTIONS.has(frame.name)) {
      table.row = null;
      if (frame.name !== "tr") table.group++;
    }
  }

  // ---- 文字 ----

  #text(c: string): void {
    const { look, pre } = this.#state;
    if (pre) {
      const drops = (this.#dropsNewline && (c === "\n" || c === "\r")) || (this.#droppedReturn && c === "\n");
      this.#droppedReturn = this.#dropsNewline && c === "\r";
      this.#dropsNewline = false;
      if (drops) return;
      // CRLF と CR は改行 1 つ。
      if (c === "\r") this.#append("\n", look);
      else if (!(c === "\n" && this.#scanner.endsWithCrlf)) this.#append(c, look);
    } else if (isWhite(c)) this.#white();
    else {
      if (this.#space !== null && this.#last !== null && this.#last !== "\n") this.#append(" ", this.#space);
      this.#space = null;
      this.#append(c, look);
    }
  }

  #white(): void {
    this.#space ??= this.#state.look;
  }

  #lineBreak(): void {
    this.#space = null;
    this.#dropsNewline = false;
    // かたまりの頭の改行は描かない。
    if (this.#last !== null) this.#append("\n", this.#state.look);
  }

  #append(c: string, look: Look): void {
    const run = this.#runs.at(-1);
    if (run !== undefined && sameLook(run.look, look)) run.text += c;
    else this.#runs.push({ look, text: c });
    this.#last = c;
  }

  #image(attributes: ReadonlyMap<string, string>): void {
    const alt = (attributes.get("alt") ?? "")
      .split(/[ \t\n\r\f]/)
      .filter((word) => word !== "")
      .join(" ");
    const source = address(attributes.get("src") ?? "");
    // 遅れて読み込む画像は、本物の URL を data-src に持つ（src は無いか、仮の data:）。
    const url = (source === "" || source.startsWith("data:") ? address(attributes.get("data-src") ?? "") : "") || source;
    if (url === "") {
      for (const c of alt) this.#text(c);
      return;
    }
    const style = attributes.get("style");
    const wide = stylePixels(style, "width") ?? pixels(attributes.get("width"));
    const high = stylePixels(style, "height") ?? pixels(attributes.get("height"));
    // 計測用の 1×1・0×0 の画像は出さない。
    if (wide !== null && high !== null && wide <= 1 && high <= 1) return;
    const width = wide === 0 ? null : wide;
    const height = high === 0 ? null : high;
    this.#flush();
    const aspectRatio = width !== null && height !== null ? Math.min(Math.max(width / height, 1 / MAX_ASPECT_RATIO), MAX_ASPECT_RATIO) : 1.5;
    this.#emit(this.#state.level, { kind: "image", url, alt: alt === "" ? null : alt, width, height, aspectRatio, link: this.#state.look.link ?? null });
  }

  // ---- かたまり ----

  #emit(level: number, block: Body | ListDraft): void {
    this.#sink.push({ level, block });
    this.#openItem = null;
  }

  /** ためた文字を、今いる所に合ったかたまりにする。文字が無ければ何も作らない。 */
  #flush(): void {
    this.#space = null;
    const done = this.#runs;
    this.#runs = [];
    this.#last = null;
    const { pre, level, heading, item } = this.#state;
    if (pre) {
      const all = done.map((run) => run.text).join("");
      const text = all.endsWith("\n") ? all.slice(0, -1) : all;
      if (/[^\n \t]/.test(text)) this.#emit(level, { kind: "code", text });
      return;
    }
    for (let run = done.at(-1); run !== undefined; run = done.at(-1)) {
      let end = run.text.length;
      while (end > 0 && run.text[end - 1] === "\n") end--;
      run.text = run.text.slice(0, end);
      if (end > 0) break;
      done.pop();
    }
    if (done.length === 0) return;
    const spans: HtmlSpan[] = done.map((run) => ({ ...run.look, text: run.text }));
    const previous = this.#sink.at(-1);
    const draft = previous !== undefined && "list" in previous.block ? previous.block : null;
    if (item === null || (item.used && (this.#openItem !== item || draft === null || heading > 0))) {
      const block: Body = heading > 0 ? { kind: "heading", level: heading, spans: joined(spans) } : { kind: "paragraph", spans: joined(spans) };
      this.#emit(level, block);
      return;
    }
    if (item.used) {
      // 同じ項目の次の段落は、改行を挟んで続ける。
      draft?.items.at(-1)?.push({ text: "\n" }, ...spans);
      return;
    }
    item.used = true;
    const body: HtmlSpan[] = heading > 0 ? spans.map((span) => ({ ...span, bold: true })) : spans;
    const continues =
      draft !== null && draft.list === item.list && previous?.level === item.level && (!item.list.ordered || draft.start + draft.items.length === item.number);
    if (continues) draft.items.push(body);
    else this.#emit(item.level, { list: item.list, start: item.number, items: [body] });
    this.#openItem = item;
  }
}

/** 表のタグでなければ、探すのをやめるタグに表・マスを足す。 */
const scoped = (name: string, stops: ReadonlySet<string>): ReadonlySet<string> => (TABLE_CLOSES.has(name) ? TABLE_ONLY : new Set([...stops, ...TABLE_SCOPE]));

/** 表・マスの中の初めの様子（外の見出し・コード・箇条書きは持ち込まない。飾りと字下げは引き継ぐ）。 */
function inside(state: State, cell: CellDraft | null): void {
  state.cell = cell;
  state.heading = 0;
  state.pre = false;
  state.list = null;
  state.item = null;
}

/** マスの文字。段落・見出し・項目を改行でつなぐ。画像・表など、文字でないかたまりがあれば null。 */
function cellText({ blocks, header }: CellDraft): HtmlSpan[] | null {
  const out: HtmlSpan[] = [];
  const line = (...spans: HtmlSpan[]) => {
    if (out.length > 0) out.push({ text: "\n" });
    out.push(...spans);
  };
  for (const { block } of blocks) {
    if ("list" in block) block.items.forEach((item, i) => line({ text: block.list.ordered ? `${block.start + i}. ` : "• " }, ...item));
    else if (block.kind === "paragraph") line(...block.spans);
    else if (block.kind === "heading") line(...block.spans.map((span) => ({ ...span, bold: true as const })));
    else return null;
  }
  // 見出しのマスは、つなぐ改行と項目の印も太字にする。
  return header ? out.map((span) => ({ ...span, bold: true })) : out;
}

const deeper = (level: number): number => Math.min(level + 1, MAX_INDENT);

/** 同じ見た目の隣をつなぎ、多すぎれば残りを飾らない 1 つにまとめる（`markdown` と同じ）。 */
function joined(spans: HtmlSpan[]): HtmlSpan[] {
  const merged: HtmlSpan[] = [];
  for (const span of spans) {
    const head = merged.at(-1);
    if (head !== undefined && sameLook(head, span)) head.text += span.text;
    else merged.push({ ...span });
  }
  if (merged.length <= MAX_INLINE_SPANS) return merged;
  const rest = merged.splice(MAX_INLINE_SPANS - 1);
  return [...merged, { text: rest.map((span) => span.text).join("") }];
}
