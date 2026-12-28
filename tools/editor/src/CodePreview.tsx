// QR コード（qrCode）とバーコード（barcode）のエディタの見た目。
import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { Json } from "./json.ts";
import type { PartAttributes } from "./preview-style.ts";

/** 模様を入れる枠。端末と同じく左上に置き、上限（maxHeight）を決めた枠の中では模様も縮める。 */
const PATTERN_BOX: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "flex-start" };

/**
 * 模様の絵。大きさを書いた向きは枠いっぱい（`"100%"`）、書かない向きは既定の大きさ（px）で描き、枠はそれに余白 `padding` を足した
 * 大きさになる（端末と同じ。枠のほうを既定の大きさにすると、余白のぶん模様が縮む）。空の値でも場所は取る。
 */
function Pattern({ box, width, height, stretch, children }: { box: string; width: number | "100%"; height: number | "100%"; stretch?: boolean; children: ReactNode }): ReactElement {
  return (
    <svg viewBox={box} width={width} height={height} {...(stretch ? { preserveAspectRatio: "none" } : {})} shapeRendering="crispEdges" style={{ maxWidth: "100%", minHeight: 0 }}>
      {children}
    </svg>
  );
}

/**
 * QR コード（`qrCode`）。キャンバスでは符号にせず、3 隅の位置合わせの印を描いた見かけだけを出す（読み取れない）。
 * 大きさは端末と同じ（書かなければ 160×160、書けば枠に収まる正方形）。値が空なら何も描かない。
 */
export function QRCodeView({ value, color: fill, sized, style, ...rest }: { value: Json | undefined; color: string | undefined; sized: boolean; style: CSSProperties } & PartAttributes): ReactElement {
  const ink = fill ?? "#000000";
  // 端末は配列・オブジェクトを報告して何も描かない（13 節）。
  const empty = value === undefined || value === null || value === "" || typeof value === "object";
  const finder = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      {/* 白の升目は塗らない（端末と同じく後ろが透ける）。外枠は内側をくり抜いた形で描く。 */}
      <path d={`M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5z`} fill={ink} fillRule="evenodd" />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill={ink} />
    </g>
  );
  return (
    <div aria-hidden {...rest} style={{ flexShrink: 0, ...style, ...PATTERN_BOX, ...(sized ? { aspectRatio: "1" } : { width: "max-content" }) }}>
      <Pattern box="0 0 25 25" width={sized ? "100%" : 160} height={sized ? "100%" : 160}>
        {empty ? null : (
          <>
            {finder(0, 0)}
            {finder(18, 0)}
            {finder(0, 18)}
            <path d="M16 16h5v5h-5zM17 17v3h3v-3z" fill={ink} fillRule="evenodd" />
            <rect x={18} y={18} width={1} height={1} fill={ink} />
            <path d="M9 1h2v2h-2zM12 3h3v1h-3zM9 6h1v3h-1zM11 9h4v2h-4zM2 10h3v2h-3zM7 12h2v3h-2zM16 9h2v1h-2zM20 10h3v3h-3zM10 14h1v4h-1zM12 19h3v2h-3zM9 22h2v2h-2zM22 21h2v2h-2z" fill={ink} />
          </>
        )}
      </Pattern>
    </div>
  );
}

/**
 * バーコード（`barcode`）。キャンバスでは符号にせず、太さの違う縦線を並べた見かけだけを出す（読み取れない）。
 * 大きさは端末と同じ（幅を書かなければ 240、高さを書かなければ 80）。値が空・配列・オブジェクトなら何も描かない。
 */
export function BarcodeView({ value, color: fill, sizedWidth, sizedHeight, style, ...rest }: { value: Json | undefined; color: string | undefined; sizedWidth: boolean; sizedHeight: boolean; style: CSSProperties } & PartAttributes): ReactElement {
  const ink = fill ?? "#000000";
  // 端末と同じく、符号にできない値（ASCII の表示できる文字の 1〜80 文字でないもの）は描かない。
  const text = typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  const empty = text.length === 0 || text.length > 80 || !/^[\x20-\x7e]+$/.test(text);
  // 線と隙間の幅（升）。開始・終了の模様に似せた並び。
  const widths = [2, 1, 1, 2, 1, 4, 1, 1, 3, 1, 2, 2, 1, 3, 2, 1, 1, 2, 3, 1, 1, 1, 4, 1, 2, 1, 3, 2, 1, 2, 2, 3, 3, 1, 1, 1, 2];
  const total = widths.reduce((a, b) => a + b, 0);
  let x = 0;
  const bars = widths.map((w, i) => {
    const bar = i % 2 === 0 ? <rect key={i} x={x} y={0} width={w} height={1} fill={ink} /> : null;
    x += w;
    return bar;
  });
  return (
    <div aria-hidden {...rest} style={{ flexShrink: 0, ...style, ...PATTERN_BOX, ...(sizedWidth ? {} : { width: "max-content" }) }}>
      <Pattern box={`0 0 ${total} 1`} width={sizedWidth ? "100%" : 240} height={sizedHeight ? "100%" : 80} stretch>
        {empty ? null : bars}
      </Pattern>
    </div>
  );
}
