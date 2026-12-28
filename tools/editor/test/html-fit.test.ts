// 1 行で描いた大きな文字の見分け（html-fit.ts の bigLine）。行の高さを詰めた 2 行の見出し（32px の字・行の高さ 28.8px）を
// 1 行とみなして maxLines 1 で縮めていた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { bigLine, brokenByHand, fitProps, wrappedLines } from "../src/html-fit.ts";
import type { SnapshotBox } from "../src/html-snapshot-types.ts";

const heading = (height: number, style: Record<string, string>): SnapshotBox => ({ tag: "p", name: "p", kind: "text", text: "THE WARM COAT WEEK", x: 16, y: 0, width: 358, height, style: { display: "block", "font-size": "32px", ...style }, children: [] });

test("行の高さを詰めた 2 行の見出しは 1 行とみなさない", () => {
  assert.equal(bigLine(heading(57.59, { "line-height": "28.8px" })), false);
  assert.equal(bigLine(heading(28.8, { "line-height": "28.8px" })), true);
});

test("字の大きさの 1.2 倍までの高さ・行の高さの指定が無い 1 行は 1 行とみなす", () => {
  assert.equal(bigLine(heading(38, { "line-height": "28.8px" })), true);
  assert.equal(bigLine(heading(38, {})), true);
  assert.equal(bigLine(heading(77, {})), false);
  // 上下の余白は行の数に数えない。
  assert.equal(bigLine(heading(68.8, { "line-height": "28.8px", "padding-top": "20px", "padding-bottom": "20px" })), true);
});

// 「…」で切る 1 行のボタンの文字（ブラウザでは「Shop Now」を全部描いていた）は、端末の少し広い字で「Shop N…」と切れないよう先に縮める。
const button = (textWidth: number | undefined): SnapshotBox => ({ tag: "a", name: "a", kind: "text", text: "Shop Now", x: 0, y: 0, width: 114.8, height: 40, ...(textWidth === undefined ? {} : { textWidth }), style: { display: "block", "font-size": "14px", "padding-left": "24px", "padding-right": "24px", "text-overflow": "ellipsis", "white-space": "nowrap" }, children: [] });

test("ブラウザで切らずに描いた「…」の 1 行の文字は縮める", () => {
  assert.deepEqual(fitProps(button(65).style, button(65), "Shop Now", 1, true), { minimumScaleFactor: 0.7 });
});

test("ブラウザでも切れていた・描いた幅が分からない「…」の文字は縮めない", () => {
  assert.equal(fitProps(button(90).style, button(90), "Shop Now", 1, true), null);
  assert.equal(fitProps(button(undefined).style, button(undefined), "Shop Now", 1, true), null);
  assert.equal(fitProps(button(65).style, button(65), "Shop Now", 2, true), null);
});

// 何行かに折れた大きな見出し。端末の字は、細い書体の字よりずっと広い。行が増える見込みなら、描いた行の数に縮めて収める。
const wrapped = (text: string, lines: number, style: Record<string, string> = {}): SnapshotBox => ({ tag: "h2", name: "h2", kind: "text", text, x: 16, y: 0, width: 358, height: 56 * lines, textLines: lines, style: { display: "block", "font-size": "56px", "line-height": "56px", ...style }, children: [] });

test("行が増える見込みの見出しは、描いた行の数に縮めて収める", () => {
  // 細い書体で 1 行 15 字を描いていた。見積もりの字の幅だと 1 行に入らない。
  const box = wrapped("DASHING THROUGH\nTHE HOLIDAYS", 2);
  assert.deepEqual(fitProps(box.style, box, box.text!, undefined, false), { maxLines: 2, minimumScaleFactor: 0.5 });
});

test("行が増えない見込み・小さい字・5 行以上・縮めても入らない見出しは、折り返しに任せる", () => {
  const cases: SnapshotBox[] = [
    wrapped("冬の服を\n長く着る", 2),
    wrapped("DASHING THROUGH\nTHE HOLIDAYS", 2, { "font-size": "19px" }),
    wrapped("DASHING THROUGH\nTHE HOLIDAYS\nA\nB\nC", 5),
    wrapped("DASHING THROUGH THE HOLIDAYS WITH EVERYONE\nWHO STAYED", 2),
  ];
  for (const box of cases) assert.equal(fitProps(box.style, box, box.text!, undefined, false), null, box.text);
  const none = wrapped("", 2);
  assert.equal(fitProps(none.style, none, "", undefined, false), null);
});

test("行の数の無い前の読み取りは、行の高さのちょうど何倍かのときだけ行の数とみなす", () => {
  const { textLines: _, ...old } = wrapped("DASHING THROUGH\nTHE HOLIDAYS", 2);
  assert.deepEqual(fitProps(old.style, old, old.text!, undefined, false), { maxLines: 2, minimumScaleFactor: 0.5 });
  const off = { ...old, height: 130 };
  assert.equal(fitProps(off.style, off, off.text!, undefined, false), null);
});

