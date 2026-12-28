// 縦に積む flex の列は、子の行の高さがはみ出して重なっていても横の scroll にしない（大きな「%」の下に「OFF」を置く値引きの数字）。
// 重なりを 1 行の横並びと読むと、枠より広い「%」が横の scroll に入って切れる。
// test/html/stacked-unit.html を Chromium で描いた結果（stacked-unit.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { readSnapshot } from "./html-page.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = readSnapshot("stacked-unit");
const row = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children![0]!;

test("値引きの数字は横並び、「%」と「OFF」は縦の列のまま", () => {
  assert.equal(row.type, "row");
  const side = row.children![1]!;
  assert.equal(side.type, "column", JSON.stringify(side));
  assert.deepEqual(side.children!.map((c) => c.type === "text" ? c.props?.text : c.children?.[0]?.props?.text), ["%", "OFF"]);
});
