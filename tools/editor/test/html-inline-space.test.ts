// 1 行に並ぶインラインの文字の端の空白（<span>¥2,000 </span><span>税込</span>）を、並びの間にする（html-inline-space.ts）。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { openInlineSpaces } from "../src/html-inline-space.ts";
import type { SnapshotBox } from "../src/html-snapshot-types.ts";

const span = (text: string, x: number, width: number, extra: Partial<SnapshotBox> = {}): SnapshotBox => ({ tag: "span", name: "span", kind: "text", text, x, y: 0, width, height: 20, textWidth: width, style: { display: "inline", "font-size": "16px" }, children: [], ...extra });
const line = (...children: SnapshotBox[]): SnapshotBox => ({ tag: "p", name: "p", kind: "element", x: 0, y: 0, width: 390, height: 20, style: { display: "block", "font-size": "16px" }, children });

test("後ろの空白は前の箱を縮め、前の空白は後ろの箱を右へ寄せる", () => {
  const [a, b] = openInlineSpaces(line(span("¥2,000 ", 0, 60), span("税込", 60, 32))).children;
  assert.deepEqual([a!.width, a!.textWidth, b!.x], [56, 56, 60]);
  const [c, d] = openInlineSpaces(line(span("¥2,000", 0, 56), span(" 税込", 56, 36))).children;
  assert.deepEqual([c!.width, d!.x, d!.width], [56, 60, 32]);
});

test("空白が無い・離れている・行が違う・空白を残す書き方・インラインでない箱は触らない", () => {
  const rows = [
    line(span("¥2,000", 0, 60), span("税込", 60, 32)),
    line(span("¥2,000 ", 0, 60), span("税込", 70, 32)),
    line(span("¥2,000 ", 0, 60), span("税込", 60, 32, { y: 20 })),
    line(span("¥2,000 ", 0, 60, { style: { display: "inline", "white-space": "pre" } }), span("税込", 60, 32)),
    line(span("¥2,000 ", 0, 60, { style: { display: "inline-block" } }), span("税込", 60, 32)),
    line(span("¥2,000\u00a0", 0, 60), span("税込", 60, 32)),
    line(span(" ", 0, 4), span("税込", 4, 32)),
    line(span("¥2,000 ", 0, 60)),
    line(),
  ];
  for (const row of rows) assert.equal(openInlineSpaces(row), row);
});

test("画面では、値段と単位の間が空く", () => {
  const { document } = htmlToDocument({ ...line(span("$275 ", 0, 40), span("USD", 40, 30)), name: "body", tag: "body" });
  assert.match(JSON.stringify(document), /"spacing":4/);
});
