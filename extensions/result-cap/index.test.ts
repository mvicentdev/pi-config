// node --test extensions/result-cap/index.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { WORD_CAP } from "../shared/result-cap.ts";
import resultCap from "./index.ts";

const handlers = new Map<string, (event: any) => any>();
resultCap({ on: (name: string, fn: never) => handlers.set(name, fn) } as never);

const words = (n: number, tag = "w") => Array.from({ length: n }, (_, i) => `${tag}${i}`).join(" ");
const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
const toolResult = (toolName: string, text: string) => handlers.get("tool_result")!({ toolName, content: [{ type: "text", text }] })?.content?.[0].text as string | undefined;
const pathOf = (text: string) => /Full text: (\S+)/.exec(text)![1];

test("un resultado largo de Agent se corta y su texto entero queda en un fichero", () => {
	const full = `Verdict: pass\n${words(WORD_CAP * 2)}`;
	const out = toolResult("Agent", full)!;
	assert.ok(count(out) < WORD_CAP + 30);
	assert.match(out, /^Verdict: pass\nw0 w1 /);
	assert.equal(readFileSync(pathOf(out), "utf8"), full);
});

test("get_subagent_result y task_status también se cortan", () => {
	for (const name of ["get_subagent_result", "t3__task_status"]) assert.match(toolResult(name, words(WORD_CAP + 1))!, /Full text: /);
});

test("la línea Verdict que quedaba fuera del corte se conserva", () => {
	const out = toolResult("Agent", `${words(WORD_CAP * 2)}\nVerdict: fail\n${words(50, "z")}`)!;
	assert.match(out, /^Verdict: fail$/m);
});

test("un resultado corto queda igual", () => {
	assert.equal(toolResult("Agent", words(WORD_CAP)), undefined);
});

test("otra herramienta no se toca", () => {
	assert.equal(toolResult("read", words(WORD_CAP * 2)), undefined);
});

test("el despertar de un hilo hijo T3 se corta y deja su cabecera", () => {
	const head = "Delegated task t1 (verifier: x) in child thread c1 [completed]:\n";
	const full = `${head}Verdict: pass\n${words(WORD_CAP * 2)}`;
	const out = handlers.get("input")!({ text: full, source: "rpc" }).text as string;
	assert.ok(out.startsWith(`${head}Verdict: pass\n`));
	assert.equal(readFileSync(pathOf(out), "utf8"), full);
});

test("el despertar de la forma nueva de T3 se corta y deja la línea Verdict:", () => {
	const head = 'Delegated task "verifier: x" [completed] in child thread thread:delegated-task:c1 (…c1):\n';
	const full = `${head}${words(WORD_CAP * 2)}\nVerdict: pass`;
	const out = handlers.get("input")!({ text: full, source: "rpc" }).text as string;
	assert.ok(out.startsWith(head));
	assert.match(out, /\nVerdict: pass\n/);
	assert.equal(readFileSync(pathOf(out), "utf8"), full);
});

test("un mensaje normal del usuario, largo o corto, no se toca", () => {
	assert.deepEqual(handlers.get("input")!({ text: words(WORD_CAP * 2), source: "interactive" }), { action: "continue" });
	assert.deepEqual(handlers.get("input")!({ text: "Delegated task t1 (x) in child thread c1 [completed]:\nok", source: "rpc" }), { action: "continue" });
});
