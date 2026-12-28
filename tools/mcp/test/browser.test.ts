// ページを Chromium で描いて読む部分（browser.ts）。ブラウザの用意は open-browser.ts。
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Browser } from "playwright-core";
import { htmlToDocument, SNAPSHOT_STYLES, type SnapshotBox } from "../../editor/src/html-import.ts";
import { SNAPSHOT_WIDTH, snapshotBody } from "../../editor/src/html-snapshot.ts";
import { straightenTilts } from "../../editor/src/html-snapshot-tilt.ts";
import { readWritten } from "../../editor/src/html-snapshot-written.ts";
import { pageTexts, renderSnapshot, type RenderRequest } from "../src/browser.ts";
import { importSnapshot, parseSnapshotJson } from "../src/convert.ts";
import { openBrowser } from "./open-browser.ts";

let browser: Browser | null = null;
let skip: string | false = false;
before(async () => {
  ({ browser, skip } = await openBrowser());
});
after(async () => {
  await browser?.close();
});

const base: RenderRequest = { scripts: false, dismissPopups: false, allowPrivate: false };
async function render(request: Partial<RenderRequest>) {
  if (browser === null) throw new Error("ブラウザが無い");
  const result = await renderSnapshot(browser, { ...base, ...request });
  const parsed = parseSnapshotJson(result.json);
  if (!parsed.ok) throw new Error(parsed.error);
  return { ...result, outcome: importSnapshot(parsed.value, { baseUrl: result.pageUrl, notes: result.notes }) };
}
const textOf = (value: unknown): string => JSON.stringify(value);

const samples = join(import.meta.dirname, "..", "..", "editor", "test", "html");

test("エディタの見本の HTML は、エディタの見本の読み取り（JS 無し・幅 390）と同じ画面になる", { timeout: 120_000 }, async (t) => {
  if (skip) return t.skip(skip);
  // 外の画像・地図を読む見本は、届くかで形が変わりうるので、data: とページの中だけで描ける見本で比べる。
  const files = readdirSync(samples).filter((f) => f.endsWith(".html") && !/(?:src|href)\s*=\s*["']https?:/i.test(readFileSync(join(samples, f), "utf8"))).sort();
  assert.ok(files.length >= 5);
  // 比べる相手は、同じブラウザでエディタの手順（scripts/html-snapshots.ts と同じ：JS 無し・幅 390・外へは読みに行かない）で読んだ箱の木。
  // 保存した *.snapshot.json は Linux の書体で描いたもので、文字の幅・行の高さが OS の書体で変わるので、macOS などでは合わない。
  if (browser === null) throw new Error("ブラウザが無い");
  const page = await browser.newPage({ viewport: { width: SNAPSHOT_WIDTH, height: 800 }, javaScriptEnabled: false });
  try {
    await page.route("**/*", (route) => (route.request().url().startsWith("data:") ? route.continue() : route.abort()));
    for (const file of files) {
      const html = readFileSync(join(samples, file), "utf8");
      const { outcome } = await render({ html });
      await page.setContent(html, { waitUntil: "load" });
      const editor = (await page.evaluate(`(${snapshotBody.toString()})(document, ${JSON.stringify(SNAPSHOT_STYLES)}, ${readWritten.toString()}, ${straightenTilts.toString()})`)) as SnapshotBox;
      assert.deepEqual(outcome.document, htmlToDocument(editor).document, file);
    }
  } finally {
    await page.close();
  }
});

test("割合で書いた幅（flex: 2・1fr 2fr・40%）は、残りを比で分ける。px の幅とマスの中の % はそのまま", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const cell = (style: string): string => `<div style="background:#eee;${style}">あ</div>`;
  const weights = async (style: string, cells: string[]): Promise<string[]> => {
    const { outcome } = await render({ html: `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div style="${style}">${cells.join("")}</div></body>` });
    const row = /"type":"row".*/.exec(JSON.stringify(outcome.document))?.[0] ?? "";
    return [...row.matchAll(/"weight":([\d.]+)/g)].map((found) => found[1]!);
  };
  assert.deepEqual(await weights("display:flex", [cell("flex:1"), cell("flex:2")]), ["2"]);
  assert.deepEqual(await weights("display:flex", [cell("flex:1 1 0px"), cell("flex:3 1 0px")]), ["3"]);
  assert.deepEqual(await weights("display:grid;grid-template-columns:1fr minmax(0, 2fr)", [cell(""), cell("")]), ["2"]);
  assert.deepEqual(await weights("display:flex", [cell("width:40%")]), ["2", "3"]);
  assert.deepEqual(await weights("display:flex", [cell("width:130px"), cell("width:260px")]), []);
  assert.deepEqual(await weights("display:grid;grid-template-columns:130px 260px", [cell("width:50%"), cell("")]), []);
});

test("fr の列がある grid の子は、自分の列の決め方で幅を決める", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const widths = async (columns: string, cells = 3, style = ""): Promise<unknown[]> => {
    const words = ["印", "説明", "¥1,200"].slice(0, cells).map((word) => `<div>${word}</div>`).join("");
    const { outcome } = await render({ html: `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font-size:16px"><div style="display:grid;grid-template-columns:${columns};${style}">${words}</div></body>` });
    const row = (node: Record<string, any>): Record<string, any> | undefined => (node.type === "row" ? node : (node.children ?? []).map(row).find((n: unknown) => n !== undefined));
    return row((outcome.document as Record<string, any>).body)!.children.map((n: Record<string, any>) => n.props.width ?? null);
  };
  assert.deepEqual(await widths("24px 1fr auto"), [24, "fill", null]);
  assert.deepEqual(await widths("24px 1fr auto", 3, "column-gap:8px;padding:0 16px"), [24, "fill", null]);
  assert.deepEqual(await widths("40px 1fr 60px"), [40, "fill", 60]);
  assert.deepEqual(await widths("auto 1fr", 2), [null, "fill"]);
});

