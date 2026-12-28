// 札（画面・テーマ・骨格・部品の束など、名前で置く版）を読み書きする管理 API。下書き・公開・戻す・消す・試す版。

import { checkApp, checkComponentLibrary, checkDocument, MAX_APP_BYTES, MAX_COMPONENT_LIBRARY_BYTES, MAX_DOCUMENT_BYTES, type CheckedDocument } from "./document.ts";
import { error, json, noRoute, readJsonObject, readTextLimited, wrongMethod } from "./http.ts";
import { HASH } from "./names.ts";
import { parseRolloutInput } from "./rollout.ts";
import type { Store } from "./store.ts";

/** ログインを確かめた管理 API の要求。 */
export interface AdminCall {
  store: Store;
  request: Request;
  actor: string;
  /** 要求を受けた時刻（ISO 8601）。 */
  now: string;
}

/** 下書きに置く中身の検査と大きさの上限。 */
export interface EntryContent {
  check(text: string): Promise<CheckedDocument>;
  limit: number;
  what: string;
}

export const SCREEN_CONTENT: EntryContent = { check: checkDocument, limit: MAX_DOCUMENT_BYTES, what: "画面ドキュメント" };
export const APP_CONTENT: EntryContent = { check: checkApp, limit: MAX_APP_BYTES, what: "アプリの骨格" };
export const COMPONENTS_CONTENT: EntryContent = { check: checkComponentLibrary, limit: MAX_COMPONENT_LIBRARY_BYTES, what: "部品の束" };

export interface EntryKind extends EntryContent {
  missing: string;
  /** 戻す版が、公開したことのない版だったときの文言。 */
  notPublished: string;
  /** 消す操作を持たないか（テーマだけ）。 */
  permanent?: boolean;
  /** 札の読み出しに試す版（段階的な公開）を入れるか（画面だけ）。 */
  rollout?: boolean;
}

