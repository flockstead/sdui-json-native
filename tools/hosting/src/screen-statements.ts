// 札の張り替え（画面ごとの保存・公開・巻き戻しと、リリース）が同じ形で使う SQL の文。1 つのトランザクション（batch）に並べて使う。

import type { Move } from "./locale-rollback.ts";
import type { SqlDatabase, SqlStatement } from "./sql.ts";
import type { NewBlob, ScreenEvent } from "./store.ts";

/** 中身を置く（同じハッシュがあれば、要るライブラリの版だけを直す）。 */
export function insertBlob(db: SqlDatabase, blob: NewBlob, now: string): SqlStatement {
  return db
    .prepare(
      `INSERT INTO blobs (hash, body, version, size, created_at, min_library) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (hash) DO UPDATE SET min_library = excluded.min_library`,
    )
    .bind(blob.hash, blob.body, blob.version, new TextEncoder().encode(blob.body).byteLength, now, blob.minLibrary ?? null);
}

/** すぐ前の文が札を変えたときだけ、履歴を足す（`changes()` は同じトランザクションの直前の文の件数）。 */
export function addEventIfChanged(db: SqlDatabase, app: string, name: string, { kind, hash, actor, at }: Omit<ScreenEvent, "partial">): SqlStatement {
  return db
    .prepare("INSERT INTO events (app, name, kind, hash, actor, at) SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0")
    .bind(app, name, kind, hash, actor, at);
}

/** すぐ前の文が札を変えた（か、その履歴を足した）ときだけ、試す版を止める。 */
export function stopRolloutIfChanged(db: SqlDatabase, app: string, name: string): SqlStatement {
  return db.prepare("DELETE FROM rollouts WHERE app = ? AND name = ? AND changes() > 0").bind(app, name);
}

/**
 * 札 `name` の公開中を `from` から `to`（null なら公開をやめる）に替え、替えたときだけ履歴を足して試す版を止める。公開中が `from` でなければ何もしない。
 * 履歴は版のある張り替えだけ（公開をやめたことはリリースに残る）。
 */
export function rollbackStatements(db: SqlDatabase, app: string, { name, from, to }: Move, actor: string, now: string): SqlStatement[] {
  return [
    db.prepare("UPDATE screens SET published_hash = ?, updated_at = ? WHERE app = ? AND name = ? AND published_hash IS ?").bind(to, now, app, name, from),
    ...(to === null ? [] : [addEventIfChanged(db, app, name, { kind: "rollback", hash: to, actor, at: now })]),
    stopRolloutIfChanged(db, app, name),
  ];
}
