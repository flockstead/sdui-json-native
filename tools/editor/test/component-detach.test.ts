import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { detachComponent } from "../src/component-detach.ts";
import { expandForPreview, makeComponent } from "../src/components.ts";
import { resolve } from "../src/sample.ts";
import { at } from "./node-paths.ts";
import { validate } from "./schema.ts";

type Obj = Record<string, any>;

const card: JsonObject = {
  args: { title: "無題", price: 0, note: "${そのまま}", tags: null },
  body: {
    type: "column",
    children: [
      { type: "text", props: { text: "${args.title}" } },
      { type: "text", props: { text: "${args.price} 円" } },
      { type: "text", props: { text: "${args.note}" }, visible: "${!isEmpty(args.note)}" },
      { type: "text", props: { text: "${args . title == 'セール' ? '特価' : 'ふつう'}" } },
      { type: "text", props: { text: "${state.args.title} ${data.x.args}" } },
    ],
  },
};

function screen(use: JsonObject, components: JsonObject = { card }): JsonObject {
  return { version: 1, components, body: { type: "column", children: [use] } };
}

test("引数を埋めた中身に置き換える：全体が args.名前 なら値そのもの、式の中は 名前の並びか (式) か リテラル、既定値の ${} は文字のまま", () => {
  const out = detachComponent(screen({ type: "@component/card", id: "c1", visible: "${state.show}", args: { title: "${item.name}", price: 500 } }), at(0));
  assert.ok(out.ok, JSON.stringify(out));
  const node = (out.value.document.body as Obj).children[0];
  assert.equal(node.type, "column");
  assert.equal(node.id, "c1");
  // visible は使う側のものを使う。
  assert.equal(node.visible, "${state.show}");
  const texts = node.children.map((child: Obj) => child.props.text);
  assert.deepEqual(texts, ["${item.name}", "500 円", "$${そのまま}", "${item.name == 'セール' ? '特価' : 'ふつう'}", "${state.args.title} ${data.x.args}"]);
  assert.equal(node.children[2].visible, undefined, "いつも真の条件は外す");
  // 定義は残す。
  assert.ok("card" in (out.value.document.components as Obj));
  assert.deepEqual(validate(out.value.document as Json), []);
});

test("解除した中身は、展開して描いたときと同じ値になる（使う側の item で評価）", () => {
  const use = { type: "@component/card", args: { title: "${item.name}", price: "${item.price * 2}", note: "${item.name}" } };
  const scope = { item: { name: "セール", price: 150 }, state: { args: { title: "s" } }, data: { x: { args: "d" } } };
  const expanded = expandForPreview({ card } as JsonObject, use as JsonObject, scope, []);
  assert.ok(expanded !== null);
  const out = detachComponent(screen(use as JsonObject), at(0));
  assert.ok(out.ok);
  const detached = (out.value.document.body as Obj).children[0];
  for (const [index, child] of (expanded.body.children as Obj[]).entries()) {
    assert.deepEqual(resolve(detached.children[index].props.text, scope), resolve(child.props.text, { ...expanded.scope, item: scope.item }), `children.${index}`);
  }
});

test("書き換えると意味が変わる所は解除せずに理由を返す", () => {
  const inList = {
    args: { label: null },
    body: { type: "list", props: { items: "${data.rows}" }, template: { type: "text", props: { text: "${args.label} ${item}" } } },
  };
  const listed = detachComponent(screen({ type: "@component/inList", args: { label: "${item.name}" } }, { inList }), at(0));
  assert.match(!listed.ok ? listed.error : "", /^「文字」に一覧の 1 件ごとの値を入れていて.*「文字」を決まった文字にすると/);
  // 項目を読まない値なら、一覧の中でも埋められる。
  assert.ok(detachComponent(screen({ type: "@component/inList", args: { label: "見出し" } }, { inList }), at(0)).ok);

  const whole = { args: { tags: null }, body: { type: "text", props: { text: "${length(args.tags)}" } } };
  const object = detachComponent(screen({ type: "@component/whole", args: { tags: ["a", "b"] } }, { whole }), at(0));
  assert.match(!object.ok ? object.error : "", /^「.+」の今の値のままでは切り離せません/);
  const mixed = detachComponent(screen({ type: "@component/whole", args: { tags: "a${state.b}" } }, { whole }), at(0));
  assert.match(!mixed.ok ? mixed.error : "", /^「.+」の今の値のままでは切り離せません/);

  const raw = { args: { a: 1 }, body: { type: "text", props: { text: "${args['a']}" } } };
  const indexed = detachComponent(screen({ type: "@component/raw" }, { raw }), at(0));
  assert.match(!indexed.ok ? indexed.error : "", /開発する人に/);

  assert.equal(detachComponent(screen({ type: "text", props: { text: "x" } }), at(0)).ok, false);
  assert.equal(detachComponent(screen({ type: "@component/none" }), at(0)).ok, false);
});

test("配列・オブジェクトの値も、全体が args.名前 の所にはそのまま置ける。中のコンポーネントの args も埋める", () => {
  const outer: JsonObject = {
    args: { rows: null, title: "t" },
    body: { type: "column", children: [{ type: "list", props: { items: "${args.rows}" }, template: { type: "text", props: { text: "${item}" } } }, { type: "@component/inner", args: { label: "${args.title}" } }] },
  };
  const inner = { args: { label: "" }, body: { type: "text", props: { text: "${args.label}" } } };
  const out = detachComponent(screen({ type: "@component/outer", args: { rows: [1, 2] } }, { outer, inner }), at(0));
  assert.ok(out.ok, JSON.stringify(out));
  const node = (out.value.document.body as Obj).children[0];
  assert.deepEqual(node.children[0].props.items, [1, 2]);
  assert.deepEqual(node.children[1], { type: "@component/inner", args: { label: "t" } });
});

