// Server-side Node.js. Never bundle a writer token in a browser application.
import { env } from "node:process";

/** Send this service's complete list of direct dependencies once. */
export async function heartbeat(id: string, calls: readonly string[] = []): Promise<void> {
  const token = env.PINGROVE_TOKEN;
  if (!token) throw new Error("PINGROVE_TOKEN is required");
  const base = (env.PINGROVE_URL || "http://127.0.0.1:7464").replace(/\/+$/, "");
  const response = await fetch(base + "/api/v1/heartbeat", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(3000),
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify({
      id, calls,
      name: env.PINGROVE_NAME || "",
      desc: env.PINGROVE_DESC || "",
      provider: env.PINGROVE_PROVIDER || "",
      path: env.PINGROVE_PATH || "",
      listen: env.PINGROVE_LISTEN || "",
    }),
  });
  if (response.status !== 204) {
    await response.body?.cancel();
    throw new Error("pingrove: HTTP " + response.status);
  }
}
