// node --test extensions/_t3-threads/run-test.mjs
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import feedbackReminder, { FEEDBACK } from "../feedback-reminder/index.ts";
import { THREAD_ROLES } from "../shared/t3.ts";
import { effective, fallbackModel } from "../subagent-models/table.ts";
import { ADAPTER, AGENT_REASON, createT3Threads, DELEGATE_REASON } from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");
const PARENT = { T3CODE_THREAD_ID: "5b1d6c1e-0000-4000-8000-000000000000" };
const CHILD = { T3CODE_THREAD_ID: "thread:delegated-task:command%3Amcp%3Aabc" };

const agentResult = (agentId: string, subagentType: string) => ({
	type: "message",
	message: { role: "toolResult", toolName: "Agent", content: [], details: { agentId, subagentType } },
});

// La tabla real: subagent-models.json de este paquete, sin el fichero del usuario.
const BASE = JSON.parse(readFileSync(join(ROOT, "subagent-models.json"), "utf8"));
const table = (provider: string, agent: string) => effective(BASE, {}, provider, agent);
// Los ids que T3 lista para su proveedor pi.
const CATALOG = ["anthropic/claude-haiku-5-5", "anthropic/claude-sonnet-5-5", "anthropic/claude-opus-5-5"];
const SESSION_MODEL = { provider: "anthropic", id: "claude-opus-5-5" };

const builtin = (name: string) => ({ name, sourceInfo: { path: `builtin:${name}`, source: "builtin" } });
const from = (path: string) => (name: string) => ({ name, sourceInfo: { path, source: "extension" } });
const TOOLS = [
	...["read", "bash", "edit", "write", "grep", "find", "ls"].map(builtin),
	...["ffgrep", "fff_search"].map(from("/x/pi-fff.ts")),
	...["web_search"].map(from("/x/web-access/index.ts")),
	...["Agent", "get_subagent_result"].map(from("/x/pi-subagents/index.ts")),
];

function load(env: Record<string, string | undefined>, ...entries: unknown[]) {
	const handlers = new Map<string, (event: any, ctx?: any) => any>();
	const active: string[][] = [];
	createT3Threads(env, table, (provider, id, role) => fallbackModel(BASE, {}, provider, id, role))({
		on: (name: string, handler: never) => handlers.set(name, handler),
		getAllTools: () => TOOLS,
		setActiveTools: (names: string[]) => active.push(names),
		appendEntry: (customType: string, data: unknown) => entries.push({ type: "custom", customType, data }),
		exec: async (_command: string, args: string[]) => ({ code: 0, stdout: args[0] === "branch" ? "main\n" : "true\n" }),
	} as never);
	const ctx = { cwd: ROOT, model: SESSION_MODEL, sessionManager: { getBranch: () => entries, getEntries: () => entries } };
	const call = (toolName: string, input: Record<string, unknown>) => handlers.get("tool_call")?.({ toolName, input }, ctx);
	const start = (prompt: string, skills: unknown[] = []) =>
		handlers.get("before_agent_start")?.({ prompt, systemPrompt: "Base", systemPromptOptions: { skills } }, ctx);
	return { handlers, call, start, active, entries };
}

test("padre: añade ADAPTER.md al prompt sin perder el texto de las demás extensiones", () => {
	// Como el runner de pi: cada handler lee el prompt que dejó el anterior.
	let prompt = "Prompt base";
	const chain = [load(PARENT).handlers.get("before_agent_start"), ...(() => {
		const handlers = new Map<string, (event: any) => any>();
		feedbackReminder({ on: (name: string, handler: never) => handlers.set(name, handler) } as never);
		return [handlers.get("before_agent_start")];
	})()];
	for (const handler of chain) prompt = handler?.({ systemPrompt: prompt })?.systemPrompt ?? prompt;
	assert.ok(prompt.startsWith("Prompt base\n\n"));
	assert.ok(prompt.includes(ADAPTER));
	assert.ok(prompt.includes(FEEDBACK));
	assert.match(ADAPTER, /Launch every role with `delegate_task`.*`worker`/s);
	assert.match(ADAPTER, /git worktree list/);
	assert.match(ADAPTER, /t3_thread_send/);
});

