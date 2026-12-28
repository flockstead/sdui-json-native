// 動画（video）のエディタの見た目。端末と同じく、再生する前の poster を枠いっぱいに出す。無ければ黒い枠に、何の枠か分かる文字を添える（端末は黒だけ）。再生はしない。
import type { CSSProperties, ReactElement, ReactNode } from "react";
import type { PartAttributes } from "./preview-style.ts";

/** 中身が枠いっぱいの部品（動画・地図）の枠。[background] と [children] は `padding` の内側に描く（余白の所には部品の `background` が出る。12 節）。 */
export function FilledBox({ background, style, children, ...rest }: { background: string; style: CSSProperties; children: ReactNode } & PartAttributes): ReactElement {
  return (
    <div {...rest} style={{ position: "relative", ...style, overflow: "hidden" }}>
      <div style={{ position: "absolute", overflow: "hidden", background, top: style.paddingTop ?? 0, bottom: style.paddingBottom ?? 0, insetInlineStart: style.paddingInlineStart ?? 0, insetInlineEnd: style.paddingInlineEnd ?? 0 }}>{children}</div>
    </div>
  );
}

/** `poster` は poster の画像（ImageView。無ければ null）。 */
export function VideoView({ poster, unchosen, style, ...rest }: { poster: ReactNode; unchosen: boolean; style: CSSProperties } & PartAttributes): ReactElement {
  return (
    <FilledBox {...rest} background="#000" style={style}>
      {poster ?? <span style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 8, color: "#fff", fontSize: 12, lineHeight: 1.4, textAlign: "center" }}>{unchosen ? "動画をまだ選んでいません" : "▶ 動画"}</span>}
    </FilledBox>
  );
}
