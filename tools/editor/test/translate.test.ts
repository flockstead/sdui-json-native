import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json } from "../src/json.ts";
import { countRows, EMPTY_TABLE, localizedOf, pointerOf, readTable, reusableTranslations, rowsOf, seedTable, translatedElsewhere, withNewScreen, withTranslation, type TranslateResource, type TranslationTable } from "../src/translate.ts";
import { placeName } from "../src/translate-view.ts";

const screen = (head: string): TranslateResource => ({
  base: "cart",
  kind: "screen",
  document: {
    navigation: { title: "カート ❤️" },
    body: {
      type: "column",
      children: [
        { type: "text", id: "head", props: { text: head } },
        { type: "text", props: { text: "カート ❤️" } },
        { type: "button", props: { label: "注文する" } },
      ],
    },
  },
});

const text = (document: Json, ...path: Array<string | number>): unknown => path.reduce<unknown>((value, step) => (value as Record<string | number, unknown>)?.[step], document);

test("訳がない・済み・古いを見分ける（同じ原文は 1 行）", () => {
  const before = screen("か\u3099いこく");
  let table = withTranslation(EMPTY_TABLE, before, "カート ❤️", "Cart ❤️");
  table = withTranslation(table, before, "か\u3099いこく", "Overseas");
  assert.deepEqual(rowsOf(before, table).map((row) => [row.source, row.status, row.pointers.length]), [
    ["カート ❤️", "done", 2],
    ["か\u3099いこく", "done", 1],
    ["注文する", "untranslated", 1],
  ]);
  // 元の文を変えると、その行は古い（前の訳と前の原文を出す）。
  const after = screen("海外へ送る");
  const rows = rowsOf(after, table);
  assert.deepEqual(rows.map((row) => [row.source, row.status, row.text, row.previous]), [
    ["カート ❤️", "done", "Cart ❤️", undefined],
    ["海外へ送る", "stale", "Overseas", "か\u3099いこく"],
    ["注文する", "untranslated", "", undefined],
  ]);
  assert.deepEqual(countRows(rows), { total: 3, untranslated: 1, stale: 1 });
  // 訳し直すと済みになる。
  assert.equal(rowsOf(after, withTranslation(table, after, "海外へ送る", "Ship abroad")).find((row) => row.source === "海外へ送る")?.status, "done");
});

test("言語の版は古い訳も当て、訳が 1 つも無ければ作らない", () => {
  const before = screen("か\u3099いこく");
  const table = withTranslation(EMPTY_TABLE, before, "か\u3099いこく", "Overseas");
  const localized = localizedOf(screen("海外へ送る"), table) as Json;
  assert.equal(text(localized, "body", "children", 0, "props", "text"), "Overseas");
  assert.equal(text(localized, "navigation", "title"), "カート ❤️");
  assert.equal(localizedOf(before, EMPTY_TABLE), null);
  // 元の文書は変えない。
  assert.equal(text(before.document, "body", "children", 0, "props", "text"), "か\u3099いこく");
});

test("部品が入れ替わった所の訳は使わず、消した文言の訳は次の保存で捨てる", () => {
  const before = screen("見出し");
  const table = withTranslation(EMPTY_TABLE, before, "見出し", "Heading");
  const moved: TranslateResource = { ...before, document: { body: { type: "column", children: [{ type: "button", props: { text: "見出し" } }] } } };
  assert.equal(rowsOf(moved, table)[0]?.status, "untranslated");
  const next = withTranslation(table, moved, "見出し", "");
  assert.equal(next.entries.cart, undefined);
});

test("同じ原文を後から足した所にも済んだ訳を当てる", () => {
  const before = screen("見出し");
  const table = withTranslation(EMPTY_TABLE, before, "注文する", "Order");
  const doc = structuredClone(before.document) as { body: { children: Json[] } };
  doc.body.children.push({ type: "button", props: { label: "注文する" } });
  const localized = localizedOf({ ...before, document: doc }, table) as Json;
  assert.equal(text(localized, "body", "children", 3, "props", "label"), "Order");
});

