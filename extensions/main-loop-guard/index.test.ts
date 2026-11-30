// node --test extensions/main-loop-guard/run-test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { EDIT_REASON, READ_REASON, STOP_LINE } from "./guard.ts";
import mainLoopGuard, { type GuardPaths } from "./index.ts";

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");

const root = realpathSync(mkdtempSync(join(tmpdir(), "main-loop-guard-")));
mkdirSync(join(root, "repo", ".git"), { recursive: true });
mkdirSync(join(root, "repo", "src"), { recursive: true });
writeFileSync(join(root, "repo", "src", "App.ts"), "export {};\n");
after(() => rmSync(root, { recursive: true, force: true }));
// El directorio de pi y las notas de la prueba, para no depender de dónde cae el temporal del sistema.
const paths: GuardPaths = { agentDir: join(root, "agent"), scratch: [join(root, "scratch")] };

// Un pi de mentira que guarda lo que la extensión registra.
function handlersOf(guardPaths: GuardPaths = paths) {
	const handlers = new Map();
	mainLoopGuard({ on: (name: string, handler: unknown) => handlers.set(name, handler) } as never, guardPaths);
	return handlers;
}

function toolCall() {
	return handlersOf().get("tool_call");
}

test("el bucle principal no edita código de un repositorio", () => {
	const result = toolCall()({ toolName: "edit", input: { path: "src/App.ts" } }, { cwd: join(root, "repo") });
	assert.deepEqual(result, { block: true, reason: EDIT_REASON });
});

test("el bucle principal edita markdown y ficheros fuera de un repositorio", () => {
	const handler = toolCall();
	assert.equal(handler({ toolName: "write", input: { path: "README.md" } }, { cwd: join(root, "repo") }), undefined);
	assert.equal(handler({ toolName: "write", input: { path: "notes.ts" } }, { cwd: root }), undefined);
});

test("el bucle principal no deja que lsp_fix escriba código de un repositorio, pero sí que lo muestre", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	assert.deepEqual(handler({ toolName: "lsp_fix", input: { path: "src/App.ts", write: true } }, ctx), { block: true, reason: EDIT_REASON });
	assert.equal(handler({ toolName: "lsp_fix", input: { path: "src/App.ts", write: false } }, ctx), undefined);
	assert.equal(handler({ toolName: "lsp_fix", input: { path: "src/App.ts" } }, ctx), undefined);
});

// Criterios 1 y 2: el bucle principal no lanza en segundo plano y cada encargo acaba con la orden de parar.
test("el bucle principal lanza y reanuda cada Agent en primer plano y con la orden de parar", () => {
	const handler = toolCall();
	const ctx = { cwd: root };
	const launch: Record<string, unknown> = { subagent_type: "worker", description: "fix", prompt: "Fix it." };
	assert.equal(handler({ toolName: "Agent", input: launch }, ctx), undefined);
	assert.deepEqual(launch, { subagent_type: "worker", description: "fix", prompt: `Fix it.\n\n${STOP_LINE}`, run_in_background: false });
	const resume: Record<string, unknown> = { resume: "w1", prompt: "Go on.", run_in_background: true };
	assert.equal(handler({ toolName: "Agent", input: resume }, ctx), undefined);
	assert.deepEqual(resume, { resume: "w1", prompt: `Go on.\n\n${STOP_LINE}`, run_in_background: false });
});

test("el bucle principal no lee, busca ni lista código de un repositorio", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	const blocked = { block: true, reason: READ_REASON };
	assert.deepEqual(handler({ toolName: "read", input: { path: "src/App.ts" } }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "grep", input: { pattern: "App" } }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "find", input: { pattern: "*.ts", path: "src" } }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "ls", input: {} }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "read", input: { path: ".agents/artifacts/old.md" } }, ctx), blocked);
});

test("el bucle principal lee reglas, skills, sus notas, imágenes y el directorio de pi", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	for (const path of ["AGENTS.md", "skills/x/SKILL.md", ".agents/docs/plan.md", "shot.png", join(root, "scratch", "w", "notes.md"), join(root, "agent", "settings.json")]) {
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
});

test("sin rutas de prueba, el directorio de pi es el de getAgentDir y las notas viven en /tmp", () => {
	const handler = handlersOf({}).get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	assert.equal(handler({ toolName: "read", input: { path: join(getAgentDir(), "settings.json") } }, ctx), undefined);
	assert.equal(handler({ toolName: "read", input: { path: "/tmp/work/notes.md" } }, ctx), undefined);
});

test("el bucle principal lee el fichero que el usuario nombró en su último mensaje", () => {
	const handlers = handlersOf();
	const input = handlers.get("input");
	const handler = handlers.get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	const read = { toolName: "read", input: { path: "src/App.ts" } };
	assert.deepEqual(handler(read, ctx), { block: true, reason: READ_REASON });
	input({ text: "Revisa App.ts", source: "interactive" }, ctx);
	assert.equal(handler(read, ctx), undefined);
	// Un mensaje de una extensión no es del usuario y no cambia el último mensaje.
	input({ text: "Otra cosa", source: "extension" }, ctx);
	assert.equal(handler(read, ctx), undefined);
	input({ text: "Ahora otra cosa", source: "rpc" }, ctx);
	assert.deepEqual(handler(read, ctx), { block: true, reason: READ_REASON });
});

// pi-subagents carga en un subagente las extensiones del bucle principal salvo las de exclude_extensions.
test("ningún subagente carga la extensión", () => {
	const names = extensionCanonicalNames(join(DIRECTORY, "index.ts"));
	const agents = readdirSync(join(ROOT, "agents")).filter((file) => file.endsWith(".md"));
	assert.ok(agents.length > 0);
	for (const file of agents) {
		const text = readFileSync(join(ROOT, "agents", file), "utf8");
		const excluded = (text.match(/^exclude_extensions:(.*)$/m)?.[1] ?? "").split(",").map((name) => name.trim().toLowerCase());
		assert.ok(names.some((name) => excluded.includes(name)), `${file} excluye main-loop-guard`);
		assert.doesNotMatch(text, /^extensions:/m, `${file} no fija su propia lista de extensiones`);
	}
	// Los agentes por defecto cargan todas las extensiones, sin exclusiones.
	assert.equal(JSON.parse(readFileSync(join(ROOT, "subagents.json"), "utf8")).disableDefaultAgents, true);
});
