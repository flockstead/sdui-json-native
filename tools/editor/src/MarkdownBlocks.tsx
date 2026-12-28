// `markdown`（仕様 13.7 節）の見本。かたまりの分け方は preview-markdown.ts、文の中の記法は inline-markdown.ts で読む。
// かたまり 1 つの描き方は `html` の見本（HtmlPreview.tsx）も使う。

import type { ReactElement, ReactNode } from "react";
import type { HtmlSpan } from "./html-text.ts";
import type { JsonObject } from "./json.ts";
import { CANVAS_DIVIDER } from "./preview-look.ts";
import { markdownHeadingSize, markdownPreview, type MarkdownPreviewBlock } from "./preview-markdown.ts";
import { color } from "./preview-paint.ts";
import { inlineSpanStyle } from "./preview-text.ts";

/** `fontSize` はノードの文字の大きさ、`scale` は見出しの大きさに掛ける倍率（スマホの「文字の大きさ」の設定）。 */
export interface BlockLook {
  props: JsonObject;
  fontSize: number;
  scale: number;
}

/** 読んだかたまりを順に描く。 */
export function MarkdownBlocks({ text, ...look }: { text: string } & BlockLook): ReactElement {
  return <>{markdownPreview(text).map((block, i) => <TextBlock key={i} block={block} {...look} />)}</>;
}

/** 装飾の付いた文字の並び。 */
export function Spans({ spans, props }: { spans: readonly HtmlSpan[]; props: JsonObject }): ReactNode {
  return spans.map((span, i) => (
    <span key={i} style={inlineSpanStyle(span, props)}>
      {span.text}
    </span>
  ));
}

/** かたまり 1 つ。 */
export function TextBlock({ block, props, fontSize, scale }: { block: MarkdownPreviewBlock } & BlockLook): ReactElement {
  switch (block.kind) {
    case "paragraph":
      return <div><Spans spans={block.spans} props={props} /></div>;
    case "heading":
      return (
        <div role="heading" aria-level={block.level} style={{ fontSize: markdownHeadingSize(block.level) * scale, fontWeight: block.level <= 2 ? 700 : 600 }}>
          <Spans spans={block.spans} props={props} />
        </div>
      );
    case "list":
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {block.items.map((item, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "baseline" }}>
              <span style={{ flexShrink: 0 }}>{block.markers[i]}</span>
              <span><Spans spans={item} props={props} /></span>
            </div>
          ))}
        </div>
      );
    case "code":
      // コードのかたまりは、ノードの大きさより 2 小さく（下限 1。13.7 節）。
      return <div style={{ fontFamily: "ui-monospace, monospace", fontSize: Math.max(1, fontSize - 2 * scale), background: color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)", borderRadius: 8, padding: 12 }}>{block.text}</div>;
    case "divider":
      return <div style={{ height: 1, background: CANVAS_DIVIDER }} />;
  }
}
