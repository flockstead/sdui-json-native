// 後ろに敷いた absolute の層と、枠の地の色の重なりの順（html-overlay-mapper.ts）のテスト。
// ヒーロー：白い地の relative の枠の中で、0×0 の包みに入れた absolute の動画を文字の後ろに敷く形。前は白い地が中の枠に残り、動画を隠していた。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { plainBox as box, section } from "./html-page.ts";

function page(): SnapshotBox {
  const video = box({ tag: "video", name: "video", x: 0, y: 0, width: 390, height: 480, style: { position: "absolute" }, src: "https://example.com/hero.mp4" } as Partial<SnapshotBox>);
  const wrap = box({ name: "div.media", x: 0, y: 480, width: 0, height: 0, children: [video] });
  const copy = box({ tag: "h2", name: "h2", kind: "text", x: 16, y: 400, width: 300, height: 30, text: "新作", style: { color: "rgb(255, 255, 255)" } } as Partial<SnapshotBox>);
  const hero = box({ name: "div.hero", height: 480, style: { position: "relative", "background-color": "rgb(255, 255, 255)", "border-top-left-radius": "4px", "border-top-right-radius": "4px", "border-bottom-left-radius": "4px", "border-bottom-right-radius": "4px" }, children: [wrap, copy] });
  return box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children: [hero] } as Partial<SnapshotBox>);
}

function find(node: JsonObject, hit: (n: JsonObject) => boolean): JsonObject | undefined {
  if (hit(node)) return node;
  for (const child of (node.children ?? []) as JsonObject[]) {
    const found = find(child, hit);
    if (found !== undefined) return found;
  }
  return undefined;
}

test("後ろに敷いた absolute の層があれば、枠の地の色は包む stack に移し、角丸も写す", () => {
  const { document } = htmlToDocument(page());
  const body = document.body as unknown as JsonObject;
  const stack = find(body, (n) => n.type === "stack" && Array.isArray(n.children) && (n.children as JsonObject[]).some((c) => find(c, (d) => d.type === "video") !== undefined));
  assert.ok(stack !== undefined, JSON.stringify(body));
  const props = stack.props as JsonObject;
  assert.equal(props.background, "#FFFFFF");
  assert.equal(props.cornerRadius, 4);
  const children = stack.children as JsonObject[];
  // 動画の層が先（後ろ）、文字の枠には地の色が無い。
  assert.ok(find(children[0]!, (n) => n.type === "video") !== undefined);
  const flow = children.find((c) => find(c, (n) => (n.props as JsonObject | undefined)?.text === "新作") !== undefined)!;
  assert.equal((flow.props as JsonObject).background, undefined);
});

test("枠の地に写真とグラデーションがあれば、後ろに敷いた absolute の層があっても、グラデーションは写真の手前（中の枠）に残す", () => {
  const layer = box({ name: "div.layer", height: 480, style: { position: "absolute", "background-color": "rgb(255, 0, 0)" } });
  const copy = box({ tag: "h2", name: "h2", kind: "text", x: 16, y: 400, width: 300, height: 30, text: "新作", style: { color: "rgb(255, 255, 255)" } });
  const hero = box({ name: "div.hero", height: 480, style: { position: "relative", "background-image": 'linear-gradient(rgba(1, 2, 3, 0.5), rgba(1, 2, 3, 0.5)), url("https://example.com/p.jpg")', "background-size": "auto, cover" }, children: [layer, copy] });
  const stack = find(section(hero), (n) => n.type === "stack" && (n.children as JsonObject[]).length === 3)!;
  const [photo, , flow] = stack.children as JsonObject[];
  assert.ok(find(photo!, (n) => n.type === "image") !== undefined);
  assert.equal((stack.props as JsonObject).background, undefined);
  assert.ok("linear" in ((flow!.props as JsonObject).background as JsonObject));
});
