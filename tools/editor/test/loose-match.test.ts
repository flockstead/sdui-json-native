import assert from "node:assert/strict";
import { test } from "node:test";
import { looseRanges, looseReplace } from "../src/loose-match.ts";
import { currentFirst, findText, replaceText } from "../src/text-search.ts";

const page = (...texts: string[]) => ({ version: 1, body: { type: "column", children: texts.map((text) => ({ type: "text", props: { text } })) } });

test("空白の有無・全角と半角が違っても、同じ文字とみなして置き換える", () => {
  assert.equal(looseReplace("3 点で 30% OFF", "3点", "5点", "width"), "5点で 30% OFF");
  assert.equal(looseReplace("３点で30％OFF", "30%", "40%", "width"), "３点で40%OFF");
  assert.equal(looseReplace("12 月 31 日まで", "12月31日", "1月5日", "width"), "1月5日まで");
  assert.equal(looseReplace("冬の\nセール", "冬のセール", "春のセール", "width"), "春のセール");
  assert.equal(looseReplace("前 3点 後", " 3 点 ", "$&", "width"), "前 $& 後");
  assert.equal(looseReplace("なし", "3点", "5点", "width"), "なし");
  assert.equal(looseReplace("", "3点", "5点", "width"), "");
});

test("英数字どうしの間の空白は、語の切れ目なので無いものとしない", () => {
  assert.deepEqual(looseRanges("1 3点", "13点", "width"), []);
  assert.deepEqual(looseRanges("as ale", "sale", "search"), []);
  assert.deepEqual(looseRanges("WINTER  SALE", "winter sale", "search"), [[0, 12]]);
  assert.deepEqual(looseRanges("WINTER SALE", "winter sale", "width"), []);
});

test("濁点・異体字セレクタ・半角カナの途中では切らない", () => {
  assert.deepEqual(looseRanges("か\u3099くせい", "か", "width"), []);
  assert.deepEqual(looseRanges("か\u3099くせい", "がく", "width"), [[0, 3]]);
  assert.deepEqual(looseRanges("ｶﾞｲﾄﾞ", "ガイド", "width"), [[0, 5]]);
  assert.equal(looseReplace("❤️冬🌸", "❤️", "🎉", "width"), "🎉冬🌸");
  assert.deepEqual(looseRanges("㍻", "平", "width"), []);
  assert.deepEqual(looseRanges("冬", " 　", "search"), []);
  assert.deepEqual(looseRanges("ああああ", "ああ", "width"), [[0, 2], [2, 4]]);
});

test("見つけた文字は、そのまま置き換えられる", () => {
  const docs = [["a", page("3 点で 30% OFF", "3点以上")], ["b", page("WINTER SALE")]] as const;
  assert.equal(findText(docs, "３点").length, 2);
  assert.equal(replaceText(docs, "３点", "5 点").count, 2);
  // 書いたとおりのものが無いときだけ、大文字・小文字の違うものも置き換える。
  assert.equal(replaceText(docs, "winter sale", "SPRING SALE").count, 1);
  assert.equal(replaceText([...docs, ["c", page("Winter Sale")]], "Winter Sale", "Spring Sale").count, 1);
});

test("開いている画面で見つかったものを先に並べる", () => {
  const hits = findText([["a", page("冬 1")], ["b", page("冬 2", "冬 3")], ["c", page("冬 4")]], "冬");
  assert.deepEqual(currentFirst(hits, "b").map((hit) => hit.text), ["冬 2", "冬 3", "冬 1", "冬 4"]);
  assert.deepEqual(currentFirst(hits, null), hits);
});
