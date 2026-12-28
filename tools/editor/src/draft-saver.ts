// 画面の下書きの自動保存。React に触れない（Node のテストで確かめる）。
//
// 決まり:
// - 下書きは自動で保存する。保存済みの中身と違う画面だけを、1 つずつ順に送る（DraftSaver）。
//   送るときは、編集の元にした下書きのハッシュを If-Match に付ける。ほかで保存されていたら（412）上書きせず、
//   その画面の自動保存を止めて知らせる（読み込み直すまで）。

import type { HostingEvent } from "./hosting-client.ts";
import { type Json, jsonText } from "./json.ts";
import type { EditStep } from "./merge-edits.ts";
import { errorText } from "./result.ts";
import type { LandedDraft } from "./unanswered-drafts.ts";
import { type Deletion, type Docs, withDoc } from "./workspace.ts";

/** 画面ごとの保存の様子。 */
export type SaveStatus =
  | { kind: "saved" }
  | { kind: "pending" }
  | { kind: "saving" }
  /** 送れなかった（次に変えたときに、もう一度送る）。 */
  /** retrying は、待って自動で送り直すか（通信が切れたなど）。 */
  | { kind: "failed"; message: string; retrying?: boolean }
  /** ほかで保存されていた（読み込み直すまで送らない）。 */
  | { kind: "conflict" }
  /** 開いたときに読めなかった（読めるまで直せず、送らない）。 */
  | { kind: "unread" }
  /** スキーマに合わないので送らない（直したら送る）。 */
  | { kind: "invalid"; count: number };

/** 送れなかった画面の、人が何かしないと直らない理由（ログイン切れなど。同じ理由は 1 つに）。無ければ null。 */
export function stoppedReason(statuses: ReadonlyMap<string, SaveStatus>): string | null {
  const reasons = new Set([...statuses.values()].flatMap((status) => (status.kind === "failed" && status.retrying !== true ? [status.message] : [])));
  return reasons.size === 0 ? null : [...reasons].join("／");
}

/** 一時的な失敗の後、下書きを送り直すまでの時間（テーマ・アプリ全体の設定と同じ）。続けて失敗したら倍ずつ延ばす。 */
export const SAVE_RETRY_MS = 5000;
/** 延ばす上限。 */
export const SAVE_RETRY_MAX_MS = 60_000;

/** 下書きを送った結果。`base` は 412 のとき、答えが届かなかった自分の保存が元の版より後に入っていたときの、その中身とハッシュ（合わせる元にする）。null は、合わせる元を決められない（人に聞く）。 */
export type SendResult = { ok: true; draftHash: string } | { ok: false; status: number; message: string; base?: { text: string; hash: string } | null };

export interface DraftSaverOptions {
  /** 下書きを送る。`baseHash` が null なら If-Match を付けない（新しい画面）。 */
  send(name: string, document: Json, baseHash: string | null): Promise<SendResult>;
  /** スキーマに合わない所の数（0 なら送ってよい）。 */
  problems(document: Json): number;
  /** 画面の保存の様子が変わったとき。 */
  onStatus(name: string, status: SaveStatus): void;
  /** 通信が切れた・サーバの一時的な失敗の後に、`ms` 待って `run` を呼ぶ（渡さなければ、自分では送り直さない）。 */
  retryLater?(run: () => void, ms: number): void;
  /** 版 `baseHash` から今の版 `current` までに、答えの届かなかった自分の保存が入っていたら、その中身（文字列）と版。`base` が null なら、合わせる元を決められない。 */
  landed?(name: string, baseHash: string | null, current: string, history?: readonly HostingEvent[]): LandedDraft | null;
}

/** 待てば直ることがある失敗か（届かない・時間切れ・混んでいる・サーバの失敗）。中身や権限の失敗は、送り直しても同じ。 */
export function isTemporaryFailure(status: number): boolean {
  return status === 0 || status === 408 || status === 429 || status >= 500;
}

/** 開いたときに読めなかった画面の名前。 */
export function unreadScreens(statuses: ReadonlyMap<string, SaveStatus>): string[] {
  return [...statuses].filter(([, status]) => status.kind === "unread").map(([name]) => name);
}

