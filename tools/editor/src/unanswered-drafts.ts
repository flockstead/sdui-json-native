// 下書きを送ったのに答えが届かなかったとき（通信が切れた・サーバの失敗）に、自分の保存を「ほかの人の保存」と取り違えないための判定。React に触れない。
// 取り違えると、次に送ったときの 412 で自分の変更どうしを合わせてしまい、足した部品が二重になる。

import { documentHash, type HostingEvent, type HostingResult } from "./hosting-client.ts";
import type { Json } from "./json.ts";
import { isTemporaryFailure, type SendResult } from "./draft-saver.ts";

/** 自分の前の保存が後から届いて、続きが断られたときに、読み直して送り直す回数。 */
const MAX_TRIES = 3;

/** 1 つの下書きを送る口。 */
export interface DraftRoute {
  /** 下書きを保存する（[baseHash] が undefined なら、まだ無いときだけ作る）。 */
  put(baseHash: string | undefined): Promise<HostingResult<{ draftHash: string }>>;
  /** 今の下書きのハッシュと、これまでの保存（新しい順）を読む。 */
  read(): Promise<HostingResult<{ draftHash: string | null; history?: readonly HostingEvent[] }>>;
}

/** 送ったのに答えが届かなかった下書き。 */
export interface Unanswered {
  hash: string;
  /** 中身（JSON の文字列）。 */
  text: string;
  /** 送ったときに元にした版（まだ無いときだけ作る保存なら null）。 */
  base: string | null;
}

/** 札ごとに覚えておく、答えが届かなかった下書きの数。 */
const MAX_SENT = 50;

/** 後から入った自分の保存の中身と版。`base` が null なら、ほかの人の保存の後に入っていて、合わせる元を決められない（人に聞く）。 */
export interface LandedDraft {
  base: { text: string; hash: string } | null;
}

/**
 * 版 [base] の後の保存（新しい順の [history]）に、答えが届かなかった [sent] が入っていたら、その最後のもの。無ければ null。
 * ほかの人が同じ中身に戻しただけのものと取り違えないように、すぐ前の版が、送ったときの元の版と同じものだけを見る。
 * [history] を読めない配信では、今の下書き [current] だけで決める。
 */
export function landedDraft(sent: readonly Unanswered[], base: string | null, current: string, history?: readonly HostingEvent[]): LandedDraft | null {
  if (history === undefined) {
    const found = sent.find((draft) => draft.hash === current);
    return found === undefined ? null : { base: { text: found.text, hash: found.hash } };
  }
  const drafts = history.filter((event) => event.kind === "draft").map((event) => event.hash);
  const found = base === null ? drafts.length : drafts.indexOf(base);
  /** 元の版の後の保存（古い順）と、それが自分の届いていたものか。 */
  const later = drafts.slice(0, found < 0 ? undefined : found).map((hash, i) => sent.find((draft) => draft.hash === hash && draft.base === (drafts[i + 1] ?? null))).reverse();
  // 元の版が見つからないほど古いか、間にほかの人の保存があれば、続きとは言えない。
  const own = found < 0 ? 0 : later.findIndex((draft) => draft === undefined);
  const last = later[(own < 0 ? later.length : own) - 1];
  if (own >= 0 && later.slice(own).some((draft) => draft !== undefined)) return { base: null };
  return last === undefined ? null : { base: { text: last.text, hash: last.hash } };
}

/** 答えが届かなかった下書きを覚え、サーバの版が進んでいたのが自分の保存のせいなら、その版の続きとして送る。 */
export class UnansweredDrafts {
  /**
   * 札の名前 → 答えが届かなかった下書き。次の保存が通っても忘れない：取り消しで中身が元の版に戻ると、版（中身のハッシュ）も
   * 元に戻るので、途中で止まっていた前の分が後から届いて入ることがある。
   */
  private readonly sent = new Map<string, readonly Unanswered[]>();

  /** 札 [name] の今の版 [current] までに、答えが届かなかった自分の保存が入っていたら、それ。 */
  landed(name: string, base: string | null, current: string, history?: readonly HostingEvent[]): LandedDraft | null {
    return landedDraft(this.sent.get(name) ?? [], base, current, history);
  }

  async send(name: string, document: Json, baseHash: string | null, route: DraftRoute): Promise<SendResult> {
    const hash = await documentHash(document);
    /** 答えが届かなかった自分の保存のうち、元の版より後に入っていたもの。 */
    let landed: { text: string; hash: string } | null = null;
    for (let tries = 0; ; tries++) {
      const base: string | null = landed?.hash ?? baseHash;
      const result = await route.put(base ?? undefined);
      if (result.ok) return { ok: true, draftHash: result.value.draftHash };
      if (isTemporaryFailure(result.status)) this.sent.set(name, [{ hash, text: JSON.stringify(document), base }, ...(this.sent.get(name) ?? [])].slice(0, MAX_SENT));
      if (result.status !== 412) return { ok: false, status: result.status, message: result.message };
      const refused = { ok: false, status: 412, message: result.message } as const;
      const current = await route.read();
      // 読めなければ「ほかの人の保存」とは決めない（読めない理由で失敗にして、後で送り直す）。無ければ、ほかの人が消していた。
      if (!current.ok) return current.status === 404 ? refused : { ok: false, status: current.status, message: current.message };
      const now = current.value.draftHash;
      if (now === null) return refused;
      if (now === hash) return { ok: true, draftHash: now };
      const later = this.landed(name, base, now, current.value.history);
      if (later?.base === null) return { ...refused, base: null };
      if (later !== null) landed = later.base;
      if (landed === null) return refused;
      // 自分の保存の後に、ほかの人も保存していたら、自分の保存を元の版にして合わせてもらう。今の版が自分の保存なら、その続きとして送る。
      if (landed.hash !== now || tries >= MAX_TRIES) return { ...refused, base: landed };
    }
  }
}
