// 店の共通のコンポーネント（部品の束）が、アプリにもう出ているかを配信に聞く。出していないものを使う画面だけを出すと、その所が空になる。

import { componentLabel } from "./component-labels.ts";
import { componentsOf } from "./components.ts";
import type { HostingClient, HostingScreen } from "./hosting-client.ts";
import { put, type Json, type JsonObject } from "./json.ts";
import { unreleasedComponents } from "./release.ts";

/** 今公開中の共通のコンポーネントの表。1 つでも読めなければ null（出ていないと決めつけない）。 */
export async function releasedComponents(client: Pick<HostingClient, "getPublished">, libraries: readonly HostingScreen[]): Promise<JsonObject | null> {
  const list = await Promise.all(libraries.filter((entry) => entry.publishedHash !== null).map((entry) => client.getPublished("components", entry.name)));
  const table: JsonObject = {};
  for (const got of list) {
    if (!got.ok) return null;
    for (const [name, definition] of Object.entries(componentsOf(got.value.published ?? null))) put(table, name, definition as Json);
  }
  return table;
}

/** 画面 [document] だけを（一部のお客さんにでも）出してよいか。いけなければ理由。[library] は共通のコンポーネントの下書きの表。 */
export async function sharedNotReady(client: Pick<HostingClient, "getPublished" | "listComponentLibraries">, document: Json | null, library: { table: Readonly<Record<string, Json>>; loaded: boolean }): Promise<string | null> {
  const list = await client.listComponentLibraries();
  // 下書きの表を読めていないと、共通のコンポーネントかどうかが分からず「足りている」に見える。
  const released = list.ok && library.loaded ? await releasedComponents(client, list.value.components) : null;
  if (released === null) return "店の共通のコンポーネントがアプリに出ているか確かめられませんでした。少し待ってからやり直してください";
  const missing = unreleasedComponents(document, library.table, released);
  if (missing.length === 0) return null;
  return `${missing.map((name) => `「${componentLabel(name)}」`).join("")}は店の共通のコンポーネントですが、まだアプリに出していないので、その所が空になります。先に「まとめて公開」で「店の共通のコンポーネント」を公開してください`;
}
