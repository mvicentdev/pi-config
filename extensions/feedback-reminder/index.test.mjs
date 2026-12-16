// node --test extensions/feedback-reminder/index.test.mjs
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import feedbackReminder, { FEEDBACK, REMINDER } from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

// Un pi de mentira que guarda lo que la extensión registra.
function loadExtension() {
	const handlers = new Map();
	feedbackReminder({ on: (name, handler) => handlers.set(name, handler) });
	return handlers;
}

test("añade FEEDBACK.md al prompt de sistema sin perder el original", () => {
	const result = loadExtension().get("before_agent_start")({ systemPrompt: "Prompt base" });
	assert.equal(result.systemPrompt, `Prompt base\n\n${FEEDBACK}`);
});

test("el prompt de sistema lleva la línea de un hecho por frase tras la de cada hecho una vez", () => {
	const result = loadExtension().get("before_agent_start")({ systemPrompt: "Prompt base" });
	const once = "- Give each needed fact once. Cut each sentence that restates an earlier one or a value a block shows.\n";
	const line =
		"- Each sentence states one fact. A second fact shares it only as the reason, the condition, the consequence or the contrast of the first.\n";
	assert.ok(result.systemPrompt.includes(once + line));
});

test("el recordatorio nombra un hecho por frase", () => {
	assert.ok(REMINDER.includes("each fact once, one fact per sentence, plain words,"));
});

test("resuelve {dir} a un directorio real que contiene CODE-ANSWERS.md", () => {
	assert.ok(!FEEDBACK.includes("{dir}"));
	const [, directory] = FEEDBACK.match(/`([^`]+)\/CODE-ANSWERS\.md`/) ?? [];
	assert.ok(directory, "FEEDBACK.md cita CODE-ANSWERS.md");
	assert.ok(existsSync(join(directory, "CODE-ANSWERS.md")));
});

test("añade el recordatorio una vez a cada mensaje del usuario", () => {
	const messages = [
		{ role: "user", content: "hola" },
		{ role: "assistant", content: [{ type: "text", text: "respuesta" }] },
		{ role: "user", content: [{ type: "text", text: "otra cosa" }] },
	];
	const result = loadExtension().get("context")({ messages });
	assert.equal(result.messages[0].content, `hola\n\n${REMINDER}`);
	assert.deepEqual(result.messages[1].content, [{ type: "text", text: "respuesta" }]);
	assert.deepEqual(result.messages[2].content, [
		{ type: "text", text: "otra cosa" },
		{ type: "text", text: REMINDER },
	]);
});

test("mantiene idéntico el prefijo de los mensajes anteriores entre turnos", () => {
	const context = loadExtension().get("context");
	const turn = (messages) => structuredClone(context({ messages: structuredClone(messages) }).messages);
	const first = [{ role: "user", content: "uno" }];
	const second = [...first, { role: "assistant", content: "dos" }, { role: "user", content: "tres" }];
	assert.deepEqual(turn(second).slice(0, 1), turn(first));
});

test("en un hilo hijo de T3 no añade nada, para que el informe pase tal cual", () => {
	process.env.T3CODE_THREAD_ID = "thread:delegated-task:abc";
	try {
		const handlers = loadExtension();
		const prompt = handlers.get("before_agent_start")?.({ systemPrompt: "Prompt base" });
		assert.ok(prompt === undefined || prompt.systemPrompt === "Prompt base");
		const messages = [{ role: "user", content: "hola" }];
		const result = handlers.get("context")?.({ messages });
		assert.ok(result === undefined || result.messages[0].content === "hola");
	} finally {
		delete process.env.T3CODE_THREAD_ID;
	}
});

test("en el hilo padre de T3 sigue añadiendo el prompt y el recordatorio", () => {
	process.env.T3CODE_THREAD_ID = "5b1d6c1e-0000-4000-8000-000000000000";
	try {
		const handlers = loadExtension();
		assert.equal(handlers.get("before_agent_start")({ systemPrompt: "Base" }).systemPrompt, `Base\n\n${FEEDBACK}`);
	} finally {
		delete process.env.T3CODE_THREAD_ID;
	}
});