test("右の欄で作った言語の版から表を作る（表があれば触らない）", () => {
  const before = screen("見出し");
  const localized = structuredClone(before.document) as { body: { children: Array<{ props: Record<string, string> }> } };
  (localized.body.children[2] as { props: Record<string, string> }).props.label = "Order";
  const seeded = seedTable(EMPTY_TABLE, before, localized as unknown as Json);
  assert.deepEqual(seeded.entries.cart, { "/body/children/2/props/label": { source: "注文する", text: "Order", owner: "button#" } });
  assert.equal(seedTable(seeded, before, null), seeded);
  assert.equal(seedTable(seeded, before, localized as unknown as Json), seeded);
});

test("表の読み込みは形の違う所を捨て、場所の名前は JSON Pointer", () => {
  assert.deepEqual(readTable({ version: 1, entries: { a: { "/x": { source: "s", text: "t" }, "/y": { source: 1 } }, b: [] } }), { version: 1, entries: { a: { "/x": { source: "s", text: "t" } } } });
  assert.deepEqual(readTable(null), EMPTY_TABLE);
  assert.equal(pointerOf(["a/b", "c~d", 0]), "/a~1b/c~0d/0");
});

test("言語の版を作り直す候補と、表を保存するか", async () => {
  const { localePlan, shouldSaveTable } = await import("../src/translate.ts");
  const cart = screen("見出し");
  const other: TranslateResource = { base: "_app.shop", kind: "app", document: { tabs: [{ id: "home", label: "ホーム", icon: "house", route: "cart" }] } };
  const table = withTranslation(EMPTY_TABLE, cart, "注文する", "Order");
  assert.deepEqual(localePlan([cart, other], table, () => false).map((item) => item.base), ["cart"]);
  // もう版があれば、訳が 1 つも無くなっても元の文書にそろえる。
  assert.deepEqual(localePlan([cart, other], EMPTY_TABLE, (base) => base === "cart"), [{ base: "cart", document: cart.document }]);
  assert.equal(shouldSaveTable(EMPTY_TABLE, null, "h"), false);
  assert.equal(shouldSaveTable(table, null, "h"), true);
  assert.equal(shouldSaveTable(table, "h", "h"), false);
  assert.equal(shouldSaveTable(EMPTY_TABLE, "h", "g"), true);
});

test("場合によって変わる文字も、訳の表に 1 文ずつ覚え、言語の版と行き来できる", () => {
  const document: Json = { body: { type: "text", props: { text: "${env.n >= 3 ? '割引中' : 'あと ' + env.n + ' 点'}" } } };
  const resource: TranslateResource = { base: "cart", kind: "screen", document };
  let table = withTranslation(EMPTY_TABLE, resource, "割引中", "Sale");
  table = withTranslation(table, resource, "点", "more");
  assert.deepEqual(rowsOf(resource, table).map((row) => [row.source, row.text, row.status]), [["割引中", "Sale", "done"], ["あと", "", "untranslated"], ["点", "more", "done"]]);
  const localized = localizedOf(resource, table);
  assert.deepEqual(localized, { body: { type: "text", props: { text: "${env.n >= 3 ? 'Sale' : 'あと ' + env.n + ' more'}" } } });
  assert.deepEqual(seedTable(EMPTY_TABLE, resource, localized), table);
  assert.equal(placeName(document, rowsOf(resource, table)[0]?.pointers[0] ?? ""), "文（場合によって変わる文の一部。つなぐ空白も書けます）");
});

