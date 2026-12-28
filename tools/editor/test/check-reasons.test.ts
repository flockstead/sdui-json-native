import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error 型の無い台本（tools/check-reasons.mjs）。
import { missingReasons } from "../../check-reasons.mjs";

test("理由の要る書き方は、すぐ上の行に理由のコメントがあるときだけ通す", () => {
  const lines = (source: string): number[] => missingReasons(source).map((found: { line: number }) => found.line);
  assert.deepEqual(lines("const a = 1;\nuseEffect(() => {}, []);"), [2]);
  assert.deepEqual(lines("  useLayoutEffect(() => {});"), [1]);
  assert.deepEqual(lines("// 描いた後でないと測れない。\nuseEffect(() => {}, []);"), []);
  assert.deepEqual(lines("// 離れたコメント\n\nuseEffect(() => {}, []);"), [3]);
  assert.deepEqual(lines("const a = b as unknown as Json;\nif (\"error\" in a) f();"), [1, 2]);
  assert.deepEqual(lines('const o = v !== null && typeof v === "object" && !Array.isArray(v);'), [1]);
  // 似た名前・読み込みは止めない。
  assert.deepEqual(lines('import { useEffect, useEffectEvent } from "react";\nconst f = useEffectEvent(g);'), []);
});
