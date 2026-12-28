// キャンバスの端末の枠に描くナビゲーションバー（ドキュメントの navigation。仕様 1.4 節）。
// iOS は中央寄せのタイトルと左右のボタン、Android は Material 3 の TopAppBar（左寄せのタイトルと右のアイコン）の見た目に寄せる。
// 描くか・戻るボタンを出すかは preview-bar.ts が決める。

import { showBarField } from "./dom-refs.ts";
import { useTextScale } from "./preview-context.ts";
import { useState, type CSSProperties, type ReactElement } from "react";
import { ICON_PATHS } from "./icons.generated.ts";
import { isObject, type Json } from "./json.ts";
import type { Platform } from "./preview-look.ts";
import { markedSampleText } from "./sample-data.ts";
import { type Scope } from "./evaluate.ts";
import { resolve } from "./sample.ts";
import type { BarButtonKey } from "./screen-bar.ts";
import { badgeText, barSearch, drawnBar, hasLargeTitle, type BarLook } from "./preview-bar.ts";

export function PreviewNavBar({ document, platform, scope, look = {}, back = false }: { document: Json | null; platform: Platform; scope: Scope; look?: BarLook; back?: boolean }): ReactElement | null {
  const setting = useTextScale();
  // 読めなかった題の画像。アプリと同じに、画像の代わりに題の文字を出す。
  const [broken, setBroken] = useState("");
  const bar = drawnBar(document);
  if (bar === null) return null;
  const ios = platform === "ios";
  // iOS のバーの文字は、スマホの「文字の大きさ」の設定で変わらない（長押しで大きく見せる）。Android は変わる。
  const scale = ios ? 1 : setting;
  const title = markedSampleText(bar.title, scope);
  const tint = look.tint ?? (ios ? "#007AFF" : "currentColor");
  const large = hasLargeTitle(document);
  const search = barSearch(document);
  const drawn = (actions: readonly Json[], side: BarButtonKey) => actions.flatMap((action, i) => {
    if (!isObject(action)) return [];
    const label = markedSampleText(action.label as Json | undefined, scope);
    const name = markedSampleText(action.icon as Json | undefined, scope);
    const icon = name !== "" && Object.hasOwn(ICON_PATHS, name) ? ICON_PATHS[name] : undefined;
    const badge = badgeText(resolve(action.badge as Json | undefined, scope));
    return [
      <span key={i} data-bar-part={`${side} ${i}`} title={label} style={{ position: "relative", display: "flex", gap: 4, alignItems: "center", justifyContent: "center", whiteSpace: "nowrap", minWidth: ios ? 30 : 48, height: ios ? 30 : 48, color: tint, fontSize: (ios ? 17 : 14) * scale, fontWeight: ios ? 400 : 500 }}>
        {icon ? (
          <svg width={ios ? 22 : 24} height={ios ? 22 : 24} viewBox="0 -960 960 960" aria-label={label} style={{ display: "block" }}>
            <path d={icon.path} fill="currentColor" />
          </svg>
        ) : (
          label
        )}
        {badge !== null && <Badge text={badge} ios={ios} over={icon !== undefined} />}
      </span>,
    ];
  });
  const items = drawn(bar.actions, "actions");
  const leading = drawn(bar.leadingActions, "leadingActions");
  if (back && bar.back === "auto") {
    leading.unshift(
      <span key="back" title="前の画面へ戻るボタン（アプリが出します）" style={{ display: "flex", alignItems: "center", justifyContent: "center", width: ios ? 30 : 48, height: ios ? 30 : 48, color: tint }}>
        <svg width={24} height={24} viewBox="0 -960 960 960" style={{ display: "block", transform: ios ? "scaleX(-1)" : undefined }}>
          <path d={ICON_PATHS[ios ? "chevronForward" : "chevronBack"]?.path} fill="currentColor" />
        </svg>
      </span>,
    );
  }
  const image = markedSampleText(bar.titleImage.url, scope);
  // 題の画像のある画面は、Android も中央寄せのバーで描く。
  const centered = ios || bar.titleImage.url !== "";
  const frame: CSSProperties = centered
    ? { height: ios ? 44 : 64, flexShrink: 0, display: "grid", gridTemplateColumns: "minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr)", alignItems: "center", columnGap: 8, padding: ios ? "0 8px" : "0 4px", boxSizing: "border-box" }
    : { height: 64, flexShrink: 0, display: "flex", alignItems: "center", gap: 4, padding: leading.length > 0 ? "0 4px" : "0 4px 0 16px", boxSizing: "border-box" };
  // 本文の文字と同じに、押すと右の欄のその設定が見え、ダブルクリックで直せる。ボタンの無い所は題とみなす。
  const partOf = (target: EventTarget) => (target instanceof Element ? target.closest<HTMLElement>("[data-bar-part]")?.dataset.barPart : undefined) ?? (image !== "" ? "image" : "title");
  // 題の無い帯は、押せばすぐ題を打てるようにする（何も見えないので、ダブルクリックするとは気付けない）。
  const unnamed = bar.title === "" && bar.titleImage.url === "";
  const row = (
    <div style={frame}>
      {(centered || leading.length > 0) && <span style={{ display: "flex", alignItems: "center", gap: ios ? 6 : 0 }}>{leading}</span>}
      {image !== "" && image !== broken ? (
        <img data-bar-part="image" onError={() => setBroken(image)} src={image} alt={title} style={{ display: "block", maxWidth: "100%", maxHeight: 32, aspectRatio: bar.titleImage.aspectRatio, height: 32, objectFit: "contain" }} />
      ) : (
        <span style={{ fontSize: (ios ? 17 : 22) * scale, fontWeight: ios ? 600 : 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0, flex: centered ? undefined : 1, color: look.title }}>{unnamed ? <span className="bar-title-hint">押してタイトルを入れる</span> : large ? "" : title}</span>
      )}
      <span style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: ios ? 6 : 0 }}>{items}</span>
    </div>
  );
  const placeholder = search === null ? "" : markedSampleText(search.placeholder as Json | undefined, scope);
  return (
    <div aria-hidden data-nav-bar style={{ flexShrink: 0 }} onClick={(event) => showBarField(partOf(event.target), unnamed && partOf(event.target) === "title")} onDoubleClick={(event) => showBarField(partOf(event.target), true)}>
      {row}
      {large && <div style={{ padding: ios ? "3px 16px 8px" : "36px 16px 20px", fontSize: (ios ? 34 : 28) * scale, lineHeight: ios ? "41px" : "32px", fontWeight: ios ? 700 : 400, color: ios ? undefined : look.title, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</div>}
      {search !== null && (
        <div style={{ margin: ios ? "4px 16px 10px" : "0 16px 8px", height: ios ? 36 : 56, padding: ios ? "0 8px" : "0 16px", borderRadius: ios ? 10 : 28, display: "flex", alignItems: "center", gap: ios ? 6 : 16, background: "rgba(120, 120, 128, 0.16)", fontSize: (ios ? 17 : 16) * scale }}>
          <svg width={ios ? 18 : 24} height={ios ? 18 : 24} viewBox="0 -960 960 960" style={{ flexShrink: 0, opacity: 0.7 }}>
            <path d={ICON_PATHS.search?.path} fill="currentColor" />
          </svg>
          <span style={{ opacity: 0.6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{placeholder}</span>
        </div>
      )}
    </div>
  );
}

/** ボタンのバッジ（絵の右上か、文字の右）。 */
function Badge({ text, ios, over }: { text: string; ios: boolean; over: boolean }): ReactElement {
  const place: CSSProperties = over ? { position: "absolute", left: "50%", top: ios ? 0 : 8, marginLeft: 4 } : {};
  const size = text === "" ? { width: 8, height: 8 } : { minWidth: 16, height: 16, padding: "0 4px" };
  return <span style={{ ...place, ...size, boxSizing: "border-box", borderRadius: 8, background: ios ? "#FF3B30" : "#B3261E", color: "#fff", font: "600 11px/16px system-ui, sans-serif", textAlign: "center", whiteSpace: "nowrap" }}>{text}</span>;
}
