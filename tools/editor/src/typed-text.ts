import { useSyncExternalStore } from "react";
import type { Path } from "./tree.ts";

/**
 * 右の欄の「中の文字と写真」で、今打っている部品の場所。まとまりを選んだままでも、閉じた答え・別のタブの中身を直している間は、
 * キャンバスでそれが見える様子にする。保存する JSON には入れない。
 */
let typed: { screen: string; path: Path } | null = null;
const listeners = new Set<() => void>();

/** 打っている部品を [path] にする（欄を離れたら null）。 */
export function setTypedText(screen: string, path: Path | null): void {
  typed = path === null ? null : { screen, path };
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const typedIn = (screen: string | null): Path | null => (typed !== null && typed.screen === screen ? typed.path : null);

/** その画面で今打っている部品の場所（無ければ null）。 */
export function useTypedText(screen: string | null): Path | null {
  return useSyncExternalStore(
    subscribe,
    () => typedIn(screen),
    () => typedIn(screen),
  );
}
