// 「押すと開く質問」（テンプレ）の、質問と答えの 1 組。中に写真などを足して組み方が変わっても、1 組として選ぶ・複製する・名前を付ける。React に触れない。

import { childrenOf, isObject, type Json, type JsonObject } from "./json.ts";
import { nodeAt, type Path } from "./tree.ts";

/** 押す行なら質問、開いたときだけ出す所なら答え。右の欄で「文字」「文字 2」と並ぶと、どちらか分からない。 */
export function questionRole(node: JsonObject): "question" | "answer" | null {
  const steps = Array.isArray(node.onTap) ? node.onTap : [node.onTap ?? null];
  if (steps.some((step) => isObject(step) && step.type === "setState" && typeof step.path === "string" && /^faq\d*$/.test(step.path))) return "question";
  return typeof node.visible === "string" && /^\$\{\s*state\.faq\d*\s*==\s*true\s*\}$/.test(node.visible) ? "answer" : null;
}

/** 質問 1 つと、その答えを縦に並べた枠か。 */
export function isQuestionItem(node: Json): boolean {
  if (!isObject(node) || node.type !== "column") return false;
  const roles = childrenOf(node).map((child) => (isObject(child) ? questionRole(child) : null));
  return roles.filter((role) => role === "question").length === 1 && roles.includes("answer");
}

/** [path] の部品のある 1 組（組そのものも）。無ければ null。 */
export function questionItemAt(root: Json, path: Path): Path | null {
  for (let length = path.length; length > 0; length--) {
    const item = path.slice(0, length);
    if (isQuestionItem(nodeAt(root, item))) return item;
  }
  return null;
}