test("ADAPTER.md dice que el lanzamiento es asíncrono y quién crea el worktree, como el código", () => {
	assert.match(ADAPTER, /`delegate_task`[^.]*async/);
	assert.match(ADAPTER, /foreground/);
	assert.match(ADAPTER, /`Agent`[^.]*blocked/);
	assert.match(ADAPTER, /T3 creates the worker's worktree[^.]*`isolation: worktree`/);
	assert.match(ADAPTER, /only when\s+the conversation's project is the repository being changed/);
	assert.match(ADAPTER, /another folder, the main loop creates the worktree[^.]*before the launch/);
	assert.match(ADAPTER, /`isolation: shared`[^.]*absolute path/);
	assert.match(ADAPTER, /other roles share/i);
});

test("padre: bloquea el Agent nativo de cualquier rol, también al reanudarlo", () => {
	const { call } = load(PARENT, agentResult("e1", "explorer"), agentResult("w1", "worker"));
	for (const role of ["explorer", "researcher", "verifier", "Verifier", "worker"])
		assert.deepEqual(call("Agent", { subagent_type: role, prompt: "x" }), { block: true, reason: AGENT_REASON });
	assert.deepEqual(call("Agent", { subagent_type: "worker", resume: "e1", prompt: "x" }), { block: true, reason: AGENT_REASON });
	assert.deepEqual(call("Agent", { subagent_type: "x", resume: "w1", prompt: "x" }), { block: true, reason: AGENT_REASON });
	assert.equal(call("Agent", { subagent_type: "general-purpose", prompt: "x" }), undefined);
	assert.match(AGENT_REASON, /delegate_task/);
	assert.match(AGENT_REASON, /<role>: <task>/);
});

test("padre: un delegate_task sin rol válido en el título se bloquea y el aviso lista los prefijos", () => {
	const { call } = load(PARENT);
	for (const title of [undefined, "", "Explorar el repo", "reviewer: arreglar", "explorers: x"])
		for (const tool of ["mcp__t3-code__delegate_task", "mcp__t3_code__delegate_task"])
			assert.deepEqual(call(tool, { title, task: "x" }), { block: true, reason: DELEGATE_REASON });
	for (const role of THREAD_ROLES) assert.ok(DELEGATE_REASON.includes(`\`${role}:\``), role);
});

test("padre: acepta el rol con cualquier caja y espacios alrededor de los dos puntos", () => {
	const { call } = load(PARENT);
	for (const title of ["Explorer:x", "worker :  y", "  VERIFIER : z", "Researcher: w"])
		assert.equal(call("mcp__t3-code__delegate_task", { title, task: "x" }), undefined, title);
});

test("padre: fija el modelo y el razonamiento del rol, la marca de rol y el encargo", () => {
	const { call } = load(PARENT);
	const t3role = { explorer: "research", researcher: "research", verifier: "review", worker: "general" };
	for (const role of THREAD_ROLES) {
		const input: Record<string, unknown> = {
			title: `${role}: mirar algo`,
			task: "El encargo.",
			isolation: "worktree",
			mode: "wait",
			role: "general",
			runtimeMode: "full-access",
			interactionMode: "plan",
		};
		if (role !== "worker") input.isolation = "shared";
		assert.equal(call("mcp__t3-code__delegate_task", input), undefined);
		const entry = table("anthropic", role);
		const model = entry.model === "inherit" ? `anthropic/${SESSION_MODEL.id}` : entry.model;
		assert.ok(CATALOG.includes(model), `${role}: ${model} está en el catálogo de T3`);
		assert.deepEqual(input, {
			title: `${role}: mirar algo`,
			task: `[pi-role: ${role}]\n\nEl encargo.`,
			target: { providerInstanceId: "pi", model, options: { thinking: entry.thinking } },
			isolation: role === "worker" ? "worktree" : "shared",
			mode: "async",
			role: t3role[role],
			runtimeMode: "inherit",
		});
	}
});

test("padre: un worker usa el aislamiento del llamador y los demás roles comparten", () => {
	const { call } = load(PARENT);
	const worker = { title: "worker: x", task: "t", isolation: "shared" };
	call("mcp__t3-code__delegate_task", worker);
	assert.equal(worker.isolation, "shared");
	const none = { title: "worker: x", task: "t" } as Record<string, unknown>;
	call("mcp__t3-code__delegate_task", none);
	assert.equal(none.isolation, "worktree");
	const explorer = { title: "explorer: x", task: "t", isolation: "worktree" };
	call("mcp__t3-code__delegate_task", explorer);
	assert.equal(explorer.isolation, "shared");
});

test("padre: el target del llamador se queda y la tabla solo rellena lo que falta", () => {
	const { call } = load(PARENT);
	const entry = table("anthropic", "verifier");
	const own = { title: "verifier: x", task: "t", target: { providerInstanceId: "pi", model: "anthropic/claude-haiku-5-5" } } as Record<string, any>;
	call("mcp__t3-code__delegate_task", own);
	assert.deepEqual(own.target, { providerInstanceId: "pi", model: "anthropic/claude-haiku-5-5", options: { thinking: entry.thinking } });
	const full = { title: "verifier: x", task: "t", target: { providerInstanceId: "claudeAgent", model: "m", options: { effort: "low" } } } as Record<string, any>;
	call("mcp__t3-code__delegate_task", full);
	assert.deepEqual(full.target, { providerInstanceId: "claudeAgent", model: "m", options: { effort: "low" } });
	const bare = { title: "verifier: x", task: "t", target: { options: { thinking: "low" } } } as Record<string, any>;
	call("mcp__t3-code__delegate_task", bare);
	assert.equal(bare.target.providerInstanceId, "pi");
	assert.deepEqual(bare.target.options, { thinking: "low" });
	// Sin thinking en sus options, el llamador recibe el de la tabla, salvo que el proveedor no sea pi.
	const other = { title: "verifier: x", task: "t", target: { model: "m", options: { effort: "low" } } } as Record<string, any>;
	call("mcp__t3-code__delegate_task", other);
	assert.deepEqual(other.target.options, { effort: "low", thinking: table("anthropic", "verifier").thinking });
});

test("padre: un target de otro proveedor sin modelo queda intacto, sin un id del catálogo de pi", () => {
	const { call } = load(PARENT);
	const input = { title: "verifier: x", task: "t", target: { providerInstanceId: "claudeAgent", options: { effort: "low" } } } as Record<string, any>;
	call("mcp__t3-code__delegate_task", input);
	assert.deepEqual(input.target, { providerInstanceId: "claudeAgent", options: { effort: "low" } });
});

test("hijo sin marca de rol: la extensión no cambia nada", async () => {
	const { handlers, call, start, active } = load(CHILD);
	assert.equal(await start("Hola"), undefined);
	assert.deepEqual(active, []);
	assert.equal(call("edit", { path: "x" }), undefined);
	assert.equal(call("Agent", { subagent_type: "explorer", prompt: "x" }), undefined);
	assert.equal(await handlers.get("before_agent_start")?.({ prompt: "[pi-role: root]", systemPrompt: "B" }), undefined);
});

test("hijo explorer: solo las herramientas de agents/explorer.md y su prompt, sin el del bucle principal", async () => {
	const { call, start, active } = load(CHILD);
	const result = await start(`[T3 Code: the agent in T3 thread "x" sent this message, not the user.]\n\n[pi-role: explorer]\n\nMira.`);
	assert.deepEqual(active, [["read", "bash", "grep", "find", "ls", "fff_search"]]);
	// prompt_mode replace: ni rastro del prompt base del padre.
	assert.match(result.systemPrompt, /^<active_agent name="explorer"\/>/);
	assert.doesNotMatch(result.systemPrompt, /Base/);
	assert.match(result.systemPrompt, /Working directory: /);
	assert.match(result.systemPrompt, /You read code in your own context/);
	assert.doesNotMatch(result.systemPrompt, /^name: explorer/m);
	assert.doesNotMatch(result.systemPrompt, /Preloaded Skill/);
	for (const tool of ["edit", "write", "ffgrep", "web_search", "Agent"])
		assert.equal(call(tool, {})?.block, true, tool);
	assert.equal(call("read", {}), undefined);
	// Un mensaje posterior del padre no lleva marca: el rol sigue.
	assert.match((await start("Otra cosa")).systemPrompt, /You read code in your own context/);
	assert.equal(call("edit", {})?.block, true);
});

test("hijo: solo la marca del primer prompt fija el rol", async () => {
	const verifier = load(CHILD);
	await verifier.start("[pi-role: verifier]\n\nRevisa.");
	await verifier.start("[pi-role: worker]\n\nEdita.");
	assert.equal(verifier.call("edit", {})?.block, true);
	assert.match((await verifier.start("Otra")).systemPrompt, /<active_agent name="verifier"\/>/);
	const plain = load(CHILD);
	await plain.start("Hola");
	assert.equal(await plain.start("[pi-role: worker]\n\nEdita."), undefined);
	assert.equal(plain.call("edit", {}), undefined);
});

test("hijo: el rol sobrevive a un reinicio de la sesión", async () => {
	const first = load(CHILD);
	await first.start("[pi-role: explorer]\n\nMira.");
	const restarted = load(CHILD, ...first.entries);
	assert.match((await restarted.start("Sigue.")).systemPrompt, /<active_agent name="explorer"\/>/);
	assert.deepEqual(restarted.active, [["read", "bash", "grep", "find", "ls", "fff_search"]]);
	assert.equal(restarted.call("edit", {})?.block, true);
	// Sin marca en el primer prompt, el reinicio tampoco da rol a una marca posterior.
	const plain = load(CHILD);
	await plain.start("Hola");
	assert.equal(await load(CHILD, ...plain.entries).start("[pi-role: worker]\n\nEdita."), undefined);
});

test("hijo worker: conserva las herramientas de edición de agents/worker.md", async () => {
	const { call, start, active } = load(CHILD);
	await start("[pi-role: worker]\n\nArregla.");
	assert.deepEqual(active, [["read", "bash", "edit", "write", "grep", "find", "ls", "fff_search"]]);
	assert.equal(call("edit", {}), undefined);
	assert.equal(call("ffgrep", {})?.block, true);
});

test("hijo researcher: precarga las skills de su definición", async () => {
	const { start } = load(CHILD);
	const dir = mkdtempSync(join(tmpdir(), "skill-"));
	const filePath = join(dir, "SKILL.md");
	writeFileSync(filePath, "Pasos de find-docs.");
	const result = await start("[pi-role: researcher]\n\nBusca.", [{ name: "find-docs", filePath }]);
	assert.match(result.systemPrompt, /# Preloaded Skill: find-docs\nPasos de find-docs\./);
	assert.match(result.systemPrompt, /You read documentation in your own context/);
});

test("sin T3CODE_THREAD_ID la extensión no hace nada", async () => {
	const { handlers, call } = load({});
	assert.equal(await handlers.get("before_agent_start")?.({ systemPrompt: "Base" }), undefined);
	assert.equal(call("Agent", { subagent_type: "explorer", prompt: "x" }), undefined);
	const input = { title: "Sin rol", task: "x" };
	assert.equal(call("mcp__t3-code__delegate_task", input), undefined);
	assert.deepEqual(input, { title: "Sin rol", task: "x" });
	assert.equal(call("bash", { command: "ls" }), undefined);
});

// Un subagente nativo hereda T3CODE_THREAD_ID de su hilo: si cargara la extensión, se vería padre o hijo de T3 sin serlo.
test("ningún subagente carga la extensión", () => {
	const names = extensionCanonicalNames(join(DIRECTORY, "index.ts"));
	const agents = readdirSync(join(ROOT, "agents")).filter((file) => file.endsWith(".md"));
	assert.ok(agents.length > 0);
	for (const file of agents) {
		const text = readFileSync(join(ROOT, "agents", file), "utf8");
		const excluded = (text.match(/^exclude_extensions:(.*)$/m)?.[1] ?? "").split(",").map((name) => name.trim().toLowerCase());
		assert.ok(names.some((name) => excluded.includes(name)), `${file} excluye _t3-threads`);
	}
});

// Un despertar real, con el error del proveedor tal como lo guarda una sesión de pi.
const RATE = `429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account's rate limit. Please try again later."},"request_id":"req_011CheisNHY6KBLGqnzeNvFw"}`;
// Los modelos con credenciales: solo el de reserva del verifier.
const registry = (...ids: string[]) => ({
	find: (provider: string, id: string) => (ids.includes(`${provider}/${id}`) ? { provider, id } : undefined),
	getAvailable: () => ids.map((m) => ({ provider: m.split("/")[0], id: m.split("/")[1], name: m })),
	getAll: () => [],
});
const AUTHED = { model: SESSION_MODEL, modelRegistry: registry("openai-codex/gpt-6-sol") };
const wake = (title: string, status: string, summary: string) =>
	`Delegated task node:delegated-task:abc (${title}) in child thread thread:delegated-task:abc [${status}]:\n${summary}`;

test("padre: un despertar fallido por 429 recibe la línea con el fallback de su rol", () => {
	const { handlers } = load(PARENT);
	const input = handlers.get("input")!;
	const text = wake("verifier: revisar", "failed", RATE);
	const out = input({ text }, AUTHED);
	assert.deepEqual(out, {
		action: "transform",
		text: `${text}\n\nRelaunch once with target.model "openai-codex/gpt-6-sol" (fallback for verifier).`,
	});
});

test("padre: un despertar [failed] de la forma nueva por 429 recibe el fallback", () => {
	const { handlers } = load(PARENT);
	const text = `Delegated task "verifier: revisar" [failed] in child thread thread:delegated-task:abc (…abc):\n${RATE}`;
	assert.deepEqual(handlers.get("input")!({ text }, AUTHED), {
		action: "transform",
		text: `${text}\n\nRelaunch once with target.model "openai-codex/gpt-6-sol" (fallback for verifier).`,
	});
});

test("padre: otro fallo, un despertar completado o un mensaje cualquiera no se tocan", () => {
	const input = load(PARENT).handlers.get("input")!;
	for (const text of [
		wake("verifier: revisar", "failed", "Workspace preparation failed during provision worktree"),
		wake("verifier: revisar", "completed", `Hit a rate limit: ${RATE}`),
		wake("revisar", "failed", RATE),
		`Hola, un 429 ${RATE}`,
	]) assert.deepEqual(input({ text }, AUTHED), { action: "continue" });
});

test("padre: sin credenciales para el modelo de reserva no añade la línea", () => {
	const input = load(PARENT).handlers.get("input")!;
	const text = wake("verifier: revisar", "failed", RATE);
	assert.deepEqual(input({ text }, { model: SESSION_MODEL, modelRegistry: registry() }), { action: "continue" });
});
