import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { fileCommand } from "./guard.ts";
import bashGuard from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");

const root = realpathSync(mkdtempSync(join(tmpdir(), "bash-guard-")));
mkdirSync(join(root, "repo", ".git"), { recursive: true });
after(() => rmSync(root, { recursive: true, force: true }));
const ctx = { cwd: join(root, "repo") };

// Un pi de mentira que guarda lo que la extensión registra.
function handler(event: string) {
	const handlers = new Map();
	bashGuard({ on: (name: string, fn: unknown) => handlers.set(name, fn) } as never);
	return handlers.get(event);
}
const toolCall = () => handler("tool_call");

// El prompt que pi arma antes de la primera llamada: la línea de bash que pi trae y la regla de read.
const PI_BASH_LINE = "- bash: Execute bash commands (ls, grep, find, etc.)";
const PI_PROMPT = `Available tools:\n- read: Read file contents\n${PI_BASH_LINE}\n\nGuidelines:\n- Use read to examine files instead of cat or sed.`;

test("bloquea cat sobre un fichero de un repositorio", () => {
	const result = toolCall()({ toolName: "bash", input: { command: "cat src/App.ts" } }, ctx);
	assert.equal(result.block, true);
	assert.match(result.reason, /^Blocked before running: no part of this command ran\. `cat` is not run through bash/);
});

test("no toca las herramientas que no son bash ni una orden que nombra .zshrc", () => {
	const handler = toolCall();
	assert.equal(handler({ toolName: "read", input: { path: "~/.zshrc" } }, ctx), undefined);
	// De esa orden se ocupa credentials-guard, que da su propio aviso sea cual sea el orden de carga.
	assert.equal(handler({ toolName: "bash", input: { command: "cat .zshrc" } }, ctx), undefined);
});

// pi-subagents carga en un subagente las extensiones del bucle principal salvo las de exclude_extensions.
test("todo subagente excluye la extensión", () => {
	const names = extensionCanonicalNames(join(DIRECTORY, "index.ts"));
	const agents = readdirSync(join(ROOT, "agents")).filter((file) => file.endsWith(".md"));
	assert.deepEqual(agents.sort(), ["explorer.md", "researcher.md", "verifier.md", "worker.md"]);
	for (const file of agents) {
		const text = readFileSync(join(ROOT, "agents", file), "utf8");
		const excluded = (text.match(/^exclude_extensions:(.*)$/m)?.[1] ?? "").split(",").map((name) => name.trim().toLowerCase());
		assert.ok(names.some((name) => excluded.includes(name)), `${file} excluye bash-guard`);
	}
});

// Un hilo hijo de T3 Code carga todas las extensiones. Su rol, guardado en la sesión, excluye la guarda como lo haría pi-subagents.
test("en un hilo hijo de T3 Code el rol que excluye la extensión la apaga", () => {
	process.env.T3CODE_THREAD_ID = "thread:delegated-task:x";
	try {
		const inChild = (role: string | undefined) => ({ ...ctx, sessionManager: { getEntries: () => [{ type: "custom", customType: "pi-role", data: { role } }] } });
		const cat = { toolName: "bash", input: { command: "cat src/App.ts" } };
		for (const role of ["explorer", "researcher", "verifier", "worker"]) {
			assert.equal(toolCall()(cat, inChild(role)), undefined, role);
			assert.equal(handler("before_agent_start")({ systemPrompt: PI_PROMPT }, inChild(role)), undefined, role);
		}
		assert.equal(toolCall()(cat, inChild(undefined)).block, true);
		assert.equal(toolCall()(cat, { ...ctx, sessionManager: { getEntries: () => [] } }).block, true);
	} finally {
		delete process.env.T3CODE_THREAD_ID;
	}
});

// El agente se enteraba al recibir el bloqueo. Ahora lo lee antes de su primera llamada.
test("el prompt anuncia lo que el guard bloquea, con la herramienta que lo sustituye", () => {
	const result = handler("before_agent_start")({ systemPrompt: PI_PROMPT }, ctx);
	const prompt: string = result.systemPrompt;
	const line = prompt.split("\n").find((text) => text.startsWith("- bash:")) as string;
	assert.ok(line, "la línea de bash sigue en el prompt");
	assert.equal(prompt.replace(line, PI_BASH_LINE), PI_PROMPT, "no cambia nada más del prompt");
	assert.ok(Buffer.byteLength(line) <= 400, `${Buffer.byteLength(line)} bytes`);
	// Las órdenes citadas son las que el guard rechaza, medidas con el guard y no copiadas.
	const inRepo = (path: string) => path.startsWith("/repo");
	const candidates = ["cat", "sed", "grep", "egrep", "rg", "find", "head", "tail", "ls", "wc", "tree", "awk", "sort", "git", "diff", "less", "more", "tac", "nl", "bat"];
	const refused = candidates.filter((name) => fileCommand(`${name} a.txt`, "/repo", inRepo));
	assert.deepEqual(refused.sort(), ["cat", "egrep", "find", "grep", "head", "rg", "sed", "tail"]);
	const refusal = line.slice(line.indexOf("refuses"), line.indexOf("Use the read tool"));
	for (const name of candidates) assert.equal(new RegExp(`\\b${name}\\b`).test(refusal), refused.includes(name), name);
	assert.match(refusal, /whole compound command.*no part/);
	assert.match(line, /Use the read tool for files, the grep tool for contents and the find tool for paths/);
	assert.ok(line.includes("`git check-ignore <path>` prints the path when it is ignored"));
});

