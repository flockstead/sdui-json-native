// 元の札（画面・骨格・部品の束）を前の公開に戻すときに、言語の版をその頃に出ていた版へ戻す。
// 元の札だけを戻すと、その言語のお客さんには、取り下げたはずの中身が出続ける。

import type { SqlDatabase } from "./sql.ts";
import { LOCALE_ENTRY_PREFIX } from "./store.ts";

/** 公開中の版が替わった記録（`hash` が null なら公開をやめた）。 */
export interface LiveChange {
  hash: string | null;
  at: string;
}

/** 札の公開中を `from` から `to` に替える。 */
export interface Move {
  name: string;
  from: string | null;
  to: string | null;
}

/**
 * `hash` を初めて公開した後、次に替わった日時。今も公開中か、公開したことが無ければ null。`changes` は古い順。
 * 初めての時を見るのは、画面を戻したときに言語の版の公開をやめたことが記録に残らず、戻した後の時では、その前の言語の版と間違えるため。
 */
export function endOf(changes: readonly LiveChange[], hash: string): string | null {
  const first = changes.findIndex((change) => change.hash === hash);
  return first < 0 || changes.at(-1)?.hash === hash ? null : (changes[first + 1]?.at ?? null);
}

/** `until` の直前に公開中だった版（まだ無ければ null）。`changes` は古い順。 */
export function liveBefore(changes: readonly LiveChange[], until: string): string | null {
  return changes.filter((change) => change.at < until).at(-1)?.hash ?? null;
}

/** 札 `name` の公開中の版が替わった記録（古い順）。消して作り直した札なら、作り直した後だけ。 */
export async function liveChanges(db: SqlDatabase, app: string, name: string): Promise<LiveChange[]> {
  // 公開をやめたことは、履歴（events）でなくリリースにだけ残る。
  const { results } = await db
    .prepare(
      `SELECT hash, at FROM events
       WHERE app = ? AND name = ? AND kind IN ('publish', 'rollback') AND id > COALESCE((SELECT last_event FROM screen_deletions WHERE app = ? AND name = ?), 0)
       UNION ALL
       SELECT NULL, r.at FROM release_entries e JOIN releases r ON r.id = e.release_id WHERE r.app = ? AND e.name = ? AND e.hash IS NULL
       ORDER BY at`,
    )
    .bind(app, name, app, name, app, name)
    .all<LiveChange>();
  return results;
}

/** 元の札 `base` の言語の版を `until` の直前の様子に戻すのに、替える札（替わらないものは入れない）。 */
export async function localeMoves(db: SqlDatabase, app: string, base: string, until: string): Promise<Move[]> {
  const prefix = `${LOCALE_ENTRY_PREFIX}${base}@`;
  const { results } = await db
    .prepare("SELECT name, published_hash FROM screens WHERE app = ? AND substr(name, 1, ?) = ? ORDER BY name")
    .bind(app, prefix.length, prefix)
    .all<{ name: string; published_hash: string | null }>();
  const moves = await Promise.all(results.map(async ({ name, published_hash: from }): Promise<Move> => ({ name, from, to: liveBefore(await liveChanges(db, app, name), until) })));
  return moves.filter(({ from, to }) => from !== to);
}
