import assert from "node:assert/strict";
import { test } from "node:test";
import { linkCopies, type CopyLink } from "../src/copy-link.ts";
import { liftChangeable } from "../src/component-args.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { replaceText } from "../src/text-search.ts";
import { templateNode } from "../src/templates.ts";

const text = (value: string): JsonObject => ({ type: "text", props: { text: value } });
const copy = (code: string): JsonObject => ({ type: "copy", text: code });
const button = (code: string): JsonObject => ({ type: "button", props: { title: "コピー" }, onTap: copy(code) });
const column = (...children: Json[]): JsonObject => ({ type: "column", children });
const page = (...children: Json[]): JsonObject => ({ version: 1, body: column(...children) });

/** 1 回だけの変更。 */
const withLinkedCopies = (base: Json, edited: Json): Json => linkCopies(null, "s", base, edited, undefined).document;

/** 同じ欄に続けて打つ。 */
function type(start: Json, group: string | undefined, ...edits: Array<(document: string) => string>): Json {
  let link: CopyLink | null = null;
  let document = start;
  for (const edit of edits) ({ document, link } = linkCopies(link, "s", document, JSON.parse(edit(JSON.stringify(document))) as Json, group));
  return document;
}
/** 初めの文字の部品を [value] にする（空なら欄と同じく text ごと消す）。 */
const write = (value: string) => (json: string) => json.replace(/\{"type":"text","props":\{[^}]*\}\}/, JSON.stringify({ type: "text", props: value === "" ? {} : { text: value } }));

test("クーポンのコードを直すと、コピーするコードも同じになる", () => {
  const before = { version: 1, body: column(templateNode("template:couponCode") as JsonObject) };
  const after = JSON.parse(JSON.stringify(before).replace('"text":"WELCOME10","fontSize"', '"text":"春の割引🌸","fontSize"')) as Json;
  assert.match(JSON.stringify(withLinkedCopies(before, after)), /"type":"copy","text":"春の割引🌸"/);
});

test("サーバに渡すクーポンのコード（「カートで使う」）も同じになる。ほかの値は変えない", () => {
  const use = (params: Json): JsonObject => ({ type: "button", props: { title: "カートで使う" }, onTap: { type: "request", request: { endpoint: "discount", params }, onSuccess: copy("ほか") } });
  const before = page(column(text("WINTER10"), { type: "row", children: [button("WINTER10"), use({ code: "WINTER10", id: "WINTER10" })] }));
  const after = page(column(text("ＳＰＲＩＮＧ20"), { type: "row", children: [button("SPRING20"), use({ code: "SPRING20", id: "WINTER10" })] }));
  assert.deepEqual(type(before, "a", write("ＳＰＲＩＮＧ20")), after);
  assert.equal(replaceText([["s", before]], "WINTER10", "SPRING20").count, 2); // 画面の文字と、コピーする文字
  assert.equal(JSON.stringify(replaceText([["s", before]], "WINTER10", "SPRING20").docs.get("s")), JSON.stringify(after).replace("ＳＰＲＩＮＧ20", "SPRING20"));
  const lifted = liftChangeable(before.body as JsonObject);
  assert.match(JSON.stringify(lifted.body), /"params":\{"code":"\$\{args\.(\w+)\}","id":"WINTER10"\}/);
});

test("全角で打ったコードは、半角でコピーする。その後に直しても、つながったまま", () => {
  const wide = withLinkedCopies(page(text("A10"), button("A10")), page(text("ＢＥ－２０ "), button("A10")));
  assert.deepEqual(wide, page(text("ＢＥ－２０ "), button("BE-20")));
  assert.deepEqual(withLinkedCopies(wide, page(text("C30"), button("BE-20"))), page(text("C30"), button("C30")));
  // 日本語の入ったコードは、打ったまま。
  assert.deepEqual(withLinkedCopies(page(text("A10"), button("A10")), page(text("冬セール１０"), button("A10"))), page(text("冬セール１０"), button("冬セール１０")));
});

test("消して 1 文字ずつ打ち直しても、つながったまま", () => {
  assert.deepEqual(type(page(text("A10"), button("A10")), "g", write(""), write("か\u3099"), write("か\u3099B")), page(text("か\u3099B"), button("か\u3099B")));
});

