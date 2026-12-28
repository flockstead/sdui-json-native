// ブラウザを使うテストが、本物の Chromium を開く。開けない環境では、そのテストを飛ばす理由を返す。
// 手元では tools/editor の `pnpm run build:preview` のあと、SDUI_MCP_CHROMIUM に実行ファイルの場所を渡すか Playwright の Chromium・Chrome を
// 入れて回す（root で動くコンテナは SDUI_MCP_NO_SANDBOX=1 も）。CI は、エディタの描画か MCP サーバを変えた PR で Chromium を入れ、
// SDUI_MCP_BROWSER_TESTS=required で回す（飛ばさずに落とす。飛んだまま緑になり、壊れた描画が main に入った）。
import { existsSync } from "node:fs";
import type { Browser } from "playwright-core";
import { launchBrowser } from "../src/browser.ts";
import { PREVIEW_SCRIPT } from "../src/picture.ts";

type Opened = { browser: Browser; skip: false } | { browser: null; skip: string };

/** `preview` なら、エディタの見本の描画のまとめ（build:preview）も要る。 */
export async function openBrowser({ preview = false } = {}): Promise<Opened> {
  const skip = await open(preview);
  if (typeof skip !== "string") return { browser: skip, skip: false };
  if (process.env.SDUI_MCP_BROWSER_TESTS === "required") throw new Error(skip);
  return { browser: null, skip };
}

async function open(preview: boolean): Promise<Browser | string> {
  if (preview && !existsSync(PREVIEW_SCRIPT)) return "見本の描画をまとめていないので飛ばす（pnpm --filter ./tools/editor run build:preview）";
  try {
    return await launchBrowser();
  } catch (e) {
    return `Chromium が立ち上がらないので飛ばす（${String(e).split("\n")[0]}）`;
  }
}
