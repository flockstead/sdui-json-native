// 横並びで残りを取る子を 1 つにする。いいねの数の組と著者名の組がどちらも残りを取ると、端末・プレビューで等分に広がり、
// いいねの組が広い枠の真ん中に寄って右へずれる。test/html/one-rest.html を Chromium で描いた結果（one-rest.snapshot.json）で確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument } from "../src/html-import.ts";
import { readSnapshot } from "./html-page.ts";

type Node = { type: string; props?: Record<string, unknown>; children?: Node[] };
const snapshot = readSnapshot("one-rest");
const column = (htmlToDocument(snapshot).document.body as unknown as Node).children![0]!.children!;

test("縮められた著者名の組だけが残りを取り、いいねの組は中身なりにする", () => {
  const [likes, author] = column[0]!.children!;
  // アイコンと数字だけの組は、中身なりの幅（幅を書かない）。決めた幅だと、字幅の広い書体で数字が折れる。
  assert.equal(likes!.props?.width, undefined, JSON.stringify(likes));
  assert.equal(author!.props!.width, "fill");
});

test("どれも伸びる（flex: 1）列は、描いた幅が少し違っても等分のまま", () => {
  assert.deepEqual(column[1]!.children!.map((c) => c.props!.width), ["fill", "fill"]);
});
