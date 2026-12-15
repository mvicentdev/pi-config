import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Marks resource loading/session construction performed for a subagent. This is
 * async-context-local so concurrent top-level extension work is unaffected.
 * It lives on `globalThis` because pi loads each extension in its own module
 * graph, and extensions outside pi-subagents (cache-retention) read it too.
 * Session construction and every `session.prompt` run inside it.
 */
const childSessionContext: AsyncLocalStorage<boolean> = ((globalThis as Record<symbol, unknown>)[
  Symbol.for("pi-subagents.childSessionContext")
] ??= new AsyncLocalStorage<boolean>()) as AsyncLocalStorage<boolean>;

export function inChildSessionContext(): boolean {
  return childSessionContext.getStore() === true;
}

export function runInChildSessionContext<T>(fn: () => Promise<T>): Promise<T> {
  return childSessionContext.run(true, fn);
}
