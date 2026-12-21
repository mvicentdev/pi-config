// node --test extensions/work-state/index.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import workState, { parseGit, view } from "./index.ts";

const kinds = (command: string) => parseGit(command, "/r").map((e) => [e.kind, e.path ?? e.branch]);

test("cada orden de git que se apunta", () => {
	assert.deepEqual(kinds("git worktree add ../wt -b feat/x"), [["worktree_add", "/wt"], ["branch_add", "feat/x"]]);
	assert.deepEqual(kinds("git -C /otro worktree remove --force /otro/wt"), [["worktree_remove", "/otro/wt"]]);
	assert.deepEqual(kinds("git branch feat/y"), [["branch_add", "feat/y"]]);
	assert.deepEqual(kinds("git branch -D feat/y"), [["branch_remove", "feat/y"]]);
	assert.deepEqual(kinds("git checkout -b a && git switch -c b"), [["branch_add", "a"], ["branch_add", "b"]]);
	assert.deepEqual(kinds('git commit -m "x; y" && git merge main; git push -u origin a'), [["commit", undefined], ["merge", undefined], ["push", undefined]]);
	assert.deepEqual(kinds("git -c foo=bar commit -m x"), [["commit", undefined]]);
	assert.deepEqual(kinds("git status && git branch --list && git checkout main && ls"), []);
});

function session(opts: { child?: boolean } = {}) {
	const dir = mkdtempSync(join(tmpdir(), "work-state-"));
	process.env.PI_WORK_STATE_DIR = dir;
	if (opts.child) process.env.T3CODE_THREAD_ID = "thread:delegated-task:1";
	else delete process.env.T3CODE_THREAD_ID;
	const handlers = new Map<string, (...a: any[]) => any>();
	workState({ on: (name: string, fn: never) => handlers.set(name, fn) } as never);
	const ctx = { cwd: "/r", sessionManager: { getSessionId: () => "s1" } };
	let n = 0;
	return {
		ledger: join(dir, "s1.jsonl"),
		call(toolName: string, args: unknown, result: unknown = { content: [{ type: "text", text: "ok" }] }, isError = false) {
			const toolCallId = `c${n++}`;
			handlers.get("tool_execution_start")?.({ toolCallId, toolName, args }, ctx);
			handlers.get("tool_execution_end")?.({ toolCallId, toolName, result, isError, durationMs: 1 }, ctx);
		},
		compact: () => handlers.get("session_compact")?.({}, ctx),
		turn: () => handlers.get("before_agent_start")?.({}, ctx),
	};
}

test("el resumen separa worktrees abiertos de quitados y sale una sola vez tras compactar", () => {
	const s = session();
	const bash = (command: string, isError = false) => s.call("bash", { command }, { content: [{ type: "text", text: isError ? "Command exited with code 1" : "ok" }] }, isError);
	bash("git worktree add ../a -b feat/a");
	bash("git worktree add ../b");
	bash("git worktree remove ../b");
	bash("git commit -m x");
	bash("git push origin feat/a", true);
	s.call("Agent", { description: "revisar", subagent_type: "verifier" }, { content: [{ type: "text", text: "Agent ID: ag-7\nType: verifier" }] });
	s.call("mcp__t3-code__delegate_task", { title: "worker: hacer" }, { content: [{ type: "text", text: '{"threadId":"th-9"}' }] });
	assert.equal(s.turn(), undefined, "sin compactar no se inyecta nada");
	s.compact();
	const out = s.turn().message;
	assert.equal(out.display, false);
	assert.match(out.content, /Open worktrees: .*\ba\b/);
	assert.doesNotMatch(out.content, /Open worktrees: .*\bb\b/);
	assert.match(out.content, /Open branches: feat\/a/);
	assert.match(out.content, /Subagents launched: 2.*ag-7.*th-9/);
	assert.match(out.content, /Last push: .* exit 1/);
	assert.ok(out.content.includes(s.ledger));
	assert.ok(out.content.split(/\s+/).length < 150);
	assert.equal(s.turn(), undefined, "una sola vez");
});

test("el resumen cabe en 150 palabras con un registro grande", () => {
	const entries = Array.from({ length: 60 }, (_, i) => [{ kind: "worktree_add", path: `/x/wt${i}` }, { kind: "branch_add", branch: `feat/${i}` }, { kind: "subagent", role: "worker", title: "una tarea larga de verdad", id: `id-${i}` }]).flat();
	assert.ok(view(entries as never, "/home/u/.local/state/pi-work/s1.jsonl").split(/\s+/).length < 150);
});

test("un fallo de escritura no lanza, y un hilo hijo no apunta nada", () => {
	const s = session();
	process.env.PI_WORK_STATE_DIR = "/dev/null/no";
	assert.doesNotThrow(() => s.call("bash", { command: "git commit -m x" }));
	assert.doesNotThrow(() => (s.compact(), s.turn()));
	const child = session({ child: true });
	child.call("bash", { command: "git commit -m x" });
	assert.throws(() => readFileSync(child.ledger));
	delete process.env.T3CODE_THREAD_ID;
});
