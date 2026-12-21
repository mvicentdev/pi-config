import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// T3 Code pone T3CODE_THREAD_ID en cada proceso de pi. El hilo hijo de un delegate_task lleva el prefijo thread:delegated-task:.
// Sin la variable, pi no corre en T3 Code y nada cambia.
type Env = Record<string, string | undefined>;
const CHILD_PREFIX = "thread:delegated-task:";

export const isT3Child = (env: Env = process.env) => (env.T3CODE_THREAD_ID ?? "").startsWith(CHILD_PREFIX);
export const isT3Parent = (env: Env = process.env) => !!env.T3CODE_THREAD_ID && !isT3Child(env);

// Los roles que corren en su propio hilo hijo. El título del delegate_task empieza por «<rol>:», con cualquier caja y espacios.
export const THREAD_ROLES = ["explorer", "researcher", "verifier", "worker"] as const;
export type ThreadRole = (typeof THREAD_ROLES)[number];
export const threadRole = (title: unknown): ThreadRole | undefined => {
	const prefix = typeof title === "string" ? /^\s*([a-z]+)\s*:/i.exec(title)?.[1].toLowerCase() : undefined;
	return THREAD_ROLES.find((role) => role === prefix);
};

// El padre abre el encargo con esta línea. El hijo, que no aplica agents/<rol>.md, la lee en su primer prompt.
// T3 antepone su propio texto al encargo, así que la línea cuenta en cualquier posición, pero entera.
export const roleMarker = (role: ThreadRole) => `[pi-role: ${role}]`;
export const markedRole = (text: unknown): ThreadRole | undefined => {
	const name = typeof text === "string" ? /^\[pi-role: (\w+)\]$/m.exec(text)?.[1] : undefined;
	return THREAD_ROLES.find((role) => role === name);
};

// El hijo guarda en la sesión el rol que fijó su primer prompt, también «sin rol». undefined: aún no lo fijó.
export const ROLE_ENTRY = "pi-role";
export function roleEntry(entries: readonly unknown[]): { role: ThreadRole | undefined } | undefined {
	const saved = entries.findLast((entry) => {
		const { type, customType } = (entry ?? {}) as { type?: string; customType?: string };
		return type === "custom" && customType === ROLE_ENTRY;
	}) as { data?: { role?: unknown } } | undefined;
	return saved && { role: THREAD_ROLES.find((role) => role === saved.data?.role) };
}

// Un hijo carga todas las extensiones. Esta es la exclude_extensions de agents/<rol>.md que pi-subagents aplicaría a un subagente.
// Una extensión con handlers la consulta al principio de cada uno. Se lee la línea a mano para no depender de pi aquí.
const AGENTS = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "agents");
export function excludedInChild(name: string, ctx: { sessionManager: { getEntries(): readonly unknown[] } }, env: Env = process.env) {
	if (!isT3Child(env)) return false;
	const role = roleEntry(ctx.sessionManager.getEntries())?.role;
	if (!role) return false;
	const line = /^exclude_extensions:(.*)$/m.exec(readFileSync(join(AGENTS, `${role}.md`), "utf8"))?.[1] ?? "";
	return line.split(",").some((item) => item.trim().toLowerCase() === name);
}

// Al acabar un hijo, T3 despierta al padre con un mensaje de usuario. Hay dos formas:
// nueva: «Delegated task "<title>" [completed|failed] in child thread <childThreadId> (<id corto>):\n<summary>», sin taskId.
// vieja: «Delegated task <taskId> (<title>) in child thread <childThreadId> [completed|failed]:\n<summary>».
// El título puede llevar comillas o paréntesis: cuenta la última cabecera de la línea.
export type Wake = { taskId?: string; title: string; childThreadId: string; status: string; summary: string };
const WAKE = /^Delegated task "([^\n]*)" \[?(\w+)\]? in child thread (\S+)(?: \([^)\n]*\))?:\n?([\s\S]*)$/;
const OLD_WAKE = /^Delegated task (\S+) \(([^\n]*)\) in child thread (\S+) \[?(\w+)\]?:\n?([\s\S]*)$/;

export function parseWake(text: string): Wake | undefined {
	const trimmed = text.trimStart();
	const now = WAKE.exec(trimmed);
	if (now) return { title: now[1], status: now[2], childThreadId: now[3], summary: now[4] };
	const old = OLD_WAKE.exec(trimmed);
	return old ? { taskId: old[1], title: old[2], childThreadId: old[3], status: old[4], summary: old[5] } : undefined;
}
