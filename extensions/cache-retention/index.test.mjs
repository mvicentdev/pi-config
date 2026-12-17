// node --test extensions/cache-retention/index.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import { runInChildSessionContext } from "../../vendor/pi-subagents/src/child-context.ts";
import cacheRetention from "./index.ts";

const original = process.env.PI_CACHE_RETENTION;
const originalThread = process.env.T3CODE_THREAD_ID;
beforeEach(() => {
	delete process.env.PI_CACHE_RETENTION;
	delete process.env.T3CODE_THREAD_ID;
});
afterEach(() => {
	if (originalThread === undefined) delete process.env.T3CODE_THREAD_ID;
	else process.env.T3CODE_THREAD_ID = originalThread;
	if (original === undefined) delete process.env.PI_CACHE_RETENTION;
	else process.env.PI_CACHE_RETENTION = original;
});

const anthropic = { api: "anthropic-messages", provider: "anthropic" };
// Lo que pi-ai arma con PI_CACHE_RETENTION=long para un modelo que admite 1 hora.
const long = () => ({
	system: [{ type: "text", text: "s", cache_control: { type: "ephemeral", ttl: "1h" } }],
	messages: [{ role: "user", content: [{ type: "text", text: "hi", cache_control: { type: "ephemeral", ttl: "1h" } }] }, { role: "user", content: "plain" }],
	tools: [{ name: "t", cache_control: { type: "ephemeral", ttl: "1h" } }, { name: "u" }],
});
const short = () => JSON.parse(JSON.stringify(long(), (key, value) => (key === "ttl" ? undefined : value)));
// Carga la extensión y devuelve lo que responde a la petición.
const request = (body, model) => {
	let handler;
	cacheRetention({ on: (event, fn) => event === "before_provider_request" && (handler = fn) });
	return handler({ payload: body }, { model }) ?? body;
};

test("la caché larga la sigue pidiendo pi con el entorno, que ven el calentador y el asesor", () => {
	cacheRetention({ on() {} });
	assert.equal(process.env.PI_CACHE_RETENTION, "long");
	process.env.PI_CACHE_RETENTION = "short";
	cacheRetention({ on() {} });
	assert.equal(process.env.PI_CACHE_RETENTION, "short");
});

test("bucle principal: la petición a Anthropic conserva ttl 1h", () => {
	assert.deepEqual(request(long(), anthropic), long());
});

test("subagente: la petición a Anthropic sale sin ttl (5 minutos)", async () => {
	const out = await runInChildSessionContext(async () => request(long(), anthropic));
	assert.deepEqual(out, short());
	assert.equal(out.system[0].cache_control.type, "ephemeral");
});

test("hilo hijo de T3 Code: la petición sale sin ttl, y el hilo padre conserva 1h", () => {
	process.env.T3CODE_THREAD_ID = "thread:delegated-task:x";
	assert.deepEqual(request(long(), anthropic), short());
	process.env.T3CODE_THREAD_ID = "thread:main";
	assert.deepEqual(request(long(), anthropic), long());
});

test("subagente anidado y tras esperas asíncronas: sin ttl", async () => {
	const out = await runInChildSessionContext(async () => {
		await new Promise((resolve) => setTimeout(resolve, 5));
		return runInChildSessionContext(async () => {
			await new Promise((resolve) => setImmediate(resolve));
			return request(long(), anthropic);
		});
	});
	assert.deepEqual(out, short());
});

test("lo que no es de Anthropic queda igual, también en un subagente", async () => {
	const model = { api: "openai-completions", provider: "openai" };
	assert.deepEqual(await runInChildSessionContext(async () => request(long(), model)), long());
	assert.deepEqual(await runInChildSessionContext(async () => request(long(), undefined)), long());
});

// El contexto de subagente debe cubrir session.prompt, porque ahí corre la petición.
test("todo session.prompt de pi-subagents corre dentro de runInChildSessionContext", () => {
	for (const file of ["agent-runner.ts", "mention-clone.ts"]) {
		const calls = readFileSync(`vendor/pi-subagents/src/${file}`, "utf8").split("\n").filter((line) => /session!?\.prompt\(/.test(line));
		assert.ok(calls.length > 0, file);
		for (const line of calls) assert.match(line, /runInChildSessionContext\(/, `${file}: ${line.trim()}`);
	}
});
