// 下書きの保存（DraftSaver）を、送信の返事をテストから返して動かす置き場。
import assert from "node:assert/strict";
import type { Json } from "../src/json.ts";
import { DraftSaver, type SaveStatus, type SendResult } from "../src/draft-saver.ts";

/** 送る関数を外から進められる偽物。送った順と中身を記録する。 */
export function harness(problems: (document: Json) => number = () => 0) {
  const sent: Array<{ name: string; document: Json; baseHash: string | null }> = [];
  const waiting: Array<(result: SendResult) => void> = [];
  const statuses: Array<[string, SaveStatus["kind"]]> = [];
  const saver = new DraftSaver({
    send: (name, document, baseHash) => {
      sent.push({ name, document, baseHash });
      return new Promise((resolve) => waiting.push(resolve));
    },
    problems,
    onStatus: (name, status) => statuses.push([name, status.kind]),
  });
  /** 待っている送信を 1 つ返す（マイクロタスクを回してから）。 */
  const answer = async (result: SendResult) => {
    const resolve = waiting.shift();
    assert.ok(resolve, "送っている要求が無い");
    resolve(result);
    await new Promise((r) => setTimeout(r, 0));
  };
  return { saver, sent, statuses, answer, waiting };
}
