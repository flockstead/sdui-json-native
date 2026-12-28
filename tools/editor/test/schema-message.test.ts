// スキーマに合わない所の知らせ（schema-message.ts）。1 つの間違いを、直し方の分かる 1 つの文にする。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { createValidator } from "../src/validate.ts";

const schema = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "schema", "sdui.schema.json"), "utf8")) as Json;
const validate = createValidator(schema);
const lines = (body: Json, rest: Record<string, Json> = {}): string[] => validate({ version: 1, ...rest, body }).map((p) => `${p.path} ${p.message}`);
const text = (props: Record<string, Json>): Json => ({ type: "text", props: { text: "a", ...props } });
const button = (onTap: Json): Json => ({ type: "button", props: { title: "a" }, onTap });

test("値の形の誤りは、書ける形を 1 行に並べる", () => {
  const colors = '"@color/テーマの名前"、"#RRGGBB" の形の色、${…} の式、オブジェクト { … }';
  assert.deepEqual(lines(text({ color: "red" })), [`/body/props/color "red" は書けない（書けるのは ${colors}）`]);
  assert.deepEqual(lines({ type: "column", props: { alignment: "flex-start" } }), ['/body/props/alignment "flex-start" は書けない（書けるのは "start"、"center"、"end"、${…} の式）']);
  assert.deepEqual(lines(button("buy")), ['/body/onTap "buy" は書けない（書けるのは オブジェクト { … }、配列 [ … ]）']);
  assert.deepEqual(lines({ type: "column", children: ["が❤️"] }), ['/body/children/0 "が❤️" は書けない（書けるのは オブジェクト { … }）']);
  // 長い値は、絵文字の途中で切らない。
  assert.match(lines({ type: "column", children: ["🎁".repeat(60)] })[0] ?? "", /^\/body\/children\/0 "(?:🎁){39}… は書けない/);
});

test("CSS の書き方の値には、直した形を添える", () => {
  assert.match(lines(text({ fontSize: "16px" }))[0] ?? "", /単位も引用符も付けずに 16 と書く$/);
  assert.match(lines(text({ padding: "16" }))[0] ?? "", /単位も引用符も付けずに 16 と書く$/);
  assert.match(lines(text({ width: "100%" }))[0] ?? "", /親いっぱいに広げるなら "fill" と書く$/);
  assert.doesNotMatch(lines(text({ color: "16" }))[0] ?? "", /単位/);
});

test("足りないキーは名前だけを言い、type で選ばれていない形の誤りを混ぜない", () => {
  assert.deepEqual(lines(button({ type: "navigate", to: "detail" })), ["/body/onTap route が無い"]);
  assert.deepEqual(lines(button({ type: "share" })), ["/body/onTap text・url のどれかが要る"]);
  assert.deepEqual(lines({ type: "image", props: { src: "https://example.com/a.png" } }), ["/body/props url が無い"]);
  assert.deepEqual(lines(button({})), ["/body/onTap type が無い"]);
  assert.deepEqual(lines(button({ action: "setState", path: "a", value: 1 })), ["/body/onTap type が無い"]);
  assert.deepEqual(lines({ props: { text: "a" } }), ["/body type が無い"]);
  // 列の形（do）の中の誤りは、中だけを言う。
  assert.deepEqual(lines(button({ do: [{ type: "toast" }] })), ["/body/onTap/do/0 message が無い"]);
  assert.deepEqual(lines(button([{ type: "back" }, { type: "openURL" }])), ["/body/onTap/1 url が無い"]);
});

test("アクションの列でない所に書いた do は、足りないキーを言う（問題なしにしない）", () => {
  const back: Json = { do: [{ type: "back" }] };
  const screen = { version: 1, navigation: { actions: [back] }, body: { type: "text", props: { text: "a" } } };
  assert.deepEqual(validate(screen).map((p) => p.path), ["/navigation/actions/0"]);
  assert.ok(lines({ type: "button", props: { title: "a" }, menu: [back] }).length > 0);
  assert.ok(lines({ type: "text", props: { text: "a" } }, { data: { x: { do: [] } } }).length > 0);
  assert.ok(validate({ version: 1, do: [] }).length > 0);
});

test("とても深い値でも落ちない", () => {
  let deep: Json = [];
  for (let i = 0; i < 20000; i++) deep = [deep];
  assert.match(lines(text({ color: deep }))[0] ?? "", /^\/body\/props\/color 配列 \[ … \] は書けない/);
});

test("type の無いノードの子の誤りは、一緒に言う", () => {
  assert.deepEqual(lines({ props: { spacing: "x" }, children: [{ type: "image", props: {} }] }), ["/body type が無い", "/body/children/0/props url が無い"].sort());
});

test("いくつかの形のどれかの値は、書いた形の中の誤りだけを言う", () => {
  assert.deepEqual(lines({ type: "column", props: { background: { linear: { colors: ["#FF0000"] } } } }), ["/body/props/background/linear/colors 2 個以上並べる"]);
  assert.deepEqual(lines(button({ type: "scrollTo", target: "a", to: "top", key: "b" })).sort(), ["to", "key"].map((k) => `/body/onTap/${k} ${k === "to" ? '"top"' : '"b"'} は、ほかのキーと一緒には書けない（どれかを外す）`).sort());
});

test("範囲と null は、そのまま直せる文にする", () => {
  assert.deepEqual(lines(text({ opacity: 2 })), ["/body/props/opacity 1 以下の数にする"]);
  assert.deepEqual(lines(button({ type: "toast", message: null })), ["/body/onTap/message null は書けない"]);
  assert.deepEqual(validate({ version: "1", body: { type: "text", props: { text: "a" } } }).map((p) => p.message), ['"1" は書けない（書けるのは 整数）。単位も引用符も付けずに 1 と書く']);
});

test("スキーマの pattern には、どれも日本語の言い方がある（足したら PATTERN_NAMES にも足す）", () => {
  const patterns = new Set<string>();
  const visit = (value: Json): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (typeof value === "object" && value !== null) {
      if (typeof value.pattern === "string") patterns.add(value.pattern);
      Object.values(value).forEach(visit);
    }
  };
  visit(schema);
  assert.ok(patterns.size > 5);
  for (const pattern of patterns) {
    const check = createValidator({ $id: "https://example.com/p", $defs: { document: { type: "object", properties: { body: { type: "string", pattern } } } } });
    // どの pattern にも合わない文字（空白と改行だけ）。
    const message = check({ body: "\n" }).map((p) => p.message).join();
    assert.doesNotMatch(message, /に合う文字/, pattern);
  }
});