test("el prompt no cambia si pi no trae la línea de bash", () => {
	assert.equal(handler("before_agent_start")({ systemPrompt: "otra cosa" }, ctx), undefined);
});

// Fuera de un repositorio: un fichero pequeño, dos dispersos en el umbral de 50 MB sin permiso de lectura y un rg de mentira en el PATH.
const outside = join(root, "outside");
const bin = join(root, "bin");
const MB = 1024 * 1024;
mkdirSync(outside);
mkdirSync(bin);
writeFileSync(join(bin, "rg"), "");
writeFileSync(join(outside, "small.txt"), "Foo\n");
mkdirSync(join(outside, "with space"));
for (const [file, size] of [["big.jsonl", 50 * MB], ["under.jsonl", 50 * MB - 1], ["with space/big.jsonl", 50 * MB]] as const) {
	writeFileSync(join(outside, file), "");
	truncateSync(join(outside, file), size);
	chmodSync(join(outside, file), 0);
}

function search(command: string, cwd = outside, path = bin) {
	const before = process.env.PATH;
	process.env.PATH = path;
	try {
		return toolCall()({ toolName: "bash", input: { command } }, { cwd });
	} finally {
		process.env.PATH = before;
	}
}
const passes = (command: string, cwd?: string) => assert.equal(search(command, cwd), undefined, command);
function blocksSearch(command: string, cwd?: string) {
	assert.equal(search(command, cwd)?.block, true, command);
}

test("bloquea un grep recursivo que alcanza el historial de sesiones", () => {
	blocksSearch("grep -rl childThreadId ~/.pi/agent/sessions");
	blocksSearch("grep -r Foo ~/.claude/projects/x");
	blocksSearch("grep -R Foo ~/.codex/sessions/");
	blocksSearch("grep -r Foo ~/.pi/agent/sessions/*ad-studio*");
	blocksSearch("grep -rn Foo ~/.pi/agent");
	blocksSearch("grep -rn Foo ~");
	blocksSearch("grep -r Foo / 2>/dev/null | head -5");
	blocksSearch("LC_ALL=C egrep -i --recursive Foo $HOME/.pi");
	blocksSearch("ls; /usr/bin/grep --dereference-recursive Foo ${HOME} | wc -l");
	blocksSearch("cd ~/.pi/agent && grep -rl Foo .");
	blocksSearch("cd $HOME/.pi/agent/sessions && grep -rl Foo");
	blocksSearch("echo $(grep -rl Foo ~/.claude)");
	blocksSearch("echo `grep -rl Foo ~/.claude`");
});

test("una ruta literal entre comillas cuenta como sin ellas", () => {
	blocksSearch('grep -r Foo "$HOME/.pi/agent/sessions"');
	blocksSearch(`grep -rn 'a b|c' '${homedir()}/.claude/projects'`);
	blocksSearch('grep -rl -e "<testcase" "${HOME}"');
	blocksSearch('cd "$HOME/.pi" && grep -r Foo .');
	blocksSearch('grep -c Foo "big.jsonl"');
	blocksSearch(`grep -c 'a b' "${outside}/with space/big.jsonl"`);
});

test("ve el grep en un subshell, tras if, tras timeout y partido en dos líneas", () => {
	blocksSearch("(grep -r Foo ~)");
	blocksSearch("(cd ~/.pi && grep -r Foo .)");
	blocksSearch("if grep -r Foo ~; then echo; fi");
	blocksSearch("while ! grep -rq Foo ~/.pi; do sleep 1; done");
	blocksSearch("timeout 60 grep -r Foo ~");
	blocksSearch("timeout -k 5 60s grep -c Foo big.jsonl");
	blocksSearch("grep \\\n  -r Foo ~");
});

test("un patrón numérico o de `$(…)` es el patrón, no una ruta", () => {
	blocksSearch("grep -rl 429 ~/.pi/agent/sessions");
	blocksSearch("grep -c 429 big.jsonl");
	blocksSearch("grep -rn -C 2 404 ~");
	blocksSearch("grep -rn $(cat p) ~");
	blocksSearch("grep -c $(cat p) big.jsonl");
	passes("cd ~ && grep -rn 404 /tmp/x");
	passes("cd ~ && grep -rn $(cat p) /tmp/x");
	passes("cd ~ && grep -rn `cat p` /tmp/x");
	passes("git log | grep -r $(cat p)", "/");
	// El número de una opción no es el patrón ni una ruta.
	const history = join(homedir(), ".claude/projects");
	passes("grep -r -A 3 Foo /tmp/x", history);
	passes("grep -rm 5 Foo /tmp/x", history);
	passes("grep -r --max-count 5 Foo /tmp/x", history);
	passes("grep -rne 404 /tmp/x", history);
	passes("grep -rn -e 404 /tmp/x", history);
});

