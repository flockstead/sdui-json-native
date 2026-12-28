import assert from "node:assert/strict";
import { test } from "node:test";
import { argLabels, argPickKind } from "../src/arg-labels.ts";
import { liftChangeable, MAX_CHANGEABLE } from "../src/component-args.ts";
import { componentsOf, declaredArgs, expandForPreview, makeComponent, usedArgs } from "../src/components.ts";
import type { Json, JsonObject } from "../src/json.ts";
import { isTextKey, sourceTexts } from "../src/locale-texts.ts";
import { retargetScreens } from "../src/navigation.ts";
import { checkRelease } from "../src/release-check.ts";
import { untouchedTexts } from "../src/release-untouched.ts";
import { TEMPLATES } from "../src/templates.ts";

const card = (): JsonObject => structuredClone(TEMPLATES.find(({ id }) => id === "card")!.node) as JsonObject;
const text = (value: string, props: JsonObject = {}): JsonObject => ({ type: "text", props: { text: value, ...props } });

test("カードの見出し・説明・写真を引数にし、開いた見た目は元のまま", () => {
  const document: JsonObject = { version: 1, body: { type: "column", children: [card()] } };
  const made = makeComponent(document, [{ slot: "children", index: 0 }], "春のカード", { changeable: true });
  assert.ok(made !== null);
  const definition = componentsOf(made.document)["春のカード"];
  assert.deepEqual(declaredArgs(definition), { image: "https://example.com/image.png", title: "見出し", description: "説明の文" });
  const use = (made.document.body as { children: Array<JsonObject & { type: string }> }).children[0]!;
  assert.deepEqual(use.args, declaredArgs(definition));
  const shown = expandForPreview(componentsOf(made.document), use, {}, [])!;
  assert.deepEqual(shown.scope.args, use.args);
  assert.deepEqual(document.body, { type: "column", children: [card()] });
  assert.deepEqual(untouchedTexts(made.document).map((found) => found.text), ["「見出し」", "「説明の文」"]);
  assert.deepEqual(sourceTexts(made.document), ["見出し", "説明の文"]);
});

test("2 つ目からは番号を付け、欄の呼び名も番号で見分ける", () => {
  const { args } = liftChangeable({ type: "column", children: [text("あ"), text("い"), text("大きい", { fontSize: 20 }), { type: "button", props: { title: "買う" } }] }, ["text2"]);
  assert.deepEqual(args, { text: "あ", text3: "い", title: "大きい", buttonTitle: "買う" });
  assert.deepEqual([...argLabels(["text", "text2", "title2", "image2"]).values()], ["文字", "文字 2", "見出し 2", "画像 2"]);
  assert.deepEqual([...argLabels(["route", "route2"], new Set(["route", "route2"])).values()], ["タップすると移る画面", "タップすると移る画面 2"]);
  assert.equal(argPickKind("image2"), "image");
  assert.ok(isTextKey("title2", true) && isTextKey("buttonTitle3", true) && !isTextKey("title2") && !isTextKey("route2", true));
});

test("式を含む文字・空の文字・中のコンポーネントに渡す値・データの読み込みは引数にしない", () => {
  const body: JsonObject = {
    type: "column",
    data: { list: { request: { type: "text", props: { text: "そのまま" } } } },
    children: [text("${item.name}"), text("合計 ${state.n} 円"), text("$${x}"), text(""), { type: "@component/x", args: { title: "あ" } }],
  };
  assert.deepEqual(liftChangeable(body), { body, args: {} });
});

test("太字・リンクの記法、範囲ごとの文字、読み上げの文が別にあるものは、元のまま残す", () => {
  const body: JsonObject = {
    type: "column",
    children: [
      text("**太字** と [規約](https://example.com)", { format: "markdown" }),
      text("x", { format: "${state.f}" }),
      text("x", { spans: [{ text: "y" }] }),
      { type: "button", props: { title: "買う", accessibilityLabel: "赤い靴を買う" } },
    ],
  };
  assert.deepEqual(liftChangeable(body), { body, args: {} });
  assert.deepEqual(liftChangeable(text("x", { format: "plain" })).args, { text: "x" });
});

