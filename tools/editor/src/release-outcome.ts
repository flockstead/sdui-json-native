// まとめて公開・戻すを頼んだ後の知らせの判定。React・通信に触れない。
// 答えが届かなかったとき（通信が切れた・サーバの失敗）は、配信で済んでいることがあるので、「これまでの公開」を読み直して見分ける。

import { LATE, type HostingRelease, type HostingScreenDetail, type ReleaseEntryInput, type RolloutRule } from "./hosting-client.ts";
import { DRAFT_REMAINS, TRIED_DRAFT_REMAINS } from "./release.ts";
import { isTemporaryFailure } from "./draft-saver.ts";

/** 頼んだ公開・戻す操作。 */
export interface ReleaseAttempt {
  label: string;
  /** 済んだときの知らせ。 */
  done: string;
  /** 公開する札か、戻す公開の id。 */
  sent: { publish: readonly ReleaseEntryInput[] } | { reverts: string };
  /** 頼む前にあった公開の id。 */
  before: ReadonlySet<string>;
  /** 配信の答え。failed は断られた・届かなかった理由（合わなかったものを含む）。 */
  answer: { ok: true } | { ok: false; status: number; message: string };
}

/** 読み直した結果。 */
export type Reread = { ok: true; releases: readonly HostingRelease[] } | { ok: false; message: string };

export interface ReleaseMessage {
  text: string;
  error: boolean;
  done?: boolean;
  /** 「もう一度読む」を出すか。 */
  again?: boolean;
  /** 1 つだけ戻したのを取り消す「取り消す」を出すか。 */
  undo?: boolean;
}

/** 頼んだものが、読み直した公開の一覧に増えているか。 */
export function landed(attempt: Pick<ReleaseAttempt, "sent" | "before">, releases: readonly HostingRelease[]): boolean {
  const { sent, before } = attempt;
  return releases.some((release) => {
    if (before.has(release.id)) return false;
    if ("reverts" in sent) return release.kind === "rollback" && release.reverts === sent.reverts;
    return release.kind === "publish" && release.entries.length === sent.publish.length && sent.publish.every((entry) => release.entries.some((moved) => moved.kind === entry.kind && moved.name === entry.name && moved.hash === entry.hash));
  });
}

/** 頼んで読み直した後の知らせ。 */
export function releaseMessage(attempt: ReleaseAttempt, reread: Reread): ReleaseMessage {
  return outcomeMessage(attempt, reread.ok ? { ok: true, landed: landed(attempt, reread.releases) } : reread, "この窓");
}

/** 1 つの画面だけの操作（前の公開に戻す・一部に試す）で頼んだもの。`reached` は、読み直した画面が頼んだ形になっているか。 */
export interface ScreenStep {
  label: string;
  done: string;
  reached(detail: HostingScreenDetail): boolean;
  /** 前の公開に戻す操作か。 */
  returns?: boolean;
  /** 済むとアプリから無くなる中身と、それが下書きに残っているときに添える文。 */
  leaves?: { hash: string; text: string };
}

/** 前の公開に戻す。[gone] は、戻すとアプリから無くなる中身（公開中のものか、一部に試していたもの）。 */
export const returnTo = (hash: string, gone: string | null = null): ScreenStep => ({ ...(gone === null ? {} : { leaves: { hash: gone, text: DRAFT_REMAINS } }), label: "戻すことが", done: "戻しました", reached: (detail) => detail.publishedHash === hash, returns: true });
/** 試している版を、全員に出す。 */
export const showToAll = (hash: string): ScreenStep => ({ label: "公開", done: "全員に公開しました", reached: (detail) => detail.publishedHash === hash });
/** 一部のお客さんに試し始める・割合と条件を変える。 */
export const tryOnSome = (hash: string, rule: RolloutRule, starting: boolean): ScreenStep => ({
  label: starting ? "試し始めることが" : "割合・条件を変えることが",
  done: starting ? "一部のお客さんに試し始めました" : "割合・条件を変えました",
  reached: ({ rollout }) => rollout != null && rollout.hash === hash && rollout.percent === rule.percent && rollout.minAppVersion === rule.minAppVersion && String([...(rollout.platforms ?? [])].sort()) === String([...(rule.platforms ?? [])].sort()),
});
/** 試すのをやめる。[tried] は、試していた中身。 */
export const stopTrying = (tried: string): ScreenStep => ({
  leaves: { hash: tried, text: TRIED_DRAFT_REMAINS },
  label: "試すのをやめることが",
  done: "試すのをやめました",
  reached: (detail) => (detail.rollout ?? null) === null,
});

/** 「もう一度読む」で確かめるとき。時間切れから間があいてもまだ済んでいなければ、届かなかったとみなす（いつまでも押せないままにしない）。 */
export function askedAgain<T extends { answer: ReleaseAttempt["answer"] }>(attempt: T): T {
  const { answer } = attempt;
  return !answer.ok && answer.status === LATE ? { ...attempt, answer: { ...answer, status: 0 } } : attempt;
}

/** 頼んだ操作の知らせ。`reread` は読み直した結果（landed は、頼んだ形になっているか）、`place` は中身が古いままになる所の呼び名。 */
export function outcomeMessage({ label, done, answer }: Pick<ReleaseAttempt, "label" | "done" | "answer">, reread: { ok: true; landed: boolean } | { ok: false; message: string }, place: string): ReleaseMessage {
  if (answer.ok || (isTemporaryFailure(answer.status) && reread.ok && reread.landed)) {
    // 済んだことを先に言う（読み直せなかったことだけを言うと、もう一度公開してしまう）。
    return reread.ok ? { text: `✓ ${done}`, error: false, done: true } : { text: `✓ ${done}。ただ、${place}の中身を新しくできませんでした：${reread.message}`, error: false, done: true, again: true };
  }
  if (!isTemporaryFailure(answer.status)) return { text: `${label}できませんでした：${answer.message}`, error: true };
  // 時間切れは、サーバでまだ続いているかもしれない。「できていない」と言うと、もう一度押して公開が 2 回になる。
  if (reread.ok && answer.status === LATE) return { text: `まだ終わっていないようです：${answer.message}。少し待ってから「もう一度読む」で確かめてください`, error: true, again: true };
  if (reread.ok) return { text: `${label}できていません：${answer.message}。少し待ってから、もう一度押してください`, error: true };
  return { text: `途中で切れたので、${label}できたか分かりません：${answer.message}。「もう一度読む」で確かめられます`, error: true, again: true };
}
