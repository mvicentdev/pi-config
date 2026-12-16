// T3 Code pone T3CODE_THREAD_ID en cada proceso de pi. El hilo hijo de un delegate_task lleva el prefijo thread:delegated-task:.
// Sin la variable, pi no corre en T3 Code y nada cambia.
type Env = Record<string, string | undefined>;
const CHILD_PREFIX = "thread:delegated-task:";

export const isT3Child = (env: Env = process.env) => (env.T3CODE_THREAD_ID ?? "").startsWith(CHILD_PREFIX);
export const isT3Parent = (env: Env = process.env) => !!env.T3CODE_THREAD_ID && !isT3Child(env);

// Los roles que corren detrás de un hilo hijo. El título del delegate_task empieza por «<rol>: ».
export const RELAY_ROLES = ["explorer", "researcher", "verifier"] as const;
export type RelayRole = (typeof RELAY_ROLES)[number];
export const relayRole = (title: unknown): RelayRole | undefined =>
	typeof title === "string" ? RELAY_ROLES.find((role) => title.startsWith(`${role}: `)) : undefined;

// Al acabar un hijo, T3 despierta al padre con un mensaje de usuario:
// «Delegated task <taskId> (<title>) in child thread <childThreadId> [completed|failed]:\n<summary>».
// El título puede llevar paréntesis: cuenta el último «) in child thread ».
export type Wake = { taskId: string; title: string; childThreadId: string; status: string; summary: string };
const WAKE = /^Delegated task (\S+) \(([^\n]*)\) in child thread (\S+) \[?(\w+)\]?:\n?([\s\S]*)$/;

export function parseWake(text: string): Wake | undefined {
	const match = WAKE.exec(text.trimStart());
	if (!match) return undefined;
	const [, taskId, title, childThreadId, status, summary] = match;
	return { taskId, title, childThreadId, status, summary };
}
