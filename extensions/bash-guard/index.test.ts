// node --test extensions/bash-guard/run-test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { fileCommand } from "./guard.ts";
import bashGuard from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");

const root = realpathSync(mkdtempSync(join(tmpdir(), "bash-guard-")));
mkdirSync(join(root, "repo", ".git"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));
const ctx = { cwd: join(root, "repo") };

// Un pi de mentira que guarda lo que la extensión registra.
function handler(event: string) {
	const handlers = new Map();
	bashGuard({ on: (name: string, fn: unknown) => handlers.set(name, fn) } as never);
	return handlers.get(event);
}
const toolCall = () => handler("tool_call");

// El prompt que pi arma antes de la primera llamada: la línea de bash que pi trae y la regla de read.
const PI_BASH_LINE = "- bash: Execute bash commands (ls, grep, find, etc.)";
const PI_PROMPT = `Available tools:\n- read: Read file contents\n${PI_BASH_LINE}\n\nGuidelines:\n- Use read to examine files instead of cat or sed.`;

test("bloquea cat sobre un fichero de un repositorio", () => {
	const result = toolCall()({ toolName: "bash", input: { command: "cat src/App.ts" } }, ctx);
	assert.equal(result.block, true);
	assert.match(result.reason, /^Blocked before running: no part of this command ran\. `cat` is not run through bash/);
});

test("no toca las herramientas que no son bash ni una orden que nombra .zshrc", () => {
	const handler = toolCall();
	assert.equal(handler({ toolName: "read", input: { path: "~/.zshrc" } }, ctx), undefined);
	// De esa orden se ocupa credentials-guard, que da su propio aviso sea cual sea el orden de carga.
	assert.equal(handler({ toolName: "bash", input: { command: "cat .zshrc" } }, ctx), undefined);
});

// pi-subagents carga en un subagente las extensiones del bucle principal salvo las de exclude_extensions.
test("todo subagente excluye la extensión", () => {
	const names = extensionCanonicalNames(join(DIRECTORY, "index.ts"));
	const agents = readdirSync(join(ROOT, "agents")).filter((file) => file.endsWith(".md"));
	assert.deepEqual(agents.sort(), ["explorer.md", "researcher.md", "verifier.md", "worker.md"]);
	for (const file of agents) {
		const text = readFileSync(join(ROOT, "agents", file), "utf8");
		const excluded = (text.match(/^exclude_extensions:(.*)$/m)?.[1] ?? "").split(",").map((name) => name.trim().toLowerCase());
		assert.ok(names.some((name) => excluded.includes(name)), `${file} excluye bash-guard`);
	}
});

// Un hilo hijo de T3 Code carga todas las extensiones. Su rol, guardado en la sesión, excluye la guarda como lo haría pi-subagents.
test("en un hilo hijo de T3 Code el rol que excluye la extensión la apaga", () => {
	process.env.T3CODE_THREAD_ID = "thread:delegated-task:x";
	try {
		const inChild = (role: string | undefined) => ({ ...ctx, sessionManager: { getEntries: () => [{ type: "custom", customType: "pi-role", data: { role } }] } });
		const cat = { toolName: "bash", input: { command: "cat src/App.ts" } };
		for (const role of ["explorer", "researcher", "verifier", "worker"]) {
			assert.equal(toolCall()(cat, inChild(role)), undefined, role);
			assert.equal(handler("before_agent_start")({ systemPrompt: PI_PROMPT }, inChild(role)), undefined, role);
		}
		assert.equal(toolCall()(cat, inChild(undefined)).block, true);
		assert.equal(toolCall()(cat, { ...ctx, sessionManager: { getEntries: () => [] } }).block, true);
	} finally {
		delete process.env.T3CODE_THREAD_ID;
	}
});

// El agente se enteraba al recibir el bloqueo. Ahora lo lee antes de su primera llamada.
test("el prompt anuncia lo que el guard bloquea, con la herramienta que lo sustituye", () => {
	const result = handler("before_agent_start")({ systemPrompt: PI_PROMPT }, ctx);
	const prompt: string = result.systemPrompt;
	const line = prompt.split("\n").find((text) => text.startsWith("- bash:")) as string;
	assert.ok(line, "la línea de bash sigue en el prompt");
	assert.equal(prompt.replace(line, PI_BASH_LINE), PI_PROMPT, "no cambia nada más del prompt");
	assert.ok(Buffer.byteLength(line) <= 400, `${Buffer.byteLength(line)} bytes`);
	// Las órdenes citadas son las que el guard rechaza, medidas con el guard y no copiadas.
	const inRepo = (path: string) => path.startsWith("/repo");
	const candidates = ["cat", "sed", "grep", "egrep", "rg", "find", "head", "tail", "ls", "wc", "tree", "awk", "sort", "git", "diff", "less", "more", "tac", "nl", "bat"];
	const refused = candidates.filter((name) => fileCommand(`${name} a.txt`, "/repo", inRepo));
	assert.deepEqual(refused.sort(), ["cat", "egrep", "find", "grep", "head", "rg", "sed", "tail"]);
	const refusal = line.slice(line.indexOf("refuses"), line.indexOf("Use the read tool"));
	for (const name of candidates) assert.equal(new RegExp(`\\b${name}\\b`).test(refusal), refused.includes(name), name);
	assert.match(refusal, /whole compound command.*no part/);
	assert.match(line, /Use the read tool for files, the grep tool for contents and the find tool for paths/);
	assert.ok(line.includes("`git check-ignore <path>` prints the path when it is ignored"));
});

test("el prompt no cambia si pi no trae la línea de bash", () => {
	assert.equal(handler("before_agent_start")({ systemPrompt: "otra cosa" }, ctx), undefined);
});
