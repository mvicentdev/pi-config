// node --test extensions/_t3-threads/run-test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import feedbackReminder, { FEEDBACK } from "../feedback-reminder/index.ts";
import { prepareLaunch, STOP_LINE } from "../main-loop-guard/guard.ts";
import { ADAPTER, AGENT_REASON, createT3Threads, DELEGATE_REASON, RELAY_TARGET } from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");
const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "t3-threads-")));
mkdirSync(join(agentDir, "docs"));
writeFileSync(join(agentDir, "docs", "ORCHESTRATION.md"), "# Orchestration\n");
writeFileSync(join(agentDir, "secret.md"), "x\n");
after(() => rmSync(agentDir, { recursive: true, force: true }));

const PARENT = { T3CODE_THREAD_ID: "5b1d6c1e-0000-4000-8000-000000000000" };
const CHILD = { T3CODE_THREAD_ID: "thread:delegated-task:command%3Amcp%3Aabc" };

const user = (content: string) => ({ type: "message", message: { role: "user", content } });
const agentResult = (agentId: string, subagentType: string) => ({
	type: "message",
	message: { role: "toolResult", toolName: "Agent", content: [], details: { agentId, subagentType } },
});

function load(env: Record<string, string | undefined>, ...entries: unknown[]) {
	const handlers = new Map<string, (event: any, ctx?: any) => any>();
	createT3Threads(env, agentDir)({ on: (name: string, handler: never) => handlers.set(name, handler) } as never);
	const ctx = { cwd: agentDir, sessionManager: { getBranch: () => entries } };
	const call = (toolName: string, input: Record<string, unknown>) => handlers.get("tool_call")?.({ toolName, input }, ctx);
	return { handlers, call };
}

const brief = (role: string, task: string) =>
	`pi-role: ${role}\nRead ${join(agentDir, "docs", "ORCHESTRATION.md")}, then call Agent once with subagent_type ${role}, run_in_background false and the brief below as prompt, unchanged. Reply with its result verbatim and nothing else. On a follow-up message, resume that agent with the message and reply with its result verbatim.\n\n${task}`;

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
	assert.match(ADAPTER, /`verifier`.*`delegate_task`/);
	assert.match(ADAPTER, /`worker` stays a native `Agent`/);
});

test("padre: bloquea el Agent nativo de explorer, researcher y verifier, también al reanudarlo", () => {
	const { call } = load(PARENT, agentResult("e1", "explorer"), agentResult("w1", "worker"));
	for (const role of ["explorer", "researcher", "verifier", "Verifier"])
		assert.deepEqual(call("Agent", { subagent_type: role, prompt: "x" }), { block: true, reason: AGENT_REASON });
	assert.deepEqual(call("Agent", { subagent_type: "worker", resume: "e1", prompt: "x" }), { block: true, reason: AGENT_REASON });
	assert.equal(call("Agent", { subagent_type: "worker", prompt: "x" }), undefined);
	assert.equal(call("Agent", { subagent_type: "worker", resume: "w1", prompt: "x" }), undefined);
	assert.match(AGENT_REASON, /delegate_task/);
	assert.match(AGENT_REASON, /<role>: <task>/);
});

test("padre: bloquea un delegate_task sin rol de relevo en el título", () => {
	const { call } = load(PARENT);
	for (const title of [undefined, "Explorar el repo", "worker: arreglar", "explorer:sin espacio"])
		for (const tool of ["mcp__t3-code__delegate_task", "mcp__t3_code__delegate_task"])
			assert.deepEqual(call(tool, { title, task: "x" }), { block: true, reason: DELEGATE_REASON });
});

test("padre: reescribe un delegate_task válido como relevo", () => {
	const { call } = load(PARENT);
	for (const [role, t3role] of [["explorer", "research"], ["researcher", "research"], ["verifier", "review"]]) {
		const input: Record<string, unknown> = {
			title: `${role}: mirar algo`,
			task: "El encargo.",
			target: { providerInstanceId: "claudeAgent", model: "x" },
			isolation: "worktree",
			mode: "wait",
			role: "general",
			runtimeMode: "full-access",
			interactionMode: "plan",
		};
		assert.equal(call("mcp__t3-code__delegate_task", input), undefined);
		assert.deepEqual(input, {
			title: `${role}: mirar algo`,
			task: brief(role, "El encargo."),
			target: { providerInstanceId: "pi", model: "anthropic/claude-haiku-5-5", options: { thinking: "low" } },
			isolation: "shared",
			mode: "async",
			role: t3role,
			runtimeMode: "inherit",
		});
	}
	assert.deepEqual(RELAY_TARGET, { providerInstanceId: "pi", model: "anthropic/claude-haiku-5-5", options: { thinking: "low" } });
});

