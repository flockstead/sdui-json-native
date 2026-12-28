// アプリと配信の間の見出しの名前。0.3.1 までは X-JsonUI-<名前>、その後は X-Sdui-<名前>。
// 端末に入っているアプリは更新されるまで古い名前を送り、古い名前の応答を読むので、受けるときは両方を読み、返すときは両方を付ける。

/** アプリが送る見出し（どれも任意）。 */
export type ClientHeader = "Bucket" | "App-Version" | "Platform" | "Library-Version";

const PREFIXES = ["X-Sdui-", "X-JsonUI-"] as const;

/** 応答がどの版か（published・rollout・fallback）を返す見出し。 */
const VARIANT = PREFIXES.map((prefix) => `${prefix}Variant`);

/** アプリが送った値（前後の空白を除く。無ければ空文字）。両方の名前があれば新しい方だけを見る。 */
export function clientHeader(headers: Headers, name: ClientHeader): string {
  for (const prefix of PREFIXES) {
    const value = headers.get(`${prefix}${name}`);
    if (value !== null) return value.trim();
  }
  return "";
}

/** `Vary`・`Access-Control-Allow-Headers` に書く名前（新しい名前・古い名前の順）。 */
export const clientHeaderNames = (...names: ClientHeader[]): string => names.flatMap((name) => PREFIXES.map((prefix) => `${prefix}${name}`)).join(", ");

/** `Access-Control-Expose-Headers` に書く名前。 */
export const VARIANT_NAMES = VARIANT.join(", ");

/** 応答がどの版かを付ける（null なら外す）。 */
export function setVariant(headers: Record<string, string>, variant: "published" | "rollout" | "fallback" | null): void {
  for (const name of VARIANT) {
    if (variant === null) delete headers[name];
    else headers[name] = variant;
  }
}
