// node --test extensions/main-loop-guard/run-test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { FEEDBACK } from "../feedback-reminder/index.ts";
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

test("el bucle principal retoma sus notas de .agents/artifacts/<trabajo>/ y nada más de artifacts", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	for (const path of [".agents/artifacts/work/notes.md", ".agents/artifacts/work/register.md"]) {
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
	for (const path of [".agents/artifacts/work/design.md", ".agents/artifacts/notes.md", ".agents/artifacts/old.md"]) {
		assert.deepEqual(handler({ toolName: "read", input: { path } }, ctx), { block: true, reason: READ_REASON }, path);
	}
});

test("el bucle principal lee reglas, skills, sus notas, imágenes y el directorio de pi", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	for (const path of ["AGENTS.md", "skills/x/SKILL.md", ".agents/docs/plan.md", "shot.png", join(root, "scratch", "w", "notes.md"), join(root, "agent", "docs", "x.md")]) {
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
	assert.deepEqual(handler({ toolName: "read", input: { path: join(root, "agent", "settings.json") } }, ctx), { block: true, reason: READ_REASON });
});

test("sin rutas de prueba, el directorio de pi es el de getAgentDir y se leen las notas de /tmp y las temporales", () => {
	const handler = handlersOf({}).get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	assert.equal(handler({ toolName: "read", input: { path: join(getAgentDir(), "docs", "ORCHESTRATION.md") } }, ctx), undefined);
	assert.equal(handler({ toolName: "read", input: { path: "/tmp/work/notes.md" } }, ctx), undefined);
	assert.equal(handler({ toolName: "read", input: { path: join(tmpdir(), "pi-bash-1.log") } }, ctx), undefined);
});