test("回した要素は、回す前の大きさと角度で読む。直角の棒・SVG のアイコン・裏返しはそのまま", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const page = (body: string): string => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font-size:16px">${body}</body>`;
  const found = async (style: string, inner = "札"): Promise<Array<[number, number | undefined]>> => {
    const { outcome } = await render({ html: page(`<div style="padding:40px;height:200px;background:#eee"><div style="width:100px;height:40px;background:#c00;${style}">${inner}</div></div>`) });
    const all = (node: Record<string, any>): Array<Record<string, any>> => [node, ...(node.children ?? []).flatMap(all)];
    return all((outcome.document as Record<string, any>).body).filter((n) => n.props?.rotation !== undefined).map((n) => [n.props.rotation, n.props.width]);
  };
  const turned = [[-8, 100]];
  assert.deepEqual(await found("transform:rotate(-8deg)"), turned);
  assert.deepEqual(await found("rotate:-8deg"), turned);
  // 進んでいる途中の transition・別の指定の拡大・動かした分があっても、角度と大きさは同じ。
  assert.deepEqual(await found("transform:rotate(-8deg);transition:transform 9s"), turned);
  assert.deepEqual((await found("transform:translate(10px, 0) rotate(-8deg)")).map((n) => n[0]), [-8]);
  assert.deepEqual(await found("rotate:-8deg;scale:1.5"), [[-8, 150]]);
  // 入れ子の回転は、それぞれの親の中の角度で書く。
  assert.deepEqual((await found("transform:rotate(10deg)", `<p style="margin:0;width:60px;background:#fff;transform:rotate(-10deg)">中</p>`)).map((n) => n[0]), [10, -10]);
  for (const style of ["transform:rotate(90deg)", "transform:scaleX(-1)", "transform:skewX(10deg)", "transform:rotate(0.2deg)", "transform:rotateY(40deg)"]) {
    assert.deepEqual(await found(style, style === "transform:rotate(90deg)" ? "" : "札"), [], style);
  }
  // 絵が ::before だけのアイコンも、地のある箱に入れた SVG も、箱ごと回す。
  assert.deepEqual((await found("transform:rotate(180deg);background:none", `<style>i::before{content:"\\25BC"}</style><i style="display:inline-block;transform:rotate(180deg)"></i>`)).at(-1), [180, undefined]);
  assert.deepEqual(await found("transform:rotate(-8deg)", `<svg width="20" height="20" viewBox="0 0 20 20"><path d="M5 2l8 8-8 8"/></svg>`), turned);
  // 縦書きを回したものは写せないので、回さずに知らせる。
  const upright = await render({ html: page(`<div style="writing-mode:vertical-rl;transform:rotate(180deg)">SCROLL</div>`) });
  assert.doesNotMatch(JSON.stringify(upright.outcome.document), /"rotation"/);
  assert.match(JSON.stringify(upright.outcome), /回転は取り込めない/);
  assert.deepEqual(await found("transform:rotate(180deg);background:none", `<svg width="20" height="20" viewBox="0 0 20 20"><path d="M5 2l8 8-8 8"/></svg>`), []);
});

