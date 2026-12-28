import assert from "node:assert/strict";
import { test } from "node:test";
import type { JsonObject } from "../src/json.ts";
import { mediaTrouble } from "../src/media-url.ts";
import { swappedMedia, videoLink, youtubeId } from "../src/video-link.ts";
import { validate } from "./schema.ts";

const video = (props: JsonObject, rest: JsonObject = {}): JsonObject => ({ type: "video", props, ...rest });

test("YouTube の動画の番号を、写しやすい形のどれからも読む", () => {
  const id = "dQw4w9WgXcQ";
  for (const url of [`https://www.youtube.com/watch?v=${id}&t=3s`, `https://youtu.be/${id}?si=x`, `https://m.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`, `https://www.youtube.com/live/${id}`]) assert.equal(youtubeId(url), id, url);
  for (const url of ["https://www.youtube.com/@shop", "https://www.youtube.com/watch", "https://youtu.be/", "https://vimeo.com/1", "x"]) assert.equal(youtubeId(url), null, url);
});

test("動画サイトの URL の動画を、枠の大きさと名前を残して、押すと開く画像に替える", () => {
  const next = videoLink(video({ url: " https://youtu.be/dQw4w9WgXcQ ", autoplay: true, width: "fill", aspectRatio: 1.7778, cornerRadius: 12 }, { key: "pv" })) as JsonObject;
  assert.deepEqual(validate({ version: 1, body: next }), []);
  assert.equal(next.key, "pv");
  assert.deepEqual(next.onTap, { type: "openURL", url: "https://youtu.be/dQw4w9WgXcQ" });
  assert.deepEqual(next.props, { width: "fill", cornerRadius: 12, alignment: "center", accessibilityLabel: "YouTube で動画を見る" });
  assert.deepEqual((next.children as JsonObject[])[0]?.props, { url: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg", contentMode: "fill", width: "fill", aspectRatio: 1.7778 });
});

test("高さを決めた動画・再生前の画像のある動画は、それを使う。ほかの動画は替えない", () => {
  const next = videoLink(video({ url: "https://vimeo.com/1", poster: "https://cdn.example.net/p.jpg", height: 200, alt: "新作の紹介" })) as JsonObject;
  assert.deepEqual((next.children as JsonObject[])[0]?.props, { url: "https://cdn.example.net/p.jpg", contentMode: "fill", width: "fill", height: 200 });
  assert.equal((next.props as JsonObject).accessibilityLabel, "新作の紹介");
  assert.equal(videoLink(video({ url: "https://cdn.example.net/a.mp4" })), null);
  assert.equal(videoLink({ type: "image", props: { url: "https://youtu.be/dQw4w9WgXcQ" } }), null);
});

test("動画の URL を入れた画像は動画に、画像の URL を入れた動画は画像に替える", () => {
  const image = (url: string) => ({ type: "image", key: "k", props: { url, aspectRatio: 1, contentMode: "fill", alt: "滑る人", zoomable: true } });
  assert.deepEqual(swappedMedia(image("https://example.net/a.MP4?v=1")), { type: "video", key: "k", props: { url: "https://example.net/a.MP4?v=1", aspectRatio: 1, contentMode: "fill", alt: "滑る人" } });
  assert.equal(swappedMedia(image("https://youtu.be/abcdefghijk"))?.type, "stack");
  assert.deepEqual(swappedMedia({ type: "video", props: { url: "https://example.net/a.jpg", autoplay: true, controls: false, width: 90 } }), { type: "image", props: { url: "https://example.net/a.jpg", width: 90 } });
  for (const url of ["https://example.net/a.jpg", "https://example.net/a", "", "${item.url}.mp4", "https://www.instagram.com/p/x/"]) assert.equal(swappedMedia(image(url)), null);
  assert.equal(swappedMedia({ type: "video", props: { url: "https://example.net/a.mp4" } }), null);
  assert.match(mediaTrouble(image("https://example.net/a.mp4"))?.text ?? "", /動画の URL/);
});