test("式の枝を入れ替え・足しても、別の文の訳は当てない。文だけ直したときは古い訳を使う", () => {
  const of = (text: string): TranslateResource => ({ base: "cart", kind: "screen", document: { body: { type: "text", props: { text } } } });
  const before = of("${env.member ? '会員価格' : '通常価格'}");
  let table = withTranslation(withTranslation(EMPTY_TABLE, before, "会員価格", "Member price"), before, "通常価格", "Regular price");
  const text = (resource: TranslateResource, used = table) => ((localizedOf(resource, used) ?? resource.document) as { body: { props: { text: string } } }).body.props.text;
  const swapped = of("${!env.member ? '通常価格' : '会員価格'}");
  assert.equal(text(swapped), "${!env.member ? 'Regular price' : 'Member price'}");
  const added = of("${env.vip ? 'VIP価格' : env.member ? '会員価格' : '通常価格'}");
  assert.equal(text(added), "${env.vip ? 'VIP価格' : env.member ? 'Member price' : 'Regular price'}");
  // 入れ替えた後に 1 つ訳し直しても、ほかの文の訳は残る。
  assert.equal(text(swapped, withTranslation(table, swapped, "通常価格", "List price")), "${!env.member ? 'List price' : 'Member price'}");
  const reworded = of("${env.member ? '会員さま価格' : '通常価格'}");
  assert.equal(text(reworded), "${env.member ? 'Member price' : 'Regular price'}");
  assert.deepEqual(rowsOf(reworded, table).map((row) => row.status), ["stale", "done"]);
  // 条件も文も変わった所には、古い訳を当てない。
  assert.equal(text(of("${env.guest ? '初めての方' : '通常価格'}")), "${env.guest ? '初めての方' : 'Regular price'}");
  // 形の違う言語の版からは読み直さない。
  const localized = localizedOf(before, table);
  assert.deepEqual(seedTable(EMPTY_TABLE, swapped, localized), EMPTY_TABLE);
  assert.deepEqual(seedTable(EMPTY_TABLE, before, localized), table);
  assert.deepEqual(readTable(JSON.parse(JSON.stringify(table)) as Json), table);
  table = withTranslation(table, before, "会員価格", "");
  assert.deepEqual(rowsOf(before, table).map((row) => row.status), ["untranslated", "done"]);
});

test("つなぐ空白は、訳に書いたものを使い、書いていなければ原文のものを使う", () => {
  const resource: TranslateResource = { base: "cart", kind: "screen", document: { body: { type: "text", props: { text: "${'あと' + env.n + ' 点'}" } } } };
  const table = withTranslation(withTranslation(EMPTY_TABLE, resource, "あと", "Add "), resource, "点", "more");
  assert.deepEqual(localizedOf(resource, table), { body: { type: "text", props: { text: "${'Add ' + env.n + ' more'}" } } });
});

const ALL = ["cart", "a", "b", "c", "p"];

test("ほかの画面でもう訳した同じ文の訳を使える（訳し方が分かれたら、まとめては入れない）", () => {
  const cart = screen("海外へ送る");
  const other = (base: string, head: string): TranslateResource => ({ ...screen(head), base });
  let table = withTranslation(EMPTY_TABLE, other("a", "x"), "注文する", "Order");
  table = withTranslation(table, other("b", "x"), "注文する", "Order");
  table = withTranslation(table, other("a", "x"), "カート ❤️", "Cart ❤️");
  assert.deepEqual([...reusableTranslations(rowsOf(cart, table), translatedElsewhere(table, "cart", ALL))], [["カート ❤️", "Cart ❤️"], ["注文する", "Order"]]);
  // 自分の訳は「ほかの画面の訳」に数えない。
  assert.equal(translatedElsewhere(table, "a", ALL).has("カート ❤️"), false);
  table = withTranslation(table, other("c", "x"), "注文する", "Place order");
  assert.deepEqual(translatedElsewhere(table, "cart", ALL).get("注文する"), ["Order", "Place order"]);
  assert.deepEqual([...reusableTranslations(rowsOf(cart, table), translatedElsewhere(table, "cart", ALL)).keys()], ["カート ❤️"]);
  // もう訳した行には入れない。
  table = withTranslation(table, cart, "カート ❤️", "Basket ❤️");
  assert.equal(reusableTranslations(rowsOf(cart, table), translatedElsewhere(table, "cart", ALL)).size, 0);
});

