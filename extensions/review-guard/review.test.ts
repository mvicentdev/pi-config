// node --test extensions/review-guard/review.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { GO_REASON, mergesIntoDefault, PUBLISH_REASON, publishes, rebuild, ReviewState, runGit, verdictPasses } from "./review.ts";

// Un git de mentira: la rama de cada directorio, la rama por defecto del remoto y los remotos.
type Repo = { branch?: string; defaultBranch?: string; remotes?: string[] };
const fakeGit = (repos: Record<string, Repo>) => (dir: string, args: readonly string[]) => {
	const repo = repos[dir];
	if (!repo) return undefined;
	if (args.join(" ") === "symbolic-ref --short -q HEAD") return repo.branch;
	if (args.join(" ") === "symbolic-ref --short -q refs/remotes/origin/HEAD") return repo.defaultBranch && `origin/${repo.defaultBranch}`;
	if (args.join(" ") === "remote") return (repo.remotes ?? ["origin"]).join("\n");
	return undefined;
};

test("reconoce git push en cualquier forma", () => {
	for (const command of [
		"git push",
		"git push origin feat/x",
		"git push -u origin HEAD --force-with-lease",
		"/usr/bin/git push",
		"git -C /tmp/repo push",
		"git -C '/tmp/a repo' push origin main",
		"git -c core.sshCommand=ssh --no-pager push",
		"git --git-dir=/tmp/repo/.git push",
		"cd /tmp/repo && git push",
		"git commit -m 'fix' && git push",
		"npm test; git push",
		"npm test || git push",
		"(cd /tmp/repo && git push)",
		"GIT_SSH_COMMAND=ssh git push",
		"env GIT_TRACE=1 git push",
		"if true; then git push; fi",
		"echo done\ngit push",
		"echo $(git push)",
		"bash -c 'git push'",
		'sh -c "cd /tmp && git -C repo push"',
		"timeout 30 git push",
		"timeout -s KILL --kill-after=5 5m git push origin main",
		"nice git push",
		"nice -n 10 git push",
		"sudo git push",
		"sudo -u deploy git push",
		"sudo -u deploy timeout 30 nice -n 5 git push",
	]) {
		assert.equal(publishes(command), true, command);
	}
});

test("reconoce abrir una merge request o una pull request", () => {
	assert.equal(publishes("glab mr create --fill"), true);
	assert.equal(publishes("glab mr create -t 'feat: x' -d 'body'"), true);
	assert.equal(publishes("git push -u origin feat && glab mr create --fill"), true);
	assert.equal(publishes("gh pr create --fill"), true);
	assert.equal(publishes("gh pr new --title x"), true);
	assert.equal(publishes("gh -R o/r pr create --fill"), true);
	assert.equal(publishes("gh --repo o/r pr create"), true);
	assert.equal(publishes("glab -R o/r mr create --fill"), true);
	assert.equal(publishes("glab --repo o/r mr create"), true);
	assert.equal(publishes("timeout 60 glab -R o/r mr create"), true);
});

test("no confunde otras órdenes con publicar", () => {
	for (const command of [
		"git status",
		"git log --oneline -5",
		"git commit -m 'git push later'",
		'git commit -m "document git push and gh pr create"',
		"git stash push -m wip",
		"echo git push",
		"npm test",
		"glab mr list",
		"glab mr view 12",
		"gh pr view 3",
		"gh pr list",
		"git -C /tmp/repo status",
		"timeout 30 git status",
		"nice -n 10 npm test",
		"sudo -u deploy git fetch",
		"gh -R o/r pr list",
		"glab -R o/r mr view 12",
		"toString -x",
		"constructor git push",
		"hasOwnProperty --x git push",
		"__proto__ git push",
		"",
	]) {
		assert.equal(publishes(command), false, command);
	}
});

