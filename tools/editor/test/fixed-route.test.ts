import assert from "node:assert/strict";
import { test } from "node:test";
import { fixedRoute } from "../src/screen-links.ts";
import type { JsonObject } from "../src/json.ts";

test("コンポーネントの中に決まった行き先が 1 つだけあれば、その画面を返す", () => {
  const go = (route: string): JsonObject => ({ type: "button", onTap: { type: "navigate", route } });
  const holds = (...children: JsonObject[]): JsonObject => ({ args: { to: "" }, body: { type: "column", children } });
  assert.equal(fixedRoute(holds({ type: "text" }, go("products"))), "products");
  assert.equal(fixedRoute(holds(go("products"), go("sale"))), null);
  assert.equal(fixedRoute(holds(go("${args.to}"))), null);
  assert.equal(fixedRoute(holds(go("products"), go("${args.to}"))), null);
  assert.equal(fixedRoute(holds()), null);
  assert.equal(fixedRoute(null), null);
});
