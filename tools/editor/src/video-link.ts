// 動画サイト（YouTube など）のページの URL を入れた動画の部品を、「押すとそのページが開く、再生の印の付いた画像」に替える。React に触れない。

import { copyObject, isObject, type JsonObject, propsOf } from "./json.ts";
import { isMisplaced } from "./media-url.ts";
import { videoSite } from "./plain-url.ts";
import { isUnchosenMedia, SAMPLE_IMAGE } from "./sample-media.ts";

/** 動画だけの props（替えた画像では意味が無い）。 */
const VIDEO_ONLY = ["url", "poster", "autoplay", "loop", "muted", "controls", "contentMode", "alt"];

/** YouTube のページの URL [url] の、動画の番号。動画のページでなければ（チャンネルなど）null。 */
export function youtubeId(url: string): string | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname, searchParams } = new URL(url);
  const host = hostname.replace(/^(?:www|m|music)\./, "");
  const id = host === "youtu.be" ? pathname.split("/")[1] : /^youtube(?:-nocookie)?\.com$/.test(host) ? (/^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(pathname)?.[1] ?? (pathname === "/watch" ? searchParams.get("v") : null)) : null;
  return id !== null && id !== undefined && /^[\w-]{6,20}$/.test(id) ? id : null;
}

/** 動画サイトの、動画 1 本のページの URL か（店のアカウントのページなどは違う）。 */
export function isVideoPage(url: string): boolean {
  if (videoSite(url) === null) return false;
  return youtubeId(url) !== null || /^https:\/\/(?:(?:www\.|player\.)?vimeo\.com\/(?:video\/)?\d+|(?:www\.|m\.)?tiktok\.com\/@[^/]+\/video\/\d+|(?:www\.)?instagram\.com\/(?:[^/]+\/)?reel\/[\w-]+)/i.test(url);
}

/** [videoLink] で作った、押すと動画サイトのページが開く画像か。 */
export function isVideoLink(node: JsonObject): boolean {
  return node.type === "stack" && isObject(node.onTap) && node.onTap.type === "openURL" && videoSite(node.onTap.url) !== null;
}

/** 動画の部品 [node] を、押すと動画サイトのページが開く画像に替えたもの。動画サイトの URL でなければ null。枠の大きさ・余白・key・出す期間などは引き継ぐ。 */
export function videoLink(node: JsonObject): JsonObject | null {
  const props = propsOf(node);
  const site = node.type === "video" ? videoSite(props.url) : null;
  if (site === null) return null;
  const page = (props.url as string).trim();
  const id = youtubeId(page);
  const poster = isUnchosenMedia(props.poster) ? null : props.poster;
  const alt = typeof props.alt === "string" && props.alt.trim() !== "" ? props.alt : `${site} で動画を見る`;
  const frame = copyObject(props);
  for (const key of VIDEO_ONLY) delete frame[key];
  // 高さは画像が決める（重ねる箱は、いちばん大きい中身に合わせる）。
  const image: JsonObject = { url: poster ?? (id === null ? SAMPLE_IMAGE : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`), contentMode: "fill", width: "fill" };
  if (frame.height !== undefined) image.height = frame.height;
  if (frame.aspectRatio !== undefined) image.aspectRatio = frame.aspectRatio;
  else if (frame.height === undefined) image.aspectRatio = 1.7778;
  delete frame.aspectRatio;
  frame.width ??= "fill";
  const next = copyObject(node);
  next.type = "stack";
  next.props = { ...frame, alignment: "center", accessibilityLabel: frame.accessibilityLabel ?? alt };
  next.onTap = { type: "openURL", url: page };
  next.children = [
    { type: "image", props: image },
    { type: "column", props: { padding: 14, cornerRadius: 28, background: "#000000B3" }, children: [{ type: "icon", props: { name: "play.fill", size: 28, color: "#FFFFFF" } }] },
  ];
  return next;
}

/** 動画の URL を入れた画像の部品 [node] は動画に、画像の URL を入れた動画の部品は画像に替えたもの（どちらでもなければ null）。大きさ・余白・key などは引き継ぐ。 */
export function swappedMedia(node: JsonObject): JsonObject | null {
  if (!isObject(node.props) || (node.type !== "image" && node.type !== "video") || !isMisplaced(node.props.url, node.type === "image" ? "画像" : "動画")) return null;
  if (node.type === "image") {
    const { zoomable: _, ...props } = node.props;
    const video: JsonObject = { ...node, type: "video", props };
    return videoLink(video) ?? video;
  }
  const { poster: _p, autoplay: _a, loop: _l, muted: _m, controls: _c, ...props } = node.props;
  return { ...node, type: "image", props };
}