test("lee el veredicto que pasa solo en la primera línea", () => {
	assert.equal(verdictPasses("Verdict: pass"), true);
	assert.equal(verdictPasses("\n\nVerdict: pass\n\nSin hallazgos."), true);
	assert.equal(verdictPasses("**Verdict: pass**\n\n- Ran npm test: exit 0."), true);
	assert.equal(verdictPasses("**Verdict:** pass"), true);
	assert.equal(verdictPasses("  Verdict: pass  \nVerdict: fail"), true);
});

test("no toma por aprobado un fallo, un informe vacío ni uno sin veredicto claro", () => {
	assert.equal(verdictPasses("**Veredicto: fail.**\n\n1. /tmp/a.ts:3 rompe la regla."), false);
	assert.equal(verdictPasses("Verdict: fail"), false);
	assert.equal(verdictPasses("Veredicto: falla."), false);
	assert.equal(verdictPasses("Veredicto: no pasa."), false);
	assert.equal(verdictPasses("Verdict: does not pass"), false);
	assert.equal(verdictPasses("Verdict: not pass"), false);
	assert.equal(verdictPasses("Verdict: pass or fail, the prompt asks.\n\nVerdict: fail"), false);
	assert.equal(verdictPasses("No output."), false);
	assert.equal(verdictPasses(""), false);
	assert.equal(verdictPasses(undefined), false);
	assert.equal(verdictPasses("All checks pass."), false);
	assert.equal(verdictPasses("Verdict: the change looks fine"), false);
	assert.equal(verdictPasses("Verdict: pass with reservations"), false);
	assert.equal(verdictPasses("Verdict: pass, with conditions"), false);
	assert.equal(verdictPasses("Verdict: pass (one open blocker)"), false);
	assert.equal(verdictPasses("**Veredicto: pass.**"), false);
	assert.equal(verdictPasses("Veredicto: pasa."), false);
	assert.equal(verdictPasses("Verdict: PASS"), false);
	assert.equal(verdictPasses("## Verdict\n\npass"), false);
	assert.equal(verdictPasses("Findings: none.\n\nVerdict: pass"), false);
	assert.equal(verdictPasses("Agent completed in 2m (30 tool uses).\n\nVerdict: pass"), false);
});

test("solo una revisión que empezó después del último cambio lo cubre", () => {
	const state = new ReviewState();
	assert.equal(state.unreviewed(), false);
	state.change(10);
	assert.equal(state.unreviewed(), true);
	state.pass(5);
	assert.equal(state.unreviewed(), true);
	state.pass(11);
	assert.equal(state.unreviewed(), false);
	state.change(12);
	assert.equal(state.unreviewed(), true);
});

const call = (id: string, name: string, args: Record<string, unknown>, timestamp: number) => ({
	type: "message",
	message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }], timestamp },
});
const result = (id: string, toolName: string, timestamp: number, extra: Record<string, unknown> = {}) => ({
	type: "message",
	message: { role: "toolResult", toolCallId: id, toolName, content: [{ type: "text", text: "ok" }], isError: false, timestamp, ...extra },
});
const launchResult = (id: string, at: number, thread = "abc") =>
	result(id, "mcp__t3-code__delegate_task", at, { content: [{ type: "text", text: JSON.stringify({ childThreadId: `thread:delegated-task:${thread}` }) }] });
const record = (type: string, status: string, report: string | undefined, startedAt: number, completedAt: number) => ({
	type: "custom",
	customType: "subagents:record",
	data: { id: `${type}-${startedAt}`, type, status, result: report, startedAt, completedAt },
});

test("rehace el estado desde las entradas de la sesión", () => {
	assert.equal(rebuild([]).unreviewed(), false);
	const edited = [call("c1", "edit", { path: "a.md" }, 1), result("c1", "edit", 2)];
	assert.equal(rebuild(edited).unreviewed(), true);
	const reviewed = [...edited, record("verifier", "completed", "Verdict: pass", 3, 4)];
	assert.equal(rebuild(reviewed).unreviewed(), false);
	assert.equal(rebuild([...reviewed, record("worker", "completed", "done", 5, 6)]).unreviewed(), true);
	assert.equal(rebuild([...edited, record("verifier", "completed", "Verdict: fail", 3, 4)]).unreviewed(), true);
	assert.equal(rebuild([...edited, record("verifier", "error", "Verdict: pass", 3, 4)]).unreviewed(), true);
});

