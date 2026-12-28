// 古いライブラリのアプリに、読める一番新しい公開済みの版を選ぶ。画面は、使う部品がそのアプリに配る部品の束の版に
// 揃う版から選ぶ（束だけ古い版に戻って部品が欠ける・画面だけ古い版に戻って今の束に無い部品を使う、の食い違いを避ける）。
// 骨格・テーマとの組み合わせは見ない。

import { BASE_LIBRARY_VERSION, compareLibraryVersions, parseLibraryVersion } from "../../editor/src/release-library.ts";
import { componentNamesOf, libraryComponentsUsedBy } from "./component-match.ts";
import type { Blob, Store } from "./store.ts";

/** 札の版（ハッシュと中身）。 */
export interface Version {
  hash: string;
  blob: Blob;
}

/**
 * 画面の版が、ライブラリの版が `readable` で読めるアプリに配る部品の束（束ごとに公開中か、読める一番新しい公開済みの版）と
 * 揃うかを見て、揃わない部品の名前を返す（空なら揃う）。読める版の無い束は 406 で配らないので、その部品は揃わない。
 * 突き合わせるのは、配信している束のどれかの公開済みの版が定義したことのある名前だけ（アプリが同梱した束の部品・定義の無い部品は
 * 配信の束と関係が無いので見ない）。本文の読めない束の版は読み飛ばす（束の取得でもその版は配らない）。
 */
function componentsLacking(
  libraries: ReadonlyArray<{ name: string; hash: string; minLibrary: string | null }>,
  readable: (min: string | null) => boolean,
  store: Store,
): (candidate: Blob) => Promise<string[]> {
  let served: Promise<Set<string>> | null = null;
  let known: Promise<Set<string>> | null = null;
  const namesIn = async (hash: string, into: Set<string>) => {
    const blob = await store.getBlob(hash);
    for (const name of (blob === null ? null : componentNamesOf(blob.body)) ?? []) into.add(name);
  };
  const servedNames = async () => {
    const names = new Set<string>();
    for (const entry of libraries) {
      const hash = readable(entry.minLibrary) ? entry.hash : (await store.publishedVersions(entry.name)).find((v) => readable(v.minLibrary))?.hash;
      if (hash !== undefined) await namesIn(hash, names);
    }
    return names;
  };
  // 束から消えた部品も「配信の束の部品」として数えるため、公開済みの版（束ごとに 50 版まで）を全部見る。要るときだけ読む。
  const knownNames = async () => {
    const names = new Set<string>();
    for (const entry of libraries) {
      await namesIn(entry.hash, names);
      for (const version of await store.publishedVersions(entry.name)) await namesIn(version.hash, names);
    }
    return names;
  };
  return async (candidate) => {
    // 部品の束を配っていなければ、本文を読まない。
    if (libraries.length === 0) return [];
    const used = libraryComponentsUsedBy(candidate.body);
    if (used === null || used.size === 0) return [];
    served ??= servedNames();
    const have = await served;
    const absent = [...used].filter((name) => !have.has(name));
    if (absent.length === 0) return [];
    known ??= knownNames();
    const all = await known;
    return absent.filter((name) => all.has(name)).sort();
  };
}

/**
 * 札 `entry` の公開中の版 `current` の代わりに、ライブラリの版 `library` で読める版を選ぶ（読めれば `current` をそのまま返す）。
 * `library` が版として読めなければ選ばない。`isScreen` なら部品の束とも突き合わせる。
 * 読める版が無ければ null と、部品が揃わないせいのときはその部品の名前（一番新しい版の分）を返す。
 */
export async function readableVersion(store: Store, entry: string, current: Version, library: string, isScreen: boolean): Promise<{ version: Version | null; missing: string[] }> {
  if (parseLibraryVersion(library) === null) return { version: current, missing: [] };
  const readable = (min: string | null): boolean => compareLibraryVersions(min ?? BASE_LIBRARY_VERSION, library) <= 0;
  const libraries = isScreen ? await store.publishedComponentLibraries() : [];
  const currentReads = readable(current.blob.minLibrary);
  // 束のどれかが古い版に戻るか、画面が古い版に戻るときだけ、配る束の部品と突き合わせる（本文を読むので）。
  if (currentReads && libraries.every((one) => readable(one.minLibrary))) return { version: current, missing: [] };
  const lacking = componentsLacking(libraries, readable, store);
  let missing: string[] = [];
  const fits = async (candidate: Blob): Promise<boolean> => {
    const lacks = await lacking(candidate);
    if (missing.length === 0) missing = lacks;
    return lacks.length === 0;
  };
  if (currentReads && (await fits(current.blob))) return { version: current, missing: [] };
  for (const { hash, minLibrary } of await store.publishedVersions(entry)) {
    if (!readable(minLibrary)) continue;
    const blob = await store.getBlob(hash);
    if (blob !== null && (await fits(blob))) return { version: { hash, blob }, missing: [] };
  }
  return { version: null, missing };
}