test("打っている途中の文字がコードと同じになっても、つなげない", () => {
  assert.deepEqual(type(page(text("お知らせ"), button("SALE")), "g", write(""), write("SALE"), write("SALEの")), page(text("SALEの"), button("SALE")));
  assert.deepEqual(type(page(text("見出し"), button("")), "g", write(""), write("春")), page(text("春"), button("")));
  assert.deepEqual(type(page(text("A"), button("A"), button("")), "g", write(""), write("B")), page(text("B"), button("B"), button("")));
});

test("元のコードに打ち直すと、コピーする文字も元に戻る。途中で式に変えても、打ちかけの文字を残さない", () => {
  const start = page(text("A10"), button("A10"));
  assert.deepEqual(type(start, "g", write("A1"), write("A10")), start);
  assert.deepEqual(type(start, "g", write("$"), write("${"), write("${state.x}")), page(text("${state.x}"), button("A10")));
});

test("間に取り消しがあれば、その後の様子から見直す", () => {
  const start = page(text("A"), button("A"));
  const { link } = linkCopies(null, "s", start, page(text("B"), button("A")), "g");
  const other = page(text("C"), button("Z"));
  assert.deepEqual(linkCopies(link, "s", other, page(text("D"), button("Z")), "g").document, page(text("D"), button("Z")));
  assert.equal(linkCopies(link, "s", start, start, undefined).link, null);
});

test("content・header などの枠、if の中の手順、長押し、文字そのものを押す形でも直る", () => {
  const swap = (document: Json): Json => withLinkedCopies(document, JSON.parse(write("B")(JSON.stringify(document))) as Json);
  assert.match(JSON.stringify(swap({ version: 1, body: { type: "async", source: "x", content: column(text("A"), button("A")) } })), /"copy","text":"B"/);
  assert.match(JSON.stringify(swap({ version: 1, body: { type: "list", header: column(text("A"), button("A")), children: [] } })), /"copy","text":"B"/);
  assert.match(JSON.stringify(swap(page(text("A"), { type: "button", onLongPress: [{ type: "if", condition: "${state.a}", then: [copy("A")] }] }))), /"copy","text":"B"/);
  const self = page({ ...text("A"), onTap: copy("A") });
  assert.deepEqual(withLinkedCopies(self, page({ ...text("B"), onTap: copy("A") })), page({ ...text("B"), onTap: copy("B") }));
});

test("離れた所・別のコード・残っている同じ文字・式・部品の増減では変えない", () => {
  const same = (before: Json, after: Json) => assert.equal(withLinkedCopies(before, after), after);
  same(page(text("A"), button("B")), page(text("C"), button("B")));
  same(page(text("A"), text("A"), button("A")), page(text("C"), text("A"), button("A")));
  same(page(column(column(text("A"))), button("A")), page(column(column(text("C"))), button("A")));
  same(page(text("A"), column(column(button("A")))), page(text("C"), column(column(button("A")))));
  same(page(text("${state.a}"), button("${state.a}")), page(text("C"), button("${state.a}")));
  same(page(text("A"), button("A")), page(button("A")));
  same(page(text("A"), text("B"), button("A")), page(text("B"), text("A"), button("A")));
  same(page(text("A"), button("A")), page(text("A"), button("Z")));
  same(null, page(text("A")));
});

test("同じコードのクーポンが 2 つ並んでも、直した方だけが変わる", () => {
  const card = (code: string, copied = code) => column(text(code), button(copied));
  assert.deepEqual(withLinkedCopies(page(card("A"), card("A")), page(card("B", "A"), card("A"))), page(card("B"), card("A")));
});

test("札のことばを直すと、押したときに探すことばと、開く画面の題も同じになる", () => {
  const chip = (word: string, params: JsonObject): JsonObject => ({ ...column(text(word)), onTap: { type: "navigate", route: "results", params } });
  const found = (word: string): JsonObject => ({ q: word, title: `「${word}」の検索結果`, sort: "new" });
  const others = chip("コート", found("コート"));
  assert.deepEqual(type(page(chip("ニット", found("ニット")), others), "g", write(""), write("T"), write("Tシャツ👕")), page(chip("Tシャツ👕", found("Tシャツ👕")), others));
  const tile = (title: string): JsonObject => ({ ...column(text(title)), onTap: [{ type: "navigate", route: "category", params: { title, category: "tops" } }] });
  assert.deepEqual(type(page(tile("トップス")), "g", write("カットソー")), page(tile("カットソー")));
});