test("el estado rehecho cuenta lsp_fix con write y no una edición fallida", () => {
	assert.equal(rebuild([call("c1", "lsp_fix", { path: "a.ts", write: true }, 1), result("c1", "lsp_fix", 2)]).unreviewed(), true);
	assert.equal(rebuild([call("c1", "lsp_fix", { path: "a.ts" }, 1), result("c1", "lsp_fix", 2)]).unreviewed(), false);
	assert.equal(rebuild([call("c1", "write", { path: "a.ts" }, 1), result("c1", "write", 2, { isError: true })]).unreviewed(), false);
	assert.equal(rebuild([call("c1", "read", { path: "a.ts" }, 1), result("c1", "read", 2)]).unreviewed(), false);
});

test("el estado rehecho lee el resultado de un Agent en primer plano, también reanudado", () => {
	const edited = [call("c1", "edit", { path: "a.md" }, 1), result("c1", "edit", 2)];
	const verifier = (id: string, text: string, at: number) => [
		call(id, "Agent", { subagent_type: "verifier", prompt: "review" }, at),
		{
			type: "message",
			message: {
				role: "toolResult", toolCallId: id, toolName: "Agent", isError: false, timestamp: at + 10,
				content: [{ type: "text", text }],
				details: { subagentType: "verifier", status: "completed", durationMs: 5, agentId: "v1" },
			},
		},
	];
	// El Agent en primer plano antepone su cabecera y a veces una nota. El veredicto es la primera línea del informe.
	assert.equal(rebuild([...edited, ...verifier("c2", "Agent completed in 5ms (3 tool uses).\n\nVerdict: pass", 3)]).unreviewed(), false);
	assert.equal(
		rebuild([...edited, ...verifier("c2", 'Note: Unknown agent type "x".\n\nAgent completed in 5ms.\n\n**Verdict: pass**\n\nAgent completed in 1s.', 3)]).unreviewed(),
		false,
	);
	assert.equal(rebuild([...edited, ...verifier("c2", "Agent completed in 5ms.\n\nVerdict: pass with reservations", 3)]).unreviewed(), true);
	assert.equal(rebuild([...edited, ...verifier("c2", "Agent completed in 5ms.\n\nFindings.\n\nVerdict: pass", 3)]).unreviewed(), true);
	// Un agente reanudado devuelve el informe sin cabecera. Una línea posterior igual a la cabecera no cuenta.
	assert.equal(rebuild([...edited, ...verifier("c2", "Verdict: fail\n\nAgent completed in 1s.\n\nVerdict: pass", 3)]).unreviewed(), true);
	assert.equal(rebuild([...edited, ...verifier("c2", "Findings.\nAgent completed in 1s.\n\nVerdict: pass", 3)]).unreviewed(), true);
	// Una reanudación ignora subagent_type: details lleva el tipo real.
	const resumedWorker = [
		call("c3", "Agent", { subagent_type: "verifier", resume: "w1", prompt: "fix" }, 20),
		{
			type: "message",
			message: {
				role: "toolResult", toolCallId: "c3", toolName: "Agent", isError: false, timestamp: 30,
				content: [{ type: "text", text: "fixed" }],
				details: { subagentType: "worker", status: "completed", durationMs: 5, agentId: "w1" },
			},
		},
	];
	assert.equal(rebuild([...edited, ...verifier("c2", "Verdict: pass", 3), ...resumedWorker]).unreviewed(), true);
});

