// Dentro de T3 Code, cada rol (explorer, researcher, verifier y worker) corre en su propio hilo hijo, con el modelo y el razonamiento de su rol.
// El padre fija ese modelo en el delegate_task, según la tabla de subagent-models, y abre el encargo con la marca de rol.
// El hilo hijo es una sesión de pi sin agents/<rol>.md: con la marca aplica ahí sus herramientas, su definición y sus skills.
// Sin T3CODE_THREAD_ID la extensión no hace nada.
// Cada agente de agents/ la excluye con exclude_extensions: un Agent nativo hereda T3CODE_THREAD_ID del padre y se vería hijo.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ToolInfo } from "@earendil-works/pi-coding-agent";
import { extensionCanonicalNames, parseExtSelectors, SUBAGENT_TOOL_NAMES } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { BUILTIN_TOOL_NAMES } from "../../vendor/pi-subagents/src/agent-types.ts";
import { parseAgentFrontmatter } from "../../vendor/pi-subagents/src/custom-agents.ts";
import { detectEnv } from "../../vendor/pi-subagents/src/env.ts";
import { isRateLimit } from "../../vendor/pi-subagents/src/fallback.ts";
import { resolveModel } from "../../vendor/pi-subagents/src/model-resolver.ts";
import { buildAgentPrompt } from "../../vendor/pi-subagents/src/prompts.ts";
import { preloadSkills } from "../../vendor/pi-subagents/src/skill-loader.ts";
import type { AgentConfig } from "../../vendor/pi-subagents/src/types.ts";
import { agentTypes } from "../review-guard/review.ts";
import { isT3Child, isT3Parent, markedRole, parseWake, ROLE_ENTRY, roleEntry, roleMarker, THREAD_ROLES, type ThreadRole, threadRole } from "../shared/t3.ts";
import { configured, fallbackModel } from "../subagent-models/index.ts";
import { INHERIT } from "../subagent-models/table.ts";

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const AGENTS = join(DIRECTORY, "..", "..", "agents");

export const ADAPTER = readFileSync(join(DIRECTORY, "ADAPTER.md"), "utf8").trim();

export const AGENT_REASON =
	"Blocked before launching: inside T3 Code each role runs in its own thread. Launch it with `delegate_task`, the title `<role>: <task>` and its brief as task.";