test("写真の説明も、写真と一緒に引数にする（空の説明は、飾りの印なのでそのまま）", () => {
  const image = (alt: string): JsonObject => ({ type: "image", props: { url: "https://cdn.test/a.png", alt } });
  assert.deepEqual(liftChangeable(image("桜")).args, { image: "https://cdn.test/a.png", alt: "桜" });
  assert.equal((liftChangeable(image("")).body.props as JsonObject).alt, "");
});

test("引数で渡した行き先も、公開の前に無い画面を知らせ、画面を消すときは元の値も付け替える", () => {
  const document: JsonObject = { version: 1, body: { type: "column", children: [{ type: "column", children: [], onTap: [{ type: "navigate", route: "old" }] }] } };
  const made = makeComponent(document, [{ slot: "children", index: 0 }], "入口", { changeable: true })!.document;
  const routes = (names: string[]) => checkRelease([{ name: "home", document: made }, ...names.map((name) => ({ name, document: { version: 1, body: { type: "column" } } }))], null).filter((issue) => issue.kind === "route").length;
  assert.deepEqual([routes([]), routes(["old"])], [1, 0]);
  const next = retargetScreens(new Map([["home", made]]), "old", "new").get("home")!;
  assert.doesNotMatch(JSON.stringify(next), /"old"/);
});

test("行き先は、値を渡さない navigate だけ引数にする", () => {
  const plain: Json = { type: "navigate", route: "sale" };
  const withParams: Json = { type: "navigate", route: "product", params: { handle: "a" } };
  const withResult: Json = { type: "navigate", route: "pick", onResult: [] };
  const lifted = liftChangeable({ type: "column", onTap: [plain, withParams, withResult], onAppear: [plain], children: [] });
  assert.deepEqual(lifted.args, { route: "sale" });
  assert.deepEqual(lifted.body.onTap, [{ type: "navigate", route: "${args.route}" }, withParams, withResult]);
  assert.deepEqual(lifted.body.onAppear, [plain]);
});

test("引数の数は上限まで。超えた分は元の文字のまま残る", () => {
  for (const count of [MAX_CHANGEABLE - 1, MAX_CHANGEABLE, MAX_CHANGEABLE + 1]) {
    const { body, args } = liftChangeable({ type: "column", children: Array.from({ length: count }, (_, i) => text(`文字${i}`)) });
    assert.equal(Object.keys(args).length, Math.min(count, MAX_CHANGEABLE));
    const last = (body.children as Array<{ props: { text: string } }>)[count - 1]!.props.text;
    assert.equal(last.startsWith("${args."), count <= MAX_CHANGEABLE);
  }
});

test("クーポンのコードを引数にしたら、コピーする文字も同じ引数を写す", () => {
  const code = (text: string): JsonObject => ({ type: "text", props: { text, fontSize: 24 } });
  const button = (...steps: Json[]): JsonObject => ({ type: "button", props: { title: "コピー" }, onTap: steps });
  const copied = (...children: Json[]) => JSON.stringify(liftChangeable({ type: "column", children }).body).match(/"type":"copy","text":"([^"]*)"/)?.[1];
  assert.equal(copied(code("SALE10"), button({ type: "copy", text: "SALE10" })), "${args.copyText}");
  // 手順の成功の列の中でも、文字より前にあっても同じ。
  assert.equal(copied(button({ type: "request", request: {}, onSuccess: [{ type: "copy", text: "SALE10" }] }), code("SALE10")), "${args.copyText}");
  // 見えている文字と違うもの・同じ文字が 2 つあって決まらないものは、そのまま。
  assert.equal(copied(code("SALE10"), button({ type: "copy", text: "OTHER" })), "OTHER");
  assert.equal(copied(code("SALE10"), code("SALE10"), button({ type: "copy", text: "SALE10" })), "SALE10");
});

