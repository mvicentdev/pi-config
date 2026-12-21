// node --test extensions/subagent-models/table.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { effective, fallbackFor, fallbackModel, withChoice } from "./table.ts";

const base = {
	anthropic: { explorer: { model: "claude-sonnet-5", thinking: "medium" }, worker: { model: "inherit", thinking: "medium" } },
};

test("el usuario pisa la base campo a campo", () => {
	const user = { anthropic: { explorer: { thinking: "high" } } };
	assert.deepEqual(effective(base, user, "anthropic", "explorer"), { model: "anthropic/claude-sonnet-5", thinking: "high" });
	assert.deepEqual(effective(base, {}, "openai-codex", "explorer"), { model: "inherit", thinking: "inherit" });
});

test("guarda solo lo que difiere de la base", () => {
	const choice = { model: "openai-codex/gpt-6.1-sol", thinking: "medium" };
	assert.deepEqual(withChoice({}, base, "anthropic", "worker", choice), {
		anthropic: { worker: { model: "openai-codex/gpt-6.1-sol" } },
	});
});

test("volver a la base borra la entrada y el proveedor vacío", () => {
	const user = { anthropic: { explorer: { model: "openai-codex/gpt-6.1-sol" } }, "opencode-go": { worker: { thinking: "low" } } };
	const choice = { model: "anthropic/claude-sonnet-5", thinking: "medium" };
	assert.deepEqual(withChoice(user, base, "anthropic", "explorer", choice), { "opencode-go": { worker: { thinking: "low" } } });
});

test("fallbackFor da la lista del rol con el proveedor delante y el usuario la pisa", () => {
	const withList = { anthropic: { verifier: { fallback: ["gpt-6-sol", "openai-codex/gpt-6-luna"] } } };
	assert.deepEqual(fallbackFor(withList, {}, "anthropic", "verifier"), ["anthropic/gpt-6-sol", "openai-codex/gpt-6-luna"]);
	assert.deepEqual(fallbackFor(withList, { anthropic: { verifier: { fallback: ["x/y"] } } }, "anthropic", "verifier"), ["x/y"]);
	assert.deepEqual(fallbackFor(base, {}, "anthropic", "explorer"), []);
});

test("elegir modelo no borra el fallback que el usuario fijó a mano", () => {
	const user = { anthropic: { worker: { fallback: ["x/y"] } } };
	const choice = { model: "openai-codex/gpt-6.1-sol", thinking: "medium" };
	assert.deepEqual(withChoice(user, base, "anthropic", "worker", choice), {
		anthropic: { worker: { fallback: ["x/y"], model: "openai-codex/gpt-6.1-sol" } },
	});
});

test("fallbackModel salta el modelo que ya se usa, también el de la sesión", () => {
	const list = { anthropic: { verifier: { fallback: ["anthropic/opus", "openai-codex/gpt-6-sol"] }, worker: { model: "openai-codex/gpt-6-sol", fallback: ["openai-codex/gpt-6-sol", "x/y"] } } };
	assert.equal(fallbackModel(list, {}, "anthropic", "opus", "verifier"), "openai-codex/gpt-6-sol");
	assert.equal(fallbackModel(list, {}, "anthropic", "opus", "worker"), "x/y");
	assert.equal(fallbackModel(list, {}, "anthropic", "opus", "explorer"), undefined);
});
