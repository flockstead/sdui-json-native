// React の hook を、ブラウザなしで本物の React で動かすテスト用の置き場。何も描かない（null を返す）部品の中で hook を呼ぶので、
// React が触る DOM は入れ物だけで足りる。window と document は、イベントの受け渡しと見えているかだけを持つ偽物。
import { createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { mock } from "node:test";

// アプリのコードは JSON を属性なしで import する（Vite の書き方）。Node では属性が要るので、読むときに補う。
registerHooks({
  resolve: (specifier, context, next) => next(specifier, specifier.endsWith(".json") ? { ...context, importAttributes: { type: "json" } } : context),
  load: (url, context, next) => next(url, url.endsWith(".json") ? { ...context, importAttributes: { type: "json" } } : context),
});

const page = new EventTarget();
const fakeDocument = { nodeType: 9, visibilityState: "visible", activeElement: null, addEventListener() {}, removeEventListener() {} };
Object.assign(page, { location: new URL("http://localhost/"), HTMLIFrameElement: class {} });
const kept = new Map<string, string>();
/** ブラウザの置き場（localStorage）の代わり。 */
export const fakeStorage = {
  get length() {
    return kept.size;
  },
  key: (i: number) => [...kept.keys()][i] ?? null,
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
  clear: () => kept.clear(),
};
Object.assign(page, { localStorage: fakeStorage });
Object.assign(globalThis, { window: page, document: fakeDocument, location: new URL("http://localhost/") });

// ハッシュは別のスレッドで計算されて終わる時が決まらないので、その場で計算する（settle が待つ回数を決められるように）。
crypto.subtle.digest = async (_algorithm, data) => new Uint8Array(createHash("sha256").update(new Uint8Array(data as ArrayBuffer)).digest()).buffer;

/** window にイベントを送る（visibilitychange は hidden・visible を決めてから）。 */
export function fire(name: string, visible = true): void {
  fakeDocument.visibilityState = visible ? "visible" : "hidden";
  page.dispatchEvent(new Event(name));
}

/** 時計を止める。ここから先の setTimeout と Date は pass で進める。 */
export function stopClock(): void {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-01-01T00:00:00Z") });
}

export const resumeClock = (): void => mock.timers.reset();

/** 通信・ハッシュの計算・描き直しが落ち着くまで待つ（時計は進めない）。 */
export async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((resolve) => setImmediate(resolve));
}

/** 時計を ms 進める（間に始まった時計も順に鳴らすため、刻んで進める）。 */
export async function pass(ms: number, step = 100): Promise<void> {
  for (let left = ms; left > 0; left -= step) {
    mock.timers.tick(Math.min(step, left));
    for (let i = 0; i < 3; i++) await new Promise((resolve) => setImmediate(resolve));
  }
  await settle();
}

/** hook を動かし、今の戻り値を読む関数と、片づける関数を返す。 */
export async function host<T>(useHook: () => T): Promise<{ readonly current: T; stop(): void }> {
  const [{ createElement }, { createRoot }] = await Promise.all([import("react"), import("react-dom/client")]);
  const container = { nodeType: 1, tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: fakeDocument, addEventListener() {}, removeEventListener() {}, textContent: "" };
  const root = createRoot(container as unknown as Element);
  let current: T | undefined;
  root.render(
    createElement(() => {
      current = useHook();
      return null;
    }),
  );
  await settle();
  return {
    get current() {
      return current as T;
    },
    stop: () => root.unmount(),
  };
}