export const DELEGATE_REASON = `Blocked before launching: a \`delegate_task\` title starts with a role and a colon. The valid prefixes are ${THREAD_ROLES.map((role) => `\`${role}:\``).join(", ")}.`;

const T3_ROLE: Record<ThreadRole, string> = { explorer: "research", researcher: "research", verifier: "review", worker: "general" };

const csv = (value: unknown) =>
	String(value ?? "")
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);

// Las herramientas que deja agents/<rol>.md: la regla de installExtensionToolScope de pi-subagents, sobre las herramientas ya cargadas.
// Con algún `ext:` las herramientas de extensión son una lista cerrada, y `disallowed_tools` quita las suyas.
function scope(fields: Record<string, unknown>, tools: readonly ToolInfo[]): Set<string> {
	const entries = fields.tools === undefined ? ["*"] : csv(fields.tools);
	const wildcard = entries.some((entry) => entry === "*" || entry.toLowerCase() === "all");
	const builtins = new Set([...(wildcard ? BUILTIN_TOOL_NAMES : []), ...entries.filter((entry) => !entry.startsWith("ext:"))]);
	const { extNames, narrowing } = parseExtSelectors(entries.filter((entry) => entry.startsWith("ext:")));
	const denied = new Set([...csv(fields.disallowed_tools), ...Object.values(SUBAGENT_TOOL_NAMES)]);
	const allowed = ({ name, sourceInfo }: ToolInfo) => {
		if (denied.has(name)) return false;
		if (BUILTIN_TOOL_NAMES.includes(name)) return builtins.has(name);
		if (!extNames.size) return true;
		const names = extensionCanonicalNames(sourceInfo.path);
		if (!names.some((n) => extNames.has(n))) return false;
		const only = names.map((n) => narrowing.get(n)).find(Boolean);
		return !only || only.has(name);
	};
	return new Set(tools.filter(allowed).map((tool) => tool.name));
}

// Como pi-subagents, el contenido de cada skill de `skills:` va en el prompt. pi ya cargó las suyas: se lee su fichero.
function skillBlocks(fields: Record<string, unknown>, loaded: readonly { name: string; filePath: string }[], cwd: string) {
	return csv(typeof fields.skills === "string" ? fields.skills : "")
		.filter((name) => name !== "none")
		.map((name) => {
			const found = loaded.find((skill) => skill.name === name);
			return { name, content: found ? readFileSync(found.filePath, "utf8").trim() : preloadSkills([name], cwd)[0].content };
		});
}

// El tipo del agente que lanza o reanuda un Agent. Uno reanudado tiene el tipo de su id, no el de subagent_type.
function agentType(input: Record<string, unknown>, entries: readonly unknown[]): string | undefined {
	const type = typeof input.resume === "string" && input.resume ? agentTypes(entries).get(input.resume) : input.subagent_type;
	return typeof type === "string" ? type.toLowerCase() : undefined;
}

export function createT3Threads(env: Record<string, string | undefined> = process.env, table: typeof configured = configured, fallback: typeof fallbackModel = fallbackModel) {
	return function t3Threads(pi: ExtensionAPI) {
		if (isT3Parent(env)) {
			pi.on("before_agent_start", (event) => ({ systemPrompt: `${event.systemPrompt}\n\n${ADAPTER}` }));
			// Un hijo que falla por límite de uso no lo ve ninguna otra extensión: su fallo llega aquí, en el despertar.
			pi.on("input", (event, ctx) => {
				const wake = parseWake(event.text);
				const role = wake && threadRole(wake.title);
				const found = role && ctx.model && fallback(ctx.model.provider, ctx.model.id, role);
				// Solo si el modelo tiene credenciales, la misma comprobación que la ruta nativa.
				const model = found && typeof resolveModel(found, ctx.modelRegistry) !== "string" ? found : undefined;
				if (!wake || wake.status !== "failed" || !isRateLimit(wake.summary) || !model) return { action: "continue" as const };
				return { action: "transform" as const, text: `${event.text}\n\nRelaunch once with target.model "${model}" (fallback for ${role}).` };
			});
			pi.on("tool_call", (event, ctx) => {
				const input = (event.input ?? {}) as Record<string, unknown>;
				if (event.toolName === "Agent") {
					const type = agentType(input, ctx.sessionManager.getBranch());
					return THREAD_ROLES.some((role) => role === type) ? { block: true, reason: AGENT_REASON } : undefined;
				}
				if (!event.toolName.endsWith("__delegate_task")) return undefined;
				const role = threadRole(input.title);
				if (!role) return { block: true, reason: DELEGATE_REASON };
				// El target del llamador manda: la tabla solo rellena lo que falta. Otro proveedor no recibe nada de la tabla de pi.
				const own = (input.target ?? {}) as { providerInstanceId?: string; options?: Record<string, unknown> };
				if (ctx.model && (own.providerInstanceId ?? "pi") === "pi") {
					const { model, thinking } = table(ctx.model.provider, role);
					const fill = thinking === INHERIT ? undefined : { thinking };
					input.target = {
						providerInstanceId: "pi",
						model: model === INHERIT ? `${ctx.model.provider}/${ctx.model.id}` : model,
						...own,
						...(fill || own.options ? { options: { ...fill, ...own.options } } : {}),
					};
				}
				if (typeof input.task === "string") input.task = `${roleMarker(role)}\n\n${input.task}`;
				// Un worker edita en su propia copia del repositorio, salvo que el llamador diga otra cosa.
				input.isolation = role === "worker" ? (input.isolation ?? "worktree") : "shared";
				input.mode = "async";
				input.role = T3_ROLE[role];
				input.runtimeMode = "inherit";
				delete input.interactionMode;
				return undefined;
			});
		}
		if (isT3Child(env)) {
			// El rol lo fija la marca del primer prompt y queda en la sesión: un reinicio lo recupera, un mensaje posterior no lo cambia.
			// La entrada se escribe con o sin marca, para que «sin rol» también sea una decisión de ese primer prompt.
			let decided = false;
			let role: ThreadRole | undefined;
			let allowed: Set<string> | undefined;
			pi.on("before_agent_start", async (event, ctx) => {
				if (!decided) {
					const saved = roleEntry(ctx.sessionManager.getEntries());
					role = saved ? saved.role : markedRole(event.prompt);
					if (!saved) pi.appendEntry(ROLE_ENTRY, { role });
					decided = true;
				}
				if (!role) return undefined;
				const { frontmatter, body } = parseAgentFrontmatter<Record<string, unknown>>(readFileSync(join(AGENTS, `${role}.md`), "utf8"));
				allowed = scope(frontmatter, pi.getAllTools());
				pi.setActiveTools([...allowed]);
				// El prompt se arma como pi-subagents arma el de un subagente. Con prompt_mode replace, el del bucle principal no entra.
				const config = { name: role, systemPrompt: body.trim(), promptMode: frontmatter.prompt_mode === "append" ? "append" : "replace" } as AgentConfig;
				const extras = { skillBlocks: skillBlocks(frontmatter, event.systemPromptOptions?.skills ?? [], ctx.cwd) };
				return { systemPrompt: buildAgentPrompt(config, ctx.cwd, await detectEnv(pi, ctx.cwd), event.systemPrompt, extras) };
			});
			// Respaldo del setActiveTools: una herramienta fuera del rol no corre aunque el turno ya la declarara.
			pi.on("tool_call", (event) =>
				allowed && !allowed.has(event.toolName) ? { block: true, reason: `Tool "${event.toolName}" is not available to the ${role}.` } : undefined,
			);
		}
	};
}

export default createT3Threads();
