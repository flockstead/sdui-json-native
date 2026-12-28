import assert from "node:assert/strict";
import { test } from "node:test";

import { namesFrom, namesQuery, onlyCollections, onlyCollectionsWords } from "../src/collection-condition.ts";
import type { Json } from "../src/json.ts";
import { conditionNote } from "../src/expression-words.ts";

const gid = (n: number) => `gid://store/Collection/${n}`;
const term = (n: number, name = "collection") => `data.${name}.value.id == '${gid(n)}'`;

test("コレクションの gid と比べる条件だけを読む。期間が付いていてもよい", () => {
  assert.deepEqual(onlyCollections(`\${${term(1)}}`), [gid(1)]);
  assert.deepEqual(onlyCollections(`\${${term(1)} || ${term(2)} || ${term(1)}}`), [gid(1), gid(2)]);
  assert.deepEqual(onlyCollections(`\${env.now >= timestamp('2027-01-01T00:00:00+09:00') && (${term(1)} || ${term(2)})}`), [gid(1), gid(2)]);
});

test("ほかの形が少しでも混ざれば、言い換えない", () => {
  for (const visible of [undefined, true, false, null, "", "${true}", `\${${term(1)} && state.on}`, `\${${term(1)} || state.on}`, `\${${term(1)} || ${term(2, "other")}}`, `\${!(${term(1)})}`, `\${data.collection.value.id != '${gid(1)}'}`, "${data.product.value.id == 'gid://store/Product/1'}", "${env.route.handle == 'snowboards'}", `\${${term(1)}} の`]) assert.equal(onlyCollections(visible), null, String(visible));
  assert.equal(conditionNote(`\${${term(1)}}`), "選んだコレクションの一覧だけに出ます。");
});

test("名前が全部分かるときだけ、名前で言う", () => {
  const names = namesFrom({ nodes: [{ id: gid(1), title: " スノーボード🏂 " }, null, { id: gid(2), title: "ワックス" }, { id: gid(3), title: "" }, { id: gid(4), title: "か\u3099" }, { id: gid(5), title: "板" }] });
  assert.equal(onlyCollectionsWords([gid(1)], names), "「スノーボード🏂」の一覧だけに出す");
  assert.equal(onlyCollectionsWords([1, 2, 4].map(gid), names), "「スノーボード🏂」「ワックス」「か\u3099」の一覧だけに出す");
  assert.equal(onlyCollectionsWords([1, 2, 4, 5].map(gid), names), "「スノーボード🏂」「ワックス」「か\u3099」ほか 1 つの一覧だけに出す");
  assert.equal(onlyCollectionsWords([gid(1), gid(3)], names), "選んだコレクションの一覧だけに出す");
  for (const data of [null, [], {}, { nodes: {} }] as Json[]) assert.equal(namesFrom(data).size, 0);
  assert.deepEqual(namesQuery([gid(1)]).variables, { ids: [gid(1)] });
});