test("英数字だけの値（種類の番号かもしれない）・式・一部だけ同じ値は変えない", () => {
  const same = (word: string, params: JsonObject) => {
    const after = page({ ...text("別"), onTap: { type: "navigate", route: "a", params } });
    assert.equal(withLinkedCopies(page({ ...text(word), onTap: { type: "navigate", route: "a", params } }), after), after);
  };
  same("tops", { category: "tops" });
  same("ニット", { q: "ニット帽", title: "「ニット」${state.a}", n: 1 });
});

test("札の文字を変えて見出しだけが付いて変わったら、前のままの検索の言葉・コレクションを言う", () => {
  const card = (word: string, params: JsonObject): JsonObject => ({ ...column(text(word)), onTap: { type: "navigate", route: "list", params } });
  const kept = (params: JsonObject, to: string) => linkCopies(null, "s", page(card("スノーボード", params)), page(card(to, params)), undefined).kept;
  assert.match(kept({ title: "スノーボード", q: "snowboard" }, "ウェア⛷️") ?? "", /検索の言葉は「snowboard」のまま/);
  assert.match(kept({ title: "スノーボード", handle: "boards", tag: "new" }, "ウェア") ?? "", /「boards」、.*「new」のまま/);
  // 検索の言葉も一緒に変わる・見出しが無い・ほかの値だけ・式なら言わない。
  assert.equal(kept({ title: "スノーボード", q: "スノーボード" }, "ウェア"), null);
  assert.equal(kept({ q: "snowboard" }, "ウェア"), null);
  assert.equal(kept({ title: "スノーボード", sort: "new", q: "${state.q}" }, "ウェア"), null);
  assert.equal(linkCopies(null, "s", page(text("SALE"), button("SALE")), page(text("NEW"), button("SALE")), undefined).kept, null);
});

test("画面に書いた電話番号・メールを直すと、かけ先・送り先も変わる（番号が無い・2 つある・別の番号なら変えない）", () => {
  const line = (shown: string, url: string): JsonObject => ({ ...text(shown), onTap: [{ type: "openURL", url }] });
  const after = (shown: string, url: string, next: string): Json => {
    const edited = withLinkedCopies(page(line(shown, url)), page(line(next, url)));
    return ((edited as { body: { children: Array<{ onTap: Array<{ url: string }> }> } }).body.children[0]?.onTap[0]?.url) ?? null;
  };
  assert.equal(after("お電話：03-1234-5678（平日 10 時〜）", "tel:0312345678", "お電話：０６ー９８７６ー５４３２（平日 10 時〜）"), "tel:0698765432");
  assert.equal(after("help@old.example まで📮", "mailto:help@old.example?subject=返品", "shop@new.example まで📮"), "mailto:shop@new.example?subject=返品");
  assert.equal(after("03-1234-5678", "tel:0312345678", "お電話はこちら"), "tel:0312345678");
  assert.equal(after("03-1234-5678 / 06-1111-2222", "tel:0312345678", "03-0000-0000 / 06-1111-2222"), "tel:0312345678");
  assert.equal(after("03-1234-5678", "tel:0120000000", "06-9876-5432"), "tel:0120000000");
  assert.equal(after("03-1234-5678", "https://shop.example/", "06-9876-5432"), "https://shop.example/");
});

test("前の部品を消して番号がずれただけの文字は、書き直したことにしない", () => {
  const button = { type: "button", props: { title: "予約を見る" }, onTap: { type: "navigate", route: "voucher", params: { people: "大人 2 名" } } };
  const icon = { type: "icon", props: { name: "people" } };
  const row = (...children: Json[]): JsonObject => ({ type: "row", children });
  const after = page(row(icon, text("大人 2 名"), text("AB-0831")), button);
  assert.equal(withLinkedCopies(page(row(icon, icon, text("大人 2 名"), text("AB-0831")), button), after), after);
});
