// 「Web ページ・電話・メールを開く」の欄に、運営の人が普通に打ったもの（03-1234-5678・shop@example.com・example.com）を、アプリが開ける URL にする。
// 動画の部品で再生できない、動画サイトのページの URL も見分ける。React に触れない。

import { isObject, type Json, type JsonObject, visitObjects } from "./json.ts";
import type { Leftover } from "./release-leftovers.ts";

/** 頭の言葉（https: など）。1 文字のものは、手元のファイル（C:\\…）。 */
const SCHEME = /^[a-z][a-z0-9+.-]+:/i;
/** 打っても、アプリでは何も開かない頭の言葉。 */
const DEAD_SCHEME = /^(?:javascript|vbscript|data|file|about|blob):/i;
/** https:// の打ち間違い・写し損ね（htps://・ttps://・https:/・https：//）。 */
const MISTYPED = /^h*t{1,3}p{1,2}(s?)\s*[:：;；]\s*[/／]+(?=[^/／\s])/i;
/** 文から写したときに付いてくる囲み。 */
const WRAPPED = /^(?:<([^<>]+)>|「([^「」]+)」|『([^『』]+)』|（([^（）]+)）|"([^"]+)"|“([^“”]+)”)$/;
/** 「TEL：」「メール：」などの見出し（後ろが電話番号・メールアドレスのときだけ外す）。 */
const LABEL = /^(?:tel|phone|電話(?:番号)?|お?電話|mail|e-?mail|メール(?:アドレス)?)\s*[:：.]?\s*/i;
/** 足したときの「https://」を残したまま、後ろに URL を貼ったもの。 */
const DOUBLED = /^(?:https?:\/\/)+(?=(?:[a-z][a-z0-9+.-]*:\/\/|tel:|mailto:)\S)/i;
const EMAIL = /^[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#.]+$/;
const DOMAIN = /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z][a-z0-9-]+(?:[/:?#]\S*)?$/i;

/** 電話番号に見えるなら、数字だけにしたもの（頭の + は残す）。 */
function phoneOf(text: string): string | null {
  // 「+81 (0)3-…」の (0) は、国の番号を付けたときは打たない。
  const plain = text.replace(/[‐-―−ー]/g, "-").replace(/^(\+[\d\s-]+)\(0\)/, "$1");
  if (!/^\+?[\d(][\d\s()-]*\d$/.test(plain)) return null;
  const digits = plain.replace(/[^\d+]/g, "");
  return /^\+?\d{6,15}$/.test(digits) ? digits : null;
}

/** 文から写したときの囲み・終わりの句読点・https:// の打ち間違いを直す。 */
function tidied(text: string): string {
  const inner = WRAPPED.exec(text)?.slice(1).find((part) => part !== undefined)?.trim() ?? text;
  return inner.replace(MISTYPED, (_, secure: string) => `http${secure.toLowerCase()}://`).replace(/^(\S+?)[、。，．]+$/, "$1");
}

/** 見出し（TEL：）や、後ろの断り書き（（平日 9 時〜））を外せば電話番号・メールアドレスになるもの。 */
function contactOf(text: string): string | null {
  const plain = text.replace(LABEL, "").replace(/\s*\([^()]*[^\d\s()-][^()]*\)$/, "");
  const phone = phoneOf(plain);
  return phone !== null ? `tel:${phone}` : EMAIL.test(plain) ? `mailto:${plain}` : null;
}

/** 打ったもの [text] を、アプリが開ける URL にする。式・もう URL になっているもの・何か分からないものは、前後の空白を除くだけ。 */
export function openableUrl(text: string): string {
  if (text.includes("${")) return text;
  const url = tidied(text.trim()).replace(DOUBLED, "");
  // 「https://」の後ろに、電話番号やメールアドレスを打ったもの。
  const rest = url.replace(/^https?:\/\//i, "").normalize("NFKC").trim();
  const contact = phoneOf(rest) !== null || !/^(?:tel|mailto):/i.test(url) ? contactOf(rest) : null;
  if (contact !== null) return contact;
  if (/^tel:/i.test(url)) return `tel:${phoneOf(url.slice(4).normalize("NFKC").trim()) ?? url.slice(4).trim()}`;
  if (SCHEME.test(url) && !/^[a-z0-9.-]+\.[a-z]+:\d/i.test(url)) return url;
  return DOMAIN.test(rest) ? `https://${rest}` : url;
}

/** 文の中の、電話番号（区切りを含む）・メールアドレスらしい所。 */
const CONTACTS = /\+?\d[\d() -]{7,}\d|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

/** 文 [text]（「お電話：03-1234-5678（平日）」など）に書いてある、ただ 1 つの電話番号・メールアドレスを開く URL。無い・いくつもあるなら null。 */
export function contactIn(text: string): string | null {
  const found = text.normalize("NFKC").replace(/[‐-―−ー]/g, "-").match(CONTACTS) ?? [];
  return found.length === 1 && found[0] !== undefined ? contactOf(found[0]) : null;
}

/** 開く URL を、押すと何が起きるかの一言にする（書きかけ・式なら null）。problem は、アプリで開けないもの。 */
export function openNote(url: string): { text: string; problem: boolean } | null {
  if (url.includes("${") || /^(?:https?:\/\/)?$/i.test(url.trim())) return null;
  const ready = openableUrl(url);
  if (/^tel:/i.test(ready)) return !/[\d#*]/.test(ready) ? { text: "電話番号を確かめてください。", problem: true } : { text: `タップすると、${ready.slice(4).replace(/^\/\//, "")} に電話をかけます。`, problem: false };
  if (/^mailto:/i.test(ready)) return !/^mailto:[^\s@]+@[^\s@]/i.test(ready) ? { text: "メールアドレスを確かめてください。", problem: true } : { text: `タップすると、${ready.slice(7).split("?")[0]} へのメールを書く画面が開きます。`, problem: false };
  return isOpenable(ready) ? null : { text: "このままではアプリで開けません。https:// で始まる URL・電話番号・メールアドレスのどれかを入れてください。", problem: true };
}

/** シェアする URL [text] を、相手が開ける形にする。Web ページのものにならなければ（電話番号など）、そのまま。 */
export function sharedUrl(text: string): string {
  const ready = openableUrl(text);
  return /^https?:/i.test(ready) ? ready : text;
}

/** シェアする URL が、受け取った相手の開けないものなら、その一言（空・書きかけ・式なら null）。 */
export function sharedNote(url: string): string | null {
  if (url.includes("${") || /^(?:https?:\/\/)?$/i.test(url.trim())) return null;
  const ready = sharedUrl(url);
  return isOpenable(ready) ? null : "送った相手が開けません。https:// で始まる URL を入れてください。URL が無いときは空にできます。";
}

/** アプリが開ける形の URL か（http(s) は行き先の名前まで、ほかはアプリ・OS が決めるので頭の言葉だけを見る）。 */
export function isOpenable(url: string): boolean {
  if (!SCHEME.test(url) || /\s/.test(url) || DEAD_SCHEME.test(url)) return false;
  return !/^https?:/i.test(url) || (/^https?:\/\/[^/?#]/i.test(url) && URL.canParse(url));
}

/** 動画のページを出すサイト（ファイルそのものの URL ではないので、動画の部品では再生できない）。 */
const VIDEO_SITES: ReadonlyArray<[RegExp, string]> = [
  [/(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/, "YouTube"],
  [/(?:^|\.)(?:vimeo\.com)$/, "Vimeo"],
  [/(?:^|\.)tiktok\.com$/, "TikTok"],
  [/(?:^|\.)instagram\.com$/, "Instagram"],
];

/** 動画の URL [url] が、動画サイトのページのものなら、そのサイトの名前。 */
export function videoSite(url: Json | undefined): string | null {
  if (typeof url !== "string" || url.includes("${") || !URL.canParse(url.trim())) return null;
  const { hostname, pathname } = new URL(url.trim());
  // player.vimeo.com/external/….m3u8 などは、ファイルそのもの。
  if (/\.(?:mp4|m3u8|mov|m4v)$/i.test(pathname)) return null;
  return VIDEO_SITES.find(([host]) => host.test(hostname))?.[1] ?? null;
}

/** 動画サイトのページの URL を入れた動画の部品（画面ごとに 1 行ずつ）。 */
export function unplayableVideos(screens: ReadonlyArray<{ name: string; draft: Json | null }>, labelOf: (name: string) => string): Leftover[] {
  return screens.flatMap(({ name, draft }) => {
    const found: Leftover[] = [];
    const visit = (node: JsonObject, at: string): void => {
      const site = node.type === "video" && isObject(node.props) ? videoSite(node.props.url) : null;
      if (site !== null) found.push({ screen: name, at, text: `画面「${labelOf(name)}」の動画は、${site} のページの URL なので再生できません。動画のファイル（mp4 など）の URL にするか、部品を押して出る「押すと ${site} が開く画像にする」で替えてください` });
    };
    if (draft !== null) visitObjects(draft, visit, (key) => key !== "state");
    return found;
  });
}
