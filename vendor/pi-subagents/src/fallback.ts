import type { Model } from "@earendil-works/pi-ai";
import type { AgentRecord } from "./types.js";

/** Fallo de límite de uso del proveedor: "429 {...rate_limit_error...}", "overloaded_error". Un 429 suelto en otro texto no cuenta. */
export const isRateLimit = (error?: string) => /^\s*429 |rate_limit_error|overloaded|rate limit/i.test(error ?? "");

const label = (model?: Model<any>) => (model ? `${model.provider}/${model.id}` : "the session model");

/**
 * Runs once on `first`. If it failed with a rate limit before any result or tool call, runs once more on `fallback`.
 * `note` is the one line for the caller. A second failure names both models in `record.error`.
 */
export async function withFallback(
  run: (model?: Model<any>) => Promise<{ id: string; record: AgentRecord }>,
  first: Model<any> | undefined,
  fallback: Model<any> | undefined,
  onRetry?: () => void,
): Promise<{ id: string; record: AgentRecord; note?: string }> {
  const firstRun = await run(first);
  const { record } = firstRun;
  if (!fallback || record.status !== "error" || record.result || record.toolUses > 0 || !isRateLimit(record.error)) return firstRun;
  onRetry?.();
  const retried = await run(fallback);
  const [from, to] = [label(first), label(fallback)];
  if (retried.record.status === "error") {
    retried.record.error = `${from} and ${to} both failed: ${retried.record.error}`;
    return retried;
  }
  return { ...retried, note: `Model ${to} used instead of ${from}: ${from} failed with a rate limit (429/overloaded).` };
}
