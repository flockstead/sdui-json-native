// 画像・動画・リンクの相対 URL を、ページの URL から絶対 URL にする。実在ページの一括変換で、画像の 3 割近くが相対の URL のせいで出ていなかったもの。
// test/html/base-*.html を Chromium で描いた結果（*.snapshot.json。描き直しは scripts/html-snapshots.ts）で、ページの URL の見つけ方の順を確かめる。
import assert from "node:assert/strict";
import { test } from "node:test";
import { absoluteUrl, isRelativeUrl } from "../src/html-url.ts";
import { htmlToDocument } from "../src/html-import.ts";
import type { JsonObject } from "../src/json.ts";
import { parseSnapshotMessage, SNAPSHOT_MESSAGE_TYPE } from "../src/html-snapshot-message.ts";
import { readSnapshot } from "./html-page.ts";
import { nodes, props } from "./node-paths.ts";
import { validate } from "./schema.ts";

/** 取り込んだ画面の、画像の url・動画の url と poster・タップしたときに開く URL・文の中のリンク。 */
function urls(document: unknown): { images: unknown[]; video: unknown[]; taps: unknown[]; links: unknown[] } {
  const all = nodes(document);
  return {
    images: all.filter((n) => n.type === "image").map((n) => props(n).url ?? null),
    video: all.filter((n) => n.type === "video").flatMap((n) => [props(n).url ?? null, props(n).poster ?? null]),
    taps: all.flatMap((n) => (n.onTap !== undefined && (n.onTap as JsonObject).type === "openURL" ? [(n.onTap as JsonObject).url] : [])),
    links: all.flatMap((n) => (Array.isArray(props(n).spans) ? (props(n).spans as JsonObject[]).flatMap((s) => (s.link !== undefined ? [s.link] : [])) : [])),
  };
}

test("ページの URL の見つけ方は base 要素 → 保存したページの印 → canonical → og:url（http・https の絶対 URL だけ）", () => {
  assert.equal(readSnapshot("base-tag").baseUrl, "https://base.example.com/assets/");
  assert.equal(readSnapshot("base-saved").baseUrl, "https://saved.example.com/lp/spring.html");
  assert.equal(readSnapshot("base-canonical").baseUrl, "https://canonical.example.com/lp/spring/");
  // canonical が相対なら使わず、og:url に進む。
  assert.equal(readSnapshot("base-og").baseUrl, "https://og.example.com/lp/");
  // 何も無ければ（ファイルだけの取り込み。setContent・srcdoc の文書の URL は about:）無い。
  assert.equal(readSnapshot("base-none").baseUrl, undefined);
  // 読み取りは相対の URL をそのまま渡す（解くのは取り込み）。
  assert.equal(readSnapshot("base-tag").children[0]?.src, "/images/hero.jpg");
});

