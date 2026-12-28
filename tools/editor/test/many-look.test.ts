import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { manyLook, MIXED, withManyLook } from "../src/many-look.ts";
import { at } from "./node-paths.ts";

const text = (value: string, props: JsonObject = {}): Json => ({ type: "text", props: { text: value, ...props } });
const root: Json = {
  type: "column",
  children: [
    text("見出し🌸", { color: "#111111", fontSize: 20, padding: { horizontal: 8, vertical: 4 } }),
    text("か゚❤️", { color: "#222222", fontSize: 20, padding: { vertical: 4, horizontal: 8 }, maxLines: null }),
    { type: "row", props: { background: "#FFFFFF" }, children: [text("中")] },
    { type: "divider" },
    { type: "productCard" },
  ],
};

test("同じ値は出し、違う値は名前を出す", () => {
  const look = manyLook(root, [at(0), at(1)]);
  assert.deepEqual(look?.sections, ["size", "text", "fill", "corner", "border", "shadow"]);
  assert.deepEqual(look?.shared, { fontSize: 20, padding: { horizontal: 8, vertical: 4 } }, "キーの順が違っても同じ。中身の文字は出さない");
  assert.deepEqual(look?.mixed, [{ key: "color", name: "文字の色", sample: "#111111" }], "null は書いていないのと同じ");
});

test("片方だけに書いてあれば違う値", () => {
  assert.deepEqual(manyLook(root, [at(0), at(2, 0)])?.mixed.map(({ key }) => key), ["fontSize", "color", "padding"]);
});

test("種類が違えば、両方にある見出しだけ", () => {
  assert.deepEqual(manyLook(root, [at(0), at(2)])?.sections, ["size", "fill", "corner", "border", "shadow"]);
  assert.deepEqual(manyLook(root, [at(0), at(3)])?.sections, ["size"]);
});

test("1 つだけ・無い部品・店のコンポーネントが混ざると出さない", () => {
  assert.equal(manyLook(root, [at(0)]), null);
  assert.equal(manyLook(root, [at(0), at(9)]), null);
  assert.equal(manyLook(root, [at(0), at(4)]), null);
});

test("選ぶ欄は「ばらばら」を値にする（標準にそろえることも選べる）", () => {
  const wide: Json = { type: "column", children: [text("a", { width: "fill" }), text("b")] };
  assert.equal(manyLook(wide, [at(0), at(1)])?.shared.width, MIXED);
  assert.deepEqual((withManyLook(wide, [at(0), at(1)], { width: undefined }) as { children: Json[] }).children, [text("a"), text("b")]);
});

test("文字の拡大と終わり方も、違えば「ばらばら」、同じなら出す", () => {
  const root: Json = { type: "column", children: [text("a", { textScaling: "fixed", textOverflow: "clip" }), text("b", { textScaling: 1.3, textOverflow: "clip" })] };
  const look = manyLook(root, [at(0), at(1)]);
  assert.deepEqual(look?.shared, { textScaling: MIXED, textOverflow: "clip" });
  assert.deepEqual(look?.mixed, [{ key: "textScaling", name: "スマホの設定に合わせるか", sample: "fixed" }]);
});

test("余白は辺ごとに見て、変えた辺だけを書く", () => {
  const pads: Json = { type: "column", children: [text("a", { padding: { horizontal: 4, vertical: 20 } }), text("b", { padding: { start: 8, end: 9, vertical: 20 } }), text("c", { padding: "${state.p}" }), text("d", { padding: 20 }), text("e", { padding: { horizontal: 20, vertical: 20 } })] };
  const padding = (json: Json | null) => (json as { children: Array<{ props: JsonObject }> }).children.map(({ props }) => props.padding);
  const look = manyLook(pads, [at(0), at(1)]);
  assert.deepEqual(look?.shared.padding, { vertical: 20 });
  assert.deepEqual(look?.mixedPadding, { horizontal: true, vertical: false });
  assert.deepEqual(padding(withManyLook(pads, [at(0), at(1)], { padding: { horizontal: 16, vertical: 20 } })).slice(0, 2), [{ horizontal: 16, vertical: 20 }, { horizontal: 16, vertical: 20 }]);
  assert.deepEqual(padding(withManyLook(pads, [at(0), at(1)], { padding: { vertical: 2 } })).slice(0, 2), [{ horizontal: 4, vertical: 2 }, { top: 2, bottom: 2, start: 8, end: 9 }], "左右は部品ごとのまま");
  const whole = manyLook(pads, [at(0), at(2)]);
  assert.deepEqual([whole?.wholePadding, whole?.shared.padding, whole?.mixed[0]?.sample], [true, undefined, { horizontal: 4, vertical: 20 }], "「ばらばら」の文字を余白の値にしない");
  assert.deepEqual(padding(withManyLook(pads, [at(0), at(2)], { padding: undefined })).slice(0, 3), [undefined, { start: 8, end: 9, vertical: 20 }, undefined]);
  assert.deepEqual(padding(withManyLook(pads, [at(0), at(2)], { padding: 5 })).slice(0, 3), [5, { start: 8, end: 9, vertical: 20 }, 5], "式の余白が混ざっていれば丸ごと替える");
  assert.deepEqual(manyLook(pads, [at(3), at(4)])?.mixed, [], "書き方が違っても同じ余白");
});

test("全部に同じ値を書き、ほかの値は残す。親と子を一緒に選んでいても書ける", () => {
  const next = withManyLook(root, [at(0), at(2), at(2, 0)], { color: "@color/accent", fontSize: undefined }) as { children: Array<{ props: JsonObject; children?: Array<{ props: JsonObject }> }> };
  assert.deepEqual(next.children[0]?.props, { text: "見出し🌸", color: "@color/accent", padding: { horizontal: 8, vertical: 4 } });
  assert.deepEqual(next.children[2]?.props, { background: "#FFFFFF", color: "@color/accent" });
  assert.deepEqual(next.children[2]?.children?.[0]?.props, { text: "中", color: "@color/accent" });
  assert.equal((next.children[1] as { props: JsonObject }).props.color, "#222222", "選んでいないものは変えない");
  assert.equal(withManyLook(root, [at(0), at(9)], { color: "#000000" }), null, "1 つでも書けなければ何も書かない");
});

test("写真の縦横比をそろえると、幅を決めた写真だけ高さが外れ、外すと高さが決まる", () => {
  const photo = (props: JsonObject): Json => ({ type: "image", props: { url: "a", ...props } });
  const photos: Json = { type: "row", children: [photo({ width: "fill", height: 120 }), photo({ width: 80, aspectRatio: 1 }), photo({ height: 90 })] };
  const paths = [at(0), at(1), at(2)];
  assert.equal(manyLook(photos, paths)?.shared.aspectRatio, MIXED);
  const same = withManyLook(photos, paths, { aspectRatio: 0.75, height: MIXED });
  assert.deepEqual(same?.children, [photo({ width: "fill", aspectRatio: 0.75 }), photo({ width: 80, aspectRatio: 0.75 }), photo({ height: 90, aspectRatio: 0.75 })]);
  const free = withManyLook(same as Json, paths, { aspectRatio: undefined, height: 100 });
  assert.deepEqual(free?.children, [photo({ width: "fill", height: 100 }), photo({ width: 80, height: 100 }), photo({ width: "fill", height: 90 })]);
});
