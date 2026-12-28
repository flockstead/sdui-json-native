import assert from "node:assert/strict";
import { test } from "node:test";
import { isObject, type Json, type JsonObject } from "../src/json.ts";
import { addTarget, placeNew } from "../src/placing.ts";
import { nodeAt, type Path, placedNode } from "../src/tree.ts";

const child = (path: Path, index: number): Path => [...path, { slot: "children", index }];

const root: Json = { type: "column", children: [{ type: "text", props: { text: "春" } }, placedNode("marquee"), { type: "text", props: { text: "秋" } }] };
const band = child([], 1);
const library: JsonObject = { shelf: { body: { type: "list" } }, badge: { body: { type: "text" } } };
const parentOf = (adding: string, path = band, fresh: string | null = null) => {
  const target = addTarget(root, path, fresh, adding, library);
  return target === null ? null : [target.parent.length, target.index];
};

test("流れる帯を選んで足した部品は、流せるものだけ中に入れる", () => {
  // 中は幅が決まらないので、横いっぱいの部品を入れると見えない。
  for (const type of ["table", "textField", "divider", "video", "template:countdown", "marquee", "@component/shelf"]) assert.deepEqual(parentOf(type), [0, 2], type);
  for (const type of ["text", "icon", "image", "button", "@component/badge"]) assert.equal(parentOf(type)?.[0], 1, type);
  // 帯の中の文字を選んでいるときも同じ。
  assert.deepEqual(parentOf("table", child(band, 0)), [0, 2]);
  assert.deepEqual(parentOf("text", child(band, 0)), [1, 1]);
});

test("置いたばかりの流れる帯には、何を足しても後ろに置く", () => {
  assert.deepEqual(parentOf("text", band, "marquee"), [0, 2]);
});

test("流れる帯・横のスクロールの中に置く写真・動画などは、大きさを決めて置く", () => {
  const size = (outer: JsonObject, path: Path) => {
    const placed = placeNew({ type: "column", children: [outer] }, { parent: path, slot: "children", index: 0 }, "image", []);
    const props = placed === null ? null : nodeAt(placed.root, placed.path)?.props;
    return isObject(props) ? [props.width, props.height, props.aspectRatio] : null;
  };
  const row: JsonObject = { type: "row", children: [] };
  assert.deepEqual(size(placedNode("marquee"), child([], 0)), [48, 48, undefined]);
  assert.deepEqual(size({ type: "scroll", props: { axis: "horizontal" }, children: [row] }, child(child([], 0), 0)), [120, 120, undefined]);
  for (const type of ["video", "map", "calendar", "textField", "markdown"]) {
    const placed = placeNew({ type: "column", children: [{ type: "scroll", props: { axis: "horizontal" }, children: [row] }] }, { parent: child([], 0), slot: "children", index: 0 }, type, []);
    const props = placed === null ? null : nodeAt(placed.root, placed.path)?.props;
    assert.equal(isObject(props) ? props.width : null, 280, type);
  }
  // 幅の決まる所は、今までどおり横いっぱい。
  assert.equal(size(row, child([], 0))?.[0], "fill");
  assert.equal(size({ type: "scroll", children: [row] }, child(child([], 0), 0))?.[0], "fill");
});

test("スクロールを選んで足した部品は、中身をまとめた同じ向きの枠の中に入れる", () => {
  const words: Json = { type: "text", props: { text: "春" } };
  const inside = (scroll: JsonObject) => {
    const target = addTarget({ type: "column", children: [words, scroll] }, child([], 1), null, "text");
    return target === null ? null : [target.parent.length, target.index];
  };
  const sideways = { axis: "horizontal" };
  assert.deepEqual(inside({ type: "scroll", props: sideways, children: [{ type: "row", children: [words] }] }), [2, 1]);
  assert.deepEqual(inside({ type: "scroll", children: [{ type: "column", children: [words, words] }] }), [2, 2]);
  // 向きの違う枠・いくつも並ぶときは、スクロールのすぐ中。
  assert.deepEqual(inside({ type: "scroll", props: sideways, children: [{ type: "column", children: [words] }] }), [1, 1]);
  assert.deepEqual(inside({ type: "scroll", children: [{ type: "column", children: [words] }, words] }), [1, 2]);
  assert.deepEqual(inside({ type: "scroll", children: [] }), [1, 0]);
});

test("縦に動く画面に置いたスクロールは、横に動く形にする", () => {
  const placedIn = (root: Json, path: Path) => {
    const placed = placeNew(root, { parent: path, slot: "children", index: 0 }, "scroll", []);
    const node = placed === null ? null : nodeAt(placed.root, placed.path);
    return [isObject(node?.props) ? node.props.axis : undefined, Array.isArray(node?.children) ? node.children.map((one) => (isObject(one) ? one.type : null)) : null];
  };
  const column: JsonObject = { type: "column", children: [] };
  assert.deepEqual(placedIn({ type: "scroll", children: [column] }, child([], 0)), ["horizontal", ["row"]]);
  assert.deepEqual(placedIn({ type: "scroll", children: [] }, []), ["horizontal", ["row"]]);
  assert.deepEqual(placedIn(column, []), [undefined, []]);
  assert.deepEqual(placedIn({ type: "scroll", props: { axis: "horizontal" }, children: [column] }, child([], 0)), [undefined, []]);
});