test("wrappedLines は、英語は語ごと・日本語は字ごとに折り返し、長い語は途中で折る", () => {
  assert.equal(wrappedLines("", 100, 10), 1);
  assert.equal(wrappedLines("あ".repeat(10), 100, 10), 1);
  assert.equal(wrappedLines("あ".repeat(11), 100, 10), 2);
  assert.equal(wrappedLines("あ\nい", 100, 10), 2);
  // 結合文字・絵文字も 1 つの文字の並びとして数えられる（落ちない）。
  assert.ok(wrappedLines("か\u3099❤️👨‍👩‍👧".repeat(3), 100, 10) >= 1);
  assert.equal(wrappedLines("aaaaaaaa bbbbbbbb cccc", 100, 10), 2);
  assert.equal(wrappedLines("a".repeat(40), 100, 10), 3);
});

// 高さを決めて途中で切った文（投稿の本文の頭だけを見せる枠）は、見えていた行の数に限る。
const cut = (height: number, overflow: string, textLines?: number): SnapshotBox => ({ tag: "p", name: "p", kind: "text", text: "とても長い投稿の本文が続きます。".repeat(10), x: 0, y: 0, width: 200, height, ...(textLines === undefined ? {} : { textLines }), style: { display: "block", "font-size": "14px", "line-height": "20px", "overflow-y": overflow }, children: [] });

test("高さで切った文は、見えていた行の数に限る", () => {
  for (const overflow of ["hidden", "clip"]) assert.deepEqual(fitProps(cut(60, overflow, 12).style, cut(60, overflow, 12), cut(60, overflow).text!, undefined, false), { maxLines: 3 });
  // 行の数の無い前の読み取りは、見積もりで見分ける。
  assert.deepEqual(fitProps(cut(60, "hidden").style, cut(60, "hidden"), cut(60, "hidden").text!, undefined, false), { maxLines: 3 });
});

test("切っていない文・スクロールする枠・閉じた枠の文は、行の数を限らない", () => {
  for (const box of [cut(60, "hidden", 3), cut(60, "visible", 12), cut(60, "auto", 12), cut(0, "hidden", 12), cut(240, "hidden")]) assert.equal(fitProps(box.style, box, box.text!, undefined, false), null, `${box.height} ${box.style["overflow-y"]}`);
});

test("見えている行の数の境目・上限", () => {
  const linesOf = (box: SnapshotBox) => fitProps(box.style, box, box.text!, undefined, false)?.maxLines;
  assert.equal(linesOf(cut(17, "hidden", 3)), undefined); // 0.85 行：閉じた枠とみなす
  assert.equal(linesOf(cut(19, "hidden", 3)), 1);
  assert.equal(linesOf(cut(50, "hidden", 3)), undefined); // 2.5 行のうち 3 行：余白の違いとみなす
  assert.equal(linesOf(cut(20_000, "hidden", 1300)), 1000);
  assert.equal(linesOf(cut(20_020, "hidden", 1300)), undefined);
});

test("4 行の見出しまで縮め、大きさの違う部分を持つ見出しは縮めない", () => {
  const four = wrapped("DASHING THROUGH\nTHE HOLIDAYS\nA\nB", 4);
  assert.deepEqual(fitProps(four.style, four, four.text!, undefined, false), { maxLines: 4, minimumScaleFactor: 0.5 });
  const mixed = { ...wrapped("DASHING THROUGH\nTHE HOLIDAYS", 2), runs: [{ text: "DASHING THROUGH\nTHE HOLIDAYS" }] };
  assert.equal(fitProps(mixed.style, mixed, mixed.text!, undefined, false), null);
});

test("1 行の大きな見出しは、入らない見込みのときだけ 0.5 まで縮める", () => {
  const scaleOf = (text: string, size: number) => fitProps({ "font-size": `${size}px` }, { ...wrapped(text, 1), height: size, style: { "font-size": `${size}px` } }, text, 1, false)?.minimumScaleFactor;
  assert.equal(scaleOf("TRENDING STYLES", 72), 0.5);
  assert.equal(scaleOf("SALE", 72), 0.7);
  assert.equal(scaleOf("TRENDING STYLES ".repeat(5), 19), 0.7);
});

test("brokenByHand は、続けた br の空の行を数えない", () => {
  assert.equal(brokenByHand(wrapped("お知らせ\n\n冬の新作が届きました", 2)), true);
  assert.equal(brokenByHand(wrapped("お知らせ\n\n冬の新作が届きました", 3)), false);
  assert.equal(brokenByHand(wrapped("お知らせ", 1)), false);
  assert.equal(brokenByHand(wrapped("", 1)), false);
});
