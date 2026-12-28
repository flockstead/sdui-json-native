import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { unpublishedEntrances, unpublishedTargets, missingText, unpublishedLines, waitingRoutes } from "../src/release-unpublished.ts";

const home: Json = {
  version: 1,
  components: { promoBanner: { args: { title: "", route: "" }, body: { type: "button", props: { title: "${args.title}" }, onTap: { type: "navigate", route: "${args.route}" } } } },
  body: {
    type: "column",
    children: [
      { type: "@component/promoBanner", args: { title: "冬のセール", route: "winter-sale" } },
      { type: "button", props: { title: "カートへ" }, onTap: { type: "navigate", route: "cart" } },
      { type: "button", props: { title: "ほかの店" }, onTap: { type: "navigate", route: "nowhere" } },
      { type: "button", props: { title: "自分" }, onTap: { type: "navigate", route: "home" } },
    ],
  },
};
const known = new Set(["home", "cart", "winter-sale"]);

test("一緒に公開しない・まだ公開していない画面へ移る入口を返す", () => {
  const found = unpublishedTargets([{ name: "home", draft: home }], new Set(["cart"]), known);
  assert.deepEqual(found, [{ screen: "home", route: "winter-sale", origin: "◆ お知らせのバナー「冬のセール」", at: "/body/children/0/args/route", kind: "unpublished" }]);
  assert.deepEqual(waitingRoutes(found), [{ route: "winter-sale", text: "画面「winter-sale」は、まだ公開していません。一緒に公開しないと、ここをタップしても開きません：画面「home」の ◆ お知らせのバナー「冬のセール」" }]);
  assert.match(unpublishedLines(found, (name) => name)[0] ?? "", /^この画面から開く「winter-sale」は、まだ公開していません/);
});

test("行き先が公開中か一緒に公開するなら知らせない。配信に無い名前と自分は見ない", () => {
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: home }], new Set(["cart", "winter-sale"]), known), []);
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: null }], new Set(), known), []);
});

test("同じ部品・同じ行き先は 1 つにまとめ、ボタンも名前で出す", () => {
  const doc: Json = {
    version: 1,
    body: { type: "button", props: { title: "見る" }, onTap: [{ type: "navigate", route: "lp" }], onLongPress: { type: "navigate", route: "lp" } },
  };
  const found = unpublishedTargets([{ name: "a", draft: doc }], new Set(), new Set(["a", "lp"]));
  assert.equal(found.length, 1);
  assert.equal(found[0]?.route, "lp");
  assert.match(found[0]?.origin ?? "", /見る/);
});

test("コンポーネントの引数で渡した行き先が配信に無い名前なら missing（ふつうの navigate は公開の前の検査に任せる）", () => {
  const found = unpublishedTargets([{ name: "home", draft: home }], new Set(["cart"]), new Set(["home", "cart"]));
  assert.deepEqual(found.map((t) => [t.route, t.kind]), [["winter-sale", "missing"]]);
  assert.equal(missingText(found[0]!), "◆ お知らせのバナー「冬のセール」 は、無い画面「winter-sale」へ移る（タップしても開かない）。行き先を直す");
});

test("部品の束の部品の引数で渡した行き先も見る", () => {
  const doc: Json = { version: 1, body: { type: "@component/banner", args: { route: "lp" } } };
  const library = { banner: { args: { route: "" }, body: { type: "button", onTap: { type: "navigate", route: "${args.route}" } } } };
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: doc }], new Set(["home"]), new Set(["home", "lp"])), []);
  assert.deepEqual(unpublishedTargets([{ name: "home", draft: doc }], new Set(["home"]), new Set(["home", "lp"]), library).map((t) => t.route), ["lp"]);
});

test("公開するアプリ全体の設定のタブ・URL が、まだ公開していない画面を開くなら知らせる", () => {
  const app = { version: 1, tabs: [{ id: "a", label: "ホーム", route: "home" }, { id: "b", label: "特集❤️", route: "lp" }, { id: "c", label: "外", route: "native" }], links: [{ pattern: "/lp", route: "lp" }] };
  const known = new Set(["home", "lp"]);
  assert.deepEqual(unpublishedEntrances([app, null], new Set(["home"]), known), [{ label: "下のタブ「特集❤️」", route: "lp" }, { label: "URL「/lp」", route: "lp" }]);
  assert.deepEqual(unpublishedEntrances([app], new Set(["home", "lp"]), known), []);
  assert.deepEqual(unpublishedEntrances([], new Set(), known), []);
});

test("1 画面の欄では、同じ行き先の入口がいくつあっても 1 行。無い画面へ移る入口は 1 つずつ", () => {
  const target = (route: string, origin: string, kind: "unpublished" | "missing" = "unpublished") => ({ screen: "home", route, origin, at: "/body", kind });
  const label = (name: string) => `${name} 特集`;
  assert.deepEqual(unpublishedLines([], label), []);
  assert.deepEqual(unpublishedLines([target("a", "画像"), target("a", "ボタン"), target("b", "画像"), target("x", "バナー", "missing")], label), [
    "この画面から開く「a 特集」「b 特集」は、まだ公開していません。「この画面を公開…」の窓で、一緒に公開するものに選べます。",
    "バナー は、無い画面「x 特集」へ移る（タップしても開かない）。行き先を直す",
  ]);
  // まとめて公開の窓でも、行き先ごとに 1 つ（同じ画面を足すボタンを並べない）。
  assert.deepEqual(waitingRoutes([target("a", "画像"), target("b", "画像"), target("a", "ボタン"), target("x", "バナー", "missing")]).map(({ route, text }) => [route, text.split("：")[1]]), [
    ["a", "画面「home」の 画像、画面「home」の ボタン"],
    ["b", "画面「home」の 画像"],
  ]);
  const many = (n: number) => unpublishedLines(Array.from({ length: n }, (_, i) => target(`s${i}`, "画像")), (name) => name)[0] ?? "";
  assert.deepEqual([4, 5, 6].map((n) => many(n).includes("など")), [false, false, true]);
});

test("呼び名が同じでも、別の部品の入口は別に数える。1 つの部品の中の同じ行き先は 1 つ", () => {
  const icon = (id: string): Json => ({ type: "icon", id, onTap: [{ type: "navigate", route: "lp" }, { type: "navigate", route: "lp" }] });
  const draft: Json = { version: 1, body: { type: "row", children: [icon("a"), icon("b")] } };
  assert.deepEqual(unpublishedTargets([{ name: "home", draft }], new Set(["home"]), new Set(["home", "lp"])).map(({ origin, at }) => [origin, at]), [
    ["アイコン", "/body/children/0/onTap/0"],
    ["アイコン", "/body/children/1/onTap/0"],
  ]);
});