test("reconoce una fusión en la rama por defecto", () => {
	const git = fakeGit({
		"/repo": { branch: "main", defaultBranch: "main" },
		"/feature": { branch: "feat/x", defaultBranch: "main" },
		"/other": { branch: "develop", defaultBranch: "develop" },
		"/old": { branch: "master" },
	});
	for (const [command, cwd] of [
		["git merge --ff-only feat/x", "/repo"],
		["git merge --no-ff -m 'Merge feat' feat/x", "/repo"],
		["git status && git merge -q --ff-only feat/x 2>&1 | tail -1", "/repo"],
		["git checkout main && git merge feat/x", "/feature"],
		["git switch main; git merge --no-ff feat/x", "/feature"],
		["cd /other && git merge feat/y", "/repo"],
		["git -C /other merge --ff-only feat/y", "/feature"],
		["cd ../repo && git merge feat/x", "/feature"],
		["git merge feat/x", "/old"],
		["bash -c 'git merge feat/x'", "/repo"],
		["gh pr merge 3 --squash", "/feature"],
		["glab mr merge 12 --yes", "/feature"],
		["glab -R o/r mr merge 12 --auto-merge --yes", "/feature"],
	]) {
		assert.equal(mergesIntoDefault(command, cwd, git), true, `${command} en ${cwd}`);
	}
});

test("no toma por fusión en la rama por defecto las demás formas", () => {
	const git = fakeGit({
		"/repo": { branch: "main", defaultBranch: "main", remotes: ["origin", "upstream"] },
		"/feature": { branch: "feat/x", defaultBranch: "main" },
		"/integration": { branch: "feat/all", defaultBranch: "develop" },
		"/develop": { branch: "develop" },
	});
	for (const [command, cwd] of [
		["git merge --ff-only origin/main", "/repo"],
		["git merge -q --ff-only upstream/main", "/repo"],
		["git merge @{u}", "/repo"],
		["git merge", "/repo"],
		["git merge --abort", "/repo"],
		["git merge --continue", "/repo"],
		["git merge-base HEAD feat/x", "/repo"],
		["git merge-tree --write-tree main feat/x", "/repo"],
		["git commit -m 'git merge feat/x'", "/repo"],
		["echo git merge feat/x", "/repo"],
		["git merge main", "/feature"],
		["git merge -q --no-edit feat/a feat/b", "/integration"],
		["git -C /feature merge main", "/repo"],
		["git checkout feat/x && git merge main", "/repo"],
		["git merge feat/x", "/develop"],
		["git merge feat/x", "/nowhere"],
		["gh pr view 3", "/repo"],
		["glab mr merge --help", "/repo"],
		["glab mr list", "/repo"],
	]) {
		assert.equal(mergesIntoDefault(command, cwd, git), false, `${command} en ${cwd}`);
	}
});

test("lee la rama y los remotos de un repositorio de verdad", () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "review-guard-")));
	try {
		execFileSync("git", ["init", "-q", "-b", "main", root]);
		assert.equal(runGit(root, ["symbolic-ref", "--short", "-q", "HEAD"]), "main");
		assert.equal(mergesIntoDefault("git merge --ff-only feat/x", root), true);
		execFileSync("git", ["-C", root, "switch", "-q", "-c", "feat/x"]);
		assert.equal(mergesIntoDefault("git merge --ff-only main", root), false);
		assert.equal(runGit(join(root, "missing"), ["remote"]), undefined);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("publicar espera un mensaje del usuario posterior al último cambio", () => {
	const state = new ReviewState();
	assert.equal(state.awaitingGo(), false);
	state.speak(5);
	state.change(10);
	assert.equal(state.awaitingGo(), true);
	state.pass(11);
	assert.equal(state.awaitingGo(), true);
	state.speak(10);
	assert.equal(state.awaitingGo(), true);
	state.speak(12);
	assert.equal(state.awaitingGo(), false);
	// Un visto bueno anterior a una revisión que pasa sin cambios sigue valiendo.
	state.pass(13);
	assert.equal(state.awaitingGo(), false);
	state.change(14);
	assert.equal(state.awaitingGo(), true);
});

test("el estado rehecho lee los mensajes del usuario", () => {
	const user = (text: string, timestamp: number) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp } });
	const edited = [call("c1", "edit", { path: "a.md" }, 1), result("c1", "edit", 2)];
	const reviewed = [user("arregla", 0), ...edited, record("verifier", "completed", "Verdict: pass", 3, 4)];
	assert.equal(rebuild(reviewed).awaitingGo(), true);
	assert.equal(rebuild([...reviewed, user("Sip", 5)]).awaitingGo(), false);
	// Un aviso que Orca pega en la terminal o una notificación de tarea no es del usuario.
	const orca = "──── From: STRUCTWORKER_B265 (structworker_b265) (worker_done) ────\nSubject: Done";
	assert.equal(rebuild([...reviewed, user(orca, 5)]).awaitingGo(), true);
	assert.equal(rebuild([...reviewed, user("<task-notification>done</task-notification>", 5)]).awaitingGo(), true);
	assert.equal(rebuild([...edited, user("Ok. Subimos", 3), record("verifier", "completed", "Verdict: pass", 4, 5)]).awaitingGo(), false);
});