test("設定の行の文字を引数にしたら、スイッチの読み上げの名前も同じ引数にする", () => {
  const row = (spoken: string) => liftChangeable({ type: "row", children: [{ type: "text", props: { text: "通知" } }, { type: "toggle", props: { bind: "a", accessibilityLabel: spoken } }] }).body;
  assert.match(JSON.stringify(row("通知")), /"accessibilityLabel":"\$\{args\.text\}"/);
  assert.match(JSON.stringify(row("お知らせを受け取る")), /"accessibilityLabel":"お知らせを受け取る"/);
});

test("動画・QR コード・開くリンクも、使う所ごとに変えられる。番号の文字と同じバーコードは、文字と一緒に変わる", () => {
  const lifted = liftChangeable({
    type: "column",
    children: [
      { type: "video", props: { url: "https://example.com/a.mp4" } },
      { type: "qrCode", props: { value: "https://example.com/coupon" } },
      { type: "barcode", props: { value: "0042" } },
      { type: "text", props: { text: "0042" } },
      { type: "button", props: { title: "予約する" }, onTap: [{ type: "openURL", url: "https://example.com/reserve" }] },
    ],
  });
  assert.deepEqual(lifted.args, { video: "https://example.com/a.mp4", text: "0042", buttonTitle: "予約する", link: "https://example.com/reserve", code: "https://example.com/coupon" });
  const [video, qr, barcode, , button] = lifted.body.children as JsonObject[];
  assert.deepEqual([video?.props, qr?.props, barcode?.props, button?.onTap], [{ url: "${args.video}" }, { value: "${args.code}" }, { value: "${args.text}" }, [{ type: "openURL", url: "${args.link}" }]]);
  assert.deepEqual([...argLabels(["video", "code", "link"]).values()], ["動画", "コードの中身", "リンク先"]);
});

test("項目を重ねて並べる枠（stack の items）の中の item・index は、コンポーネントにしても項目のもののまま", () => {
  const pins = { type: "stack", props: { items: [{ x: 0.2 }] }, template: { type: "text", props: { text: "${index + 1}", stackAlignment: { x: "${item.x}" } } } };
  const made = makeComponent({ version: 1, body: { type: "column", children: [pins] } }, [{ slot: "children", index: 0 }], "地図");
  assert.deepEqual(componentsOf(made?.document ?? null)["地図"], { body: pins });
});

test("押すと開く質問の欄は「質問」「答え」と呼ぶ。1 つだけ書いた手順（配列でない onTap）の行き先も欄にする", () => {
  const faq = (n: string, q: string): JsonObject => ({
    type: "column",
    children: [
      { type: "row", onTap: { type: "setState", path: `faq${n}`, value: `\${state.faq${n} != true}` }, children: [{ type: "text", props: { text: q } }] },
      { type: "text", visible: `\${state.faq${n} == true}`, props: { text: `${q}の答え` } },
    ],
  });
  const { args } = liftChangeable({ type: "column", children: [faq("", "送料"), faq("2", "返品"), { type: "text", props: { text: "問い合わせ" }, onTap: { type: "navigate", route: "contact" } }] });
  assert.deepEqual(args, { question: "送料", answer: "送料の答え", question2: "返品", answer2: "返品の答え", text: "問い合わせ", route: "contact" });
  assert.deepEqual([...argLabels(Object.keys(args)).values()].slice(0, 4), ["質問", "答え", "質問 2", "答え 2"]);
  // 訳す文字・置いたときのままの文字としても数える。
  assert.ok(["question", "answer2"].every((key) => isTextKey(key, true)));
});

