// `markdown`（仕様 13.7 節）の見本: 文字をかたまりに分ける。文の中の記法は inline-markdown.ts。React に触れない。

import { inlineMarkdown, type InlineSpan } from "./inline-markdown.ts";

/** `markdown` のかたまり（見本の表示用。13.7 節）。 */
export type MarkdownPreviewBlock =
  | { kind: "paragraph"; spans: InlineSpan[] }
  | { kind: "heading"; level: number; spans: InlineSpan[] }
  | { kind: "list"; markers: string[]; items: InlineSpan[][] }
  | { kind: "code"; text: string }
  | { kind: "divider" };

/** 見出しの文字の大きさ（13.7 節。レベル 1・2・3・4 以上）。 */
export function markdownHeadingSize(level: number): number {
  return level === 1 ? 28 : level === 2 ? 22 : level === 3 ? 20 : 17;
}

/** `markdown` の `text` を読む長さの上限（コードポイント。13.7 節）。 */
export const MAX_MARKDOWN_LENGTH = 20_000;

/**
 * `markdown` の文字を、見本に描くかたまりに分ける。端末の描き方（コアの `SduiMarkdown`）をなぞったもので、
 * 共有の表（schema/samples/components/markdown.json）で同じ結果になることを確かめる。
 */
export function markdownPreview(text: string): MarkdownPreviewBlock[] {
  const cps = Array.from(text);
  const source = cps.length > MAX_MARKDOWN_LENGTH ? cps.slice(0, MAX_MARKDOWN_LENGTH).join("") : text;
  const blocks: MarkdownPreviewBlock[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  let list: { mark: string; start: number; markers: string[]; items: string[] } | null = null;
  // 箇条書きの後に空行があったか（その後の印の無い行は新しい段落）。
  let blankAfterItem = false;
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ kind: "paragraph", spans: inlineMarkdown(paragraph.join("\n")) });
    paragraph = [];
    if (list !== null) blocks.push({ kind: "list", markers: list.markers, items: list.items.map((item) => inlineMarkdown(item)) });
    list = null;
    blankAfterItem = false;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const fence = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence && !(fence[2]?.startsWith("`") && fence[3]?.includes("`"))) {
      flush();
      const mark = fence[2] ?? "```";
      // 中身の行は、囲みの字下げの数までの空白を外す。
      const indent = fence[1]?.length ?? 0;
      const dedent = (l: string) => l.slice(Math.min(indent, /^ */.exec(l)?.[0].length ?? 0));
      const closes = (l: string) => {
        const m = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(l);
        return m !== null && m[1]?.[0] === mark[0] && (m[1]?.length ?? 0) >= mark.length;
      };
      const body: string[] = [];
      for (i++; i < lines.length && !closes(lines[i] ?? ""); i++) body.push(dedent(lines[i] ?? ""));
      blocks.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const level = headingLevel(line);
    if (level > 0) {
      flush();
      blocks.push({ kind: "heading", level, spans: inlineMarkdown(headingText(line, level)) });
      continue;
    }
    if (/^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line)) {
      flush();
      blocks.push({ kind: "divider" });
      continue;
    }
    const item = /^ {0,3}(?:([-*+])|(\d{1,9})([.)]))(?:[ \t]+(.*)|$)/.exec(line);
    if (item) {
      const mark = item[1] ?? item[3] ?? "-";
      if (paragraph.length > 0 || (list !== null && list.mark !== mark)) flush();
      if (list === null) list = { mark, start: item[2] === undefined ? 0 : Number(item[2]), markers: [], items: [] };
      list.markers.push(item[2] === undefined ? "•" : `${list.start + list.items.length}.`);
      list.items.push(item[4] ?? "");
      blankAfterItem = false;
      continue;
    }
    if (/^[ \t]*$/.test(line)) {
      if (list !== null) blankAfterItem = true;
      else if (paragraph.length > 0) flush();
      continue;
    }
    if (list !== null && !blankAfterItem) {
      list.items.push(`${list.items.pop() ?? ""}\n${line.trim()}`);
      continue;
    }
    if (list !== null) flush();
    paragraph.push(line.trim());
  }
  flush();
  return blocks;
}

/** 行頭の `#` の見出しのレベル（見出しでなければ 0）。 */
function headingLevel(line: string): number {
  const m = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(line);
  return m?.[1]?.length ?? 0;
}

/** 見出しの文字（前後の空白と、末尾の `#` の並びを外す）。正規表現の後戻りを避けて、手で外す。 */
function headingText(line: string, level: number): string {
  let body = line.trimStart().slice(level).trim();
  let end = body.length;
  while (end > 0 && body[end - 1] === "#") end--;
  if (end === 0) return "";
  if (end < body.length && (body[end - 1] === " " || body[end - 1] === "\t")) body = body.slice(0, end).trimEnd();
  return body;
}