test("el estado rehecho repite los despertares de T3 Code como el estado vivo", () => {
	const user = (text: string, timestamp: number) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp } });
	const wake = (title: string, summary: string) => `Delegated task t1 (${title}) in child thread thread:delegated-task:abc [completed]:\n${summary}`;
	const delegate = (id: string, title: string, at: number) => [call(id, "mcp__t3-code__delegate_task", { title, task: "x" }, at), launchResult(id, at + 1)];
	const worker = [...delegate("d1", "worker: arreglar", 1), user(wake("worker: arreglar", "Hecho."), 3)];
	const verifier = [...delegate("d2", "verifier: revisar", 4), user(wake("verifier: revisar", "Verdict: pass"), 6)];
	const go = rebuild([...worker, ...verifier, user("sí", 7)]);
	assert.notEqual(go.changedAt, undefined);
	assert.equal(go.unreviewed(), false);
	assert.equal(go.awaitingGo(), false);
	// Un worker que acaba tras el verifier vuelve a bloquear, y un verifier sin lanzamiento no cuenta.
	assert.equal(rebuild([...worker, ...verifier, ...delegate("d3", "worker: otro", 8), user(wake("worker: otro", "Hecho."), 10), user("sí", 11)]).unreviewed(), true);
	assert.equal(rebuild([...worker, user(wake("verifier: revisar", "Verdict: pass"), 6)]).unreviewed(), true);
});

test("el estado rehecho no aprueba un despertar de verifier fallido ni con Verdict: fail", () => {
	const user = (text: string, timestamp: number) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp } });
	const wake = (status: string, summary: string) => `Delegated task t1 (verifier: revisar) in child thread thread:delegated-task:abc [${status}]:\n${summary}`;
	const edited = [call("e1", "edit", { path: "a.md" }, 1), result("e1", "edit", 2)];
	const launched = [...edited, call("d1", "mcp__t3-code__delegate_task", { title: "verifier: revisar", task: "x" }, 3), launchResult("d1", 4)];
	assert.equal(rebuild([...launched, user(wake("completed", "Verdict: pass"), 6)]).unreviewed(), false);
	assert.equal(rebuild([...launched, user(wake("failed", "Verdict: pass"), 6)]).unreviewed(), true);
	assert.equal(rebuild([...launched, user(wake("completed", "Verdict: fail"), 6)]).unreviewed(), true);
});