test("欄の名前で何の文字かが分かる：見出しの下の薄い文字は説明、コピーする文字はそう呼び、手順の番号は欄にしない", () => {
  const labels = (label: string) => {
    const node = TEMPLATES.find((template) => template.label === label)?.node;
    assert.ok(node !== undefined, label);
    return [...argLabels(Object.keys(liftChangeable(node).args)).values()];
  };
  assert.deepEqual(labels("一覧の行"), ["見出し", "説明"]);
  assert.deepEqual(labels("番号の付いた手順"), ["見出し", "説明", "見出し 2", "説明 2", "見出し 3", "説明 3"]);
  assert.deepEqual(labels("クーポンのコード"), ["文字", "コピーする文字", "ボタンの文字"]);
  // 手順 1 つだけなら、置いた所ごとに番号を変えられるように残す。
  const step = (TEMPLATES.find((template) => template.label === "番号の付いた手順")?.node.children as JsonObject[])[0] as JsonObject;
  assert.deepEqual(liftChangeable(step).args, { text: "1", title: "商品を選ぶ", description: "説明" });
});

test("読み込み中・失敗したときの文字は、置くたびに変える欄にしない", () => {
  const text = (words: string): JsonObject => ({ type: "text", props: { text: words } });
  const body: JsonObject = { type: "column", children: [text("おすすめ"), { type: "async", props: { source: "items" }, loading: text("読み込んでいます"), error: text("読み込めませんでした"), content: text("売り切れ") }] };
  const { body: next, args } = liftChangeable(body);
  assert.deepEqual(Object.values(args), ["おすすめ", "売り切れ"]);
  assert.match(JSON.stringify(next), /"error":\{"type":"text","props":\{"text":"読み込めませんでした"\}\}/);
});

test("いくつもの一覧の行に同じ文字があれば、1 つの欄にする。一覧の外の文字は別々のまま", () => {
  const text = (words: string): JsonObject => ({ type: "text", props: { text: words } });
  const list = (words: string): JsonObject => ({ type: "list", props: { items: "${data.a.value}" }, template: { type: "column", children: [text(words)] } });
  const body = { type: "column", children: [text("送料無料"), text("送料無料"), list("売り切れ"), list("売り切れ"), list("残りわずか")] };
  const { body: next, args } = liftChangeable(body);
  assert.deepEqual(Object.values(args), ["送料無料", "送料無料", "売り切れ", "残りわずか"]);
  const rows = (next.children as JsonObject[]).slice(2, 4).map((node) => JSON.stringify(node.template));
  assert.equal(rows[0], rows[1]);
});

test("札のことばを引数にすると、押したときに探すことばと、開く画面の題も同じ引数で変わる", () => {
  const params = { q: "ニット", title: "「ニット」の検索結果", category: "tops" };
  const { body, args } = liftChangeable({ ...text("ニット"), onTap: { type: "navigate", route: "results", params } });
  assert.deepEqual(args, { text: "ニット" });
  assert.deepEqual((body.onTap as JsonObject).params, { q: "${args.text}", title: "「${args.text}」の検索結果", category: "tops" });
});

test("中の文字を消して使わなくなった引数は、欄に出さない（どれを読むか分からない書き方があれば全部出す）", () => {
  const args = { eyebrow: "上", title: "題", 色: "red" };
  const text = (value: string) => ({ type: "text", props: { text: value } });
  const names = (...children: Json[]) => Object.keys(usedArgs({ args, argTypes: { eyebrow: "text" }, body: { type: "column", children } }));
  assert.deepEqual(names(text("${args.title}")), ["title"]);
  assert.deepEqual(names(text("${upper(args.eyebrow) + args.色}")), ["eyebrow", "色"]);
  assert.deepEqual(names({ type: "@component/inner", args: { label: "${args.title}" } }), ["title"], "渡す所のキー args は、読む式ではない");
  assert.deepEqual(names(text("${args['title']}")), ["eyebrow", "title", "色"]);
  assert.deepEqual(names(text("本文")), []);
});
