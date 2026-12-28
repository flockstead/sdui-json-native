// 飾りの印（`format: markdown`）の付いた文字を、画面に見える言葉にする。React に触れない。

import { inlineMarkdown, markValue } from "./inline-markdown.ts";
import { segments } from "./embedded-text.ts";

/** 印（`**太字**`・`[言葉](URL)` など）を外した言葉。ボタン・説明・画面の一覧では記号のまま出てしまうため。式 `${…}` の中は触らない。 */
export function withoutMarks(text: string): string {
  const marked = segments(text).map((part) => (part.kind === "text" ? part.text : markValue(`\${${part.source}}`))).join("");
  return inlineMarkdown(marked).map((span) => span.text).join("");
}