test("el estado rehecho aprueba un verifier reanudado tras un despertar interrumpido", () => {
	const user = (text: string, timestamp: number) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp } });
	const wake = (status: string, summary: string) => `Delegated task t1 (verifier: x) in child thread thread:delegated-task:abc [${status}]:\n${summary}`;
	const edited = [call("e1", "edit", { path: "a.md" }, 1), result("e1", "edit", 2)];
	const launched = [...edited, call("d1", "mcp__t3-code__delegate_task", { title: "verifier: x", task: "x" }, 3), launchResult("d1", 4)];
	const interrupted = [...launched, user(wake("interrupted", "Parado."), 5)];
	assert.equal(rebuild([...interrupted, user(wake("completed", "Verdict: pass"), 6)]).unreviewed(), false);
	assert.equal(rebuild([...interrupted, user(wake("completed", "Verdict: fail"), 6)]).unreviewed(), true);
	assert.equal(rebuild([...interrupted, user(wake("completed", "Sin veredicto"), 6)]).unreviewed(), true);
	// Un worker que acaba tras el inicio del verifier vuelve a dejar el cambio sin revisar.
	const worker = [call("d2", "mcp__t3-code__delegate_task", { title: "worker: y", task: "x" }, 7), launchResult("d2", 8)];
	const workerWake = `Delegated task t2 (worker: y) in child thread thread:delegated-task:def [completed]:\nHecho.`;
	assert.equal(rebuild([...interrupted, user(wake("completed", "Verdict: pass"), 6), ...worker, user(workerWake, 9)]).unreviewed(), true);
});

test("el estado rehecho casa cada despertar con el lanzamiento de su hilo, no con el del título", () => {
	const user = (text: string, timestamp: number) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp } });
	const wake = (thread: string, status: string, summary: string) => `Delegated task t1 (verifier: x) in child thread thread:delegated-task:${thread} [${status}]:\n${summary}`;
	const launch = (id: string, thread: string, at: number) => [call(id, "mcp__t3-code__delegate_task", { title: "verifier: x", task: "x" }, at), launchResult(id, at + 1, thread)];
	const edit = (id: string, at: number) => [call(id, "edit", { path: "a.md" }, at), result(id, "edit", at + 1)];
	// Un verifier abandonado no tapa el pase de otro con el mismo título lanzado después del cambio.
	assert.equal(rebuild([...launch("d1", "a", 1), ...edit("e1", 5), ...launch("d2", "b", 7), user(wake("b", "completed", "Verdict: pass"), 9)]).unreviewed(), false);
	// Un hilo reanudado no toma la hora de otro: el único verifier lanzado tras el cambio falló.
	const resumed = [...launch("d1", "a", 1), user(wake("a", "interrupted", "Parado."), 3), ...edit("e1", 5), ...launch("d2", "b", 7), user(wake("b", "completed", "Verdict: fail"), 9)];
	assert.equal(rebuild([...resumed, user(wake("a", "completed", "Verdict: pass"), 10)]).unreviewed(), true);
});

test("el estado rehecho no aprueba un cambio del mismo mensaje que lanza el verifier", () => {
	const user = (text: string, timestamp: number) => ({ type: "message", message: { role: "user", content: [{ type: "text", text }], timestamp } });
	const batch = {
		type: "message",
		message: {
			role: "assistant", timestamp: 1,
			content: [
				{ type: "toolCall", id: "e1", name: "edit", arguments: { path: "a.md" } },
				{ type: "toolCall", id: "d1", name: "mcp__t3-code__delegate_task", arguments: { title: "verifier: revisar", task: "x" } },
			],
		},
	};
	const wake = "Delegated task t1 (verifier: revisar) in child thread thread:delegated-task:abc [completed]:\nVerdict: pass";
	const state = rebuild([batch, result("e1", "edit", 3), launchResult("d1", 4), user(wake, 6)]);
	assert.equal(state.unreviewed(), true);
});

test("el aviso del visto bueno pide preguntar al usuario en dos frases en inglés", () => {
	assert.match(GO_REASON, /^Blocked before publishing:/);
	assert.match(GO_REASON, /user/);
	assert.equal(GO_REASON.split(/(?<=\.)\s+/).length, 2);
});

test("el aviso pide un verifier nuevo en una o dos frases en inglés", () => {
	assert.match(PUBLISH_REASON, /fresh `verifier`/);
	assert.ok(PUBLISH_REASON.split(/(?<=\.)\s+/).length <= 2);
});
