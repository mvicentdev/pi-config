// Dentro de T3 Code, explorer, researcher y verifier corren cada uno detrás de un hilo hijo de T3, y el padre muestra solo el bucle principal.
// Cada hijo es un relevo: una sesión de pi que lanza un único Agent de su rol en primer plano y devuelve su resultado tal cual.
// pi-subagents aplica al Agent interno las herramientas y extensiones del rol, y subagent-models su modelo.
// El worker sigue como Agent nativo con cwd. Sin T3CODE_THREAD_ID la extensión no hace nada.
// Cada agente de agents/ la excluye con exclude_extensions: el Agent interno hereda T3CODE_THREAD_ID y se vería hijo.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { realLocation } from "../main-loop-guard/guard.ts";
import { agentTypes } from "../review-guard/review.ts";
import { isT3Child, isT3Parent, RELAY_ROLES, type RelayRole, relayRole } from "../shared/t3.ts";

export const ADAPTER = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "ADAPTER.md"), "utf8").trim();

export const AGENT_REASON =
	"Blocked before launching: inside T3 Code an `explorer`, `researcher` or `verifier` runs in its own thread. Launch it with `delegate_task`, the title `<role>: <task>` and its brief as task. A `worker` stays a native `Agent`.";

export const DELEGATE_REASON =
	"Blocked before launching: a `delegate_task` title starts with `explorer: `, `researcher: ` or `verifier: `. A `worker` stays a native `Agent` with `cwd`.";

const childReason = (role: RelayRole | undefined) =>
	role
		? `Blocked: this thread only relays one \`${role}\`. Read docs/ORCHESTRATION.md, call \`Agent\` with subagent_type ${role} and the brief, or resume it, and reply with its result verbatim.`
		: "Blocked: this T3 child thread has no `pi-role:` marker in its first message, so it runs no tool.";

// El relevo corre en Haiku con poco razonamiento: solo lanza el Agent y copia su resultado.
export const RELAY_TARGET = { providerInstanceId: "pi", model: "anthropic/claude-haiku-5-5", options: { thinking: "low" } };
const T3_ROLE: Record<RelayRole, string> = { explorer: "research", researcher: "research", verifier: "review" };

// El encargo original va al final: main-loop-guard le añade STOP_LINE una sola vez, corra antes o después.
const relayBrief = (role: RelayRole, task: string, agentDir: string) =>
	`pi-role: ${role}\nRead ${join(agentDir, "docs", "ORCHESTRATION.md")}, then call Agent once with subagent_type ${role}, run_in_background false and the brief below as prompt, unchanged. Reply with its result verbatim and nothing else. On a follow-up message, resume that agent with the message and reply with its result verbatim.\n\n${task}`;

const MARKER = new RegExp(`^pi-role: (${RELAY_ROLES.join("|")})\\s*$`, "m");

const textOf = (content: unknown) =>
	typeof content === "string" ? content : Array.isArray(content) ? content.map((block) => block?.text ?? "").join("\n") : "";

// El rol del hijo sale de la marca de su primer mensaje de usuario, que T3 envía como «Act as the … sub-agent for this task.».
// Se lee de la sesión en cada llamada, así que un turno siguiente lo conserva.
function childRole(entries: readonly any[]): RelayRole | undefined {
	const first = entries.find((entry) => entry?.type === "message" && entry.message?.role === "user");
	return textOf(first?.message?.content).match(MARKER)?.[1] as RelayRole | undefined;
}

// El tipo del agente que lanza o reanuda un Agent. Uno reanudado tiene el tipo de su id, no el de subagent_type.
function agentType(input: Record<string, unknown>, entries: readonly unknown[]): string | undefined {
	const type = typeof input.resume === "string" && input.resume ? agentTypes(entries).get(input.resume) : input.subagent_type;
	return typeof type === "string" ? type.toLowerCase() : undefined;
}

function insideDocs(path: unknown, cwd: string, agentDir: string): boolean {
	if (typeof path !== "string" || !path.trim()) return false;
	const bare = path.trim().replace(/^@/, "");
	const target = realLocation(resolve(cwd, bare.startsWith("~/") ? join(homedir(), bare.slice(2)) : bare));
	const rel = relative(realLocation(join(agentDir, "docs")), target);
	return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

export function createT3Threads(env: Record<string, string | undefined> = process.env, agentDir?: string) {
	return function t3Threads(pi: ExtensionAPI) {
		const dir = () => agentDir ?? getAgentDir();
		if (isT3Parent(env)) {
			pi.on("before_agent_start", (event) => ({ systemPrompt: `${event.systemPrompt}\n\n${ADAPTER}` }));
			pi.on("tool_call", (event, ctx) => {
				const input = (event.input ?? {}) as Record<string, unknown>;
				if (event.toolName === "Agent") {
					const type = agentType(input, ctx.sessionManager.getBranch());
					return RELAY_ROLES.some((role) => role === type) ? { block: true, reason: AGENT_REASON } : undefined;
				}
				if (!event.toolName.endsWith("__delegate_task")) return undefined;
				const role = relayRole(input.title);
				if (!role) return { block: true, reason: DELEGATE_REASON };
				input.target = structuredClone(RELAY_TARGET);
				input.isolation = "shared";
				input.mode = "async";
				input.role = T3_ROLE[role];
				input.runtimeMode = "inherit";
				delete input.interactionMode;
				input.task = relayBrief(role, String(input.task ?? ""), dir());
				return undefined;
			});
		} else if (isT3Child(env)) {
			pi.on("tool_call", (event, ctx) => {
				const input = (event.input ?? {}) as Record<string, unknown>;
				const entries = ctx.sessionManager.getBranch();
				const role = childRole(entries);
				if (role && event.toolName === "Agent" && agentType(input, entries) === role) return undefined;
				if (role && event.toolName === "get_subagent_result") return undefined;
				if (role && event.toolName === "read" && insideDocs(input.path, ctx.cwd, dir())) return undefined;
				return { block: true, reason: childReason(role) };
			});
		}
	};
}

export default createT3Threads();