interface Saved {
  /** 保存済みの中身（JSON の文字列）。まだ保存していない新しい画面は null。 */
  text: string | null;
  /** 保存済みの下書きのハッシュ（If-Match に使う）。新しい画面は null。 */
  hash: string | null;
  /** ほかで保存されていた・読み込めなかった（読み込み直すまで送らない）。 */
  conflict: boolean;
  /** 送れなかった中身（同じ中身は送り直さない。変われば送る）。 */
  failed: string | null;
  /** 送った答えが届かず、サーバの中身が text のままか分からない（元の中身に取り消しても、送って確かめる）。 */
  unsure?: boolean;
}

/** 読み込んだ画面 1 つ（`reset` に渡す）。 */
export interface LoadedScreen {
  name: string;
  document: Json | null;
  hash: string | null;
  /** 取れなかった画面。下書きがあるかもしれないので、If-Match なしで上書きしないよう送らない。 */
  blocked?: boolean;
}

/** 覚えておく、通った中身の数。保存は数秒ごとなので、ふだんは数個で済む。 */
const MAX_STEPS = 100;

/**
 * 下書きの自動保存。`update` に今の表を渡すと、保存済みと違う画面を 1 つずつ送る。
 * 送っている間に変わった画面は、送り終えてからもう一度見る（古い中身で新しい中身を上書きしない）。
 */
export class DraftSaver {
  private saved = new Map<string, Saved>();
  private latest: Docs = new Map();
  private inFlight = false;
  /** 送り直しを頼んであるか（失敗が重なっても 1 つだけ）。 */
  private retrying = false;
  /** 続けて一時的に失敗した回数（保存できたら 0 に戻す）。 */
  private misses = 0;
  /** 開いてから消した画面の名前（読み込み直しても忘れない）。 */
  readonly forgotten = new Set<string>();
  /** 今送っている画面。 */
  private sending: string | null = null;
  /** 一時的な失敗で送れなかった画面（待って送り直すのはこれだけ）。 */
  private readonly temporary = new Set<string>();
  /** 読み込み直した回数。送っている間に読み込み直したら、その応答は捨てる（新しく読んだ中身を古い中身で上書きしない）。 */
  private generation = 0;
  /** 最後に知らせた様子（保存済みに戻ったときに知らせ直すため）。 */
  private readonly reported = new Map<string, SaveStatus["kind"]>();
  /** 画面ごとの、最後に保存できた中身から今までに通った中身（古い順）。2 人の変更を合わせるときに、どの部品をどう直したかを追う。 */
  private readonly trails = new Map<string, EditStep[]>();
  private readonly options: DraftSaverOptions;
  /** ほかで保存されて止まった画面を受け取る所。 */
  private onStopped: ((name: string) => void) | null = null;

  constructor(options: DraftSaverOptions) {
    this.options = options;
  }

  /** ほかで保存されて画面が止まるたびに、[listener] を呼ぶ（受け取るのは 1 つ）。返す関数でやめる。 */
  whenStopped(listener: (name: string) => void): () => void {
    this.onStopped = listener;
    return () => {
      if (this.onStopped === listener) this.onStopped = null;
    };
  }

  /** 読み込んだ（読み込み直した）画面で、覚えていることを全部置き換える。 */
  reset(screens: readonly LoadedScreen[]): void {
    this.generation += 1;
    this.inFlight = false;
    this.sending = null;
    this.saved = new Map(
      screens.map((s) => [s.name, { text: s.document === null ? null : jsonText(s.document), hash: s.hash, conflict: s.blocked === true, failed: null }]),
    );
    this.latest = new Map(screens.map((s) => [s.name, s.document]));
    this.reported.clear();
    this.temporary.clear();
    this.trails.clear();
    for (const s of screens) if (s.document !== null) this.trails.set(s.name, [{ document: s.document, single: true }]);
    for (const s of screens) if (s.blocked) this.report(s.name, { kind: "unread" });
  }

  /** サーバから読み込んだ（または保存できた）中身とハッシュを覚える（衝突も解く）。 */
  remember(name: string, document: Json | null, hash: string | null): void {
    if (document === null) this.trails.delete(name);
    else this.trails.set(name, [{ document, single: true }]);
    this.saved.set(name, { text: document === null ? null : jsonText(document), hash, conflict: false, failed: null });
  }

  /** 最後に保存できた（読み込んだ）中身の文字列。まだ保存していない・知らない画面は null。 */
  baseText(name: string): string | null {
    return this.saved.get(name)?.text ?? null;
  }