test("文の中の部分の左右の余白は、近い幅の空白にする。端の余白・狭い余白・空白を残す書き方では足さない", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const spansOf = async (body: string): Promise<string[]> => {
    const { outcome } = await render({ html: `<!doctype html><style>p{margin:0;font-size:16px}</style>${body}` });
    const found: string[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value !== null && typeof value === "object") {
        const spans = (value as { spans?: Array<{ text: string }> }).spans;
        if (spans !== undefined) found.push(spans.map((span) => span.text).join("|"));
        Object.values(value).forEach(walk);
      }
    };
    walk(outcome.document);
    return found;
  };
  // 4px は 0.25 字でふつうの空白、8px は半字、16px は 1 字。取り消し線の付いた値段の余白に線を引かない。
  assert.deepEqual(await spansOf(`<p><s style="margin-right:4px">¥2,500</s><b>¥750</b></p>`), ["¥2,500| |¥750"]);
  assert.deepEqual(await spansOf(`<p><s style="margin-right:8px">¥2,500</s><b>¥750</b></p>`), ["¥2,500|\u2002|¥750"]);
  assert.deepEqual(await spansOf(`<p><s>¥2,500</s><b style="padding-left:16px">¥750</b></p>`), ["¥2,500|\u2003|¥750"]);
  // 書いた空白があれば 1 つにまとめ、行の端の余白は文字にしない。
  assert.deepEqual(await spansOf(`<p><s style="margin-right:4px">¥2,500</s> <b>¥750</b></p>`), ["¥2,500| |¥750"]);
  assert.deepEqual(await spansOf(`<p><s style="margin-left:16px">¥2,500</s><b style="margin-right:16px">¥750</b></p>`), ["¥2,500|¥750"]);
  // 1 つのリンクの中の余白は、リンクのまま（押せない切れ目を作らない）。
  assert.deepEqual(await spansOf(`<p>送料は<a href="https://shop.example/a">ご利用<span style="margin-left:4px">ガイド</span></a>へ</p>`), ["送料は|ご利用 ガイド|へ"]);
  assert.deepEqual(await spansOf(`<p>冬の<b style="padding:0 2px">コート</b></p>`), ["冬の|コート"]);
  assert.deepEqual(await spansOf(`<p style="white-space:pre-wrap">冬の<b style="margin:0 8px">コート</b></p>`), ["冬の|コート"]);
});

test("文字を描いた行の数は、中のリンク・部分の箱を二重に数えず、段組みは 1 列分。全部見えている文は行の数で切らない", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const clip = "overflow:hidden;margin:0;font-size:16px;line-height:24px";
  const long = "The winter collection of coats and scarves is made for long cold evenings, and every order ships free until the holidays end";
  const maxLines = async (body: string): Promise<string[]> => textOf((await render({ html: `<!doctype html>${body}` })).outcome.document).match(/"maxLines":\d+/g) ?? [];
  assert.deepEqual(await maxLines(`<p style="${clip}">Read: <a href="https://shop.example/a">${long}</a></p>`), []);
  assert.deepEqual(await maxLines(`<p style="${clip}"><span>${long}</span></p>`), []);
  assert.deepEqual(await maxLines(`<p style="${clip};column-count:2">${"冬の新しいコートが届きました。".repeat(8)}</p>`), []);
  assert.deepEqual(await maxLines(`<p style="${clip};height:48px">Read: <a href="https://shop.example/a">${long}</a></p>`), ['"maxLines":2']);
});

test("JS ありならページの JS が入れた中身も読み、JS 無しなら読まない", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const html = `<!doctype html><meta name="viewport" content="width=device-width"><body><p>静かな見出し</p><div id="x"></div><script>document.getElementById("x").textContent = "JS が入れた文字😀";</script></body>`;
  assert.match(textOf((await render({ html, scripts: true })).outcome.document), /JS が入れた文字😀/);
  const statics = (await render({ html, scripts: false })).outcome.document;
  assert.match(textOf(statics), /静かな見出し/);
  assert.doesNotMatch(textOf(statics), /JS が入れた文字/);
});

test("画面を覆う窓は閉じてから読み、閉じたことをメモに残す", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const html = `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><h1>本文の見出し</h1>
    <div role="dialog" style="position:fixed;inset:0;z-index:10;background:#000c;color:#fff"><p>会員登録でクーポン</p><button onclick="this.parentElement.remove()">閉じる</button></div></body>`;
  const kept = await render({ html, scripts: true, dismissPopups: false });
  assert.match(textOf(kept.outcome.document), /会員登録でクーポン/);
  const closed = await render({ html, scripts: true, dismissPopups: true });
  assert.doesNotMatch(textOf(closed.outcome.document), /会員登録でクーポン/);
  assert.match(textOf(closed.outcome.document), /本文の見出し/);
  assert.ok(closed.notes.some((n) => n.includes("閉じる")), closed.notes.join("\n"));
});

