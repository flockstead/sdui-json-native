import assert from "node:assert/strict";
import { test } from "node:test";
import { clientHeader, clientHeaderNames, setVariant } from "../src/client-headers.ts";
import { rolloutClient } from "../src/rollout.ts";

test("0.3.1 までの見出し X-JsonUI-… も読む", () => {
  const headers = new Headers({ "X-JsonUI-Bucket": " abcdefgh ", "X-JsonUI-App-Version": "1.2.3", "X-JsonUI-Platform": "iOS", "X-JsonUI-Library-Version": "0.1.0" });
  assert.deepEqual(rolloutClient(headers), { bucketId: "abcdefgh", appVersion: "1.2.3", platform: "ios" });
  assert.equal(clientHeader(headers, "Library-Version"), "0.1.0");
});

test("新しい名前があれば、中身が空でも古い名前は見ない。どちらも無ければ空文字", () => {
  assert.equal(clientHeader(new Headers({ "X-Sdui-Platform": "ios", "X-JsonUI-Platform": "android" }), "Platform"), "ios");
  assert.equal(clientHeader(new Headers({ "X-Sdui-Platform": "", "X-JsonUI-Platform": "android" }), "Platform"), "");
  assert.equal(clientHeader(new Headers(), "Platform"), "");
});

test("Vary に両方の名前を書き、応答も両方の名前で付けて外す", () => {
  assert.equal(clientHeaderNames("Bucket", "Platform"), "X-Sdui-Bucket, X-JsonUI-Bucket, X-Sdui-Platform, X-JsonUI-Platform");
  const headers: Record<string, string> = {};
  setVariant(headers, "rollout");
  assert.deepEqual(headers, { "X-Sdui-Variant": "rollout", "X-JsonUI-Variant": "rollout" });
  setVariant(headers, null);
  assert.deepEqual(headers, {});
});
