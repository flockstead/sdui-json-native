// アプリで出ない画像・動画の URL。http:// のものは、エディタ（ブラウザ）では出ても、iOS・Android が通信を止めるので、アプリでは出ない。
// React に触れない。

import { escapeToken, isObject, type Json, type JsonObject, propsOf } from "./json.ts";
import { videoSite } from "./plain-url.ts";
import type { Leftover } from "./release-leftovers.ts";
import { isUnchosenMedia } from "./sample-media.ts";

const INSECURE = /^\s*http:\/\/(?=[^/\s])/i;
/** 手元のサーバ（開発中のもの）。https にできないので知らせない。 */
const LOCAL = /^\s*http:\/\/(?:localhost|127\.0\.0\.1|10\.0\.2\.2|\[::1\])(?:[:/]|$)/i;
/** 部品の url でなくても（並べたものの中身など）、画像・動画と分かる URL。 */
const MEDIA_FILE = /^[^?#]+\.(?:png|jpe?g|webp|gif|avif|heic|svg|mp4|m4v|mov|m3u8)(?:[?#]\S*)?\s*$/i;

const insecure = (value: Json | undefined): boolean => typeof value === "string" && INSECURE.test(value) && !LOCAL.test(value);
const secure = (url: string): string => url.trim().replace(INSECURE, "https://");
const isMedia = (node: JsonObject): boolean => node.type === "image" || node.type === "video";

export const INSECURE_TEXT = "http:// で始まる URL は、ここでは出ても、アプリでは出ません。https:// で始まる URL にしてください";
export const SVG_TEXT = "SVG の画像は、アプリによっては出ません。迷ったら、PNG・JPEG・WebP の画像にしてください";

/** SVG のファイルの URL か。 */
export const isSvg = (url: string): boolean => !url.includes("${") && /^[^?#]+\.svg(?:[?#]|$)/i.test(url.trim());

/** 写真を見せるページを出すサービス。共有で写せる URL は、写真のファイルではなくページのもの。 */
const PHOTO_PAGES: ReadonlyArray<[RegExp, string]> = [
  [/^(?:drive|docs)\.google\.com$/, "Google ドライブ"],
  [/^(?:photos\.google\.com|photos\.app\.goo\.gl)$/, "Google フォト"],
  [/^(?:www\.)?dropbox\.com$/, "Dropbox"],
  [/^(?:www|share)\.icloud\.com$/, "iCloud"],
  [/^(?:www\.)?instagram\.com$/, "Instagram"],
];

/** iOS・Android のどちらかが読めない（読めない端末がある）ファイルの形式。 */
const UNREADABLE = {
  画像: { files: /\.(pdf|psd|ai|eps|tiff?|heic|heif)$/i, use: "JPEG・PNG・WebP の画像" },
  動画: { files: /\.(avi|wmv|mkv|flv|webm|mpe?g)$/i, use: "MP4 の動画" },
} as const;

/** 写真の欄に入れた動画、動画の欄に入れた写真。 */
const MISPLACED = { 画像: /\.(?:mp4|m3u8|mov|m4v|webm)$/i, 動画: /\.(?:jpe?g|png|webp|gif|avif|heic|svg)$/i } as const;

/** [what]（画像・動画）の欄の URL が、もう片方のものか（写真の欄に、動画のファイル・動画サイトのページの URL を入れたなど）。 */
export function isMisplaced(url: Json | undefined, what: "画像" | "動画"): boolean {
  if (typeof url !== "string" || url.includes("${") || isUnchosenMedia(url) || !URL.canParse(url.trim())) return false;
  // Instagram の写真のページもあるので、動画とは決めない。
  const site = what === "画像" ? videoSite(url) : null;
  return MISPLACED[what].test(new URL(url.trim()).pathname) || (site !== null && site !== "Instagram");
}

export interface UrlTrouble {
  text: string;
  /** 直した URL。押すだけでは直せないものは null。 */
  fix: string | null;
}

/** [what]（画像・動画）の URL が、写真のページ・手元のファイルの名前など、アプリでは出ないものなら、その理由。式・まだ選んでいないものは見ない。 */
export function urlTrouble(url: Json | undefined, what: "画像" | "動画"): UrlTrouble | null {
  if (typeof url !== "string" || url.includes("${") || isUnchosenMedia(url)) return null;
  if (insecure(url)) return { text: INSECURE_TEXT, fix: secure(url) };
  const text = url.trim();
  if (/^(?:data:|http:)/i.test(text)) return null;
  // C:\ や file: は、URL として読めても手元のファイル。
  if (/^(?:[a-z]:[\\/]|file:|\\\\|~\/)/i.test(text) || (!/[/:]/.test(text) && MEDIA_FILE.test(text))) return { text: `手元のファイルの名前なので、アプリでは出ません。https:// で始まる${what}の URL を入れてください`, fix: null };
  if (!URL.canParse(text)) return null;
  if (isMisplaced(text, what)) return { text: what === "画像" ? "動画の URL なので、画像としては出ません" : "画像の URL なので、動画としては再生できません", fix: null };
  const page = new URL(text);
  const site = PHOTO_PAGES.find(([host]) => host.test(page.hostname))?.[1];
  if (site === undefined) {
    const { files, use } = UNREADABLE[what];
    const kind = files.exec(page.pathname)?.[1];
    return kind === undefined ? null : { text: `${kind.toUpperCase()} のファイルは、アプリでは出ないことがあります。${use}にしてください`, fix: null };
  }
  const reason = `${site}${/[a-z]$/i.test(site) ? " " : ""}の共有ページの URL なので、アプリでは出ません。${what}そのものの URL を入れてください`;
  if (site !== "Dropbox") return /^\/(?:uc|thumbnail)$/.test(page.pathname) ? null : { text: reason, fix: null };
  // Dropbox は、終わりを raw=1 にするとファイルそのものを返す。
  if (page.searchParams.get("raw") === "1" || page.searchParams.get("dl") === "1") return null;
  page.searchParams.delete("dl");
  page.searchParams.set("raw", "1");
  return { text: reason, fix: page.href };
}

/** 画像・動画の部品 [node] の URL（動画は、始まる前に出す画像も）で、アプリでは出ないもの。 */
export function mediaTrouble(node: JsonObject): (UrlTrouble & { key: string }) | null {
  if (!isMedia(node) || !isObject(node.props)) return null;
  const own = urlTrouble(node.props.url, node.type === "video" ? "動画" : "画像");
  if (own !== null) return { ...own, key: "url" };
  const poster = node.type === "video" ? urlTrouble(node.props.poster, "画像") : null;
  return poster === null ? null : { ...poster, key: "poster" };
}

/** どの画像・動画かが分かる呼び名（説明の文か、ファイルの名前）。どちらも無ければ空。 */
function mediaName(node: JsonObject): string {
  const props = propsOf(node);
  const file = typeof props.url === "string" && MEDIA_FILE.test(props.url) ? (props.url.trim().split(/[?#]/)[0]?.split(/[\\/]/).at(-1) ?? "") : "";
  const name = typeof props.alt === "string" && props.alt.trim() !== "" && !props.alt.includes("${") ? props.alt.trim() : file;
  const letters = [...name];
  return name === "" ? "" : `「${letters.length > 24 ? `${letters.slice(0, 24).join("")}…` : name}」`;
}

/** アプリでは出ない画像・動画（場所ごとに 1 行。同じ場所は 1 行にまとめる）。並べたものの中身は、画面を場所にする。 */
export function unshownMedia(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name: screen, draft }) => {
    const places = new Map<string, { text: string; name: string }>();
    const visit = (value: Json, at: string, place: string, depth: number): void => {
      if (depth > 256) return;
      if (typeof value === "string") {
        if (insecure(value) && MEDIA_FILE.test(value) && !places.has(place)) places.set(place, { text: INSECURE_TEXT, name: "" });
      } else if (Array.isArray(value)) {
        value.forEach((child, i) => visit(child, `${at}/${i}`, place, depth + 1));
      } else if (isObject(value)) {
        const here = typeof value.type === "string" && at.startsWith("/body") && !at.includes("/onTap") ? at : place;
        const trouble = here === at ? mediaTrouble(value) : null;
        if (trouble !== null) places.set(at, { text: trouble.text, name: mediaName(value) });
        for (const [key, child] of Object.entries(value)) {
          // Web ページを開く URL は、http でもブラウザで開ける。
          if (value.type === "openURL" && key === "url") continue;
          visit(child as Json, `${at}/${escapeToken(key)}`, here, depth + 1);
        }
      }
    };
    if (draft !== null) visit(draft, "", "/body", 0);
    return [...places].map(([at, { text, name }]) => ({ screen, at, text: `画面「${labelOf(screen)}」に、アプリでは出ない画像か動画${name}があります。${text}` }));
  });
}
