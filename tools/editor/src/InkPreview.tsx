// グラデーションで塗る文字とアイコン（仕様 12 節の color）。
import type { CSSProperties, ReactElement, ReactNode } from "react";
import { iconMask, splitEmoji } from "./preview-ink.ts";

/** 絵文字は塗らず、もとの色で出す（端末と同じ）。 */
const keepEmoji = (node: ReactNode): ReactNode =>
  typeof node === "string" ? splitEmoji(node).map((part, i) => (part.emoji ? <span key={i} style={{ color: "#000" }}>{part.text}</span> : part.text)) : Array.isArray(node) ? node.map((child: ReactNode, i) => <span key={i}>{keepEmoji(child)}</span>) : node;

/**
 * [ink]（CSS のグラデーション）で塗った文字。描いた文字のかたまり全体に 1 つ掛ける。行の数で切る文字（[cut]）は、かたまりの箱を作ると
 * 切り方が変わるので、行をつないだ 1 本の帯として塗る。[ink] が無ければ、そのまま。
 */
export function Ink({ ink, cut, children }: { ink: string | undefined; cut: boolean; children: ReactNode }): ReactElement {
  if (ink === undefined) return <>{children}</>;
  const style: CSSProperties = { background: ink, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent", ...(cut ? {} : { display: "inline-block", maxWidth: "100%" }) };
  return <span style={style}>{keepEmoji(children)}</span>;
}

/** [ink] で塗ったアイコン（枠全体に 1 つ掛ける）。 */
export function InkIcon({ ink, path, size, label }: { ink: string; path: string; size: number; label?: string }): ReactElement {
  return <div role="img" aria-label={label} style={{ width: size, height: size, background: ink, mask: iconMask(path) }} />;
}
