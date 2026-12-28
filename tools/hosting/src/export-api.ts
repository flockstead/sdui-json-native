// 書き出しの道 GET /v1/export。配信用の Worker（門の無いほう）が、GitHub Actions の OIDC トークンを
// 確かめてから D1 の中身（src/export.ts の ExportDump。本文は ?bodies= で数個ずつ）を返す。Cloudflare の鍵を GitHub に置かないため。
// 受けるのは、リポジトリ（Worker の設定 EXPORT_REPOSITORY）の main で動く deploy-hosting.yml の、手動実行と定期実行だけ。

import { exportBodies, exportIndex, parseBodiesQuery } from "./export.ts";
import type { GithubOidcResult } from "./github-oidc.ts";
import { error, json, wrongMethod } from "./http.ts";
import type { Store } from "./store.ts";

/** ジョブがトークンを頼むときの宛先（`aud`）。 */
export const EXPORT_AUDIENCE = "sdui-hosting-export";
/** 0.3.1 までの宛先。前の台本のジョブが頼むトークンも受ける。 */
export const LEGACY_EXPORT_AUDIENCE = "jsonui-hosting-export";
/** トークンを出してよい workflow。 */
export const EXPORT_WORKFLOW = ".github/workflows/deploy-hosting.yml";

export async function exportRoute(request: Request, store: Store, verify: (token: string | null) => Promise<GithubOidcResult>): Promise<Response> {
  if (request.method !== "GET") return wrongMethod("GET だけ");
  const header = request.headers.get("Authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : null;
  const auth = await verify(token);
  if (!auth.ok) {
    // 断った理由はログにだけ出す（管理 API と同じ）。
    console.warn(`書き出しを断った: ${auth.reason}`);
    return error(401, "unauthorized", "認証できない");
  }
  console.log(`書き出し: ${auth.actor}`);
  try {
    // ?bodies=<ハッシュ>,… なら本文だけ、無ければ本文を除いた中身（src/export.ts）。
    const query = new URL(request.url).searchParams.get("bodies");
    if (query === null) return json(200, await exportIndex(store));
    const hashes = parseBodiesQuery(query);
    if (hashes === null) return error(400, "invalidBodies", "bodies はハッシュを , で 20 個まで");
    return json(200, { bodies: await exportBodies(store, hashes) });
  } catch (cause) {
    console.error("書き出しで D1 を読めない", cause);
    return error(500, "internal", "サーバの中で失敗した");
  }
}