/** 札の読み書き（下書き・公開・戻す・消す）。`name` は確かめた札の名前。 */
export async function entryRoute({ store, request, actor, now }: AdminCall, name: string, action: string | undefined, kind: EntryKind): Promise<Response> {
  const method = request.method;
  if (action === undefined && method === "DELETE" && kind.permanent !== true) {
    const input = await readJsonObject(request);
    const hash = input?.hash;
    if (typeof hash !== "string" || !HASH.test(hash)) return error(400, "invalidHash", "hash（今の下書きの sha256 の 16 進 64 文字）が要る");
    const result = await store.deleteScreen(name, hash);
    if (result === "notFound") return error(404, "notFound", kind.missing);
    if (result === "conflict") return error(409, "conflict", "下書きが変わっている（読み直してから消す）");
    console.info("画面を消した", JSON.stringify({ name, hash, actor }));
    return json(200, { name, deleted: true });
  }
  if (action === undefined) {
    if (method !== "GET") return wrongMethod(kind.permanent === true ? "GET だけ" : "GET か DELETE だけ");
    const screen = await store.getScreen(name);
    if (screen === null) return error(404, "notFound", kind.missing);
    const draft = screen.draftHash === null ? null : await store.getBlob(screen.draftHash);
    const rollout = kind.rollout === true ? { rollout: await store.getRollout(name) } : {};
    // ?published=1 で公開中の版の中身も返す（公開の窓で、前の公開から変わった所を見せる）。公開していなければ null。
    // ハッシュなら、公開したことのあるその版（履歴で、どの公開に戻すかを絵で見せる）。
    const asked = new URL(request.url).searchParams.get("published");
    const hash = asked === "1" ? screen.publishedHash : asked !== null && HASH.test(asked) && (await store.wasPublished(asked)) ? asked : null;
    const published = asked === null ? {} : { published: hash === null ? null : await blobJson(store, hash) };
    return json(200, { ...screen, ...rollout, ...published, draft: draft === null ? null : JSON.parse(draft.body), history: await store.history(name) });
  }
  if (action === "draft") {
    if (method !== "PUT") return wrongMethod("PUT だけ");
    // 申告された長さで先に断る（本文を読む前に、大きすぎる要求を止める）。読んだ後も checkDocument が長さを確かめる。
    if (Number(request.headers.get("Content-Length") ?? "0") > kind.limit) {
      return error(413, "tooLarge", `${kind.what}が ${kind.limit} バイトを超えている`);
    }
    const ifMatch = request.headers.get("If-Match");
    const expected = ifMatch === null ? undefined : /^"([0-9a-f]{64})"$/.exec(ifMatch)?.[1];
    if (ifMatch !== null && expected === undefined) return error(400, "invalidIfMatch", 'If-Match は "<下書きのハッシュ>" の形');
    // まだ無い名前の最初の保存（編集の元にした版が無く If-Match を付けられない）は If-None-Match: * で頼む。
    // もうあれば 412 で、確かめてから保存するまでに作られた別の人の下書きを置き換えない（RFC 9110 13.1.2）。
    const ifNoneMatch = request.headers.get("If-None-Match");
    if (ifNoneMatch !== null && (ifNoneMatch.trim() !== "*" || ifMatch !== null)) {
      return error(400, "invalidIfNoneMatch", "下書きの保存の If-None-Match は * だけ（If-Match とは一緒に付けない）");
    }
    const text = await readTextLimited(request, kind.limit);
    if (text === null) return error(413, "tooLarge", `${kind.what}が ${kind.limit} バイトを超えている`);
    const checked = await kind.check(text);
    if (!checked.ok) return error(checked.status, checked.code, checked.message, checked.problems ? { problems: checked.problems } : {});
    const result = ifNoneMatch !== null ? await store.createDraft(name, checked, actor, now) : await store.saveDraft(name, checked, actor, now, expected);
    if (result === "conflict" && ifNoneMatch !== null) return error(412, "preconditionFailed", `${kind.what}がもうある（読み込んでから保存する）`);
    if (result === "notFound") return error(412, "preconditionFailed", `${kind.missing}（If-Match を付けずに保存する）`);
    if (result === "conflict") return error(412, "preconditionFailed", "下書きが別の保存で変わっている（読み直してから保存する）");
    return json(200, { name, draftHash: checked.hash });
  }
  if (action === "publish" || action === "rollback") {
    if (method !== "POST") return wrongMethod("POST だけ");
    const input = await readJsonObject(request);
    const hash = input?.hash;
    if (typeof hash !== "string" || !HASH.test(hash)) return error(400, "invalidHash", "hash（sha256 の 16 進 64 文字）が要る");
    const result = action === "publish" ? await store.publish(name, hash, actor, now) : await store.rollback(name, hash, actor, now);
    if (result === "notFound") return error(404, "notFound", kind.missing);
    if (result === "conflict") {
      const message = action === "publish" ? "下書きが、ほかの人の保存で変わっています。読み込み直してから公開してください" : kind.notPublished;
      return error(409, "conflict", message);
    }
    return json(200, { name, publishedHash: hash });
  }
  return noRoute();
}

/** ハッシュの中身を JSON で読む（無ければ null）。 */
async function blobJson(store: Store, hash: string): Promise<unknown> {
  const blob = await store.getBlob(hash);
  return blob === null ? null : JSON.parse(blob.body);
}

/** 画面の試す版を置く（PUT）・止める（DELETE）。 */
export async function rolloutRoute({ store, request, actor, now }: AdminCall, name: string): Promise<Response> {
  if (request.method === "DELETE") {
    const result = await store.deleteRollout(name);
    if (result !== "ok") return error(404, "notFound", "この画面に試す版は無い");
    console.info("試す版を止めた", JSON.stringify({ name, actor }));
    return json(200, { name, rollout: null });
  }
  if (request.method !== "PUT") return wrongMethod("PUT か DELETE だけ");
  const parsed = parseRolloutInput(await readJsonObject(request));
  if (!parsed.ok) return error(400, "invalidRollout", parsed.message);
  const hash = parsed.hash;
  if (typeof hash !== "string" || !HASH.test(hash)) return error(400, "invalidHash", "hash（sha256 の 16 進 64 文字）が要る");
  const result = await store.setRollout(name, hash, parsed.rule, actor, now);
  if (result === "notFound") return error(404, "notFound", "その画面は無い");
  if (result === "conflict") return error(409, "conflict", "試せるのは、公開中の画面の、まだ公開していない下書きだけです。読み込み直してから、もう一度試してください");
  return json(200, { name, rollout: await store.getRollout(name) });
}
