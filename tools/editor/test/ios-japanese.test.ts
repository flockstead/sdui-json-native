import assert from "node:assert/strict";
import { test } from "node:test";
import { IOS_JAPANESE_CSS, IOS_JAPANESE_FAMILY } from "../src/ios-japanese.ts";
import { LOOKS } from "../src/preview-look.ts";

test("iOS の見本の日本語は、本物と同じ 0.936 倍の幅の書体で描く（Android は縮めない）", () => {
  assert.ok(LOOKS.ios.fontFamily.startsWith(`"${IOS_JAPANESE_FAMILY}", -apple-system`));
  assert.ok(!LOOKS.android.fontFamily.includes(IOS_JAPANESE_FAMILY));
  const faces = IOS_JAPANESE_CSS.split("\n");
  assert.ok(faces.every((face) => face.includes("size-adjust: 93.6%")));
  // どの太さも、ちょうど 1 つの書体に当たる。
  const ranges = faces.map((face) => (/font-weight: ([\d ]+);/.exec(face)?.[1] ?? "").split(" ").map(Number));
  for (let weight = 100; weight <= 900; weight += 100) assert.equal(ranges.filter((range) => weight >= (range[0] ?? NaN) && weight <= (range.at(-1) ?? NaN)).length, 1, String(weight));
});

test("縮めるのは日本語の文字だけ（英数字・円記号・「…」は SF のまま）", () => {
  const range = /unicode-range: ([^;]+);/.exec(IOS_JAPANESE_CSS)?.[1] ?? "";
  const letters = new RegExp(`^[${range.replaceAll(", ", "").replaceAll(/U\+([0-9A-F]+)-([0-9A-F]+)/g, "\\u{$1}-\\u{$2}")}]+$`, "u");
  const covers = (text: string) => letters.test(text);
  for (const text of ["国", "あア", "。「」", "ー〜", "Ａ１", "か\u3099"]) assert.ok(covers(text), text);
  for (const letter of ["a", "0", "¥", "…", " ", "😀", "❤️"]) assert.ok(!covers(letter), letter);
});
