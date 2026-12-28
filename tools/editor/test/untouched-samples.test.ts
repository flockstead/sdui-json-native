import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { untouchedTexts } from "../src/release-untouched.ts";
import { placedNode } from "../src/tree.ts";

test("置いたままの QR コード・バーコード・地図も知らせる。直したものは知らせない", () => {
  const texts = (...children: JsonObject[]) => untouchedTexts({ version: 1, body: { type: "column", children } }).map(({ text }) => text);
  assert.deepEqual(texts(placedNode("qrCode"), placedNode("barcode"), placedNode("map")), ["QR コードの見本", "バーコードの見本", "地図の見本の場所"]);
  const map = placedNode("map");
  const pinned = (title: string): JsonObject => ({ ...map, props: { ...(map.props as JsonObject), pins: [{ latitude: 34.7, longitude: 135.5, title }] } });
  assert.deepEqual(texts(pinned("ピン")), ["地図の「ピン」"]);
  assert.deepEqual(texts(pinned("大阪店"), { type: "qrCode", props: { value: "${state.code}" } }, { type: "map", props: { latitude: 1, longitude: 2 } }), []);
});

test("後ろに足しただけの表・グラフの見本を知らせる（何も書いていない表の行は empty-lists.ts）", () => {
  const texts = (node: Json) => untouchedTexts({ version: 1, body: { type: "column", children: [node] } }).map(({ text }) => text);
  const table = (...rows: Json[]): Json => ({ type: "table", props: { columns: ["項目", "内容"], rows } });
  const sample = [["サイズ", "M"], ["色", "ネイビー"]];
  assert.deepEqual(texts(table(...sample, ["素材", "綿"])), ["表の見本"]);
  assert.deepEqual(texts(table(...sample, ["", "　"])), ["表の見本"]);
  // 1 行でも書き直していれば、見本とはみなさない。
  assert.deepEqual(texts(table(["サイズ", "L"], ["色", "ネイビー"])), []);
  assert.deepEqual(texts(table(["営業時間", "11:00〜20:00"], ["", ""], ["", { text: "", icon: "check" }], ["休み", ""])), []);
  assert.deepEqual(texts(table()), []);
});