test("画像・動画・ポスター・リンクの相対 URL を、ページの URL から絶対 URL にする（日本語のパスは百分率で符号化）", () => {
  const { document, warnings } = htmlToDocument(readSnapshot("base-canonical"));
  assert.deepEqual(validate(document), []);
  const got = urls(document);
  assert.deepEqual(got.images, ["https://canonical.example.com/images/hero.jpg", "https://canonical.example.com/lp/spring/img/%E3%81%8B%E3%81%8D%E6%B0%B7.png"]);
  assert.deepEqual(got.video, ["https://canonical.example.com/lp/spring/movie/intro.mp4", "https://canonical.example.com/lp/poster.jpg"]);
  assert.ok(got.taps.includes("https://canonical.example.com/shop?item=1"), JSON.stringify(got.taps));
  assert.deepEqual(got.links, ["https://canonical.example.com/lp/spring/terms.html"]);
  const messages = warnings.map((w) => w.message).join("\n");
  assert.doesNotMatch(messages, /相対の URL|http・https でない/);
  // ページの中への移動（#top）は解かず、今までどおり開けない URL として知らせる。
  assert.ok(!got.taps.some((u) => String(u).includes("#top")), JSON.stringify(got.taps));
  assert.match(messages, /リンク先「#top」は開ける URL でない/);
});

test("ファイル名で終わるページの URL（保存したページの印）は、そのディレクトリから解く", () => {
  const got = urls(htmlToDocument(readSnapshot("base-saved")).document);
  assert.deepEqual(got.images, ["https://saved.example.com/images/hero.jpg", "https://saved.example.com/lp/img/%E3%81%8B%E3%81%8D%E6%B0%B7.png"]);
  assert.deepEqual(got.links, ["https://saved.example.com/lp/terms.html"]);
});

test("ページの URL が分からなければ相対の URL は使わず、数と例を 1 つの知らせにまとめる。options.baseUrl を渡せばそこから解く", () => {
  const snapshot = readSnapshot("base-none");
  const { document, warnings } = htmlToDocument(snapshot);
  const got = urls(document);
  assert.deepEqual(got.images, [null, null]);
  assert.deepEqual(got.video, [null, null]);
  assert.deepEqual(got.links, []);
  const relative = warnings.filter((w) => w.message.includes("相対の URL"));
  assert.equal(relative.length, 1, JSON.stringify(warnings));
  assert.match(relative[0]!.message, /画像 3・動画 1・リンク 2。例「\/images\/hero\.jpg」/);
  // 1 つずつの「http・https でない」は出さない（まとめた知らせに入っている）。
  assert.ok(!warnings.some((w) => /images\/hero\.jpg」は http/.test(w.message)), JSON.stringify(warnings));
  const given = urls(htmlToDocument(snapshot, { baseUrl: "https://given.example.com/a/" }).document);
  assert.deepEqual(given.images[0], "https://given.example.com/images/hero.jpg");
  // 渡した URL は読み取りが見つけた URL より先。
  assert.deepEqual(urls(htmlToDocument(readSnapshot("base-tag"), { baseUrl: "https://given.example.com/" }).document).images[0], "https://given.example.com/images/hero.jpg");
});

test("absoluteUrl・isRelativeUrl: scheme 付き・//・#・空・読めない基準はそのまま", () => {
  const base = "https://example.com/lp/index.html";
  assert.equal(absoluteUrl("/a.png", base), "https://example.com/a.png");
  assert.equal(absoluteUrl("a.png", base), "https://example.com/lp/a.png");
  assert.equal(absoluteUrl("../a.png", base), "https://example.com/a.png");
  assert.equal(absoluteUrl("?v=2", base), "https://example.com/lp/index.html?v=2");
  assert.equal(absoluteUrl(" b.png ", base), "https://example.com/lp/b.png");
  assert.equal(absoluteUrl("//cdn.example.com/a.png", base), "https://cdn.example.com/a.png");
  assert.equal(absoluteUrl("https://other.example.com/a.png", base), "https://other.example.com/a.png");
  assert.equal(absoluteUrl("data:image/png;base64,AA", base), "data:image/png;base64,AA");
  assert.equal(absoluteUrl("mailto:a@example.com", base), "mailto:a@example.com");
  assert.equal(absoluteUrl("#top", base), "#top");
  assert.equal(absoluteUrl("", base), "");
  assert.equal(absoluteUrl("/a.png", undefined), "/a.png");
  assert.equal(absoluteUrl("/a.png", "file:///tmp/x.html"), "/a.png");
  assert.equal(absoluteUrl("/a.png", "https://"), "/a.png");
  assert.equal(absoluteUrl("絵文字❤️.png", "https://example.com/"), "https://example.com/%E7%B5%B5%E6%96%87%E5%AD%97%E2%9D%A4%EF%B8%8F.png");
  assert.equal(isRelativeUrl("/a.png"), true);
  assert.equal(isRelativeUrl("a.png"), true);
  assert.equal(isRelativeUrl("//cdn.example.com/a.png"), false);
  assert.equal(isRelativeUrl("https://example.com/"), false);
  assert.equal(isRelativeUrl("#top"), false);
  assert.equal(isRelativeUrl(""), false);
});

test("JS を動かした枠から受け取る baseUrl は、http・https で 2048 字までだけ受ける", () => {
  const box = (extra: Record<string, unknown>) => ({ tag: "body", name: "body", kind: "element", x: 0, y: 0, width: 10, height: 10, style: {}, children: [], ...extra });
  const parse = (value: unknown) => parseSnapshotMessage({ type: SNAPSHOT_MESSAGE_TYPE, nonce: "n", json: JSON.stringify(value) }, "n");
  const baseOf = (url: unknown): unknown => {
    const r = parse(box({ baseUrl: url }));
    return r !== null && r.kind === "box" ? r.box.baseUrl : "rejected";
  };
  assert.equal(baseOf("https://example.com/lp/"), "https://example.com/lp/");
  assert.equal(baseOf("javascript:alert(1)"), undefined);
  assert.equal(baseOf("about:srcdoc"), undefined);
  assert.equal(baseOf(42), undefined);
  assert.equal(baseOf(`https://example.com/${"a".repeat(2048 - 20)}`), `https://example.com/${"a".repeat(2048 - 20)}`);
  assert.equal(baseOf(`https://example.com/${"a".repeat(2048 - 19)}`), undefined);
});
