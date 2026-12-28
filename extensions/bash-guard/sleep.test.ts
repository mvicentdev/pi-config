import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { test } from "node:test";
import bashGuard from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

// Un pi de mentira que guarda lo que la extensión registra.
function bash(command: string) {
	const handlers = new Map();
	bashGuard({ on: (name: string, fn: unknown) => handlers.set(name, fn) } as never);
	return handlers.get("tool_call")({ toolName: "bash", input: { command } }, { cwd: tmpdir() });
}
const passes = (command: string) => assert.equal(bash(command), undefined, command);
const blocks = (command: string) => assert.equal(bash(command)?.block, true, command);

test("bloquea un sleep de 60 s o más fuera de un bucle", () => {
	blocks("sleep 60");
	blocks("sleep 240; gh run view 123 | tail -5");
	blocks("cd /tmp/x && sleep 90 && git status");
	blocks("npm test > /tmp/t.log 2>&1 &\nsleep 120\ntail -3 /tmp/t.log");
	blocks("sleep 100; node server.js &");
	blocks("sleep 2m");
	blocks("sleep 0.5h");
	blocks("sleep 30 30");
	blocks("sleep 1m 5s");
	blocks("sleep 1d");
	blocks('sleep "90"');
	blocks("LC_ALL=C /bin/sleep 61 2>/dev/null");
	blocks("(sleep 100; echo ok)");
	blocks("{ sleep 100; } > /tmp/x");
	blocks("out=$(sleep 100; echo ok)");
	blocks("if [ -f a ]; then sleep 90; fi");
	blocks("for f in a b; do echo $f; done; sleep 90");
	blocks("case $x in a) sleep 90;; esac");
	blocks("# don't wait\nsleep 90\necho 'done'");
	blocks("cat <<'EOF' > /tmp/a\nx\nEOF\nsleep 90");
	blocks("sleep 45 && \\\n  sleep 75");
});

test("el aviso del sleep dice qué hacer en su lugar, con un bucle que funciona y pasa el guard", () => {
	const { reason } = bash("sleep 300 && tail log");
	assert.match(reason, /^Blocked before running: no part of this command ran\. /);
	assert.match(reason, /Run the command itself in the foreground, with a `timeout`/);
	assert.match(reason, /checks every 2 s and has a limit/);
	const loop = reason.match(/`(for i in .*; done)`/)?.[1] as string;
	passes(loop.replace("PID", "4242"));
	// El bucle del aviso, tal cual, espera a un proceso real de 1 s y vuelve.
	const start = Date.now();
	execFileSync("/bin/bash", ["-c", `sleep 1 >/dev/null & ${loop.replace("PID", "$!")}; ! kill -0 $! 2>/dev/null`]);
	assert.ok(Date.now() - start < 10_000);
});

test("deja pasar la espera corta, en bucle, variable o desenganchada, y la palabra sleep", () => {
	passes("sleep 59");
	passes("sleep 5 2>&1; sleep 45; sleep 0.9m");
	passes("for i in $(seq 90); do curl -sf localhost && break; sleep 60; done");
	passes("while true; do\n  gh run view 1 && break\n  sleep 120\ndone");
	passes("until [ -f /tmp/x ]; do sleep 90; done; cat /tmp/x");
	passes("for ((i=0; i<3; i++)); do (sleep 90); done");
	passes("while read -r line; do if [ -n \"$line\" ]; then sleep 90; fi; done < /tmp/list");
	passes("sleep $WAIT");
	passes('sleep "${WAIT}"');
	passes("sleep $((60 * 5))");
	passes("sleep $(cat /tmp/wait)");
	passes("sleep 300 &");
	passes("sleep 300 > /dev/null 2>&1 & echo $!");
	passes("sleep 300 && kill 42 &\nnpm test");
	passes("(sleep 300; kill 42) &");
	passes("{ sleep 300; kill 42; } &>/dev/null &");
	passes("nohup sleep 300 > /tmp/x &");
	passes("nohup sh -c 'sleep 300; echo' &");
	passes('echo "sleep 300"');
	passes("git commit -m 'fix: drop the sleep 300'");
	passes('git commit -m "$(cat <<\'EOF\'\nsleep 300\nEOF\n)"');
	passes("cat > /tmp/w.sh <<'EOF'\nsleep 300\nEOF");
	passes("echo ok # then sleep 300");
	passes("bash sleep 300.sh");
	passes("./scripts/sleep-300 && ls sleep 300");
	passes("ssh host 'sleep 300'");
	passes("docker exec api sleep 300");
});
