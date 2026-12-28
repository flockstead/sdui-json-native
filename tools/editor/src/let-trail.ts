import type { Json, JsonObject } from "./json.ts";
import { innerLocals, type ScreenNode } from "./screen-doc.ts";

type Locals = Readonly<Record<string, Json>>;

/** 列を始めるときに評価し直す一時スコープ。 */
const REFRESHED = ["args", "let"] as const;

/** given の args・let を from のものに替える（from に無ければ除く）。 */
function replacing(given: Locals, from: Locals): Locals {
  const { args: _args, let: _let, ...rest } = given;
  return { ...rest, ...Object.fromEntries(REFRESHED.flatMap((key) => (from[key] === undefined ? [] : [[key, from[key] as Json]]))) };
}

/**
 * ルートからノードまで辿ったときの args・let。入力の値を bind に書いた後のイベントで、今の state で評価し直すために覚える（仕様 1.1 節）。
 * item は辿ったときの値のまま。両実装の ScreenTestLet と同じ。
 */
export class LetTrail {
  /** 一時スコープを変えるノード（部品・let）と、その外側の一時スコープ（外側から。ノードの data が隠した data があれば、それも入る）。 */
  private readonly path: Array<{ node: ScreenNode; outside: Locals }> = [];

  /** node に入った。outside は node の外側の一時スコープ。 */
  enter(node: ScreenNode, outside: Locals): void {
    if (node.names !== null || node.componentArgs !== null) this.path.push({ node, outside });
  }

  /** locals の args・let を、evaluate（今の state での評価）で評価し直した値に替える。 */
  refreshed(locals: Locals, evaluate: (value: JsonObject, locals: Locals) => Json): Locals {
    let fresh: Locals | null = null;
    for (const { node, outside } of this.path) {
      // そのノードから見える data で評価する（内側のノードの data は見えない）。
      const keep: Locals = outside.data === undefined ? {} : { data: outside.data };
      fresh = innerLocals(node, fresh === null ? outside : replacing(outside, fresh), evaluate, keep);
    }
    return fresh === null ? locals : replacing(locals, fresh);
  }
}
