import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { linkDone, inlineMarkdown, markValue, wrapSelection, type InlineSpan } from "../src/inline-markdown.ts";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { markedSampleText, readsInlineMarks } from "../src/sample-data.ts";

/** 共有の表（コアと同じ期待値）と、Lean の模型（formal/markdown）が決めた同じ形の表。 */
function readTable(name: string): { cases: JsonObject[] } {
  return JSON.parse(readFileSync(new URL(`../../../schema/samples/components/${name}`, import.meta.url), "utf8")) as { cases: JsonObject[] };
}
const table = readTable("text-format.json");
const modelTable = readTable("markdown-inline-model-random.json");

/** 表の部分（全部のキー）を、見本の部分の形にする。色・塗りは見本では比べない（リンクとコードの有無だけ）。 */
function fromTable(span: JsonObject): InlineSpan {
  const s: InlineSpan = { text: String(span.text) };
  if (span.fontWeight === 700) s.bold = true;
  if (span.italic === true) s.italic = true;
  if (span.textDecoration === "strikethrough") s.strike = true;
  if (span.fontFamily === "monospace") s.code = true;
  if (typeof span.link === "string") s.link = span.link;
  return s;
}

// 見本で比べない行: format が markdown でない・spans と一緒・報告のある行・値の無い式と null（見本は ‹名前› の目印を出す）。
// 長い文字（textRepeat）の行は下の別のテストで比べる。
const SKIP = new Set(["value: missing value is empty", "value: whole null draws nothing"]);

test("共有の表の format: markdown の行が、コアと同じ部分の並びになる", () => {
  let checked = 0;
  for (const c of table.cases) {
    const name = String(c.name);
    const props = isObject(c.props) ? c.props : {};
    const expect = isObject(c.expect) ? c.expect : {};
    const issues = Array.isArray(c.issues) ? c.issues : [];
    if (SKIP.has(name) || c.textRepeat !== undefined || props.spans !== undefined || issues.length > 0) continue;
    const scope = { state: (c.state ?? {}) as Json };
    if (!readsInlineMarks(props, scope)) continue;
    const spans = Array.isArray(expect.spans) ? expect.spans.filter(isObject).map(fromTable) : [];
    assert.deepEqual(inlineMarkdown(markedSampleText(props.text, scope)), spans, name);
    checked++;
  }
  assert.ok(checked >= 35, `checked ${checked}`);
});

test("Lean の模型の表（文の中の記法と値の印）の行が、模型と同じ部分の並びになる", () => {
  for (const c of modelTable.cases) {
    const props = isObject(c.props) ? c.props : {};
    const expect = isObject(c.expect) ? c.expect : {};
    const scope = { state: (c.state ?? {}) as Json };
    const spans = Array.isArray(expect.spans) ? expect.spans.filter(isObject).map(fromTable) : [];
    assert.deepEqual(inlineMarkdown(markedSampleText(props.text, scope)), spans, String(c.name));
  }
  assert.ok(modelTable.cases.length >= 1000, `rows ${modelTable.cases.length}`);
});

test("共有の表の長い文字（textRepeat）の行が、コアと同じ長さ・部分の数・最後の部分になる", () => {
  let checked = 0;
  for (const c of table.cases) {
    if (!Array.isArray(c.textRepeat)) continue;
    const [unit, times, tail] = c.textRepeat as [string, number, string];
    const expect = isObject(c.expect) ? c.expect : {};
    const spans = inlineMarkdown(unit.repeat(times) + tail);
    const name = String(c.name);
    assert.equal(spans.reduce((n, s) => n + Array.from(s.text).length, 0), expect.length, name);
    assert.equal(spans.length, expect.spanCount, name);
    if (isObject(expect.lastSpan)) assert.deepEqual(spans[spans.length - 1], fromTable(expect.lastSpan), name);
    checked++;
  }
  assert.ok(checked >= 6, `checked ${checked}`);
});

test("長さは改行をそろえる前の文字で数える（CRLF は 2。コアと同じ）", () => {
  const capped = new Set<"length" | "spans">();
  const spans = inlineMarkdown("\r\n".repeat(10000) + "x", capped);
  assert.deepEqual([...capped], ["length"]);
  assert.equal(spans.map((s) => s.text).join(""), "\n".repeat(10000));
});

test("長さは印を数えずに 20000 まで読み、部分は 1000 で切る（cap-1・cap・cap+1）", () => {
  const read = (text: string) => {
    const capped = new Set<"length" | "spans">();
    const spans = inlineMarkdown(text, capped);
    return { length: spans.reduce((n, s) => n + Array.from(s.text).length, 0), count: spans.length, capped: [...capped] };
  };
  assert.deepEqual(read("あ".repeat(20000)), { length: 20000, count: 1, capped: [] });
  assert.deepEqual(read("あ".repeat(20001)), { length: 20000, count: 1, capped: ["length"] });
  assert.deepEqual(read(markValue("*".repeat(20000))), { length: 20000, count: 1, capped: [] });
  assert.deepEqual(read("*a* ".repeat(499) + "*a*"), { length: 999, count: 999, capped: [] });
  assert.deepEqual(read("*a* ".repeat(500)), { length: 1000, count: 1000, capped: [] });
  const over = read("*a* ".repeat(500) + "*a*");
  assert.deepEqual(over, { length: 1001, count: 1000, capped: ["spans"] });
  assert.deepEqual(read(""), { length: 0, count: 0, capped: [] });
});

