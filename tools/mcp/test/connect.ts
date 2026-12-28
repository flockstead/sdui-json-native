// MCP サーバを同じプロセスの中で立て、つないだ相手（クライアント）を返す。
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, type ToolDeps } from "../src/tools.ts";

/** deps は替える道具だけ。省くと、ページは描かず（空の答え）、内側の住所は許さない。 */
export async function connect(deps: Partial<ToolDeps> = {}): Promise<Client> {
  const server = createServer({ render: async () => ({ json: "{}", notes: [] }), allowPrivate: false, ...deps }, "0.0.0-test");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(clientSide);
  return client;
}
