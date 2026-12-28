import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { formatFieldValue, otherChoice, parseFieldInput, steppedNumber, typedNumber, typedRatio } from "../src/field-value.ts";

test("入力の読み方", () => {
  assert.equal(parseFieldInput(""), undefined);
  assert.equal(parseFieldInput("8"), 8);
  assert.equal(parseFieldInput("true"), true);
  assert.equal(parseFieldInput("null"), null);
  assert.equal(parseFieldInput('"8"'), "8");
  assert.deepEqual(parseFieldInput('{"top":8}'), { top: 8 });
  assert.equal(parseFieldInput("Hello"), "Hello");
  assert.equal(parseFieldInput("${state.count + 1}"), "${state.count + 1}");
  assert.equal(parseFieldInput(" 前後の空白 "), " 前後の空白 ");
  assert.equal(parseFieldInput("{壊れた"), "{壊れた");
  assert.equal(parseFieldInput("1e400"), "1e400");
  assert.equal(parseFieldInput("-1e400"), "-1e400");
  assert.equal(parseFieldInput("1e308"), 1e308);
});

test("表示した文字列を読むと元の値に戻る", () => {
  const values: Json[] = [
    "",
    "8",
    " 8",
    "true",
    "null",
    '"引用"',
    "Hello",
    "${state.name}",
    "こんにちは",
    "ＡＢＣ１２３",
    "👨‍👩‍👧",
    "が",
    "❤️",
    "@color/primary",
    0,
    -1.5,
    true,
    false,
    null,
    [],
    {},
    { top: 8, start: "${state.x}" },
    ["a", 1, null],
  ];
  for (const value of values) {
    assert.deepEqual(parseFieldInput(formatFieldValue(value)), value, JSON.stringify(value));
  }
  assert.equal(formatFieldValue(undefined), "");
});

test("そのまま見せてよい文字列は引用符を付けない", () => {
  assert.equal(formatFieldValue("Hello"), "Hello");
  assert.equal(formatFieldValue("${state.name}"), "${state.name}");
  assert.equal(formatFieldValue("8"), '"8"');
  assert.equal(formatFieldValue(""), '""');
});

test("数の欄は、全角・単位・桁区切り・日本語の入力のままの「ー」も数として読む", () => {
  const read: ReadonlyArray<readonly [string, number | null]> = [
    ["16", 16], ["１６", 16], ["１．５", 1.5], ["16px", 16], ["16 pt", 16], ["3秒", 3], ["３列", 3], ["３点", 3], ["5つ", 5], ["1.3 倍", 1.3], ["１６ｐｘ", 16], [".5", 0.5], ["-.5", -0.5], ["ー5", -5], ["−5", -5], ["016", 16],
    ["1,200", 1200], ["1,234,567.5", 1234567.5], [" 8 ", 8],
    // 打っている途中・数でないもの・割合は読まない。
    ["", null], ["-", null], [".", null], ["33.", null], ["1,2", null], ["12,34", null], ["1,2000", null], ["50%", null], ["px", null], ["十", null], ["秒", null], ["3秒間", null], ["か\u3099", null], ["❤️", null], ["1e400", null], ["8 8", null],
  ];
  for (const [text, value] of read) assert.equal(typedNumber(text), value, text);
});

test("横 ÷ 縦は「16:9」の書き方も読み、0 や読めない文字は受け付けない", () => {
  for (const [text, value] of [["1.5", 1.5], ["１．５", 1.5], ["16:9", 1.778], ["１６：９", 1.778], ["3/2", 1.5], ["4÷2", 2], ["", null], ["0", null], ["-1", null], ["16:0", null], ["16:", null], ["1:2:3", null], ["横長", null]] as const) assert.equal(typedRatio(text), value, text);
});

test("数の欄の ↑・↓ は 1 ずつ（Shift なら 10 ずつ）、小数と 1 で範囲を出る数は 0.1 ずつ動かす", () => {
  const within = (min: number, max: number) => (value: number) => value >= min && value <= max;
  const any = within(-1000, 1000);
  assert.equal(steppedNumber("16", "", true, false, any), 17);
  assert.equal(steppedNumber("１６px", "", false, true, any), 6);
  assert.equal(steppedNumber("", "4", true, false, any), 5);
  assert.equal(steppedNumber("30%", "", true, false, any), 31);
  assert.equal(steppedNumber("0.3", "", false, false, any), 0.2);
  assert.equal(steppedNumber("1", "", false, false, within(0.1, 1)), 0.9);
  assert.equal(steppedNumber("0", "", false, false, within(0, 10)), null);
  assert.equal(steppedNumber("", "標準", true, false, any), null);
  assert.equal(steppedNumber("@space/m", "", true, false, any), null);
});

test("選ぶ欄は、場合によって変わる値を式のまま見せない", () => {
  const options = [["bold", "太字"], ["medium", "中"]] as const;
  assert.equal(otherChoice("${state.tab == index ? 'bold' : 'medium'}", options), "場合によって変わる（太字・中）");
  assert.equal(otherChoice("${state.a ? 'bold' : 'bold'}", options), "場合によって変わる（太字）");
  assert.equal(otherChoice("${item.weight}", options), "場合によって変わる");
  assert.equal(otherChoice("odd", options), "odd");
  assert.equal(otherChoice(950, options), "950");
});
