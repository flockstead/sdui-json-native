// iOS と Android の、標準の見た目の値（色・大きさ・組み込みの部品の寸法）。

import { IOS_JAPANESE_FAMILY } from "./ios-japanese.ts";

/** どちらのプラットフォームの見た目で描くか。 */
export type Platform = "ios" | "android";

export const PLATFORMS: readonly Platform[] = ["ios", "android"];

export function isPlatform(value: unknown): value is Platform {
  return value === "ios" || value === "android";
}

/** プラットフォームごとの見た目（文字の書体・区切り線の色・スイッチ・端末の枠）。 */
export interface PlatformLook {
  fontFamily: string;
  dividerColor: string;
  /** textField の薄い文字（placeholder）の不透明度（iOS は UITextField の既定の色、Android は Compose のレンダラの値）。 */
  placeholderOpacity: number;
  statusBarHeight: number;
  /** 画面の下の帯（iOS のホームインジケータ・Android のナビゲーションバー）の高さ。 */
  bottomBarHeight: number;
}

export const LOOKS: Readonly<Record<Platform, PlatformLook>> = {
  ios: {
    // エディタは外部の書体を読まない。手元にある書体から、iOS の SF・ヒラギノに近いものを選ぶ（Mac ならそのもの）。
    // Mac 以外では、日本語を OS の標準の日本語の書体にする（中国語の書体で漢字を描かないよう、日本語の書体を先に並べる）。
    // 日本語は iOS と同じ幅に縮めた書体（ios-japanese.ts）を先に使う。
    fontFamily: `"${IOS_JAPANESE_FAMILY}", ` + '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic Medium", "Yu Gothic", Meiryo, "Noto Sans JP", "Noto Sans CJK JP", system-ui, sans-serif',
    dividerColor: "rgba(60, 60, 67, 0.18)",
    placeholderOpacity: 0.3,
    statusBarHeight: 47,
    bottomBarHeight: 34,
  },
  android: {
    // Android の Roboto・Noto Sans CJK JP。無い端末（Mac など）では、OS の標準の書体と日本語の書体で描く。
    fontFamily: 'Roboto, "Noto Sans JP", "Noto Sans CJK JP", -apple-system, BlinkMacSystemFont, "Segoe UI", "Hiragino Sans", "Yu Gothic Medium", "Yu Gothic", Meiryo, system-ui, sans-serif',
    dividerColor: "rgba(136, 136, 136, 0.3)",
    placeholderOpacity: 0.4,
    statusBarHeight: 24,
    bottomBarHeight: 24,
  },
};

/** 描く見た目ごとの、画面の背景・既定の文字の色・区切り線の色（OS の標準の色に合わせる）。 */
export interface CanvasColors {
  background: string;
  foreground: string;
  divider: string;
}

export const CANVAS_COLORS: Readonly<Record<"light" | "dark", Readonly<Record<Platform, CanvasColors>>>> = {
  light: {
    ios: { background: "#FFFFFF", foreground: "#000000", divider: LOOKS.ios.dividerColor },
    android: { background: "#FFFFFF", foreground: "#000000", divider: LOOKS.android.dividerColor },
  },
  dark: {
    // iOS の systemBackground・label・separator（ダーク）、Material 3 の background・onBackground（ダーク）。
    ios: { background: "#000000", foreground: "#FFFFFF", divider: "rgba(84, 84, 88, 0.65)" },
    android: { background: "#141218", foreground: "#FFFFFF", divider: "rgba(136, 136, 136, 0.3)" },
  },
};

/** すりガラスの色（`--sdui-glass` に入れる赤・緑・青）。 */
export const CANVAS_GLASS: Readonly<Record<"light" | "dark", string>> = { light: "255, 255, 255", dark: "28, 28, 30" };

/** 既定の文字の色。画面の枠が見た目に合わせて `--sdui-fg` を決める（無ければ黒）。 */
export const CANVAS_FOREGROUND = "var(--sdui-fg, #000000)";
/** 既定の区切り線の色。画面の枠が `--sdui-divider` を決める。 */
export const CANVAS_DIVIDER = "var(--sdui-divider, rgba(60, 60, 67, 0.18))";

/** picker・datePicker の、どれも選んでいないときの薄い文字の不透明度（両方のレンダラで 0.5）。 */
export const PICKER_PLACEHOLDER_OPACITY = 0.5;

/** 色を書かない部品（進み具合・スライダー・チェックボックス・カレンダー）の OS の既定の色。明るい・暗い表示は枠の color-scheme で決まる。 */
export const STANDARD_TINT: Readonly<Record<Platform, string>> = { ios: "light-dark(#007AFF, #0A84FF)", android: "light-dark(#6750A4, #D0BCFF)" };
/** 進んでいない所・動かしていない所の地（iOS は薄い灰、Android は Material 3 の secondaryContainer）。 */
export const STANDARD_TRACK: Readonly<Record<Platform, string>> = { ios: "rgba(120, 120, 128, 0.2)", android: "light-dark(#E8DEF8, #4A4458)" };
/** 色を書かないパネルの地（iOS は systemBackground、Android は Material 3 の surfaceContainerLow）。 */
export const SHEET_SURFACE: Readonly<Record<Platform, string>> = { ios: "light-dark(#FFFFFF, #000000)", android: "light-dark(#F7F2FA, #1D1B20)" };

/** スイッチ（toggle）の見た目。iOS・Android とも同じ形で描く（Compose のレンダラも iOS に似せたスイッチを描く）。 */
export const SWITCH = { width: 51, height: 31, knob: 27, on: "light-dark(#34C759, #30D158)", off: "light-dark(rgba(120, 120, 128, 0.16), rgba(120, 120, 128, 0.32))" } as const;
/** Android の Material 3 のスイッチ（地 52×32、切ったときのつまみ 16・入れたとき 24、枠 2）。 */
export const M3_SWITCH = { width: 52, height: 32, knobOff: 16, knobOn: 24, on: "light-dark(#6750A4, #D0BCFF)", off: "light-dark(#E6E0E9, #36343B)", outline: "light-dark(#79747E, #938F99)", onKnob: "light-dark(#FFFFFF, #381E72)" } as const;