test("padre: el relevo acaba en una sola STOP_LINE, corra antes o después de main-loop-guard", () => {
	const after = { title: "explorer: x", task: "El encargo." };
	load(PARENT).call("mcp__t3-code__delegate_task", after);
	prepareLaunch("mcp__t3-code__delegate_task", after);
	const before = { title: "explorer: x", task: "El encargo." };
	prepareLaunch("mcp__t3-code__delegate_task", before);
	load(PARENT).call("mcp__t3-code__delegate_task", before);
	for (const { task } of [after, before]) {
		assert.ok(task.endsWith(`El encargo.\n\n${STOP_LINE}`));
		assert.equal(task.split(STOP_LINE).length, 2);
	}
});

const FIRST = user("Act as the research sub-agent for this task.\n\n" + brief("explorer", "Busca X."));

test("hijo: deja el Agent del rol de su marca, reanudarlo, get_subagent_result y leer docs/", () => {
	const { call } = load(CHILD, FIRST, agentResult("a1", "explorer"));
	assert.equal(call("Agent", { subagent_type: "explorer", prompt: "Busca X.", run_in_background: false }), undefined);
	assert.equal(call("Agent", { subagent_type: "explorer", resume: "a1", prompt: "Y" }), undefined);
	assert.equal(call("get_subagent_result", { agent_id: "a1" }), undefined);
	assert.equal(call("read", { path: join(agentDir, "docs", "ORCHESTRATION.md") }), undefined);
});

test("hijo: bloquea otros roles, edit, write, bash, las herramientas de T3 y leer fuera de docs/", () => {
	const { call } = load(CHILD, FIRST, agentResult("w1", "worker"));
	const blocked = [
		["Agent", { subagent_type: "worker", prompt: "x" }],
		["Agent", { subagent_type: "verifier", prompt: "x" }],
		["Agent", { subagent_type: "explorer", resume: "w1", prompt: "x" }],
		["Agent", { subagent_type: "explorer", resume: "desconocido", prompt: "x" }],
		["edit", { path: "a.ts" }],
		["write", { path: "a.ts", content: "" }],
		["bash", { command: "ls" }],
		["grep", { pattern: "x" }],
		["mcp__t3-code__delegate_task", { title: "explorer: x", task: "x" }],
		["mcp__t3_code__t3_thread_send", {}],
		["mcp__t3-code__task_status", {}],
		["read", { path: join(agentDir, "secret.md") }],
		["read", { path: join(agentDir, "docs", "..", "secret.md") }],
	] as const;
	for (const [tool, input] of blocked) assert.equal(call(tool, { ...input })?.block, true, `${tool} ${JSON.stringify(input)}`);
});

test("hijo: conserva el rol en un segundo turno", () => {
	const { call } = load(CHILD, FIRST, user("pi-role: worker\nAhora otra cosa."), agentResult("a1", "explorer"));
	assert.equal(call("Agent", { subagent_type: "explorer", resume: "a1", prompt: "Ahora otra cosa." }), undefined);
	assert.equal(call("Agent", { subagent_type: "worker", prompt: "x" })?.block, true);
});

test("hijo sin marca: no corre ninguna herramienta", () => {
	const { call } = load(CHILD, user("Act as the general sub-agent for this task.\n\nHaz algo."));
	assert.equal(call("Agent", { subagent_type: "explorer", prompt: "x" })?.block, true);
});

test("sin T3CODE_THREAD_ID la extensión no hace nada", () => {
	const { handlers, call } = load({});
	assert.equal(handlers.get("before_agent_start")?.({ systemPrompt: "Base" }), undefined);
	assert.equal(call("Agent", { subagent_type: "explorer", prompt: "x" }), undefined);
	const input = { title: "Sin rol", task: "x" };
	assert.equal(call("mcp__t3-code__delegate_task", input), undefined);
	assert.deepEqual(input, { title: "Sin rol", task: "x" });
	assert.equal(call("bash", { command: "ls" }), undefined);
});

// El Agent interno de un hijo hereda T3CODE_THREAD_ID: si cargara la extensión, se vería hijo y no podría trabajar.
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