test("un mensaje inyectado o una skill expandida no cuentan como nombres del usuario", () => {
	const handlers = handlersOf();
	const input = handlers.get("input");
	const handler = handlers.get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	const read = { toolName: "read", input: { path: "src/App.ts" } };
	const blocked = { block: true, reason: READ_REASON };
	for (const text of ["──── From: orca (mail) ────\nLee App.ts", "<task-notification>App.ts</task-notification>", "<paseo-system>App.ts</paseo-system>"]) {
		input({ text, source: "interactive" }, ctx);
		assert.deepEqual(handler(read, ctx), blocked, text);
	}
	// inline-skills carga antes y antepone cada skill en un bloque <skill>. Solo cuenta lo que escribió el usuario.
	input({ text: '<skill name="s" location="/x/SKILL.md">\nRead App.ts first.\n</skill>\n\nHazlo', source: "interactive" }, ctx);
	assert.deepEqual(handler(read, ctx), blocked);
	input({ text: '<skill name="s" location="/x/SKILL.md">\nbody\n</skill>\n\nMira App.ts', source: "interactive" }, ctx);
	assert.equal(handler(read, ctx), undefined);
	// Un mensaje inyectado no borra el último del usuario.
	input({ text: "<task-notification>done</task-notification>", source: "interactive" }, ctx);
	assert.equal(handler(read, ctx), undefined);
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

// El prompt de feedback-reminder ordena abrir CODE-ANSWERS.md antes de contestar sobre código. El guard no puede negarlo.
// En una evaluación el directorio de pi es una copia en <ejecución>/agent y el paquete de reglas queda fuera de él.
test("el bucle principal lee la guía CODE-ANSWERS.md que el prompt de feedback le ordena abrir", () => {
	const ordered = FEEDBACK.match(/Open `([^`]+)` before you answer/)?.[1] as string;
	assert.ok(ordered?.endsWith("CODE-ANSWERS.md"), "el prompt nombra la guía");
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	assert.equal(handler({ toolName: "read", input: { path: ordered } }, ctx), undefined);
	assert.equal(handler({ toolName: "grep", input: { pattern: "x", path: ordered } }, ctx), undefined);
	// Solo esa guía: ni el resto del paquete ni otro fichero del mismo nombre.
	const near = [join(dirname(ordered), "FEEDBACK.md"), join(dirname(ordered), "index.ts"), join(ROOT, "extensions", "main-loop-guard", "guard.ts"), join(root, "repo", "src", "CODE-ANSWERS.md")];
	writeFileSync(near[3], "copia\n");
	assert.deepEqual(handler({ toolName: "read", input: { path: near[3] } }, ctx), { block: true, reason: READ_REASON });
	assert.deepEqual(handler({ toolName: "read", input: { path: near[1] } }, ctx), { block: true, reason: READ_REASON });
	assert.deepEqual(handler({ toolName: "read", input: { path: near[2] } }, ctx), { block: true, reason: READ_REASON });
	assert.deepEqual(handler({ toolName: "grep", input: { pattern: "x", path: dirname(ordered) } }, ctx), { block: true, reason: READ_REASON });
});

// El prompt que pi arma antes de la primera llamada: las líneas de herramientas de pi y de pi-fff.
const READ_LINE = "- read: Read file contents";
const PI_PROMPT = `Available tools:\n${READ_LINE}\n- bash: Execute bash commands\n- grep: Grep contents\n- find: Find files by path or glob\n\nGuidelines:\n- Use read to examine files instead of cat or sed.`;

function announced(): string {
	const result = handlersOf().get("before_agent_start")({ systemPrompt: PI_PROMPT }, { cwd: root });
	return result.systemPrompt;
}

test("el prompt anuncia al bucle principal lo que el guard rechaza y qué hacer en su lugar", () => {
	const prompt = announced();
	const line = prompt.split("\n").find((text) => text.startsWith(READ_LINE)) as string;
	assert.ok(line, "la línea de read sigue en el prompt");
	assert.equal(prompt.replace(line, READ_LINE), PI_PROMPT, "no cambia nada más del prompt");
	const text = line.slice(READ_LINE.length);
	assert.ok(Buffer.byteLength(text) <= 450, `${Buffer.byteLength(text)} bytes`);
	assert.doesNotMatch(text, /;/);
	for (const sentence of text.split(/(?<=\.)\s+/).filter(Boolean)) assert.ok(sentence.split(/\s+/).length <= 25, sentence);
	assert.match(text, /read, grep, find and ls refuse code and earlier work/);
	assert.match(text, /`explorer`.*`researcher` for outside sources/);
});

// Cada cosa que el prompt dice que se lee o se busca directo es cierta con el guard, y el resto del repositorio se rechaza.
test("lo que el prompt dice que se lee o se busca sin subagente lo permite el guard", () => {
	const text = announced();
	const handlers = handlersOf();
	const handler = handlers.get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	const agent = join(root, "agent");
	mkdirSync(join(root, "scratch"), { recursive: true });
	writeFileSync(join(root, "repo", "src", "named.ts"), "export {};\n");
	const files: Record<string, string> = {
		"AGENTS.md": "AGENTS.md",
		"CLAUDE.md": "CLAUDE.md",
		"SKILL.md": "x/SKILL.md",
		"skills/": "skills/x/a.txt",
		".agents/ outside artifacts/": ".agents/docs/plan.txt",
		"notes.md": ".agents/artifacts/w/notes.md",
		"register.md": ".agents/artifacts/w/register.md",
		"markdown in the pi agent directory": join(agent, "docs", "x.md"),
		"temporary files": join(root, "scratch", "a.txt"),
		images: "shot.png",
	};
	for (const [name, path] of Object.entries(files)) {
		assert.ok(text.includes(name), `el prompt nombra ${name}`);
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
	assert.match(text, /files the user named/);
	assert.match(text, /notes\.md and register\.md of \.agents\/artifacts\/<work>\//);
	const named = { toolName: "read", input: { path: "src/named.ts" } };
	assert.deepEqual(handler(named, ctx), { block: true, reason: READ_REASON });
	handlers.get("input")({ text: "Mira named.ts", source: "interactive" }, ctx);
	assert.equal(handler(named, ctx), undefined);
	// Lo que queda fuera se rechaza, aunque el nombre se parezca.
	for (const path of ["src/App.ts", ".agents/artifacts/old.md", join(agent, "sessions", "s.md"), join(agent, "borradores", "b.md"), join(agent, "settings.json")]) {
		assert.deepEqual(handler({ toolName: "read", input: { path } }, ctx), { block: true, reason: READ_REASON }, path);
	}
	assert.match(text, /outside sessions\/ and borradores\//);
	assert.match(text, /outside artifacts\//);
	// grep, find y ls rechazan el código: el directorio de la sesión, su código y el trabajo anterior.
	for (const dir of [".", "src", ".agents/artifacts", join(agent, "sessions")]) {
		for (const toolName of ["grep", "find", "ls"]) assert.deepEqual(handler({ toolName, input: { path: dir } }, ctx), { block: true, reason: READ_REASON }, `${toolName} ${dir}`);
	}
});

test("el prompt no cambia si pi no trae la línea de read", () => {
	assert.equal(handlersOf().get("before_agent_start")({ systemPrompt: "otra cosa" }, { cwd: root }), undefined);
});
