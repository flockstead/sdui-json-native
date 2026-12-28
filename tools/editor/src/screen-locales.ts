// 試していた画面を全員に出すとき、公開中の訳した言語の画面もそろえる（元の画面だけを変えると、その言語のお客さんには前の画面が出続ける）。
// 前の公開に戻すときは、配信がそろえる（tools/hosting の locale-rollback.ts）。

import type { HostingClient, HostingLocale } from "./hosting-client.ts";
import { localeLabel } from "./locale-texts.ts";
import { syncAllLanguages } from "./translate-load.ts";

/** 言語の版の一覧を読めなかったときの言い方。 */
const UNREAD = ["訳した言語"];

/** [screen] の公開中の言語の版（読めなければ null）。 */
async function liveLocales(client: Pick<HostingClient, "listLocales">, screen: string): Promise<HostingLocale[] | null> {
  const versions = await client.listLocales();
  return versions.ok ? versions.value.locales.filter((entry) => entry.screen === screen && entry.publishedHash !== null) : null;
}

/**
 * 全員に出した画面 [screen]（中身のハッシュは [hash]）の公開中の言語の版を、同じ中身から作り直して公開する。
 * 出せなかった言語の名前を返す（下書きをその後に直していると、言語の版も直した後の中身になるので出さない）。
 */
export async function publishLocales(client: HostingClient, screen: string, hash: string): Promise<string[]> {
  const before = await liveLocales(client, screen);
  if (before === null) return UNREAD;
  if (before.length === 0) return [];
  const names = before.map((entry) => localeLabel(entry.locale));
  const now = await client.get(screen);
  if (!now.ok || now.value.draftHash !== hash) return names;
  const synced = await syncAllLanguages(client);
  const after = synced.errors.length > 0 ? null : await liveLocales(client, screen);
  if (after === null) return names;
  const wanted = after.filter(({ draftHash, publishedHash }) => draftHash !== null && draftHash !== publishedHash);
  const results = await Promise.all(wanted.map(({ locale, draftHash }) => client.publishLocale(screen, locale, draftHash ?? "")));
  const failed = wanted.filter((_, i) => results[i]?.ok !== true);
  // 答えだけが届かず、本当は出せていることがある。
  const live = failed.length === 0 ? null : await liveLocales(client, screen);
  return failed.filter(({ locale, draftHash }) => live?.find((entry) => entry.locale === locale)?.publishedHash !== draftHash).map(({ locale }) => localeLabel(locale));
}
