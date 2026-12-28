// お客さんのアプリの版で効く欄だけを出す（app-fields.ts）。

import assert from "node:assert/strict";
import { test } from "node:test";
import { barWorks, propWorks, showsField, workingFields } from "../src/app-fields.ts";
import { contentFields } from "../src/panel-content.ts";

test("アプリの版で効かない設定は出さない。もう書いてあるもの・版が分からないときは出す", () => {
  assert.deepEqual(["0.2.0", "0.3.0", "0.4.0", undefined, "読めない版"].map((library) => propWorks(library, "text", "rotation")), [false, false, true, true, true]);
  assert.deepEqual(["0.2.0", "0.3.0"].map((library) => propWorks(library, "column", "minWidth")), [false, true]);
  assert.deepEqual([propWorks("0.3.0", "toggle", "width", "hug"), propWorks("0.3.0", "toggle", "width", 120)], [false, true]);
  assert.equal(propWorks("0.2.0", "text", "offset", { x: 1 }), true);
  assert.equal(showsField("0.2.0", "text", { rotation: -8 }, "rotation"), true);
  assert.equal(showsField("0.2.0", "text", { rotation: null }, "rotation"), false);
});

test("上の帯の設定も、効くものだけ", () => {
  const keys = ["titleImage", "leadingActions", "confirmLeave", "actions"];
  const works = (library: string) => keys.filter((key) => barWorks(library, key));
  assert.deepEqual([works("0.2.0"), works("0.3.0"), works("0.4.0")], [["actions"], ["titleImage", "leadingActions", "actions"], keys]);
});

test("選ぶ欄は、効かない選択肢だけを外す。前の名前で書ける欄は残す", () => {
  const options = (library: string, props = {}) => {
    const kind = workingFields(library, "calendar", props, contentFields("calendar")).find((field) => field.key === "locale")?.kind;
    return typeof kind === "object" ? kind.options.map(([value]) => value) : null;
  };
  assert.deepEqual(options("0.2.0"), ["en", "ja"]);
  assert.deepEqual(options("0.2.0", { locale: "ko" }), ["en", "ja", "ko"]);
  assert.equal(options("0.3.0")?.length, 5);
  const keys = (type: string) => workingFields("0.2.0", type, {}, contentFields(type)).map((field) => field.key);
  assert.ok(keys("chart").includes("showsLegend"));
  assert.ok(!keys("grid").includes("minColumnWidth"));
  assert.ok(!keys("picker").includes("valueKey"));
});
