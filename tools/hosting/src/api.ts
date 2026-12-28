// 保存・公開・配信の HTTP API の入口。配信（public-api.ts）と管理（admin-api.ts）に振り分け、管理は書き込みの送り元とログインを
// 確かめてから通す。経路の判定と応答の形だけを持ち、保存先・認証・時刻は外から渡す。
//
// 配信（誰でも読める・GET だけ）:
//   GET /v1/manifest                     公開中の全画面の { screens: { name: { hash, version } } }（テーマを公開していれば theme: { hash }、
//                                        アプリの骨格を公開していれば apps: { name: { hash, version } }、部品の束を公開していれば
//                                        components: { name: { hash, version } }、名前付きのテーマを公開していれば themes: { name: { hash, version } } も）
//   GET /v1/screens/<name>               公開中の画面 JSON（?channel=draft と Authorization: Bearer <プレビュー用トークン> で下書き）。
//                                        試す版（段階的な公開）があれば、条件に合う端末にはそちらを返す（見出しは src/rollout.ts）。
//                                        どちらを返したかは応答の X-Sdui-Variant（published / rollout）。
//                                        X-Sdui-Library-Version（アプリのライブラリの版 x.y.z）を送ると、その版で読めない版の代わりに
//                                        読める一番新しい公開済みの版を返す（X-Sdui-Variant: fallback。無ければ 406 libraryTooOld）。
//                                        画面は、そのアプリに配る部品の束の版に使う部品が揃う版から選ぶ。
//                                        骨格・部品の束・テーマも同じ。
//                                        言語の版があれば ?locale= か Accept-Language で選ぶ（src/locale.ts。Content-Language・Vary: Accept-Language。
//                                        骨格・部品の束も同じ）
//   GET /v1/apps/<name>                  公開中のアプリの骨格（仕様 18 節の JSON。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/components/<name>            公開中の部品の束（仕様 1.6 節の JSON。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/theme                        公開中のテーマ（仕様 15 節の JSON。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/themes/<name>                公開中の名前付きのテーマ（骨格の theme が指す。?channel=draft はプレビュー用トークンで下書き）
//   GET /v1/blobs/<sha256>.json          公開されたことのある版の中身（不変）
//   GET /v1/demo/...                     見本のアプリが読む架空の商品の API と見本の画像・動画（src/demo/demo.ts）
// 管理（Access の署名が要る）:
//   GET  /v1/admin/me                    ログイン中の人 { email, place? }
//   GET  /v1/admin/screens               全画面の札
//   GET  /v1/admin/screens/<name>        札・下書きの中身・履歴（?published=1 で公開中の版の中身 published も。?published=<ハッシュ> なら前に公開した版）
//   PUT  /v1/admin/screens/<name>/draft  下書きを保存（本文は画面ドキュメント。If-Match: "<今の下書きのハッシュ>" で上書きを防ぐ。
//                                        まだ無い名前の最初の保存は If-None-Match: * で、もうあれば 412）
//   POST /v1/admin/screens/<name>/publish   { "hash": 今の下書きのハッシュ }
//   POST /v1/admin/screens/<name>/rollback  { "hash": 過去に公開した版のハッシュ }（試す版も止める）
//   PUT  /v1/admin/screens/<name>/rollout   { "hash": 今の下書きか今の試す版, "percent": 1〜100, "minAppVersion"?: "1.2", "platforms"?: ["ios"] }
//                                        試す版を置く・条件を変える。公開（publish）に今の試す版のハッシュを渡すと、全員に広げて試す版は止まる
//   DELETE /v1/admin/screens/<name>/rollout 試す版を止める
//   DELETE /v1/admin/screens/<name>      { "hash": 今の下書きのハッシュ } 画面を消す（配信からも消える。中身と履歴は残す）
//   GET  /v1/admin/theme                 テーマの札・下書きの中身・履歴（まだ無ければ 404）
//   PUT  /v1/admin/theme/draft           テーマの下書きを保存（If-Match は画面と同じ）
//   POST /v1/admin/theme/publish         { "hash": 今の下書きのハッシュ }
//   POST /v1/admin/theme/rollback        { "hash": 過去に公開した版のハッシュ }
//   GET  /v1/admin/apps                  アプリの骨格の札の一覧
//   GET  /v1/admin/apps/<name>           札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ
//   GET  /v1/admin/components            部品の束の札の一覧
//   GET  /v1/admin/components/<name>     札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ
//   GET  /v1/admin/themes                名前付きのテーマの札の一覧
//   GET  /v1/admin/themes/<name>         札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ
//   GET  /v1/admin/tests                 画面のテスト（本文は {"screen": 画面名, "tests": [テスト…]}）の札の一覧
//   GET  /v1/admin/tests/<screen>        札・下書きの中身・履歴。PUT …/draft・POST …/publish・POST …/rollback・DELETE は画面と同じ。
//                                        アプリには配らない（/v1/… の配信と manifest に出さない）
//   GET  /v1/admin/releases              リリース（いくつかの札をまとめて公開・戻す）の一覧。POST でまとめて公開、
//                                        GET …/<id> で 1 件、POST …/<id>/rollback でまとめて戻す（src/release-api.ts）
//   GET  /v1/admin/locales               言語の版の札の一覧。…/locales/<元の札>@<言語タグ>（元の札は画面名・_app.<アプリ名>・
//                                        _components.<束の名前>）は画面と同じく GET・PUT …/draft・POST …/publish・POST …/rollback・DELETE
//                                        （元の札が無ければ下書きを置けない）
//   GET  /v1/admin/translations          訳の表（エディタの翻訳の画面が使う）の札の一覧。…/translations/<言語タグ> は GET・
//                                        PUT …/draft・DELETE（公開しない・アプリに配らない）
//   POST /v1/admin/preview-tokens        下書きを読むトークンを発行
//   GET  /v1/admin/board                 キャンバスの枠の位置 { positions: { name: { x, y } } }（エディタだけが使う）
//   PUT  /v1/admin/board/positions       枠の位置をまとめて書く（本文は { positions: { name: { x, y } } }。書かなかった画面・無い画面は書かない）
//   GET  /v1/admin/meta                  画面・部品の束の整理の情報 { meta: { 札の名前: { tags, startsAt, endsAt, archivedAt, actor, updatedAt } } }
//                                        （#999。エディタだけが使う。部品の束は _components.<名前>）
//   PUT  /v1/admin/meta                  まとめて書く（本文は { meta: { 札の名前: { tags?, startsAt?, endsAt?, archived? } } }。
//                                        書いた項目だけを変える。無い札は書かない。src/meta.ts）