test("場合によって変わる文の一部には、ほかの画面の訳をまとめて入れない", () => {
  const part: TranslateResource = { base: "p", kind: "screen", document: { body: { type: "text", props: { text: "${state.a ? '注文する' : '戻る'}" } } } };
  const table = withTranslation(EMPTY_TABLE, screen("x"), "注文する", "Order");
  assert.ok(rowsOf(part, table).some((row) => row.source === "注文する"));
  assert.equal(reusableTranslations(rowsOf(part, table), translatedElsewhere(table, "p", ALL)).size, 0);
});

test("ほかの画面の訳のうち、そのまま使えないものは出さない", () => {
  const of = (base: string, value: string): TranslateResource => ({ base, kind: "screen", document: { body: { type: "text", props: { text: value } } } });
  const elsewhere = (from: TranslateResource, source: string, translated: string, bases = ALL) => translatedElsewhere(withTranslation(EMPTY_TABLE, from, source, translated), "p", bases).get(source);
  // 前後につなぐ文の一部。
  assert.equal(elsewhere(of("a", "${'あと ' + env.n + ' 点'}"), " 点", " more"), undefined);
  // 差し込みが足りない・写しただけで訳していない。
  assert.equal(elsewhere(of("a", "合計 ${state.n} 円"), "合計 ${state.n} 円", "Total yen"), undefined);
  assert.equal(elsewhere(of("a", "合計 ${state.n} 円"), "合計 ${state.n} 円", "合計 ${state.n} 円"), undefined);
  assert.deepEqual(elsewhere(of("a", "合計 ${state.n} 円"), "合計 ${state.n} 円", "Total ¥${state.n}"), ["Total ¥${state.n}"]);
  assert.deepEqual(elsewhere(of("a", "SALE ❤️"), "SALE ❤️", "SALE ❤️"), ["SALE ❤️"]);
  // もう無い画面。
  assert.equal(elsewhere(of("a", "閉じる"), "閉じる", "Close", ["p"]), undefined);
});

test("文を、もう訳した同じ文に直したら、前の訳でなく済んだ訳を当てる", () => {
  const page = (...lines: string[]): TranslateResource => ({ base: "home", kind: "screen", document: { version: 1, body: { type: "column", children: lines.map((line) => ({ type: "text", props: { text: line } })) } } });
  const before = page("こんにちは", "さようなら");
  const table = withTranslation(withTranslation(EMPTY_TABLE, before, "こんにちは", "Hello"), before, "さようなら", "Bye");
  const after = page("こんにちは", "こんにちは");
  assert.deepEqual(countRows(rowsOf(after, table)), { total: 1, untranslated: 0, stale: 0 });
  assert.deepEqual([0, 1].map((i) => text(localizedOf(after, table) as Json, "body", "children", i, "props", "text")), ["Hello", "Hello"]);
});

/** 文を縦に並べただけの画面。 */
const lines = (...texts: string[]): TranslateResource => ({ base: "cart", kind: "screen", document: { body: { type: "column", children: texts.map((value) => ({ type: "text", props: { text: value } })) } } });

