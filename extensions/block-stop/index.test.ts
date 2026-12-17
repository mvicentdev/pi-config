// node --test extensions/block-stop/index.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import blockStop from "./index.ts";

// Un pi de mentira. Cada llamada pasa por start y end como en agent-loop: una bloqueada acaba sin durationMs.
function session() {
	const handlers = new Map<string, (event: any) => any>();
	blockStop({ on: (name: string, fn: never) => handlers.set(name, fn) } as never);
	const messages: any[] = [];
	let n = 0;
	return {
		newTurn: () => handlers.get("before_agent_start")!({}),
		call(toolName: string, args: unknown, blocked: boolean) {
			const toolCallId = `c${n++}`;
			handlers.get("tool_execution_start")!({ toolCallId, toolName, args });
			handlers.get("tool_execution_end")!({ toolCallId, toolName, isError: blocked, ...(blocked ? {} : { durationMs: 1 }) });
			messages.push({ role: "toolResult", toolCallId, content: [{ type: "text", text: "result" }] });
			return toolCallId;
		},
		// Lo que el modelo lee de ese resultado en su siguiente llamada.
		text: (id: string) => (handlers.get("context")!({ messages })?.messages ?? messages).find((m: any) => m.toolCallId === id).content.map((c: any) => c.text).join("\n"),
	};
}
const STOP = /^Stop\. /m;

test("el tercer bloqueo seguido lleva el aviso de parar", () => {
	const s = session();
	const ids = [s.call("bash", { command: "cat a" }, true), s.call("bash", { command: "python3 -c a" }, true), s.call("read", { path: "a" }, true)];
	assert.doesNotMatch(s.text(ids[0]), STOP);
	assert.doesNotMatch(s.text(ids[1]), STOP);
	assert.match(s.text(ids[2]), STOP);
});

test("una llamada que sale bien reinicia la cuenta", () => {
	const s = session();
	s.call("bash", { command: "cat a" }, true);
	s.call("bash", { command: "cat b" }, true);
	s.call("grep", { pattern: "x" }, false);
	assert.doesNotMatch(s.text(s.call("bash", { command: "cat c" }, true)), STOP);
});

test("tres llamadas idénticas seguidas llevan el aviso", () => {
	const s = session();
	s.call("read", { path: "a" }, false);
	s.call("read", { path: "a" }, false);
	assert.match(s.text(s.call("read", { path: "a" }, false)), STOP);
});

test("tres llamadas de la misma herramienta con otra entrada no lo llevan", () => {
	const s = session();
	s.call("read", { path: "a" }, false);
	s.call("read", { path: "b" }, false);
	assert.doesNotMatch(s.text(s.call("read", { path: "c" }, false)), STOP);
});

test("un mensaje nuevo del usuario reinicia las cuentas", () => {
	const s = session();
	s.call("bash", { command: "cat a" }, true);
	s.call("bash", { command: "cat b" }, true);
	s.newTurn();
	assert.doesNotMatch(s.text(s.call("bash", { command: "cat c" }, true)), STOP);
	s.call("read", { path: "a" }, false);
	s.call("read", { path: "a" }, false);
	s.newTurn();
	assert.doesNotMatch(s.text(s.call("read", { path: "a" }, false)), STOP);
});
