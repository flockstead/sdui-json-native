// アクションと async が名前で指す先（src/release-targets.ts）。指す先が無いと両 OS で黙って何もしない。
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { checkTargets } from "../src/release-targets.ts";

const found = (document: unknown, library: unknown = null) => checkTargets(document as Json, library as Json).map((i) => `${i.path} ${i.message}`);
const tap = (...actions: unknown[]) => ({ type: "button", props: { title: "x" }, onTap: actions });

test("reload・loadMore・async の source が画面のどの data にも無いものを知らせる（ノードの data も数える）", () => {
  const doc = {
    data: { items: { request: { path: "/i" }, paging: { items: "list" } } },
    body: {
      type: "column",
      children: [
        tap({ type: "reload", source: "items" }, { type: "reload", source: "itmes" }, { type: "loadMore", source: "items" }, { type: "reload", source: "detail" }),
        { type: "async", source: "detial", data: { detail: { request: { path: "/d" } } }, content: { type: "text", props: { text: "x" } } },
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/0/onTap/1/source reload の source itmes という名前のデータソースが画面に無い（何もしない）",
    "/body/children/1/source async の source detial という名前のデータソースが画面に無い（何もしない）",
  ]);
});

test("loadMore の先に paging が無いものを知らせ、式の名前は見ない", () => {
  const doc = { data: { feed: { request: { path: "/f" } } }, body: tap({ type: "loadMore", source: "feed" }, { type: "reload", source: "${state.s}" }) };
  assert.deepEqual(found(doc), ["/body/onTap/0/source loadMore の先のデータソース feed に paging が無い（続きを読まない）"]);
});

test("focus・scrollTo・swipeCard の先の部品が無い・違う部品のものを知らせる", () => {
  const doc = {
    body: {
      type: "column",
      children: [
        { type: "textField", id: "name", props: { bind: "name" } },
        { type: "list", id: "feed", props: { items: "${state.items}" }, template: { type: "text", props: { text: "${item}" } } },
        { type: "swipeCards", id: "deck", props: { items: "${state.cards}" }, template: { type: "text", props: { text: "${item}" } } },
        tap(
          { type: "focus", target: "name" },
          { type: "focus", target: "feed" },
          { type: "focus", target: null },
          { type: "scrollTo", target: "feed", to: "top" },
          { type: "scrollTo", target: "fed", to: "top" },
          { type: "swipeCard", target: "deck", direction: "left" },
          { type: "swipeCard", target: "name", direction: "left" },
        ),
      ],
    },
  };
  assert.deepEqual(found(doc), [
    "/body/children/3/onTap/1/target focus の先の textField が無い：id が feed のノードは list で textField でない（何もしない）",
    "/body/children/3/onTap/4/target scrollTo の先の scroll・list・grid が無い：id が fed のノードが無い（何もしない）",
    "/body/children/3/onTap/6/target swipeCard の先の swipeCards が無い：id が name のノードは textField で swipeCards でない（何もしない）",
  ]);
});

test("式の id のノードがある画面・束を渡さずに束の部品を使う画面は id を見ない。束を渡せば束の中の id・data も数える", () => {
  const dynamic = { body: { type: "column", children: [{ type: "textField", id: "${item.key}", props: { bind: "a" } }, tap({ type: "focus", target: "x" })] } };
  assert.deepEqual(found(dynamic), []);
  const uses = { body: { type: "column", children: [{ type: "@component/search" }, tap({ type: "focus", target: "q" }, { type: "reload", source: "hits" })] } };
  assert.deepEqual(found(uses), []);
  const library = { components: { search: { body: { type: "textField", id: "q", props: { bind: "q" }, data: { hits: { request: { path: "/s" } } } } } } };
  assert.deepEqual(found(uses, library), []);
  const typo = { body: { type: "column", children: [{ type: "@component/search" }, tap({ type: "focus", target: "qq" })] } };
  assert.deepEqual(found(typo, library).map((s) => s.split(" ")[0]), ["/body/children/1/onTap/0/target"]);
});

test("focus は部品の中の欄を「使う側の id/中の id」で指せる。いつも 2 つ以上ある id は知らせる", () => {
  const components = {
    field: { args: { bind: "a" }, body: { type: "column", children: [{ type: "textField", id: "input", props: { bind: "a" } }] } },
    root: { body: { type: "textField", id: "inner", props: { bind: "b" } } },
  };
  const screen = (children: unknown[], ...ids: string[]) => ({ version: 1, components, body: { type: "column", children: [...children, tap(...ids.map((id) => ({ type: "focus", target: id })))] } });
  const twice = [{ type: "@component/field", id: "name" }, { type: "@component/field", id: "郵便❤️" }];
  assert.deepEqual(found(screen(twice, "name/input", "郵便❤️/input", "input", "name/inptu")), [
    '/body/children/2/onTap/2/target focus の先の id input の textField が 2 つある（何もしない）。部品の中の欄なら、部品を使うノードに id を書いて "使う側の id/input" で指す',
    "/body/children/2/onTap/3/target focus の先の textField が無い：id が name/inptu のノードが無い（何もしない）",
  ]);
  // 中身のルートが欄なら、使う側の id で指す。1 回だけ使う部品は中の id のままでよい。
  assert.deepEqual(found(screen([{ type: "@component/root", id: "email" }, { type: "@component/field" }], "email", "input")), []);
  // 出し分けた欄は、同時に描かれるとは限らない。
  assert.deepEqual(found(screen([{ ...twice[0], visible: "${state.k}" }, { ...twice[1], visible: "${!state.k}" }], "input")), []);
  const panel = (bind: string) => ({ type: "panel", props: { bind }, children: [{ type: "@component/field" }] });
  assert.deepEqual(found(screen([panel("state.a"), panel("state.b")], "input")), []);
});

test("scrollTo の key が、scroll のすぐ中の子に無いものを知らせる（一覧は項目の値で引くので決めきれない）", () => {
  const go = (key: string) => tap({ type: "scrollTo", target: "page", key });
  const label = (id: string) => ({ type: "text", id, props: { text: "A" } });
  const scroll = (...children: unknown[]) => ({ version: 1, body: { type: "scroll", id: "page", children } });
  assert.deepEqual(found(scroll(go("place"), label("place"))), []);
  assert.deepEqual(found(scroll(go("gone"), label("place"))), ["/body/children/0/onTap/0/key scrollTo の key gone という id の子が、scroll page のすぐ中に無い（何もしない）"]);
  // 1 段奥の子は指せない（仕様 9 節）。
  assert.equal(found(scroll(go("place"), { type: "column", children: [label("place")] })).length, 1);
  // 式の key・式の id があるときは決めきれない。
  assert.deepEqual(found(scroll(go("${state.k}"), label("place"))), []);
  assert.deepEqual(found(scroll(go("gone"), label("${state.id}"))), []);
  assert.deepEqual(found({ version: 1, body: { type: "column", children: [go("x"), { type: "list", id: "page", template: label("row") }] } }), []);
});

test("スクロールをまるごとコンポーネントにしても、使う側の id・中の id で指せる", () => {
  const components = {
    shelf: { body: { type: "scroll", children: [{ type: "@component/place" }, { type: "@component/place", id: "second" }] } },
    outer: { body: { type: "@component/shelf" } },
    place: { body: { type: "text", id: "place", props: { text: "A" } } },
  };
  const go = (use: string, key?: string) => found({ version: 1, components, body: { type: "column", children: [tap({ type: "scrollTo", target: "page", ...(key === undefined ? {} : { key }) }), { type: use, id: "page" }] } });
  for (const use of ["@component/shelf", "@component/outer"]) for (const key of [undefined, "place", "second"]) assert.deepEqual(go(use, key), [], `${use} ${key}`);
  assert.equal(go("@component/shelf", "gone").length, 1);
  assert.equal(go("@component/place").length, 1);
});