import type { AuthResult } from "./access.ts";
import { adminRoute, type AdminDeps } from "./admin-api.ts";
import { error, noRoute } from "./http.ts";
import { publicRoute, type PublicDeps } from "./public-api.ts";

export interface ApiDeps extends AdminDeps, PublicDeps {
  /** 管理 API のリクエストの送り主を確かめる。 */
  authenticate(request: Request): Promise<AuthResult>;
}

export function createApi(deps: ApiDeps): (request: Request) => Promise<Response> {
  return async (request) => {
    const url = new URL(request.url);
    const segments = url.pathname.split("/").slice(1);
    if (segments[0] !== "v1") return noRoute();
    // 空の区切り（`//`・末尾の `/`）は別の経路として扱わない。
    if (segments.some((segment) => segment === "")) return noRoute();
    const path = segments.slice(1).map((segment) => decodeURIComponentSafe(segment));
    if (path.some((segment) => segment === null)) return error(400, "invalidPath", "パスを読めない");
    const decoded = path as string[];
    if (decoded[0] !== "admin") return publicRoute(deps, request, decoded);

    // ここから先は書き込みができる。認証より先に、別のサイトから送らせる要求（CSRF）を断る。
    if (request.method !== "GET" && request.method !== "HEAD") {
      const origin = request.headers.get("Origin");
      if (origin !== null && origin !== url.origin) return error(403, "forbiddenOrigin", "別のサイトからの書き込みは受けない");
      const type = request.headers.get("Content-Type") ?? "";
      if (!/^application\/json(\s*;|$)/i.test(type)) return error(415, "unsupportedMediaType", "Content-Type は application/json");
    }
    const auth = await deps.authenticate(request);
    if (!auth.ok) {
      // 断った理由はログにだけ残す（どの検査で落ちたかを外に教えない）。
      console.warn("管理 API の認証に失敗", auth.reason);
      return error(401, "unauthorized", "ログインが要る");
    }
    return adminRoute(deps, request, decoded.slice(1), auth);
  };
}

function decodeURIComponentSafe(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}
