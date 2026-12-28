import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { besideFrame, cardToAdd } from "../src/select-more.ts";
import type { Path } from "../src/tree.ts";
import type { Selection } from "../src/workspace.ts";
import { at } from "./node-paths.ts";

test("メニューの行の文字を選んだまま隣の行を足して選ぶと、両方とも行になる。同じ行の中・ほかの深さなら変えない", () => {
  const row = (text: string): JsonObject => ({ type: "row", onTap: { type: "back" }, children: [{ type: "icon" }, { type: "text", props: { text } }, { type: "icon" }] });
  const docs = new Map<string, Json | null>([["a", { body: { type: "column", children: [row("お気に入り❤️"), row("言語"), { type: "column", children: [row("奥")] }] } }]]);
  const part = (path: Path): Selection => ({ kind: "part", screen: "a", path });
  assert.deepEqual(besideFrame(docs, part(at(0, 1)), part(at(1))), part(at(0)));
  assert.deepEqual(besideFrame(docs, part(at(0, 1)), part(at(0, 0))), part(at(0, 1)));
  assert.deepEqual(besideFrame(docs, part(at(0, 1)), part(at(2, 0))), part(at(0, 1)));
  assert.equal(besideFrame(docs, null, part(at(1))), null);
});

test("並んだカードの文字を選んだまま、段の違うカードを足して選んでも、両方ともカードになる。作りの違う枠なら変えない", () => {
  const card = (text: string): JsonObject => ({ type: "column", children: [{ type: "image" }, { type: "column", children: [{ type: "text", props: { text } }] }] });
  const row = (...children: JsonObject[]): JsonObject => ({ type: "row", children });
  const docs = new Map<string, Json | null>([["a", { body: { type: "column", children: [row(card("板❤️"), card("ワックス")), row(card("コレクション"), { type: "column", children: [{ type: "image" }] })] } }]]);
  const part = (path: Path): Selection => ({ kind: "part", screen: "a", path });
  assert.deepEqual(besideFrame(docs, part(at(0, 0, 1, 0)), part(at(1, 0))), part(at(0, 0)));
  assert.deepEqual(besideFrame(docs, part(at(0, 0, 1, 0)), part(at(1, 1))), part(at(0, 0, 1, 0)));
  assert.deepEqual(besideFrame(docs, part(at(0, 0, 1, 0)), part(at(0, 0))), part(at(0, 0, 1, 0)));
});

test("Shift を押しながら段の違うカードを押すと、段でなくカードを足す", () => {
  const card = (text: string): JsonObject => ({ type: "column", props: { width: "fill" }, children: [{ type: "text", props: { text } }, { type: "text", props: { text: "説明" } }] });
  const row = (...children: JsonObject[]): JsonObject => ({ type: "row", children });
  const root: JsonObject = { type: "column", children: [row(card("板❤️"), card("靴")), row(card("帽子"), card("ワックス")), { type: "text", props: { text: "文" } }] };
  assert.deepEqual(cardToAdd(root, at(1, 1, 0), at(0, 0)), at(1, 1));
  assert.deepEqual(cardToAdd(root, at(1, 1, 0), at(0, 0, 1)), at(1, 1));
  assert.deepEqual(cardToAdd(root, at(0, 0, 1), at(0, 0)), at(0, 0), "もう一度押すと外れる");
  assert.equal(cardToAdd(root, at(0, 0, 1), at(0, 0, 0)), null);
  assert.equal(cardToAdd(root, at(2), at(0, 0)), null);
  assert.equal(cardToAdd(root, at(1, 1, 0), null), null);
});

test("質問と答えが別の枠に入っているとき、質問の文字を選んだまま答えの枠を足すと、質問も枠になる。ほかの部品も入った枠なら変えない", () => {
  const text = (value: string): JsonObject => ({ type: "text", props: { text: value } });
  const box = (...children: JsonObject[]): JsonObject => ({ type: "column", props: {}, children });
  const docs = new Map<string, Json | null>([["a", { body: box(box(text("質問❤️")), box(box(text("答え")), { type: "divider" }), box(text("題"), text("説明"))) }]]);
  const part = (path: Path): Selection => ({ kind: "part", screen: "a", path });
  assert.deepEqual(besideFrame(docs, part(at(0, 0)), part(at(1))), part(at(0)));
  assert.deepEqual(besideFrame(docs, part(at(1, 0, 0)), part(at(0))), part(at(1)));
  assert.deepEqual(besideFrame(docs, part(at(2, 0)), part(at(0))), part(at(2, 0)));
  assert.deepEqual(besideFrame(docs, part(at(0, 0)), part(at(1, 0))), part(at(0, 0)));
});