test("bloquea un grep sobre un fichero de 50 MB o más sin leerlo", () => {
	blocksSearch("grep -c Foo big.jsonl");
	blocksSearch(`grep -a -o -E '.{0,200}(a|b).{0,200}' ${outside}/big.jsonl`);
	blocksSearch("egrep Foo small.txt big.jsonl | head");
	blocksSearch("grep Foo < big.jsonl");
	blocksSearch("n=$(grep -c Foo big.jsonl)");
	blocksSearch("date | grep Foo big.jsonl");
});

test("deja pasar la búsqueda que no es lenta", () => {
	passes("grep Foo small.txt");
	passes("grep -rn Foo small.txt");
	passes("grep -c Foo under.jsonl");
	passes("grep -c Foo missing.txt");
	passes("ps aux | grep -i node");
	passes("cat big.jsonl | grep -m 1 Foo");
	passes("git log | grep -E 'fix|feat' |\n  grep -r Foo", "/");
	passes('ssh host "grep -r Foo /var/log"');
	passes("ssh host grep -r Foo /var/log");
	passes("docker exec api grep -r Foo /app");
	passes("docker compose exec -T api sh -c 'grep -r Foo .'");
	passes("rg -uu Foo ~");
	passes("rg Foo big.jsonl");
	passes("git commit -m 'drop grep -r Foo ~'");
	passes("python3 - <<'E'\ngrep -r Foo ~\nE\necho ok");
	passes("ls # don't grep -r Foo ~");
});

test("un grep recursivo que no alcanza el historial pasa", () => {
	passes("grep -r Foo .");
	passes("grep -rn Foo node_modules /tmp ~/apps/work/ad-studio/vault");
	passes("grep -r Foo ~/.pi/agent/extensions ~/.pi/agent/sessions-old");
	passes("grep -rn Foo ~/.pi/agent/*.json");
	passes('grep -rn "" /dev/null');
	// Lo que la orden clona todavía no existe.
	passes("git clone u /tmp/newclone && grep -r Foo /tmp/newclone/src");
	// El `cd` de un subshell no sale de él.
	passes("(cd ~/.pi) && grep -r Foo .");
	// De una ruta que empieza por una variable o una sustitución no se sabe dónde está.
	passes('cd "$W" && grep -rn route .');
	passes('grep -rn route "$W/src" ${W}/docs');
	passes("cd $(npm root -g)/pi && grep -rn tool_call dist", homedir());
	passes('grep -n Foo -r $(dirname "$F")/..', homedir());
	// Otra máquina.
	passes('ssh h <<"END-X"\ngrep -r x /var\nEND-X');
	passes("ssh h ls \\; grep -r x /var");
});

test("sin rg en el PATH no bloquea nada nuevo", () => {
	for (const command of ["grep -r Foo ~", "grep -c Foo big.jsonl"]) {
		assert.equal(search(command, outside, outside), undefined, command);
		assert.equal(search(command, outside, ""), undefined, command);
		assert.equal(search(command, outside, `${outside}:${bin}`)?.block, true, command);
	}
	assert.match(search("cat src/App.ts", ctx.cwd, outside).reason, /`cat` is not run through bash/);
});

test("el aviso de la búsqueda lenta dice cómo escribirla en rg", () => {
	const { reason } = search("git status && grep -r Foo ~");
	assert.match(reason, /^Blocked before running: no part of this command ran\. /);
	assert.match(reason, /`rg -uuu <pattern> <paths>`: `-uuu` searches ignored, hidden and binary files, as grep does/);
	assert.match(reason, /Drop -r, -E, -h and -I \(in rg they mean something else; --no-filename replaces -h\)/);
	assert.match(reason, /`\|`, `\{n,m\}`, `\+`, `\?` and `\( \)` are operators without a backslash, and a backslash makes them literal\./);
	assert.doesNotMatch(reason, /-L\b/);
});

// La regla de siempre corre antes: una orden escrita como dice el aviso no puede caer en ella.
test("el rg que dice el aviso pasa el guard desde un repositorio", () => {
	const { reason } = search("grep -rl --include='*.jsonl' foo ~/.pi/agent/sessions", ctx.cwd);
	const include = reason.match(/use `?([^\s`]+)`? for --include/)[1];
	const glob = include.includes("<glob>") ? include.replace("<glob>", "*.jsonl") : `${include} '*.jsonl'`;
	passes(`rg -uuu -l ${glob} foo ~/.pi/agent/sessions`, ctx.cwd);
	const noFilename = reason.match(/(--[\w-]+) replaces -h/)[1];
	passes(`rg -uuu ${noFilename} foo ~/.pi/agent/sessions`, ctx.cwd);
});

test("una orden enorme no atasca las expresiones de la regla", () => {
	const command = `grep x ${"*".repeat(100_000)}`;
	const start = performance.now();
	passes(command);
	// Holgado para una máquina cargada. La versión cuadrática tarda más de 6 s.
	assert.ok(performance.now() - start < 2_000, `${performance.now() - start} ms`);
});