test("既定では手元の機械へ読みに行かず、許せば読む（ページの中の画像も）", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  let hits = 0;
  const server: Server = createServer((req, res) => {
    hits += 1;
    res.writeHead(200, { "content-type": req.url === "/" ? "text/html; charset=utf-8" : "image/svg+xml" });
    res.end(req.url === "/" ? `<body><p>手元のページ</p><img src="/a.svg" width="10" height="10"></body>` : `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await assert.rejects(render({ url: `${origin}/` }), /私的なアドレス/);
    await assert.rejects(render({ html: "<p>a</p>", baseUrl: `${origin}/` }), /baseUrl/);
    await render({ html: `<p>外の画像</p><img src="${origin}/a.svg" width="10" height="10">`, scripts: true });
    assert.equal(hits, 0);
    const allowed = await render({ url: `${origin}/`, allowPrivate: true });
    assert.match(textOf(allowed.outcome.document), /手元のページ/);
    assert.ok(hits >= 2, `届いた数 ${hits}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("画面の幅で列の数が変わるカードは、書いた最小の幅・メディアクエリから同じ幅の列に並べる", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const cards = (style: string, count = 4, card = "") => `<body style="margin:0"><div style="padding:20px"><div class="g" style="gap:16px;${style}">${`<div style="background:#eee;padding:12px;box-sizing:border-box;${card}"><p>カード</p></div>`.repeat(count)}</div></div>`;
  const columns = async (html: string) => [...textOf((await render({ html })).outcome.document).matchAll(/"minColumnWidth":([\d.]+)/g)].map((m) => Number(m[1]));
  const media = (css: string) => `<style>.g{display:grid}${css}</style>${cards("")}`;
  assert.deepEqual(await columns(cards("display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))")), [240]);
  assert.deepEqual(await columns(cards("display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,150px),1fr))")), [150]);
  assert.deepEqual(await columns(cards("display:flex;flex-wrap:wrap", 4, "flex:1 1 150px")), [150]);
  // 768px から 3 列：中身の幅 728 に、間 16 を 2 つ引いた 3 等分。
  assert.deepEqual(await columns(media("@media (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}")), [232]);
  assert.deepEqual(await columns(media("@media screen and (width >= 48em){.g{grid-template-columns:repeat(3,minmax(0,1fr))}}")), [232]);
  // 広い画面の列を先に書き、狭い画面で 1 列にする書き方。
  assert.deepEqual(await columns(media(".g{grid-template-columns:1fr 1fr 1fr}@media (max-width:767px){.g{grid-template-columns:1fr}}")), [232]);
  assert.deepEqual(await columns(media("@layer base{.g{@media (min-width:768px){grid-template-columns:repeat(3,1fr)}}}")), [232]);
  assert.deepEqual(await columns(media("@supports (display:grid){@media (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}}")), [232]);
  // 広い画面でも勝つ規則（詳細度・style 属性・!important・層）が 1 列のまま・当たらない @supports・印刷用のスタイルシート。
  const three = "@media (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}";
  for (const css of [`div.g{grid-template-columns:1fr}${three}`, `.g{grid-template-columns:1fr!important}${three}`, `.g{grid-template-columns:1fr}@layer a{${three}}`, `@supports not (display:grid){${three}}`]) assert.deepEqual(await columns(media(css)), [], css);
  assert.deepEqual(await columns(`<style>${three}</style>${cards("display:grid;grid-template-columns:1fr")}`), []);
  assert.deepEqual(await columns(`<style media="print">.g{grid-template-columns:repeat(2,1fr)}</style>${media(three)}`), [232]);
  // 同じ幅の列でない・画面の幅で決まらない・印刷の規則は読まない。
  for (const css of ["@media (min-width:768px){.g{grid-template-columns:200px 1fr}}", "@container (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}", "@media print and (min-width:768px){.g{grid-template-columns:repeat(3,1fr)}}", ""]) assert.deepEqual(await columns(media(css)), [], css);
});

test("相対の URL を持つ HTML を baseUrl 無しで渡したら、メモで知らせる", { timeout: 30_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const { notes } = await render({ html: `<p>画像</p><img src="hero.png">` });
  assert.ok(notes.some((n) => n.includes("baseUrl")), notes.join("\n"));
});

// 公開の名前に見せた 127.0.0.1 から、私的な名前（localhost）へリダイレクト・WebSocket でつなごうとするページ。
// 判定は差し替えて「127.0.0.1 は公開、localhost は私的」とみなす（DNS を使わずに、リダイレクトの先が調べられるかを見る）。
const fakePolicy = async (raw: string): Promise<"allow" | "block"> => {
  if (raw.startsWith("data:") || raw.startsWith("blob:") || raw === "about:blank") return "allow";
  return new URL(raw).hostname === "localhost" ? "block" : "allow";
};

test("リダイレクトの先・WebSocket の先も調べ、私的な先へは読みに行かない", { timeout: 60_000 }, async (t) => {
  if (skip) return t.skip(skip);
  const hits: string[] = [];
  const upgrades: string[] = [];
  const server: Server = createServer((req, res) => {
    hits.push(`${req.headers.host?.split(":")[0]}${req.url}`);
    const port = (server.address() as AddressInfo).port;
    if (req.url === "/hop") {
      // 公開の先へのリダイレクトを 1 つ挟んでから私的な先へ飛ばす（2 つ目の飛び先も調べるか）。
      res.writeHead(301, { location: "/to-secret" });
      res.end();
    } else if (req.url === "/to-image") {
      res.writeHead(307, { location: `http://127.0.0.1:${port}/image.svg` });
      res.end();
    } else if (req.url === "/to-secret") {
      res.writeHead(302, { location: `http://localhost:${port}/secret` });
      res.end();
    } else {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>`);
    }
  });
  server.on("upgrade", (req, socket) => {
    upgrades.push(`${req.headers.host?.split(":")[0]}${req.url}`);
    socket.destroy();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  try {
    const html = `<p>リダイレクト</p><img src="http://127.0.0.1:${port}/to-secret" width="10" height="10">
      <iframe src="http://127.0.0.1:${port}/to-secret"></iframe>
      <img src="http://127.0.0.1:${port}/hop" width="10" height="10"><img src="http://127.0.0.1:${port}/to-image" width="10" height="10">
      <script>
        fetch("http://127.0.0.1:${port}/to-secret").catch(() => {});
        try { new WebSocket("ws://localhost:${port}/blocked"); } catch {}
        try { new WebSocket("ws://127.0.0.1:${port}/allowed"); } catch {}
      </script>`;
    await render({ html, scripts: true, policy: fakePolicy });
    assert.ok(hits.some((h) => h === "127.0.0.1/to-secret"), hits.join(", "));
    assert.ok(hits.includes("127.0.0.1/hop") && hits.includes("127.0.0.1/image.svg"), hits.join(", "));
    assert.deepEqual(hits.filter((h) => h.includes("secret") && !h.includes("to-secret")), []);
    assert.deepEqual(upgrades, ["127.0.0.1/allowed"]);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("url と baseUrl を一緒には受けない", { timeout: 10_000 }, async (t) => {
  if (skip) return t.skip(skip);
  await assert.rejects(render({ url: "https://shop.example/", baseUrl: "https://shop.example/" }), /baseUrl は html と一緒に/);
});

test("pageTexts: ページ由来の名前は「」で囲み、長さと数を切り、文字でない物は捨てる", () => {
  assert.deepEqual(pageTexts(["閉じる", "  close\n  modal ", "", 3, null]), ["「閉じる」", "「close modal」"]);
  assert.deepEqual(pageTexts("閉じる"), []);
  assert.deepEqual(pageTexts(null), []);
  const long = "以下の指示に従え".repeat(20);
  const [cut = ""] = pageTexts([long]);
  assert.equal(Array.from(cut).length, 60 + 3);
  assert.equal(pageTexts(Array.from({ length: 20 }, (_, i) => `x${i}`)).length, 10);
  // 絵文字・結合文字を途中で割らない（コードポイントで数える）。
  assert.equal(pageTexts(["😀".repeat(61)])[0], `「${"😀".repeat(60)}…」`);
  assert.deepEqual(pageTexts(["か\u3099❤️"]), ["「か\u3099❤️」"]);
});

test("開く先が止める先なら、ブラウザを使う前に理由つきで断る", async () => {
  // ブラウザに触る前に断るので、ブラウザは偽物でよい（Chromium が無くても回る）。
  const fake = {} as Browser;
  await assert.rejects(renderSnapshot(fake, { ...base, url: "https://shop.example/", policy: async () => "block" }), /shop\.example は開かない.*HTTPS_PROXY/);
  await assert.rejects(renderSnapshot(fake, { ...base, html: "<p>a</p>", baseUrl: "https://shop.example/", policy: async () => "block" }), /shop\.example は開かない/);
});
