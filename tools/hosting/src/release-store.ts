// リリースを D1 に読み書きする。いくつかの札の公開をまとめて 1 つのトランザクションで行い、まとめて戻す。
//
// 札の張り替えと履歴（events）の追記は、画面ごとの publish・rollback（store.ts）と同じ形で書く。どれか 1 つの札でも条件に
// 合わなければ、release_guard の NOT NULL の違反でトランザクションごと取り消す（D1 の batch は途中で失敗すると全部戻る）。
// 取り消したときは、条件をもう一度読んで、合わなかった札を返す。

import { localeMoves, type Move } from "./locale-rollback.ts";
import { addEventIfChanged, insertBlob, rollbackStatements, stopRolloutIfChanged } from "./screen-statements.ts";
import type { SqlDatabase, SqlStatement } from "./sql.ts";
import type { NewBlob } from "./store.ts";


/** リリースで動かした札 1 つ。`hash`・`previousHash` が null なのは「公開していない」。 */
export interface ReleaseEntry {
  name: string;
  hash: string | null;
  previousHash: string | null;
}

/**
 * まとめて公開する札 1 つ。`fresh` があれば、下書きのままでない中身（公開中の版に、下書きの変更の一部だけを当てたもの）を出す。
 * `hash` はその中身のハッシュで、中身を作るときに読んだ下書き `draft` と公開中の版 `published` が、どちらも今のままのときだけ出す。
 */
export interface PublishEntry {
  name: string;
  hash: string;
  fresh?: { blob: NewBlob; draft: string; published: string };
}

export interface Release {
  id: string;
  kind: "publish" | "rollback";
  note: string;
  /** 戻したリリース（kind が rollback のとき）。 */
  reverts: string | null;
  /** このリリースを戻したリリース。 */
  revertedBy: string | null;
  actor: string;
  at: string;
  entries: ReleaseEntry[];
}

export type ReleaseResult = { ok: true; release: Release } | { ok: false; reason: "conflict"; names: string[] } | { ok: false; reason: "notFound" } | { ok: false; reason: "reverted" };

interface ReleaseRow {
  id: string;
  kind: "publish" | "rollback";
  note: string;
  reverts: string | null;
  reverted_by: string | null;
  actor: string;
  at: string;
}

interface EntryRow {
  release_id: string;
  name: string;
  hash: string | null;
  previous_hash: string | null;
}

export class ReleaseStore {
  private readonly db: SqlDatabase;
  /** 札を分けるアプリの名前（Store と同じ）。 */
  private readonly app: string;

  constructor(db: SqlDatabase, app = "default") {
    this.db = db;
    this.app = app;
  }

  /** 新しい順のリリース（`limit` 件まで）。 */
  async list(limit = 50): Promise<Release[]> {
    const recent = "SELECT id FROM releases WHERE app = ? ORDER BY at DESC, rowid DESC LIMIT ?";
    // id を ? で並べると、D1 の 1 つの問い合わせに渡せる値の数（100）を超える（書き出しは 1000 件読む）。同じ並びの副問い合わせで引き、
    // 2 つを 1 つのトランザクションで読む（間に増えたリリースで、並びと札がずれないように）。
    const [rows, entryRows] = await this.db.batch([
      this.db.prepare(`SELECT id, kind, note, reverts, reverted_by, actor, at FROM releases WHERE id IN (${recent}) ORDER BY at DESC, rowid DESC`).bind(this.app, limit),
      this.db.prepare(`SELECT release_id, name, hash, previous_hash FROM release_entries WHERE release_id IN (${recent}) ORDER BY name`).bind(this.app, limit),
    ]);
    const results = (rows?.results ?? []) as ReleaseRow[];
    const entries = (entryRows?.results ?? []) as EntryRow[];
    return results.map((row) => toRelease(row, entries.filter((entry) => entry.release_id === row.id)));
  }


  async get(id: string): Promise<Release | null> {
    const row = await this.db
      .prepare("SELECT id, kind, note, reverts, reverted_by, actor, at FROM releases WHERE app = ? AND id = ?")
      .bind(this.app, id)
      .first<ReleaseRow>();
    if (row === null) return null;
    const { results } = await this.db
      .prepare("SELECT release_id, name, hash, previous_hash FROM release_entries WHERE release_id = ? ORDER BY name")
      .bind(id)
      .all<EntryRow>();
    return toRelease(row, results);
  }

