// node --test extensions/git-guard/guard.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { gitReason } from "./guard.ts";

const blocked = [
	"git stash",
	"git stash -u",
	"git stash push -m wip",
	"git stash pop",
	"git stash apply",
	"git stash drop",
	"git stash clear",
	"git stash save wip",
	"git reset --hard",
	"git reset --hard HEAD~1",
	"git clean -f",
	"git clean -fd",
	"git clean -xdf",
	"git clean --force",
	"git checkout -- src/a.ts",
	"git checkout HEAD -- src/a.ts",
	"git checkout .",
	"git restore src/a.ts",
	"git restore .",
	"git restore --staged --worktree x",
	"git push --force",
	"git push -f origin main",
	"git push -uf origin main",
	"git push origin +main",
	"git branch -D x",
	"git branch -df x",
	"git worktree remove --force p",
	"git worktree remove -f p",
	// compuestos, -C, opciones globales y prefijos de entorno
	"cd /repo && git stash",
	"npm test; git reset --hard",
	"echo ok | git clean -f",
	"git -C /tmp/wt stash",
	"git -c core.editor=true --no-pager reset --hard",
	"GIT_DIR=/x LC_ALL=C git push --force",
	"/usr/bin/git branch -D x",
	"for b in a b; do git branch -D $b; done",
	"git stash\ngit status",
];

const allowed = [
	"git stash list",
	"git stash show -p",
	"git -C /tmp/wt stash list",
	"git restore --staged x",
	"git restore -S x",
	"git push --force-with-lease",
	"git push --force-with-lease=main origin main",
	"git push origin main",
	"git branch -d x",
	"git branch -a",
	"git worktree remove p",
	"git worktree list",
	"git reset --soft HEAD~1",
	"git reset HEAD x",
	"git clean -n",
	"git clean -nfd",
	"git checkout main",
	"git checkout -b feat/x",
	"git switch -c x",
	"git status && git log --oneline | head",
	'git commit -m "git stash; git reset --hard"',
	"echo git stash",
	"git revert abc123",
];

test("bloquea cada forma destructiva", () => {
	for (const command of blocked) assert.match(gitReason(command) ?? "", /^Blocked before running: no part of this command ran\./, command);
});

test("deja pasar las formas seguras y el cierre del bucle principal", () => {
	for (const command of allowed) assert.equal(gitReason(command), null, command);
});

test("el aviso nombra una alternativa segura", () => {
	assert.match(gitReason("git stash")!, /Commit to a branch/);
	assert.match(gitReason("git reset --hard")!, /git revert/);
	assert.match(gitReason("git push -f")!, /--force-with-lease/);
	assert.match(gitReason("git branch -D x")!, /git branch -d/);
	assert.match(gitReason("git worktree remove -f p")!, /without --force/);
});