test("B・I・リンクのボタンは、選んだ範囲を記法で囲む", () => {
  assert.deepEqual(wrapSelection("こんにちは世界", 5, 7, "bold"), { text: "こんにちは**世界**", start: 7, end: 9 });
  assert.deepEqual(wrapSelection("a", 1, 1, "italic"), { text: "*a*", start: 1, end: 2 });
  assert.deepEqual(wrapSelection("規約に同意", 0, 2, "link"), { text: "[規約](https://)に同意", start: 5, end: 13 });
  assert.deepEqual(wrapSelection("電話 03-1234-5678 へ", 3, 15, "link"), { text: "電話 [03-1234-5678](tel:0312345678) へ", start: 18, end: 32 });
  assert.equal(wrapSelection("info@example.com", 0, 16, "link").text, "[info@example.com](mailto:info@example.com)");
  assert.equal(wrapSelection("https://example.com/a_(b)", 0, 25, "link").text, "[https://example.com/a_(b)](https://)");
  assert.deepEqual(wrapSelection("", 0, 0, "link"), { text: "[リンク](https://)", start: 6, end: 14 });
  // 逆向きの選択・範囲の外も、文字の中に収める。
  assert.deepEqual(wrapSelection("abc", 3, 1, "strike"), { text: "a~~bc~~", start: 3, end: 5 });
  assert.deepEqual(wrapSelection("abc", -1, 9, "code"), { text: "`abc`", start: 1, end: 4 });
  // 絵文字（代用対）の途中では切らない前提で、呼ぶ側の選択範囲（UTF-16）をそのまま使う。
  assert.deepEqual(wrapSelection("❤️あ", 0, 2, "bold"), { text: "**❤️**あ", start: 2, end: 4 });
  // 両端の空白は記号の外に出す。空白だけならそのまま囲む。
  assert.deepEqual(wrapSelection("a 世界 b", 1, 5, "bold"), { text: "a **世界** b", start: 4, end: 6 });
  assert.deepEqual(wrapSelection("a  b", 1, 3, "italic"), { text: "a*  *b", start: 2, end: 4 });
});

test("何も選んでいなければ行の全部に付け、もう一度押すと外れる。記号は画面に出ない", () => {
  const shown = (text: string) => inlineMarkdown(text).map((span) => span.text).join("");
  assert.equal(wrapSelection("お店からのお知らせ❤️", 0, 0, "strike").text, "~~お店からのお知らせ❤️~~");
  assert.equal(wrapSelection("1 行目\n- 2 行目\n3 行目", 8, 8, "bold").text, "1 行目\n- **2 行目**\n3 行目");
  assert.equal(wrapSelection("a\n\nb", 2, 2, "bold").text, "a\n****\nb");
  assert.equal(wrapSelection("**太字**", 0, 6, "bold").text, "太字");
  assert.equal(wrapSelection("あ**い**う", 0, 7, "bold").text, "**あいう**");
  assert.equal(wrapSelection("**太字**", 2, 4, "italic").text, "***太字***");
  assert.equal(wrapSelection("***太字***", 3, 5, "bold").text, "*太字*");
  assert.equal(wrapSelection("***太字***", 3, 5, "italic").text, "**太字**");
  for (const kind of ["bold", "italic", "strike", "code"] as const) {
    for (const text of ["セール", "冬の セール 開催", "か\u3099い", "❤️A🧢"]) {
      for (let from = 0; from <= text.length; from++) for (let to = from; to <= text.length; to++) {
        if (text.slice(from, to).trim() === "" && from !== to) continue;
        const once = wrapSelection(text, from, to, kind);
        const back = wrapSelection(once.text, once.start, once.end, kind);
        assert.equal(back.text, text, `${kind} ${text} ${from}-${to}`);
        assert.equal(text.slice(back.start, back.end), once.text.slice(once.start, once.end));
        if (from === to || kind === "code") assert.equal(shown(once.text), text);
      }
    }
  }
});

test("リンクの URL を打って Enter を押すと、URL を整えてリンクの後ろへ移る。リンクの外では何もしない", () => {
  const typed = "14 日以内の[返品♻️](shop.example/returns)はこちら、[電話](03-1234-5678)";
  assert.deepEqual(linkDone(typed, typed.indexOf("shop") + 3), { text: typed.replace("shop.", "https://shop."), caret: typed.indexOf("はこちら") + 8 });
  assert.equal(linkDone(typed, typed.length - 1)?.text, typed.replace("03-1234-5678", "tel:0312345678"));
  const link = "[a](https://a.example)b";
  for (const [caret, inside] of [[3, false], [4, true], [link.length - 2, true], [link.length - 1, false], [0, false]] as const) assert.equal(linkDone(link, caret) !== null, inside, `${caret}`);
  assert.equal(linkDone("", 0), null);
  assert.deepEqual(linkDone("[a]()", 4), { text: "[a]()", caret: 5 });
});
