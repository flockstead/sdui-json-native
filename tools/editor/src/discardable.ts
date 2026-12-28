// 下書きの変更を破棄して公開中の版に戻せる札。戻す操作は side-drafts.ts。React に触れない。

/** 公開中の版に戻せる札（言語の版は元の画面から作り直され、テスト・名前付きのテーマはここで直さないので含めない）。 */
export type Discardable = { kind: "screen" | "components" | "theme" | "app"; name: string | null };

export function isDiscardable(entry: { kind: string; name: string | null }): entry is Discardable {
  return entry.kind === "screen" || entry.kind === "components" || entry.kind === "theme" || entry.kind === "app";
}