  /**
   * 札をまとめて公開する。どの札も、`hash` が今の下書き・今の試す版・今の公開中の版のどれかであること（公開中と同じ札は
   * 何も変えずにリリースに入る）。`fresh` の札は、下書きを変えずに、渡された中身を置いて出す。1 つでも違えば何も変えずに `conflict` と合わなかった札の名前。
   * 張り替えた札には画面ごとの公開と同じく履歴（publish）を足し、試す版を止める。
   */
  async publish(id: string, entries: readonly PublishEntry[], note: string, actor: string, now: string): Promise<ReleaseResult> {
    const statements: SqlStatement[] = [
      this.db.prepare("INSERT INTO releases (id, app, kind, note, actor, at) VALUES (?, ?, 'publish', ?, ?, ?)").bind(id, this.app, note, actor, now),
    ];
    for (const { name, hash, fresh } of entries) {
      if (fresh !== undefined) {
        statements.push(
          insertBlob(this.db, { ...fresh.blob, hash }, now),
          this.db
            .prepare(
              `INSERT INTO release_entries (release_id, name, hash, previous_hash)
               SELECT ?, name, ?, published_hash FROM screens WHERE app = ? AND name = ? AND draft_hash = ? AND published_hash = ?`,
            )
            .bind(id, hash, this.app, name, fresh.draft, fresh.published),
        );
        continue;
      }
      statements.push(
        this.db
          .prepare(
            `INSERT INTO release_entries (release_id, name, hash, previous_hash)
             SELECT ?, name, ?, published_hash FROM screens
             WHERE app = ? AND name = ? AND (draft_hash = ? OR published_hash = ? OR EXISTS (
               SELECT 1 FROM rollouts r WHERE r.app = screens.app AND r.name = screens.name AND r.hash = ?))`,
          )
          .bind(id, hash, this.app, name, hash, hash, hash),
      );
    }
    statements.push(...this.guard(id, entries.length));
    for (const { name, hash } of entries) {
      statements.push(
        this.db.prepare("UPDATE screens SET published_hash = ?, updated_at = ? WHERE app = ? AND name = ? AND published_hash IS NOT ?").bind(hash, now, this.app, name, hash),
        addEventIfChanged(this.db, this.app, name, { kind: "publish", hash, actor, at: now }),
        stopRolloutIfChanged(this.db, this.app, name),
      );
    }
    try {
      await this.db.batch(statements);
    } catch (error) {
      const names = await this.unpublishable(entries);
      if (names.length === 0) throw error;
      return { ok: false, reason: "conflict", names };
    }
    return { ok: true, release: (await this.get(id)) as Release };
  }