  /** 最後に保存できた中身（`baseText`）から今までに通った中身。初めは、最後に保存できた中身そのもの。 */
  steps(name: string): readonly EditStep[] {
    return this.trails.get(name) ?? [];
  }

  /** 今の中身を、通った中身に足す。多すぎれば古いものから捨てる（捨てた分は、まとめて 1 歩とみなす）。 */
  private walked(name: string, document: Json, single: boolean): void {
    const trail = this.trails.get(name) ?? [];
    if (trail.at(-1)?.document === document) return;
    const kept = [...trail, { document, single }];
    this.trails.set(name, kept.length > MAX_STEPS ? kept.slice(-MAX_STEPS).map((step, i) => (i === 0 ? { ...step, single: false } : step)) : kept);
  }

  /** 保存できた中身 [text] までの分を捨てる。 */
  private arrived(name: string, text: string): void {
    const trail = this.trails.get(name) ?? [];
    const at = trail.findIndex((step) => jsonText(step.document) === text);
    // 通った中に無ければ、どう直したかは分からない。
    this.trails.set(name, at >= 0 ? trail.slice(at) : trail.slice(-1).map((step) => ({ ...step, single: false })));
  }

  /** 最後に保存できた（読み込んだ）版のハッシュ。 */
  baseHash(name: string): string | null {
    return this.saved.get(name)?.hash ?? null;
  }

  /** ほかで保存されて、送るのを止めているか。 */
  conflicted(name: string): boolean {
    return this.saved.get(name)?.conflict === true;
  }

  /**
   * 止めていた画面を、サーバの今の版 [server] から続ける。[next] はこれからの中身（合わせたもの。違えば次の update で送る）。
   * 手元の表も一緒に替える（替える前の中身を、新しいハッシュで送って上書きしない）。
   */
  settle(name: string, server: Json | null, hash: string | null, next: Json | null): void {
    this.remember(name, server, hash);
    this.latest = withDoc(this.latest, name, next);
    if (next !== null) this.walked(name, next, false);
    this.report(name, { kind: "saved" });
  }

  /** 元の版から [current] までに、答えの届かなかった自分の保存が入っていたら、それ。 */
  landed(name: string, current: string, history?: readonly HostingEvent[]): LandedDraft | null {
    return this.options.landed?.(name, this.baseHash(name), current, history) ?? null;
  }

  /**
   * サーバの版が [current] に進んでいたのが、答えの届かなかった自分の保存のせいなら、手元の中身を続きとして送り直して true。
   * 取り消した後に前の保存が届いたときなど、それを「ほかの人の変更」として読み込むと、取り消したものが戻ってしまう。
   */
  resume(name: string, current: string, history?: readonly HostingEvent[]): boolean {
    const document = this.latest.get(name);
    const landed = document === undefined || document === null ? null : this.landed(name, current, history);
    if (landed === null) return false;
    if (landed.base === null) {
      this.stop(name, null);
      return true;
    }
    this.settle(name, JSON.parse(landed.base.text) as Json, landed.base.hash, document as Json);
    void this.update(this.latest);
    return true;
  }

  /** ほかで保存されていたので止める。[base] は合わせる元（undefined なら今のまま、null なら決められない）。 */
  private stop(name: string, base: { text: string; hash: string } | null | undefined): void {
    const saved = this.saved.get(name);
    if (saved === undefined) return;
    if (base) this.arrived(name, base.text);
    this.saved.set(name, { ...saved, ...(base === null ? { text: null } : base), conflict: true, unsure: false });
    this.report(name, { kind: "conflict" });
    this.onStopped?.(name);
  }

  /** まだサーバに無い画面として覚える（最初の保存は If-Match を付けない）。 */
  rememberNew(name: string): void {
    this.saved.set(name, { text: null, hash: null, conflict: false, failed: null });
  }

  /**
   * 埋め込みで親が画面の組を差し替えたとき、まだ覚えていない画面を新しい画面として覚える。
   * 覚えていない画面は送らないので、これが無いと親が足した画面（店の新しい画面のページ・AI の道具が足した画面）が保存されない。
   * 下書きの無い画面（null）は覚えない。覚えた名前を返す。
   */
  adopt(screens: Iterable<readonly [string, Json | null]>): string[] {
    const adopted: string[] = [];
    for (const [name, document] of screens) {
      if (document === null || this.saved.has(name)) continue;
      this.rememberNew(name);
      adopted.push(name);
    }
    return adopted;
  }

