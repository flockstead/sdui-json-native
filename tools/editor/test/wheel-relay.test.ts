import assert from "node:assert/strict";
import { test } from "node:test";
import { keepPageZoom, wheelRelay } from "../src/wheel-relay.ts";

/** [時刻, 端か] を順に渡した答え。 */
const run = (...events: Array<[number, boolean]>): boolean[] => {
  const relay = wheelRelay();
  return events.map(([time, ended]) => relay(time, ended));
};

test("端に着いた勢いでは渡さず、端で回し直したら渡す", () => {
  assert.deepEqual(run([1000, false], [1016, false], [1032, true], [1048, true]), [false, false, false, false]);
  assert.deepEqual(run([1000, false], [1016, true], [1216, true], [1417, true], [1433, true]), [false, false, false, true, true]);
  assert.deepEqual(run([1000, true]), [true]); // 初めから端
});

test("渡している途中で向きを変えたら、画面の中のスクロールに戻る", () => {
  assert.deepEqual(run([1000, true], [1016, false], [1032, true], [1300, true]), [true, false, false, true]);
});

test("Ctrl を押したホイールだけ、ページごとの拡大を止める", () => {
  const target = new EventTarget();
  const off = keepPageZoom(target as HTMLElement);
  const stopped = (ctrlKey: boolean) => !target.dispatchEvent(Object.assign(new Event("wheel", { cancelable: true }), { ctrlKey }));
  assert.equal(stopped(true), true);
  assert.equal(stopped(false), false);
  off?.();
  assert.equal(stopped(true), false);
});