  /**
   * リリース `target` をまとめて戻す（新しいリリース `id` として記録する）。戻せるのは、どの札も今の公開中の版がそのリリースで
   * 公開した版のままのときだけ（後の公開・削除で動いた札が 1 つでもあれば何も変えずに `conflict`）。前に公開していなかった札は
   * 公開をやめる。元の札だけを出したリリースなら、言語の版もその前の様子に戻す（locale-rollback.ts）。戻した札は試す版も止める（画面ごとの rollback と同じ）。1 つのリリースを戻せるのは 1 回だけ（`reverted`）。
   */
  async rollback(id: string, target: string, note: string, actor: string, now: string): Promise<ReleaseResult> {
    const original = await this.get(target);
    if (original === null) return { ok: false, reason: "notFound" };
    if (original.revertedBy !== null) return { ok: false, reason: "reverted" };
    const listed = new Set(original.entries.map((entry) => entry.name));
    const locales = await Promise.all(original.entries.filter(({ hash, previousHash }) => hash !== previousHash).map(({ name }) => localeMoves(this.db, this.app, name, original.at)));
    const moves: Move[] = [...original.entries.map(({ name, hash, previousHash }) => ({ name, from: hash, to: previousHash })), ...locales.flat().filter(({ name }) => !listed.has(name))];
    const statements: SqlStatement[] = [
      this.db
        .prepare("INSERT INTO releases (id, app, kind, note, reverts, actor, at) VALUES (?, ?, 'rollback', ?, ?, ?, ?)")
        .bind(id, this.app, note, target, actor, now),
      this.db.prepare("UPDATE releases SET reverted_by = ? WHERE app = ? AND id = ? AND reverted_by IS NULL").bind(id, this.app, target),
      ...moves.map(({ name, from, to }) =>
        this.db
          .prepare("INSERT INTO release_entries (release_id, name, hash, previous_hash) SELECT ?, name, ?, published_hash FROM screens WHERE app = ? AND name = ? AND published_hash IS ?")
          .bind(id, to, this.app, name, from),
      ),
      // 戻したのが自分だけ（同時に 2 回戻されていない）ことも確かめる。
      this.db
        .prepare("INSERT INTO release_guard (ok) SELECT CASE WHEN (SELECT reverted_by FROM releases WHERE id = ?) = ? THEN 1 END")
        .bind(target, id),
      ...this.guard(id, moves.length),
      // 前から同じ版だった札は、戻しても変わらない（その後に始めた試す版も止めない）。
      ...moves.filter(({ from, to }) => from !== to).flatMap((move) => rollbackStatements(this.db, this.app, move, actor, now)),
    ];
    try {
      await this.db.batch(statements);
    } catch (error) {
      const latest = await this.get(target);
      if (latest?.revertedBy != null) return { ok: false, reason: "reverted" };
      const names = await this.moved(moves);
      if (names.length === 0) throw error;
      return { ok: false, reason: "conflict", names };
    }
    return { ok: true, release: (await this.get(id)) as Release };
  }

  /** リリース `id` の札が `count` 個そろっていなければ、NOT NULL の違反でトランザクションを取り消す（行はすぐ消す）。 */
  private guard(id: string, count: number): SqlStatement[] {
    return [
      this.db
        // 数は CAST で比べる。D1 の Cloudflare の API（src/d1-http.ts。デプロイが使う）は数を文字列で送り、count(*) と文字列の '1' は等しくない。
        .prepare("INSERT INTO release_guard (ok) SELECT CASE WHEN count(*) = CAST(? AS INTEGER) THEN 1 END FROM release_entries WHERE release_id = ?")
        .bind(count, id),
      this.db.prepare("DELETE FROM release_guard"),
    ];
  }

  /** まとめて公開できない札（無い・`hash` が下書きでも試す版でも公開中でもない・`fresh` を作った後に下書きか公開中の版が変わった）。 */
  private async unpublishable(entries: readonly PublishEntry[]): Promise<string[]> {
    const names: string[] = [];
    for (const { name, hash, fresh } of entries) {
      if (fresh !== undefined) {
        const row = await this.db.prepare("SELECT 1 AS found FROM screens WHERE app = ? AND name = ? AND draft_hash = ? AND published_hash = ?").bind(this.app, name, fresh.draft, fresh.published).first();
        if (row === null) names.push(name);
        continue;
      }
      const row = await this.db
        .prepare(
          `SELECT 1 AS found FROM screens WHERE app = ? AND name = ? AND (draft_hash = ? OR published_hash = ? OR EXISTS (
             SELECT 1 FROM rollouts r WHERE r.app = screens.app AND r.name = screens.name AND r.hash = ?))`,
        )
        .bind(this.app, name, hash, hash, hash)
        .first();
      if (row === null) names.push(name);
    }
    return names;
  }

  /** 公開中が `from` でなくなった札（消した札も入る）。 */
  private async moved(moves: readonly Move[]): Promise<string[]> {
    const names: string[] = [];
    for (const { name, from } of moves) {
      const row = await this.db.prepare("SELECT 1 AS found FROM screens WHERE app = ? AND name = ? AND published_hash IS ?").bind(this.app, name, from).first();
      if (row === null) names.push(name);
    }
    return names;
  }
}

function toRelease(row: ReleaseRow, entries: readonly EntryRow[]): Release {
  return {
    id: row.id,
    kind: row.kind,
    note: row.note,
    reverts: row.reverts,
    revertedBy: row.reverted_by,
    actor: row.actor,
    at: row.at,
    entries: entries.map((entry) => ({ name: entry.name, hash: entry.hash, previousHash: entry.previous_hash })),
  };
}