  /** 保存済みと違う画面の名前（送れない画面も含む）。 */
  dirty(docs: Docs = this.latest): string[] {
    const names: string[] = [];
    for (const [name, document] of docs) {
      const saved = this.saved.get(name);
      if (document === null || saved === undefined) continue;
      if (saved.unsure === true || saved.text !== jsonText(document)) names.push(name);
    }
    return names;
  }

  /** 保存済みのハッシュ（公開に使う）。`document`（今の中身）が保存済みと違えば null。 */
  savedHash(name: string, document: Json | null | undefined): string | null {
    const saved = this.saved.get(name);
    if (saved === undefined || document === undefined || document === null) return null;
    return saved.text === jsonText(document) && saved.unsure !== true ? saved.hash : null;
  }

  /**
   * 画面を消すときにすること。送っている最中だけ待つ（保存の途中で消すと、あとから届いた保存で戻ってしまう）。
   * 送っていない変更（保存できない中身・衝突・送れなかった変更）は送られないので、最後に保存できたハッシュで消す。
   * 一度も保存できていない画面は、サーバに無いので手元だけ消す。読めなかった画面（中身が null）も、読んだときのハッシュで消す。
   */
  deletion(name: string, document: Json | null | undefined): Deletion {
    const saved = this.saved.get(name);
    if (saved === undefined || document === undefined || this.inFlight) return { kind: "wait" };
    return saved.hash === null ? { kind: "local" } : { kind: "server", hash: saved.hash };
  }

  /** 消した画面のことを忘れる（もう送らない・知らせない）。 */
  forget(name: string): void {
    this.forgotten.add(name);
    this.saved.delete(name);
    this.reported.delete(name);
    if (this.latest.has(name)) {
      const next = new Map(this.latest);
      next.delete(name);
      this.latest = next;
    }
  }

  private report(name: string, status: SaveStatus): void {
    this.reported.set(name, status.kind);
    this.options.onStatus(name, status);
  }

  /** 今の表を渡す。違う画面があれば送り始める。保存済みに戻った画面（取り消しなど）は「保存済み」と知らせ直す。 */
  update(docs: Docs): Promise<void> {
    this.latest = docs;
    const dirty = new Set(this.dirty(docs));
    for (const [name, document] of docs) {
      const saved = this.saved.get(name);
      if (saved === undefined || document === null) continue;
      this.walked(name, document, true);
      if (!dirty.has(name)) {
        if (saved.failed !== null) this.saved.set(name, { ...saved, failed: null });
        const last = this.reported.get(name);
        if (last !== undefined && last !== "saved" && last !== "conflict" && last !== "unread" && !(this.inFlight && last === "saving")) this.report(name, { kind: "saved" });
        continue;
      }
      if (saved.conflict) continue;
      const text = jsonText(document);
      if (saved.failed === text) continue;
      // 送れなかった中身から変わったら、送れなかった印を外す（間に変更があったので、元の中身に戻しても送り直す。
      // 外さないと、戻したときに何も知らせ直さず「保存できない」のまま残る）。
      if (saved.failed !== null) this.saved.set(name, { ...saved, failed: null });
      const count = this.options.problems(document);
      if (count > 0) this.report(name, { kind: "invalid", count });
      else if (!(this.inFlight && this.reported.get(name) === "saving")) this.report(name, { kind: "pending" });
    }
    return this.flush();
  }

  /** 送れなかったものも、もう一度送る（人がやり直したとき。`names` を渡せばその画面だけ）。 */
  retry(docs: Docs = this.latest, names?: ReadonlySet<string>): Promise<void> {
    for (const [name, saved] of this.saved) if (saved.failed !== null && names?.has(name) !== false) this.saved.set(name, { ...saved, failed: null });
    return this.update(docs);
  }

  private scheduleRetry(): void {
    if (this.retrying || this.options.retryLater === undefined) return;
    this.retrying = true;
    this.options.retryLater(() => {
      this.retrying = false;
      const names = new Set(this.temporary);
      this.temporary.clear();
      if (names.size > 0) void this.retry(this.latest, names);
    }, Math.min(SAVE_RETRY_MS * 2 ** this.misses, SAVE_RETRY_MAX_MS));
    this.misses += 1;
  }

