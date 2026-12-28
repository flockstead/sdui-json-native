import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { createServer, type ViteDevServer } from "vite";
import type { Json, JsonObject } from "../src/json.ts";

type Axis = "column" | "row" | null;
interface PreviewLayout {
  propsOf(node: JsonObject): JsonObject;
  grow(axis: Axis, props: JsonObject): unknown;
  expands(type: "column" | "row", props: JsonObject, children: Json[], axis: Axis): unknown;
  stackCell(child: Json): unknown;
  fillsAcross(child: Json): boolean;
  heldAcross(element: ReactElement, node: Json, axis: Axis): ReactElement<{ style?: { maxWidth?: unknown } }>;
  shareOf(axis: "column" | "row", children: readonly Json[], platform: "ios" | "android"): { basis: number; grow: number };
}

let server: ViteDevServer;
let propsOf: PreviewLayout["propsOf"], grow: PreviewLayout["grow"], expands: PreviewLayout["expands"], stackCell: PreviewLayout["stackCell"];
let fillsAcross: PreviewLayout["fillsAcross"], heldAcross: PreviewLayout["heldAcross"], shareOf: PreviewLayout["shareOf"];

before(async () => {
  server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), logLevel: "silent", server: { middlewareMode: true, ws: false, watch: null }, optimizeDeps: { noDiscovery: true }, appType: "custom" });
  ({ propsOf, grow, expands, stackCell, fillsAcross, heldAcross, shareOf } = (await server.ssrLoadModule("/src/preview-layout.tsx")) as PreviewLayout);
});
after(() => server.close());

const picker = (width?: string) => ({ type: "picker", props: { bind: "sort", ...(width === undefined ? {} : { width }) } });

test("width: hug の入力は、見本の描画でも広がらない（#1980）", () => {
  for (const axis of ["row", "column", null] as const) assert.deepEqual(grow(axis, propsOf(picker("hug"))), { minWidth: 0, maxWidth: "100%" });
  assert.deepEqual(grow("row", propsOf(picker())), { flex: "1 1 0", minWidth: 0 });
  // 残りを分け合わないので、外の row も広がらない。
  assert.deepEqual(expands("row", {}, [picker("hug")], "column"), {});
  assert.deepEqual(expands("row", {}, [picker()], "column"), { alignSelf: "stretch" });
  assert.deepEqual(expands("column", {}, [picker("hug")], "column"), {});
  assert.deepEqual(stackCell(picker("hug")), {});
});

test("効かない width: hug は、書いていないのと同じに描く（#1980）", () => {
  assert.deepEqual(propsOf({ type: "slider", props: { bind: "v", width: "hug" } }), { bind: "v" });
  assert.deepEqual(propsOf({ type: "picker", props: { width: "hug", aspectRatio: 2 } }), { aspectRatio: 2 });
  assert.deepEqual(expands("row", {}, [{ type: "slider", props: { width: "hug" } }], "column"), { alignSelf: "stretch" });
  assert.deepEqual(propsOf(picker("fill")), { bind: "sort", width: "fill" });
});

test("横いっぱいの部品を中に持つ枠は、重ねる枠・折り返す行の中でも横いっぱいになる", () => {
  const box = (type: string, props: JsonObject, children: Json[]): JsonObject => ({ type, props, children });
  const wide = box("stack", { width: "fill", height: 20 }, []), small = box("stack", { width: 40, height: 20 }, []);
  assert.equal(fillsAcross(box("column", {}, [wide])), true);
  assert.equal(fillsAcross(box("column", {}, [small])), false);
  // 幅を書いた枠・上限のある枠と、上限までしか広がらない子を持つ枠は、いっぱいにしない。
  assert.equal(fillsAcross(box("column", { width: 100 }, [wide])), false);
  assert.equal(fillsAcross(box("column", { maxWidth: 100 }, [wide])), false);
  assert.equal(fillsAcross(box("column", {}, [box("stack", { width: "fill", maxWidth: 100 }, [])])), false);
  // 縦に入るかを見る firstFit の縦の scroll は中身の幅、横に入るかを見るものはいっぱい。
  const scroll = box("scroll", {}, [small]);
  assert.equal(fillsAcross(box("firstFit", { axis: "vertical" }, [scroll])), false);
  assert.equal(fillsAcross(box("firstFit", {}, [scroll])), true);
  assert.equal((stackCell(box("column", {}, [wide])) as JsonObject).justifySelf, "stretch");
});

test("縦に並べる中の幅を書いていない枠は、親の幅で止まる（1 行の長い文字を画面の外へはみ出させない）", () => {
  const held = (type: string, props: JsonObject, axis: Axis, style = {}): unknown => heldAcross(createElement("div", { style }), { type, props }, axis).props.style?.maxWidth;
  assert.deepEqual(["column", "row", "stack"].map((type) => held(type, {}, "column")), ["100%", "100%", "100%"]);
  assert.deepEqual([held("column", { width: 500 }, "column"), held("column", {}, "row"), held("column", {}, null), held("text", {}, "column")], [undefined, undefined, undefined, undefined]);
  assert.equal(held("column", { maxWidth: 200 }, "column", { maxWidth: 200 }), 200);
});

test("幅を等分するとき、ボタンの組み込みの余白も数えて、枠とボタンを同じ幅にする", () => {
  const wide = (type: string, props: JsonObject = {}): JsonObject => ({ type, props: { width: "fill", ...props } });
  assert.equal(shareOf("row", [wide("column"), wide("button")], "ios").basis, 32);
  assert.equal(shareOf("row", [wide("column"), wide("button")], "android").basis, 48);
  assert.equal(shareOf("row", [wide("column"), wide("button", { padding: 4 })], "ios").basis, 8);
  assert.equal(shareOf("row", [wide("button"), wide("button")], "ios").basis, 0);
});
