import assert from "node:assert/strict";
import { test } from "node:test";
import type { Json, JsonObject } from "../src/json.ts";
import { isSvg, mediaTrouble, unshownMedia, urlTrouble } from "../src/media-url.ts";

const image = (url: string): JsonObject => ({ type: "image", props: { url, alt: "冬の❤️" } });

test("http:// の画像・動画を https:// に直す", () => {
  assert.equal(urlTrouble(" HTTP://example.net/冬 ❤️.jpg", "画像")?.fix, "https://example.net/冬 ❤️.jpg");
  const { key, fix } = mediaTrouble({ type: "video", props: { url: "https://example.net/a.mp4", poster: "http://example.net/a.jpg" } }) ?? {};
  assert.deepEqual([key, fix], ["poster", "https://example.net/a.jpg"]);
  for (const url of ["https://example.net/a.jpg", "http://", "http://localhost:8787/a.jpg", "${item.url}", "", undefined, null]) assert.equal(urlTrouble(url, "画像"), null, String(url));
  assert.equal(mediaTrouble({ type: "button", props: { url: "http://example.net/a.jpg" } }), null);
});

test("SVG の画像を見分ける", () => {
  assert.deepEqual(["https://example.com/a.svg", "https://example.com/a.SVG?v=1", "https://example.com/a.png", "https://example.com/?a=.svg", "${item.url}.svg"].map(isSvg), [true, true, false, false, false]);
});

test("公開の前に、http:// の画像・動画を知らせる", () => {
  const find = (document: JsonObject) => unshownMedia([{ name: "a", draft: { version: 1, ...document } as Json }, { name: "b", draft: null }], () => "春").map(({ at }) => at);
  assert.deepEqual(find({ body: { type: "column", children: [image("http://example.com/photo"), image("https://example.com/a.jpg"), { type: "card", props: { photo: "http://example.com/b.png" } }] } }), ["/body/children/0", "/body/children/2"]);
  // 並べたものの中身は、何件あっても画面に 1 行。
  assert.deepEqual(find({ state: { items: [{ image: "http://example.com/a.jpg" }, { image: "http://example.com/b.jpg" }] }, body: { type: "text", props: { text: "春" } } }), ["/body"]);
  // Web ページを開く URL は、http でもよい。
  assert.deepEqual(find({ body: { type: "button", props: { text: "見る" }, onTap: { type: "openURL", url: "http://example.com/a.jpg" } } }), []);
});

test("写真のページ・手元のファイルの名前は、理由を知らせる", () => {
  const why = (url: string) => /^(Google ドライブ|Google フォト|iCloud|Dropbox|手元のファイル)/.exec(mediaTrouble(image(url))?.text ?? "")?.[1] ?? null;
  assert.deepEqual(["https://drive.google.com/file/d/a/view", "https://photos.app.goo.gl/a", "https://share.icloud.com/photos/a", "https://www.dropbox.com/scl/fi/a.jpg"].map(why), ["Google ドライブ", "Google フォト", "iCloud", "Dropbox"]);
  assert.deepEqual(["冬の写真.jpg", "C:\\Users\\a.jpg", "file:///Users/a.jpg"].map(why), ["手元のファイル", "手元のファイル", "手元のファイル"]);
  assert.deepEqual(["https://cdn.example.net/a.jpg", "https://example.com/image.png", "", "${item.url}", "data:image/png;base64,AA", "/images/a.jpg", "https://drive.google.com/uc?id=a"].map(why), [null, null, null, null, null, null, null]);
});

test("Dropbox の共有の URL は、ファイルそのものの URL に直す", () => {
  const fixed = mediaTrouble(image("https://www.dropbox.com/scl/fi/x/a.jpg?rlkey=k&dl=0"))?.fix;
  assert.equal(fixed, "https://www.dropbox.com/scl/fi/x/a.jpg?rlkey=k&raw=1");
  assert.equal(mediaTrouble(image(String(fixed))), null);
});

test("公開の前の知らせで、どの画像かが分かる", () => {
  const text = (props: JsonObject) => unshownMedia([{ name: "a", draft: { body: { type: "image", props } } }], () => "春")[0]?.text.split("。")[0];
  assert.equal(text({ url: "C:\\写真\\福袋❤️.jpg" }), "画面「春」に、アプリでは出ない画像か動画「福袋❤️.jpg」があります");
  assert.equal(text({ url: "https://drive.google.com/file/d/a/view", alt: "赤いコート" }), "画面「春」に、アプリでは出ない画像か動画「赤いコート」があります");
  assert.equal(text({ url: "https://drive.google.com/file/d/a/view" }), "画面「春」に、アプリでは出ない画像か動画があります");
  assert.match(text({ url: "http://example.com/a.jpg", alt: "か\u3099".repeat(20) }) ?? "", /…」/);
});

test("アプリで読めないことのある形式のファイルを知らせる（終わりの印の後ろに ? が付いていても）", () => {
  for (const [url, what] of [["https://cdn.example.net/a.HEIC?v=1", "画像"], ["https://cdn.example.net/a.pdf", "画像"], ["https://cdn.example.net/a.webm", "動画"], ["https://cdn.example.net/a.avi", "動画"]] as const) assert.match(urlTrouble(url, what)?.text ?? "", /アプリでは出ないことがあります/, url);
  for (const [url, what] of [["https://cdn.example.net/a.jpg", "画像"], ["https://cdn.example.net/pdf", "画像"], ["https://cdn.example.net/a.webp", "画像"], ["https://cdn.example.net/a.mov", "動画"], ["https://cdn.example.net/a.m3u8", "動画"], ["https://cdn.example.net/${data.x}.pdf", "画像"]] as const) assert.equal(urlTrouble(url, what), null, url);
});