test("訳した文の前に足す・消す・並べ替えても、訳は同じ文に付いたままで、隣の文に当てない", () => {
  const before = lines("甲", "乙", "丙");
  const table = [["甲", "A"], ["乙", "B"], ["丙", "C"]].reduce((made, [source, text]) => withTranslation(made, before, source as string, text as string), EMPTY_TABLE);
  const seen = (...texts: string[]) => rowsOf(lines(...texts), table).map((row) => `${row.source}:${row.status}:${row.text}`);
  assert.deepEqual(seen("新", "甲", "乙", "丙"), ["新:untranslated:", "甲:done:A", "乙:done:B", "丙:done:C"]);
  assert.deepEqual(seen("乙", "丙"), ["乙:done:B", "丙:done:C"]);
  assert.deepEqual(seen("丙", "甲", "乙"), ["丙:done:C", "甲:done:A", "乙:done:B"]);
  // 足した文を訳しても、ずれた文の訳は残る。
  const added = lines("新", "甲", "乙", "丙");
  assert.deepEqual(rowsOf(added, withTranslation(table, added, "新", "New")).map((row) => row.text), ["New", "A", "B", "C"]);
  // 足した文は、訳すまで元の文のまま。前にあった文の訳を後から当てない。
  assert.deepEqual(rowsOf(added, withTranslation(table, added, "丙", "C2")).map((row) => row.text), ["", "A", "B", "C2"]);
});

test("前に文を足した後に日付や値段を直した文は、似た文の訳を古い訳として出す", () => {
  const before = lines("セール", "12/28 までの限定価格", "送料無料");
  const table = [["セール", "Sale"], ["12/28 までの限定価格", "Until Dec 28"], ["送料無料", "Free shipping"]].reduce((made, [source, text]) => withTranslation(made, before, source as string, text as string), EMPTY_TABLE);
  const rows = rowsOf(lines("新着のお知らせ", "セール", "12/31 までの限定価格", "送料無料"), table);
  assert.deepEqual(rows.map((row) => [row.status, row.text, row.previous]), [["untranslated", "", undefined], ["done", "Sale", undefined], ["stale", "Until Dec 28", "12/28 までの限定価格"], ["done", "Free shipping", undefined]]);
});

test("場合によって変わる文も、前に同じ形の文を足したときに、隣の文の訳を当てない", () => {
  const choice = (yes: string, no: string) => `\${state.a ? '${yes}' : '${no}'}`;
  const before = lines(choice("会員", "はじめて"));
  const table = withTranslation(withTranslation(EMPTY_TABLE, before, "会員", "Member"), before, "はじめて", "Guest");
  assert.deepEqual(rowsOf(lines(choice("雨", "晴れ"), choice("会員", "はじめて")), table).map((row) => [row.source, row.text]), [["雨", ""], ["晴れ", ""], ["会員", "Member"], ["はじめて", "Guest"]]);
});

test("画面を作り始める：前の同じ名前の画面の訳は残さず、複製なら元の画面の訳に印を付けて写す", () => {
  const page = (base: string, text: string): TranslateResource => ({ base, kind: "screen", document: { version: 1, body: { type: "text", props: { text } } } });
  const record = Object.values(withTranslation(EMPTY_TABLE, page("a", "返品は 7 日まで 📦"), "返品は 7 日まで 📦", "Returns within 7 days").entries.a ?? {})[0];
  assert.ok(record);
  const table: TranslationTable = { version: 1, entries: { a: { "/body/props/text": record }, b: { "/body/props/text": { ...record, text: "old" } } } };
  assert.equal(withNewScreen(table, "c", null), table);
  assert.deepEqual(withNewScreen(table, "b", null).entries, { a: table.entries.a });
  const copied = withNewScreen(table, "b", "a");
  assert.deepEqual(copied.entries, { a: table.entries.a, b: { "/body/props/text": { ...record, copied: true } } });
  // 書き込んで読み直しても印は残る。よく似た文（日にちだけ直した文）にも、元の訳を古い訳として出さない。
  const read = readTable(JSON.parse(JSON.stringify(copied)));
  const rows = (text: string, base: string) => rowsOf(page(base, text), read).map((row) => row.status);
  assert.deepEqual([rows("返品は 7 日まで 📦", "b"), rows("返品は 14 日まで 📦", "b"), rows("返品は 14 日まで 📦", "a")], [["done"], ["untranslated"], ["stale"]]);
});
