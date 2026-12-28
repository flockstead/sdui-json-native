// グラデーションの文字・アイコン（InkPreview.tsx）を描くための判定。React に触れない。

/** 絵文字のひとつながり（肌の色・ZWJ・異体字セレクタ・国旗・キーキャップを含む）。 */
const EMOJI = /(?:\p{RI}\p{RI}|[0-9#*]\uFE0F?\u20E3|(?:\p{Emoji_Presentation}|\p{Emoji}\uFE0F)(?:\p{EMod}|\uFE0F|\u200D\p{Emoji})*)+/gu;

/** 文字を、絵文字とほかの文字に分ける。 */
export function splitEmoji(text: string): { text: string; emoji: boolean }[] {
  const parts: { text: string; emoji: boolean }[] = [];
  let end = 0;
  for (const found of text.matchAll(EMOJI)) {
    if (found.index > end) parts.push({ text: text.slice(end, found.index), emoji: false });
    parts.push({ text: found[0], emoji: true });
    end = found.index + found[0].length;
  }
  if (end < text.length) parts.push({ text: text.slice(end), emoji: false });
  return parts;
}

/** 組み込みのアイコンの絵（icons.generated.ts の path）を、CSS の mask にする。 */
export function iconMask(path: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960"><path d="${path}"/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`;
}
