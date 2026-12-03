// node --test extensions/bash-guard/run-test.mjs
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import bashGuard from "./index.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "bash-guard-")));
mkdirSync(join(root, "repo", ".git"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));
const ctx = { cwd: join(root, "repo") };

// Un pi de mentira que guarda lo que la extensión registra.
function toolCall() {
	const handlers = new Map();
	bashGuard({ on: (name: string, handler: unknown) => handlers.set(name, handler) } as never);
	return handlers.get("tool_call");
}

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
