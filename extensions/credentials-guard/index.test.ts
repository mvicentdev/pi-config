// node --test extensions/credentials-guard/run-test.mjs
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { credentialsPathReason, credentialsReason } from "./credentials.ts";
import credentialsGuard from "./index.ts";

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");

// Un pi de mentira que guarda lo que la extensión registra.
function toolCall() {
	const handlers = new Map();
	credentialsGuard({ on: (name: string, handler: unknown) => handlers.set(name, handler) } as never);
	return handlers.get("tool_call");
}

const ctx = { cwd: "/tmp/repo" };

test("bloquea una orden de bash que nombra .zshrc con el aviso de siempre", () => {
	const command = "cat ~/.zshrc";
	assert.deepEqual(toolCall()({ toolName: "bash", input: { command } }, ctx), { block: true, reason: credentialsReason(command) });
	assert.match(credentialsReason(command) ?? "", /^Blocked before running: no part of this command ran/);
});

test("bloquea read y grep sobre ~/.zshrc con el aviso de siempre", () => {
	const handler = toolCall();
	for (const toolName of ["read", "grep"]) {
		const path = "~/.zshrc";
		assert.deepEqual(handler({ toolName, input: { path } }, ctx), { block: true, reason: credentialsPathReason(toolName, path, homedir(), ctx.cwd) });
	}
	assert.match(credentialsPathReason("read", "~/.zshrc", homedir()) ?? "", /^Blocked before running: no part of this call ran/);
});

test("deja pasar la búsqueda de un alias y lo que no toca .zshrc", () => {
	const handler = toolCall();
	assert.equal(handler({ toolName: "bash", input: { command: 'grep -m1 "^alias gp=" ~/.zshrc ~/.zsh_aliases' } }, ctx), undefined);
	assert.equal(handler({ toolName: "bash", input: { command: "git status" } }, ctx), undefined);
	assert.equal(handler({ toolName: "read", input: { path: "README.md" } }, ctx), undefined);
	assert.equal(handler({ toolName: "write", input: { path: "~/.zshrc" } }, ctx), undefined);
});

// pi-subagents carga en un subagente las extensiones del bucle principal salvo las de exclude_extensions.
test("ningún subagente excluye la extensión", () => {
	const names = extensionCanonicalNames(join(DIRECTORY, "index.ts"));
	const agents = readdirSync(join(ROOT, "agents")).filter((file) => file.endsWith(".md"));
	assert.ok(agents.length > 0);
	for (const file of agents) {
		const text = readFileSync(join(ROOT, "agents", file), "utf8");
		const excluded = (text.match(/^exclude_extensions:(.*)$/m)?.[1] ?? "").split(",").map((name) => name.trim().toLowerCase());
		assert.ok(!names.some((name) => excluded.includes(name)), `${file} carga credentials-guard`);
	}
});