test("画面に無いコンポーネントは配信の束から引く。文字列の中の ' と \\ はエスケープする", () => {
  const shared = { args: { q: "" }, body: { type: "text", props: { text: "${'「' + args.q + state.end}" } } };
  const out = detachComponent({ version: 1, body: { type: "column", children: [{ type: "@component/shared", args: { q: "it's \\ ok" } }] } }, at(0), { shared });
  assert.ok(out.ok);
  const text = (out.value.document.body as Obj).children[0].props.text;
  assert.equal(text, "${'「' + 'it\\'s \\\\ ok' + state.end}");
  assert.equal(resolve(text, { state: { end: "」" } }), "「it's \\ ok」");
});

test("値を埋めて答えの決まった式は、答えに置き換える（右の欄で文字として直せるように）。関数・画面の値を使う式と読めない式は残す", () => {
  const detached = (text: Json, args: Json = {}): Json => {
    const out = detachComponent({ version: 1, body: { type: "column", children: [{ type: "@component/a", args }] } }, at(0), { a: { args: { q: null, n: 3, raw: "${a}" }, body: { type: "text", props: { text } } } });
    assert.ok(out.ok);
    return (out.value.document.body as Obj).children[0].props.text;
  };
  assert.equal(detached("${args.q ?? (args.n == 3 ? 'おすすめ❤️' : 'ほか')}"), "おすすめ❤️");
  assert.equal(detached("${args.q ?? 'x'}", { q: "" }), "");
  assert.equal(detached("${args.n > 2}"), true);
  assert.equal(detached("${args.raw + ''}"), "$${a}", "式の書き方の文字は、文字のまま");
  for (const [from, to] of [["${args.n + state.a}", "${3 + state.a}"], ["${upper('a')}", "${upper('a')}"], ["${args.n ? }", "${3 ? }"], ["${null}", "${null}"], ["${args.n > 2} 件", "true 件"]] as const) assert.equal(detached(from), to);
});

test("一覧の 1 件の形をコンポーネントにして外すと、1 件ごとに変わる文字の書き方まで元に戻る", () => {
  const template: Json = { type: "text", props: { text: "${item.title}", accessibilityLabel: "${index + 1} 件目 ${item.title}" } };
  const document: Json = { version: 1, body: { type: "list", props: { items: [{ title: "が" }] }, template } };
  const made = makeComponent(document, [{ slot: "template" }], "札", { changeable: true });
  assert.ok(made);
  const detached = detachComponent(made.document, [{ slot: "template" }]);
  assert.ok(detached.ok);
  assert.deepEqual((detached.value.document.body as JsonObject).template, template);
});

test("文字とデータの値を混ぜた引数も、空かどうかを見る式・代わりのある式なら切り離せる", () => {
  const head = {
    args: { note: null },
    body: {
      type: "column",
      children: [
        { type: "text", visible: "${!isEmpty(args.note)}", props: { text: "${args.note}" } },
        { type: "text", visible: "${args.note != null && args.note != ''}", props: { text: "${args.note ?? (state.on ? 'a' : 'b')}" } },
      ],
    },
  };
  const note = "春の ${state.name}";
  const scope = { state: { name: "セール", on: true } };
  const out = detachComponent(screen({ type: "@component/head", args: { note } }, { head }), at(0));
  assert.ok(out.ok, JSON.stringify(out));
  for (const child of (out.value.document.body as Obj).children[0].children) {
    assert.equal(resolve(child.visible ?? true, scope), true);
    assert.equal(resolve(child.props.text, scope), "春の セール");
  }
  const spoken = detachComponent(screen({ type: "@component/two", args: { note } }, { two: { args: { note: null }, body: { type: "text", props: { text: "${args.note}、${state.on ? 'x' : ''}、${args.note}" } } } }), at(0));
  assert.ok(spoken.ok, JSON.stringify(spoken));
  assert.equal(resolve((spoken.value.document.body as Obj).children[0].props.text, scope), "春の セール、x、春の セール");
  // 値そのものを使う式・値で分かれる式・データの値だけを並べた値（空かもしれない）は、今までどおり断る。
  const refused = (text: string, value = note) => !detachComponent(screen({ type: "@component/one", args: { note: value } }, { one: { args: { note: null }, body: { type: "text", props: { text } } } }), at(0)).ok;
  for (const text of ["${length(args.note)}", "${args.note ?? state.a ? 'x' : 'y'}", "${'a' + args.note == ''}", "${isEmpty(args.note + 'a')}"]) assert.ok(refused(text), text);
  assert.ok(refused("${isEmpty(args.note)}", "${state.a}${state.b}"));
});

test("切り離すと、答えの決まった出す条件とつないだ文字も答えにする", () => {
  const banner = {
    args: { title: "", note: "" },
    body: {
      type: "column",
      props: { accessibilityLabel: "${args.title}、${args.note}" },
      children: ["title", "note"].map((key) => ({ type: "text", visible: `\${!isEmpty(args.${key})}`, props: { text: `\${args.${key}}` } })),
    },
  };
  const out = detachComponent(screen({ type: "@component/banner", args: { title: "夏の新作 $${x}" } }, { banner }), at(0));
  assert.ok(out.ok, JSON.stringify(out));
  const body = (out.value.document.body as Obj).children[0];
  assert.equal(body.props.accessibilityLabel, "夏の新作 $${x}、");
  // いつも出るものは条件を外し、空で出ないものは「隠している」にする（条件のままだと、文字を書いてもずっと出ない）。
  assert.deepEqual(body.children.map((child: Obj) => child.visible), [undefined, false]);
});
