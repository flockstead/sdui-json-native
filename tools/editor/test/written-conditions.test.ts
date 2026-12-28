import assert from "node:assert/strict";
import { test } from "node:test";

import { conditionNote } from "../src/expression-words.ts";
import { showsWritten, writtenConditions } from "../src/written-conditions.ts";
import type { Json } from "../src/json.ts";

const COLLECTION = "data.collection.value.id == 'gid://store/Collection/1'";
const TWO = `${COLLECTION} || data.collection.value.id == 'gid://store/Collection/2'`;
const TIME = "(env.now + 32400000) % 604800000";
const WEEKEND = `(${TIME} >= 172800000 && ${TIME} < 345600000)`;
const words = (visible: Json) => writtenConditions(visible)?.map((each) => each.words) ?? null;

test("アシスタントが付けた条件を、1 つずつ言葉にする", () => {
  assert.deepEqual(words(`\${${WEEKEND}}`), ["毎週 土・日だけ"]);
  assert.deepEqual(words(`\${${WEEKEND.slice(1, -1)}}`), ["毎週 土・日だけ"]);
  assert.deepEqual(words(`\${(${TIME} >= 0 && ${TIME} < 86400000 || ${TIME} >= 345600000 && ${TIME} < 604800000)}`), ["毎週 月・火・水・木だけ"]);
  assert.deepEqual(words("${env.now % 604800000 >= 86400000 && env.now % 604800000 < 172800000}"), ["毎週 金だけ"]);
  assert.deepEqual(words(`\${env.loggedIn == true && env.bought == false && ${WEEKEND} && (${TWO})}`), ["ログインしている人にだけ", "まだ買ったことがない人にだけ", "毎週 土・日だけ", "選んだコレクションの一覧だけに"]);
  assert.equal(conditionNote(`\${env.loggedIn == true && ${COLLECTION}}`), "ログインしている人にだけ、選んだコレクションの一覧だけに出ます。");
});

test("1 つだけ外すと、期間とほかの条件は残る", () => {
  const period = "env.now >= timestamp('2027-01-01T00:00:00+09:00')";
  const visible = `\${${period} && (env.loggedIn == true && (${TWO}))}`;
  const [login, lists] = writtenConditions(visible) ?? [];
  assert.equal(login?.without, `\${${period} && (${TWO})}`);
  assert.equal(lists?.without, `\${${period} && (env.loggedIn == true)}`);
  assert.deepEqual(writtenConditions(login?.without)?.map((each) => each.without), [`\${${period}}`]);
  assert.equal(writtenConditions(`\${${WEEKEND}}`)?.[0]?.without, undefined);
});

test("違う形が混ざれば読まない。選ぶ欄で足りる条件は、言葉の行にしない", () => {
  for (const rest of [`${COLLECTION} && state.on`, `env.loggedIn == true || ${COLLECTION}`, `!(${WEEKEND})`, `(${TIME} >= 172800000 && env.now < 345600000)`, `(${TIME} >= 1 && ${TIME} < 345600000)`, `(${TIME} >= 345600000 && ${TIME} < 172800000)`, "env.route.handle == 'a'"]) assert.equal(words(`\${${rest}}`), null, rest);
  for (const visible of [undefined, true, "${env.loggedIn == true}", "${state.on}"] as Array<Json | undefined>) assert.equal(showsWritten(visible), false, String(visible));
  for (const visible of [`\${${WEEKEND}}`, `\${${COLLECTION}}`, "${env.loggedIn == true && env.bought == false}"]) assert.equal(showsWritten(visible), true, visible);
});
