import assert from "node:assert/strict";
import { test } from "node:test";
import { changedItem } from "../src/preview-repeat.ts";

const photo = (url: string) => ({ image: url });

test("直した件・足した件の番号を返す", () => {
  const items = [photo("a"), photo("b"), photo("c")];
  assert.equal(changedItem(items, [photo("a"), photo("b"), photo("冬の❤️")]), 2);
  assert.equal(changedItem(items, [...items, photo("")]), 3);
  assert.equal(changedItem([], [photo("a")]), 0);
});

test("同じ中身で作り直しただけ・減っただけなら、今のページのまま", () => {
  const items = [photo("a"), photo("b")];
  assert.equal(changedItem(items, items), null);
  assert.equal(changedItem(items, [photo("a"), photo("b")]), null);
  assert.equal(changedItem(items, [photo("b")]), null);
  assert.equal(changedItem([], []), null);
});
