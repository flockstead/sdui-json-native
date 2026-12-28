// HTML の取り込みのテストで使う、ブラウザから読んだ箱（SnapshotBox）を短く書くための道具。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { htmlToDocument, type SnapshotBox } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { validate } from "./schema.ts";

/** 幅 390・高さ 100 の div。書いた欄だけを替える（style は丸ごと替わる）。 */
export const box = (partial: Partial<SnapshotBox>): SnapshotBox => ({ ...plainBox({ style: { display: "block" } }), ...partial });
/** style を何も読んでいない箱。 */
export const plainBox = (partial: Partial<SnapshotBox>): SnapshotBox => ({ tag: "div", name: "div", kind: "element", x: 0, y: 0, width: 390, height: 100, style: {}, children: [], ...partial });

const PAGE: Partial<SnapshotBox> = { tag: "body", name: "body", height: 800, viewportWidth: 390, viewportHeight: 800 };
/** 390×800 のページ。 */
export const body = (children: SnapshotBox[]): SnapshotBox => box({ ...PAGE, children });
export const plainBody = (children: SnapshotBox[]): SnapshotBox => plainBox({ ...PAGE, children });

/** 節 1 つのページを取り込んだ節の中身。書き出したものがスキーマに通ることも見る。 */
export function section(child: SnapshotBox): JsonObject {
  const { document } = htmlToDocument(body([child]));
  assert.deepEqual(validate(document as unknown as JsonObject), []);
  return document.body as JsonObject;
}

/** `test/html/<name>.html` を Chromium で描いた結果（描き直しは scripts/html-snapshots.ts）。 */
export const readSnapshot = (name: string): SnapshotBox => JSON.parse(readFileSync(join(import.meta.dirname, "html", `${name}.snapshot.json`), "utf8")) as SnapshotBox;

/** 箱と、その中の箱を全部（外側から）。 */
export const boxes = (box: SnapshotBox): SnapshotBox[] => [box, ...box.children.flatMap(boxes)];
export const boxNamed = (root: SnapshotBox, name: string): SnapshotBox | undefined => boxes(root).find((box) => box.name === name);