  /**
   * [document]（今の中身）に、サーバとまだそろっていない分があるか（変更・送っている最中・答えが届かなかった・止めている）。
   * あれば、ほかの人の版に置き換えない。送っている間に取り消して元の中身に見えていても、置き換えると後から届く答えと食い違う。
   */
  touched(name: string, document: Json | null | undefined): boolean {
    const saved = this.saved.get(name);
    if (saved === undefined || document === undefined || document === null) return true;
    return saved.conflict || saved.unsure === true || this.sending === name || saved.text !== jsonText(document);
  }

  /** 止めた画面を、いったん「送れなかった」に戻して後で送り直す（合わせるための読み込みが、通信で失敗したとき）。 */
  postpone(name: string, message: string): void {
    const saved = this.saved.get(name);
    const document = this.latest.get(name);
    if (saved === undefined || !saved.conflict || document === undefined || document === null) return;
    this.saved.set(name, { ...saved, conflict: false, failed: jsonText(document) });
    this.report(name, { kind: "failed", message, retrying: true });
    this.temporary.add(name);
    this.scheduleRetry();
  }

  /** 送っている最中か、まだ送れていない変更（送れない画面の変更も含む）があるか。閉じる・読み込み直す前の確かめに使う。 */
  get hasUnsaved(): boolean {
    return this.inFlight || this.dirty().length > 0;
  }

  private sendable(name: string): boolean {
    const saved = this.saved.get(name);
    const document = this.latest.get(name);
    if (saved === undefined || saved.conflict || document === undefined || document === null) return false;
    if (saved.failed === jsonText(document)) return false;
    return this.options.problems(document) === 0;
  }

  private async flush(): Promise<void> {
    while (!this.inFlight) {
      const name = this.dirty().find((n) => this.sendable(n));
      if (name === undefined) return;
      const document = this.latest.get(name) as Json;
      const saved = this.saved.get(name) as Saved;
      const text = jsonText(document);
      const generation = this.generation;
      this.inFlight = true;
      this.sending = name;
      this.report(name, { kind: "saving" });
      let result: SendResult;
      try {
        result = await this.options.send(name, document, saved.hash);
      } catch (error) {
        result = { ok: false, status: 0, message: errorText(error) };
      }
      // 送っている間に読み込み直したら、この応答は捨てる（読み込み直した側が続きを送る）。
      if (generation !== this.generation) return;
      this.inFlight = false;
      this.sending = null;
      // 送っている間に忘れた（消した）画面の応答は捨てる（覚え直さない・知らせない）。
      if (!this.saved.has(name)) continue;
      if (result.ok) {
        this.misses = 0;
        this.arrived(name, text);
        this.saved.set(name, { text, hash: result.draftHash, conflict: false, failed: null });
        // 送っている間にまた変わっていれば、今の中身で決める（送れるなら続けて送る、スキーマに合わなければ送れない）。
        this.report(name, this.statusNow(name));
      } else if (result.status === 412) {
        this.stop(name, result.base);
      } else {
        // 同じ中身は続けて送らない（同じ失敗を繰り返さない）。次に変えたら送る。一時的な失敗なら少し待って送り直す。ほかの画面は続けて送る。
        const current = this.latest.get(name);
        const changed = current !== undefined && current !== null && jsonText(current) !== text;
        // 送っている間に変わっていたら、今の中身で決める（保存済みに戻した・スキーマに合わない・送り直す）。
        this.saved.set(name, { ...saved, failed: changed ? null : text, unsure: saved.unsure === true || isTemporaryFailure(result.status) });
        this.report(name, changed ? this.statusNow(name) : { kind: "failed", message: result.message, retrying: isTemporaryFailure(result.status) });
        // ログイン切れも、間をあけて送り直す（ログインし直すか、埋め込んだ親が新しいトークンを出せば通る。戻ってきたことに気づけないことがある）。
        if (!changed && (isTemporaryFailure(result.status) || result.status === 401)) {
          this.temporary.add(name);
          this.scheduleRetry();
        }
      }
    }
  }

  /** 送り終えた時点の今の中身での様子（update と同じ判定）。 */
  private statusNow(name: string): SaveStatus {
    if (!this.dirty().includes(name)) return { kind: "saved" };
    const document = this.latest.get(name);
    const count = document === undefined || document === null ? 0 : this.options.problems(document);
    return count > 0 ? { kind: "invalid", count } : { kind: "pending" };
  }
}
