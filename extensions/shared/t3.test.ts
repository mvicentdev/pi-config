// node --test extensions/shared/t3.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { markedRole, parseWake, roleMarker, THREAD_ROLES, threadRole } from "./t3.ts";

test("el título lleva el rol con cualquier caja y espacios alrededor de los dos puntos", () => {
	assert.deepEqual(THREAD_ROLES, ["explorer", "researcher", "verifier", "worker"]);
	for (const [title, role] of [
		["explorer: mirar", "explorer"],
		["Explorer:x", "explorer"],
		["  VERIFIER :  y", "verifier"],
		["worker :  z", "worker"],
		["Researcher : docs (v2)", "researcher"],
	]) assert.equal(threadRole(title), role, title);
	for (const title of [undefined, 3, "", "Explorar el repo", "reviewer: x", "explorers: x", "x explorer: y"])
		assert.equal(threadRole(title), undefined, String(title));
});

test("la marca de rol vuelve del texto de T3 sin ambigüedad", () => {
	assert.equal(roleMarker("worker"), "[pi-role: worker]");
	const prompt = `[T3 Code: the agent in T3 thread "x" sent this message, not the user.]\n\nAct as the research sub-agent.\n\n${roleMarker("explorer")}\n\nLee [pi-role: worker] aquí.`;
	assert.equal(markedRole(prompt), "explorer");
	assert.equal(markedRole("Sin marca"), undefined);
	assert.equal(markedRole("Mira [pi-role: explorer] en línea"), undefined);
	assert.equal(markedRole("[pi-role: root]"), undefined);
	assert.equal(markedRole(undefined), undefined);
});

test("parseWake lee la forma nueva de T3 (sin taskId) y la vieja", () => {
	const thread = "thread:delegated-task:command%3Amcp%3A89db63e4-4248-457f-8243-13df9342bdd2%3Adelegate-task%3Aacc2323e-c5be-417a-9710-73233309523c";
	assert.deepEqual(parseWake(`Delegated task "verifier: corrección de la ronda 6 en el control de publicación" [completed] in child thread ${thread} (…523c):\nVerdict: pass`), {
		title: "verifier: corrección de la ronda 6 en el control de publicación",
		status: "completed",
		childThreadId: thread,
		summary: "Verdict: pass",
	});
	// Sin muestra real con comillas, paréntesis o [failed]: formas inventadas con el mismo formato.
	assert.deepEqual(parseWake('Delegated task "worker: usa "x" y (z)" [failed] in child thread thread:delegated-task:a (…a):\n429 error\nmás'), {
		title: 'worker: usa "x" y (z)',
		status: "failed",
		childThreadId: "thread:delegated-task:a",
		summary: "429 error\nmás",
	});
	assert.deepEqual(parseWake("Delegated task node:t1 (worker: a (b)) in child thread thread:delegated-task:a [completed]:\nHecho."), {
		taskId: "node:t1",
		title: "worker: a (b)",
		childThreadId: "thread:delegated-task:a",
		status: "completed",
		summary: "Hecho.",
	});
	assert.equal(parseWake("Delegated task sin forma"), undefined);
});
