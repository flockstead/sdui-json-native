// 本文の初めに大きな見出しのある画面。12-27 より前の blankScreen の形で、今もこの形の下書きがたくさんある。
import { headingNode } from "../src/hiding-header.ts";
import type { Json } from "../src/json.ts";
import { blankScreen } from "../src/workspace.ts";

export function headedScreen(title: string): Json {
  const { navigation: _navigation, ...screen } = structuredClone(blankScreen(title)) as { navigation: Json; body: { children: Array<{ children: Json[] }> } };
  screen.body.children[0]?.children.push(headingNode(title));
  return screen as unknown as Json;
}
