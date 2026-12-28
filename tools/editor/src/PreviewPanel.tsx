// 画面の中に重ねるパネルの簡易表示。
import { type CSSProperties, type ReactElement, type ReactNode, useContext } from "react";
import { PlatformContext, SelectionContext } from "./preview-context.ts";
import { LOOKS, SHEET_SURFACE } from "./preview-look.ts";
import { type Path, samePath } from "./tree.ts";

/** パネルの開いた形。選ぶ印・タップしたときの処理など、外から足された属性は覆い（いちばん外の箱）に付ける。 */
export function PanelView({
  path,
  open,
  edge,
  sheet,
  children,
  style,
  ...rest
}: {
  path: Path;
  open: boolean;
  edge: string;
  sheet: CSSProperties;
  children: ReactNode;
  style?: CSSProperties;
  [attribute: string]: unknown;
}): ReactElement | null {
  const selection = useContext(SelectionContext);
  const platform = useContext(PlatformContext);
  const inside = (other: Path | null) => other !== null && other.length >= path.length && samePath(other.slice(0, path.length), path);
  const chosen = selection !== null && (inside(selection.selected) || selection.others.some(inside));
  // 直しているときは、選んでいる間だけ開く。画面を開いたときに出すパネルが開いたままだと、下の部品が隠れて選べない。
  if (selection === null ? !open : !chosen) return null;
  const bottom = edge !== "start" && edge !== "end";
  return (
    <div
      {...rest}
      style={{
        ...style,
        position: "absolute",
        inset: 0,
        zIndex: 4,
        display: "flex",
        flexDirection: bottom ? "column" : "row",
        justifyContent: edge === "start" ? "flex-start" : "flex-end",
        background: "rgba(0,0,0,.32)",
        // 幕は押せる所にしない。後ろに透けて見える部品（パネルを開くボタンなど）を、そのまま選べるように。
        pointerEvents: "none",
      }}
    >
      {/* 地の色・角・幕は OS の標準に近づけた見本（仕様 13 節「画面の中に重ねるパネル」）。data-sheet は、見える所へ動かすときに幕でなくパネルを測る印（Board.tsx）。 */}
      <div
        data-sheet=""
        style={{
          pointerEvents: "auto",
          display: "flex",
          flexDirection: "column",
          boxSizing: "border-box",
          // 掴むところも、中身と同じ地の色にする。
          background: sheet.background ?? SHEET_SURFACE[platform],
          overflow: "hidden",
          ...(bottom
            ? { width: "100%", maxHeight: `calc(100% - ${LOOKS[platform].statusBarHeight}px)`, borderRadius: "16px 16px 0 0" }
            : { height: "100%", width: "min(320px, max(0px, 100% - 56px))", paddingTop: LOOKS[platform].statusBarHeight }),
        }}
      >
        {/* 下から出るシートは、上端から 48 が掴むところ。中身はその下から始める。 */}
        {bottom && (
          <div style={{ flexShrink: 0, height: 48, display: "flex", justifyContent: "center", paddingTop: 8, boxSizing: "border-box" }}>
            <div style={{ width: 36, height: 5, borderRadius: 3, background: "rgba(127,127,127,.5)" }} />
          </div>
        )}
        {/* 中身は column と同じに縦に並べ、書き始め側に寄せる。ノードのスタイルは中身の枠に掛かる。 */}
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", minHeight: 0, alignSelf: "flex-start", width: "100%", boxSizing: "border-box", ...sheet }}>{children}</div>
      </div>
    </div>
  );
}
