// 回した要素（html-snapshot-tilt.ts が回す前の形で読み、角度を rotation に残す）と、枠の外へはみ出して重ねた要素の取り込み。
// ブラウザで回転を外して読む所は tools/mcp/test/browser.test.ts が確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { props } from "./node-paths.ts";
import { validate } from "./schema.ts";

const box = (p: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 60, style: { display: "block" }, children: [], ...p });
const words = (p: Partial<SnapshotBox>): SnapshotBox => box({ kind: "text", tag: "span", name: "span", text: "15% OFF", textWidth: 60, ...p, style: { display: "block", "font-size": "16px", "background-color": "rgb(200, 0, 100)", ...p.style } });

/** 取り込んだ画面の部品のうち、`text` を持つ文字か、その親の、props を集めたもの。 */
function imported(children: SnapshotBox[]): { nodes: JsonObject[]; warnings: string[] } {
  const { document, warnings } = htmlToDocument(box({ tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800, children }));
  assert.deepEqual(validate(document as unknown as JsonObject), []);
  const all = (node: JsonObject): JsonObject[] => [node, ...((node.children ?? []) as JsonObject[]).flatMap(all)];
  return { nodes: all(document.body as JsonObject), warnings: warnings.map((w) => w.message) };
}
const at = (nodes: JsonObject[], key: string): unknown[] => nodes.filter((n) => props(n)[key] !== undefined).map((n) => props(n)[key]);

test("回した角度は rotation に、動かした分は offset に写し、transform の知らせは出さない", () => {
  const { nodes, warnings } = imported([words({ x: 20, y: 20, width: 100, height: 30, rotation: -8 }), words({ x: 20, y: 70, width: 100, height: 30, rotation: 12.5, nudge: { x: 6, y: 0 } })]);
  assert.deepEqual(at(nodes, "rotation"), [-8, 12.5]);
  assert.deepEqual(at(nodes, "offset"), [{ x: 6 }]);
  assert.deepEqual(warnings.filter((w) => w.includes("transform")), []);
});

test("端に貼った縦の札は、立てる前の大きさで端に寄せ、外へ出る分を offset でずらす", () => {
  // 100×36 を 90° 回すと 36×100。右の端にぴったり付くよう、回す前の箱は右へ 32 はみ出す。
  const tag = words({ x: 322, y: 300, width: 100, height: 36, rotation: -90, style: { position: "fixed" } });
  const { nodes } = imported([box({ height: 800 }), tag]);
  const label = nodes.find((n) => props(n).rotation === -90);
  assert.deepEqual(props(label).offset, { x: 32 });
  const layer = nodes.find((n) => (n.children as JsonObject[] | undefined)?.includes(label!));
  assert.equal(props(layer).alignment, "topEnd");
});

test("枠の外へはみ出して重ねた要素は、枠の中に押し込まずに元の位置へずらす", () => {
  const cases: Array<[Partial<SnapshotBox>, unknown]> = [
    [{ x: 336, y: 90, width: 24, height: 24 }, { x: 10, y: -10 }],
    [{ x: 26, y: 186, width: 24, height: 24 }, { x: -14, y: 10 }],
    [{ x: 175, y: 88, width: 40, height: 24 }, { y: -12 }],
    [{ x: 40, y: 100, width: 24, height: 24 }, undefined],
    [{ x: 326, y: 176, width: 24, height: 24 }, undefined],
  ];
  for (const [place, offset] of cases) {
    const card = (style: Record<string, string>): SnapshotBox => box({ x: 40, y: 100, width: 310, height: 100, style: { display: "block", position: "relative", "background-color": "rgb(238, 238, 238)", ...style }, children: [words({ text: "3", textWidth: 9, ...place, style: { position: "absolute" } })] });
    const open = imported([card({})]);
    assert.deepEqual(at(open.nodes, "offset"), offset === undefined ? [] : [offset], JSON.stringify(place));
    assert.equal(at(open.nodes, "cornerRadius").length, 0);
    // はみ出しを切る枠では、重ねた層も切る（角に斜めに掛けたリボン）。はみ出していなければ書かない。
    const cut = imported([card({ "overflow-x": "hidden", "overflow-y": "hidden" })]);
    assert.deepEqual(at(cut.nodes, "cornerRadius"), offset === undefined ? [] : [0], JSON.stringify(place));
  }
});

test("offset に書ける大きさ（1000）を超えてはみ出すものは、枠の中に収める", () => {
  const far = (y: number): unknown[] => at(imported([box({ height: 3000 }), box({ y: 100, height: 100, style: { display: "block", position: "relative", "background-color": "rgb(238, 238, 238)" }, children: [words({ y, width: 60, height: 100, style: { position: "absolute" } })] })]).nodes, "offset");
  assert.deepEqual([far(1100), far(1101)], [[{ y: 1000 }], []]);
});

test("移動・同じ比の拡大・回転は知らせず、裏返し・ゆがみ・立体は知らせる", () => {
  const told = (transform: string): boolean => imported([words({ x: 20, y: 20, width: 100, height: 30, style: { transform } })]).warnings.some((w) => w.includes("transform"));
  for (const ok of ["matrix(1, 0, 0, 1, 10, 0)", "matrix(1.2, 0, 0, 1.2, 0, 0)", "matrix(0, 1, -1, 0, 0, 0)"]) assert.equal(told(ok), false, ok);
  for (const bad of ["matrix(-1, 0, 0, 1, 0, 0)", "matrix(1, 0, 0.3, 1, 0, 0)", "matrix(1, 0, 0, 0.5, 0, 0)", "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)"]) assert.equal(told(bad), true, bad);
});

test("外せなかった回転は、文字・写真があれば知らせる。回した要素・SVG・単色の棒は知らせない", () => {
  const told = (child: SnapshotBox): boolean => imported([child]).warnings.some((w) => w.includes("回転"));
  const half = "matrix(-1, 0, 0, -1, 0, 0)";
  assert.equal(told(words({ width: 20, height: 119, style: { transform: half } })), true);
  assert.equal(told(box({ style: { display: "block", transform: half }, children: [words({})] })), true);
  assert.equal(told(words({ rotation: 180, style: { transform: half } })), false);
  assert.equal(told(words({ style: { transform: "matrix(1, 0, 0, 1, 10, 0)" } })), false);
  assert.equal(told(box({ height: 4, style: { display: "block", "background-color": "rgb(0, 0, 0)", transform: "matrix(0, 1, -1, 0, 0, 0)" } })), false);
  assert.equal(told(box({ style: { display: "block", transform: half }, children: [box({ tag: "img", name: "img", width: 20, height: 20, src: "https://shop.example/arrow.svg" })] })), false);
});
