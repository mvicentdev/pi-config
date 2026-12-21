// node --test vendor/pi-subagents/test/run-test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { withFallback } from "../src/fallback.ts";

// El texto real de un 429 del proveedor, tal como lo guarda una sesión de pi.
const REAL_429 = `429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account's rate limit. Please try again later."},"request_id":"req_011CheisNHY6KBLGqnzeNvFw"}`;
const OVERLOADED = `{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}`;

const A = { provider: "anthropic", id: "opus" } as never;
const B = { provider: "openai-codex", id: "gpt-6-sol" } as never;

// Un `run` que contesta con cada resultado de `outcomes` y apunta el modelo con que lo llamaron.
function runner(...outcomes: { status: string; error?: string; result?: string; toolUses?: number }[]) {
	const models: unknown[] = [];
	const run = async (model?: unknown) => {
		models.push(model);
		return { id: `id${models.length}`, record: { toolUses: 0, ...outcomes.shift() } as never };
	};
	return { run, models };
}

test("un 429 se reintenta una vez con el modelo de reserva y lo dice en una línea", async () => {
	const { run, models } = runner({ status: "error", error: REAL_429 }, { status: "completed", result: "ok" });
	const out = await withFallback(run, A, B);
	assert.deepEqual(models, [A, B]);
	assert.equal(out.id, "id2");
	assert.match(out.note!, /^[^\n]*openai-codex\/gpt-6-sol[^\n]*anthropic\/opus[^\n]*429[^\n]*$/);
});

test("overloaded también cuenta como límite", async () => {
	const { run, models } = runner({ status: "error", error: OVERLOADED }, { status: "completed" });
	await withFallback(run, A, B);
	assert.equal(models.length, 2);
});

test("un segundo 429 falla con los dos modelos nombrados y no reintenta más", async () => {
	const { run, models } = runner({ status: "error", error: REAL_429 }, { status: "error", error: REAL_429 }, { status: "completed" });
	const out = await withFallback(run, A, B);
	assert.equal(models.length, 2);
	assert.equal(out.record.status, "error");
	assert.match(out.record.error!, /anthropic\/opus.*openai-codex\/gpt-6-sol.*429/s);
});

test("otro error no se reintenta", async () => {
	const { run, models } = runner({ status: "error", error: "ENOSPC: no space left on device" }, { status: "completed" });
	const out = await withFallback(run, A, B);
	assert.deepEqual(models, [A]);
	assert.equal(out.record.error, "ENOSPC: no space left on device");
	assert.equal(out.note, undefined);
});

test("sin modelo de reserva, o con resultado ya producido, no se reintenta", async () => {
	for (const [fallback, result] of [[undefined, ""], [B, "parcial"]] as const) {
		const { run, models } = runner({ status: "error", error: REAL_429, result }, { status: "completed" });
		await withFallback(run, A, fallback);
		assert.equal(models.length, 1);
	}
});

test("un 429 tras una llamada a herramienta no se reintenta: el error pasa tal cual", async () => {
	const { run, models } = runner({ status: "error", error: REAL_429, result: "", toolUses: 1 }, { status: "completed" });
	const out = await withFallback(run, A, B);
	assert.deepEqual(models, [A]);
	assert.equal(out.record.error, REAL_429);
});

test("un 429 suelto en otro texto no es un límite de uso", async () => {
	const { run, models } = runner({ status: "error", error: "line 429: syntax error", toolUses: 0 }, { status: "completed" });
	await withFallback(run, A, B);
	assert.equal(models.length, 1);
});
