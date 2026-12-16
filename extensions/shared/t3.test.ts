// node --test extensions/shared/t3.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { markedRole, roleMarker, THREAD_ROLES, threadRole } from "./t3.ts";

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
