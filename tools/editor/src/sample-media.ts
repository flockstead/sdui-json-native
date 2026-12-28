// 写真・動画の部品を置いたときに入れる見本の URL（templates.ts・tree.ts の example.com）を見分ける。

import type { Json } from "./json.ts";

const SAMPLE_MEDIA = /^https:\/\/example\.com\//;

/** 置いたばかりの写真の URL（まだ選んでいない印）。 */
export const SAMPLE_IMAGE = "https://example.com/image.png";

/** 置いたばかりの動画の URL（まだ選んでいない印）。 */
export const SAMPLE_VIDEO = "https://example.com/video.mp4";

/** まだ写真・動画を選んでいない URL か（無い・空・置いたときの見本のまま）。このまま公開すると、お客さんには何も出ない。 */
export function isUnchosenMedia(url: Json | undefined): boolean {
  return url === undefined || (typeof url === "string" && (url.trim() === "" || SAMPLE_MEDIA.test(url)));
}

/** 選ぶ物が写真・動画の欄を消したときに入れる、置いたときの見本の URL。空の URL は書けない（スキーマに通らず、保存が止まる）。 */
export function sampleMedia(pick: string | undefined): string | undefined {
  return pick === "image" ? SAMPLE_IMAGE : pick === "video" ? SAMPLE_VIDEO : undefined;
}
