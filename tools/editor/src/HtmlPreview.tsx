// `html`（仕様 13.7.1 節）の見本。読むのは `html-text.ts`（端末のコアと同じ読み方）で、ここは描くだけ。

import type { ReactElement } from "react";
import { readHtml, type HtmlBlock, type HtmlTableCell } from "./html-text.ts";
import type { JsonObject } from "./json.ts";
import { Spans, TextBlock, type BlockLook } from "./MarkdownBlocks.tsx";
import { ImageView } from "./PreviewLeaves.tsx";
import { CANVAS_DIVIDER } from "./preview-look.ts";
import { color } from "./preview-paint.ts";

/** 1 段の字下げ。 */
const INDENT = 20;
/** 表のマスの内側の余白。 */
const CELL_PADDING = { block: 8, inline: 12 };
/** 列がこれより細くなるなら、表を横にスクロールさせる（中身がこれより狭い列は中身の幅まで）。 */
const MIN_CELL_WIDTH = 96;

/** 読んだかたまりを順に描く。 */
export function HtmlBlocks({ text, ...look }: { text: string } & BlockLook): ReactElement {
  return (
    <>
      {readHtml(text).map((block, i) => (
        <div key={i} style={{ marginInlineStart: block.indent * INDENT }}>
          {content(block, look)}
        </div>
      ))}
    </>
  );
}

function content(block: HtmlBlock, look: BlockLook): ReactElement {
  switch (block.kind) {
    case "list":
      return <TextBlock block={{ kind: "list", markers: block.items.map((_, i) => (block.ordered ? `${block.start + i}.` : "•")), items: block.items }} {...look} />;
    case "image":
      return <ImageView url={block.url} contentMode="fit" alt={block.alt} style={{ display: "block", width: "100%", maxWidth: block.width ?? undefined, aspectRatio: block.aspectRatio }} />;
    case "table":
      return <TableView cells={block.cells} rowCount={block.rowCount} columnCount={block.columnCount} props={look.props} fontSize={look.fontSize} />;
    default:
      return <TextBlock block={block} {...look} />;
  }
}

/** 表。列の幅はブラウザに任せ、読める幅を取れない表だけを横にスクロールさせる（端末の決め方の近い形）。 */
function TableView({ cells, rowCount, columnCount, props, fontSize }: {
  cells: HtmlTableCell[];
  rowCount: number;
  columnCount: number;
  props: JsonObject;
  fontSize: number;
}): ReactElement {
  const line = `1px solid ${CANVAS_DIVIDER}`;
  const cellView = (cell: HtmlTableCell): ReactElement => {
    const longest = Math.max(0, ...cell.spans.map((span) => span.text).join("").split("\n").map((text) => Array.from(text).length));
    const Tag = cell.header ? "th" : "td";
    return (
      <Tag
        key={cell.column}
        rowSpan={cell.rowSpan}
        colSpan={cell.columnSpan}
        style={{
          minWidth: Math.min(MIN_CELL_WIDTH, longest * fontSize + CELL_PADDING.inline * 2),
          boxSizing: "border-box",
          paddingBlock: CELL_PADDING.block,
          paddingInline: CELL_PADDING.inline,
          textAlign: cell.align ?? "inherit",
          verticalAlign: "middle",
          fontWeight: "inherit",
          background: cell.header ? (color(props.codeBackground) ?? "rgba(118, 118, 128, 0.12)") : undefined,
          borderBlockEnd: cell.row + cell.rowSpan < rowCount ? line : undefined,
          borderInlineEnd: cell.column + cell.columnSpan < columnCount ? line : undefined,
        }}
      >
        <Spans spans={cell.spans} props={props} />
      </Tag>
    );
  };
  return (
    <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderSpacing: 0, font: "inherit", color: "inherit" }}>
        <tbody>
          {Array.from({ length: rowCount }, (_, r) => (
            <tr key={r}>{cells.filter((cell) => cell.row === r).map(cellView)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
