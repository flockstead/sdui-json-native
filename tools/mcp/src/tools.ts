// MCP の道具をそろえる。道具の中身は *-tools.ts に、種類ごとに置く。ブラウザは外から渡す（テストでは偽物にできる）。

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GuardOptions, RenderRequest, RenderResult } from "./browser.ts";
import { registerCheckTools, registerExploreTool } from "./check-tools.ts";
import { registerComposePrompt } from "./compose-prompt.ts";
import type { ExploreOutcome, ExploreRequest } from "./explore.ts";
import type { HostingConfig } from "./hosting.ts";
import { registerHostingTool } from "./hosting-tools.ts";
import { registerImportTools } from "./import-tools.ts";
import type { PictureRequest, PictureResult } from "./picture.ts";
import { registerPictureTool } from "./picture-tools.ts";
import { registerImportPrompt } from "./prompt.ts";
import { repoSources } from "./reference-sources.ts";
import { registerReferenceTools } from "./reference-tools.ts";
import { rejectUnknownArguments } from "./strict-input.ts";
import type { Result } from "../../editor/src/result.ts";

export interface ToolDeps {
  /** ページを描いて箱の木を読む（browser.ts の renderSnapshot をブラウザに結んだもの）。 */
  render: (request: RenderRequest) => Promise<RenderResult>;
  /** 手元の機械・私的なアドレスを開いてよいか（SDUI_MCP_ALLOW_PRIVATE）。 */
  allowPrivate: boolean;
  /** 画面ドキュメントを見本の描画で撮る（picture.ts の renderPicture をブラウザに結んだもの。無ければ道具を出さない）。 */
  picture?: (request: Omit<PictureRequest, keyof GuardOptions>) => Promise<PictureResult>;
  /** 配信の管理 API（hosting.ts。SDUI_HOSTING_URL があるときだけ。無ければ下書きを置く道具を出さない）。 */
  hosting?: HostingConfig;
  /** 画面の状態をたどる（explore.ts の exploreScreen を jar に結んだもの。jar が無ければ道具を出さない）。 */
  explore?: (request: ExploreRequest) => Promise<Result<ExploreOutcome>>;
}

export function createServer(deps: ToolDeps, version: string): McpServer {
  const server = new McpServer({ name: "sdui", version });
  rejectUnknownArguments(server);
  registerImportTools(server, deps);
  registerCheckTools(server);
  if (deps.explore !== undefined) registerExploreTool(server, deps.explore);
  if (deps.picture !== undefined) registerPictureTool(server, deps.picture);
  if (deps.hosting !== undefined) registerHostingTool(server, deps.hosting);
  registerReferenceTools(server, repoSources);
  registerImportPrompt(server);
  registerComposePrompt(server);
  return server;
}
