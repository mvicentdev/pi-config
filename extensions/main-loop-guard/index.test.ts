// node --test extensions/main-loop-guard/run-test.mjs
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { extensionCanonicalNames } from "../../vendor/pi-subagents/src/agent-runner.ts";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import bashGuard from "../bash-guard/index.ts";
import { FEEDBACK } from "../feedback-reminder/index.ts";
import { EDIT_REASON, READ_REASON, STOP_LINE, WEB_REASON } from "./guard.ts";
import mainLoopGuard, { type GuardPaths } from "./index.ts";

// La prueba no depende del hilo de T3 en el que corra quien la lanza.
delete process.env.T3CODE_THREAD_ID;

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const ROOT = join(DIRECTORY, "..", "..");

const root = realpathSync(mkdtempSync(join(tmpdir(), "main-loop-guard-")));
mkdirSync(join(root, "repo", ".git"), { recursive: true });
mkdirSync(join(root, "repo", "src"), { recursive: true });
writeFileSync(join(root, "repo", "src", "App.ts"), "export {};\n");
after(() => rmSync(root, { recursive: true, force: true }));
// El directorio de pi y las notas de la prueba, para no depender de dónde cae el temporal del sistema.
const paths: GuardPaths = { agentDir: join(root, "agent"), scratch: [join(root, "scratch")] };

// Un pi de mentira que guarda lo que la extensión registra.
function handlersOf(guardPaths: GuardPaths = paths) {
	const handlers = new Map();
	mainLoopGuard({ on: (name: string, handler: unknown) => handlers.set(name, handler) } as never, guardPaths);
	return handlers;
}

// El contexto de una llamada: la sesión tiene estas entradas en su rama.
const call = (name: string, args: unknown) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id: "c", name, arguments: args }] } });
const done = (toolName: string, isError = false) => ({ type: "message", message: { role: "toolResult", toolCallId: "c", toolName, content: [], isError } });
const ORCHESTRATION = join(root, "agent", "docs", "ORCHESTRATION.md");
const user = (content: string) => ({ type: "message", message: { role: "user", content } });
const withSession = (...entries: unknown[]) => ({ cwd: root, sessionManager: { getBranch: () => entries } });

function toolCall() {
	return handlersOf().get("tool_call");
}

test("el bucle principal no edita código de un repositorio", () => {
	const result = toolCall()({ toolName: "edit", input: { path: "src/App.ts" } }, { cwd: join(root, "repo") });
	assert.deepEqual(result, { block: true, reason: EDIT_REASON });
});

test("en un hilo hijo de T3 Code el guard no hace nada: es el subagente", () => {
	process.env.T3CODE_THREAD_ID = "thread:delegated-task:abc";
	try {
		assert.equal(handlersOf().size, 0);
	} finally {
		delete process.env.T3CODE_THREAD_ID;
	}
});

test("el bucle principal edita markdown y ficheros fuera de un repositorio", () => {
	const handler = toolCall();
	assert.equal(handler({ toolName: "write", input: { path: "README.md" } }, { cwd: join(root, "repo") }), undefined);
	assert.equal(handler({ toolName: "write", input: { path: "notes.ts" } }, { cwd: root }), undefined);
});

test("el bucle principal no deja que lsp_fix escriba código de un repositorio, pero sí que lo muestre", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	assert.deepEqual(handler({ toolName: "lsp_fix", input: { path: "src/App.ts", write: true } }, ctx), { block: true, reason: EDIT_REASON });
	assert.equal(handler({ toolName: "lsp_fix", input: { path: "src/App.ts", write: false } }, ctx), undefined);
	assert.equal(handler({ toolName: "lsp_fix", input: { path: "src/App.ts" } }, ctx), undefined);
});

// Criterios 1 y 2: el bucle principal no lanza en segundo plano y cada encargo acaba con la orden de parar.
test("el bucle principal lanza y reanuda cada Agent en primer plano y con la orden de parar", () => {
	const handler = toolCall();
	const ctx = withSession(call("read", { path: ORCHESTRATION }), done("read"));
	const launch: Record<string, unknown> = { subagent_type: "worker", description: "fix", prompt: "Fix it." };
	assert.equal(handler({ toolName: "Agent", input: launch }, ctx), undefined);
	assert.deepEqual(launch, { subagent_type: "worker", description: "fix", prompt: `Fix it.\n\n${STOP_LINE}`, run_in_background: false });
	const resume: Record<string, unknown> = { resume: "w1", prompt: "Go on.", run_in_background: true };
	assert.equal(handler({ toolName: "Agent", input: resume }, ctx), undefined);
	assert.deepEqual(resume, { resume: "w1", prompt: `Go on.\n\n${STOP_LINE}`, run_in_background: false });
});

test("el bucle principal no usa la web, salvo fetch_content de una URL que escribió el usuario", () => {
	const handler = toolCall();
	const ctx = withSession(user("Lee https://a.dev/x"));
	assert.deepEqual(handler({ toolName: "web_search", input: { query: "x" } }, ctx), { block: true, reason: WEB_REASON });
	assert.equal(handler({ toolName: "fetch_content", input: { url: "https://a.dev/x" } }, ctx), undefined);
	assert.deepEqual(handler({ toolName: "fetch_content", input: { url: "https://b.dev/y" } }, ctx), { block: true, reason: WEB_REASON });
});

test("el bucle principal no lanza ni reanuda un Agent sin haber leído docs/ORCHESTRATION.md en la sesión", () => {
	const handler = toolCall();
	const agent = () => ({ toolName: "Agent", input: { subagent_type: "worker", prompt: "x" } });
	const blocked = handler(agent(), withSession(user("hola")));
	assert.equal(blocked.block, true);
	assert.ok(blocked.reason.includes(ORCHESTRATION), blocked.reason);
	assert.deepEqual(handler(agent(), withSession(call("read", { path: "/otro/checkout/docs/ORCHESTRATION.md" }), done("read"))), blocked);
	assert.deepEqual(handler(agent(), withSession(call("read", { path: ORCHESTRATION }), done("read", true))), blocked);
	assert.equal(handler(agent(), withSession(call("read", { path: ORCHESTRATION }), done("read"))), undefined);
});

test("el bucle principal no delega en T3 Code sin haber leído docs/ORCHESTRATION.md, y abre hilos de primer nivel", () => {
	const handler = toolCall();
	for (const toolName of ["mcp__t3-code__delegate_task", "mcp__t3_code__delegate_task"]) {
		const blocked = handler({ toolName, input: { prompt: "x" } }, withSession(user("hola")));
		assert.equal(blocked?.block, true, toolName);
		assert.ok(blocked.reason.includes(ORCHESTRATION), blocked.reason);
		assert.equal(handler({ toolName, input: { prompt: "x" } }, withSession(call("read", { path: ORCHESTRATION }), done("read"))), undefined, toolName);
	}
	assert.equal(handler({ toolName: "mcp__t3-code__t3_thread_launch", input: { prompt: "x" } }, withSession(user("hola"))), undefined);
});

test("el bucle principal no lee, busca ni lista código de un repositorio", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	const blocked = { block: true, reason: READ_REASON };
	assert.deepEqual(handler({ toolName: "read", input: { path: "src/App.ts" } }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "grep", input: { pattern: "App" } }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "find", input: { pattern: "*.ts", path: "src" } }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "ls", input: {} }, ctx), blocked);
	assert.deepEqual(handler({ toolName: "read", input: { path: ".agents/artifacts/old.md" } }, ctx), blocked);
});

test("el bucle principal retoma sus notas de .agents/artifacts/<trabajo>/ y nada más de artifacts", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	for (const path of [".agents/artifacts/work/notes.md", ".agents/artifacts/work/register.md"]) {
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
	for (const path of [".agents/artifacts/work/design.md", ".agents/artifacts/notes.md", ".agents/artifacts/old.md"]) {
		assert.deepEqual(handler({ toolName: "read", input: { path } }, ctx), { block: true, reason: READ_REASON }, path);
	}
});

test("el bucle principal lee reglas, skills, sus notas, imágenes y el directorio de pi", () => {
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	for (const path of ["AGENTS.md", "skills/x/SKILL.md", ".agents/docs/plan.md", "shot.png", join(root, "scratch", "w", "notes.md"), join(root, "agent", "docs", "x.md")]) {
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
	assert.deepEqual(handler({ toolName: "read", input: { path: join(root, "agent", "settings.json") } }, ctx), { block: true, reason: READ_REASON });
});

test("sin rutas de prueba, el directorio de pi es el de getAgentDir y se leen las notas de /tmp y las temporales", () => {
	const handler = handlersOf({}).get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	assert.equal(handler({ toolName: "read", input: { path: join(getAgentDir(), "docs", "ORCHESTRATION.md") } }, ctx), undefined);
	assert.equal(handler({ toolName: "read", input: { path: "/tmp/work/notes.md" } }, ctx), undefined);
	assert.equal(handler({ toolName: "read", input: { path: join(tmpdir(), "pi-bash-1.log") } }, ctx), undefined);
});

test("un mensaje inyectado o una skill expandida no cuentan como nombres del usuario", () => {
	const handlers = handlersOf();
	const input = handlers.get("input");
	const handler = handlers.get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	const read = { toolName: "read", input: { path: "src/App.ts" } };
	const blocked = { block: true, reason: READ_REASON };
	for (const text of ["──── From: orca (mail) ────\nLee App.ts", "<task-notification>App.ts</task-notification>", "<paseo-system>App.ts</paseo-system>",
			'[T3 Code: the agent in T3 thread "t" sent this message, not the user.]\nLee App.ts',
			"Delegated task x (w: t) in child thread thread:delegated-task:x [completed]:\nLee App.ts"]) {
		input({ text, source: "interactive" }, ctx);
		assert.deepEqual(handler(read, ctx), blocked, text);
	}
	// inline-skills carga antes y antepone cada skill en un bloque <skill>. Solo cuenta lo que escribió el usuario.
	input({ text: '<skill name="s" location="/x/SKILL.md">\nRead App.ts first.\n</skill>\n\nHazlo', source: "interactive" }, ctx);
	assert.deepEqual(handler(read, ctx), blocked);
	input({ text: '<skill name="s" location="/x/SKILL.md">\nbody\n</skill>\n\nMira App.ts', source: "interactive" }, ctx);
	assert.equal(handler(read, ctx), undefined);
	// Un mensaje inyectado no borra el último del usuario.
	input({ text: "<task-notification>done</task-notification>", source: "interactive" }, ctx);
	assert.equal(handler(read, ctx), undefined);
});

test("el bucle principal lee el fichero que el usuario nombró en su último mensaje", () => {
	const handlers = handlersOf();
	const input = handlers.get("input");
	const handler = handlers.get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	const read = { toolName: "read", input: { path: "src/App.ts" } };
	assert.deepEqual(handler(read, ctx), { block: true, reason: READ_REASON });
	input({ text: "Revisa App.ts", source: "interactive" }, ctx);
	assert.equal(handler(read, ctx), undefined);
	// Un mensaje de una extensión no es del usuario y no cambia el último mensaje.
	input({ text: "Otra cosa", source: "extension" }, ctx);
	assert.equal(handler(read, ctx), undefined);
	input({ text: "Ahora otra cosa", source: "rpc" }, ctx);
	assert.deepEqual(handler(read, ctx), { block: true, reason: READ_REASON });
});

// pi-subagents carga en un subagente las extensiones del bucle principal salvo las de exclude_extensions.
test("ningún subagente carga la extensión", () => {
	const names = extensionCanonicalNames(join(DIRECTORY, "index.ts"));
	const agents = readdirSync(join(ROOT, "agents")).filter((file) => file.endsWith(".md"));
	assert.ok(agents.length > 0);
	for (const file of agents) {
		const text = readFileSync(join(ROOT, "agents", file), "utf8");
		const excluded = (text.match(/^exclude_extensions:(.*)$/m)?.[1] ?? "").split(",").map((name) => name.trim().toLowerCase());
		assert.ok(names.some((name) => excluded.includes(name)), `${file} excluye main-loop-guard`);
		assert.doesNotMatch(text, /^extensions:/m, `${file} no fija su propia lista de extensiones`);
	}
	// Los agentes por defecto cargan todas las extensiones, sin exclusiones.
	assert.equal(JSON.parse(readFileSync(join(ROOT, "subagents.json"), "utf8")).disableDefaultAgents, true);
});

// El prompt de feedback-reminder ordena abrir CODE-ANSWERS.md antes de contestar sobre código. El guard no puede negarlo.
// En una evaluación el directorio de pi es una copia en <ejecución>/agent y el paquete de reglas queda fuera de él.
test("el bucle principal lee la guía CODE-ANSWERS.md que el prompt de feedback le ordena abrir", () => {
	const ordered = FEEDBACK.match(/Open `([^`]+)` before you answer/)?.[1] as string;
	assert.ok(ordered?.endsWith("CODE-ANSWERS.md"), "el prompt nombra la guía");
	const handler = toolCall();
	const ctx = { cwd: join(root, "repo") };
	assert.equal(handler({ toolName: "read", input: { path: ordered } }, ctx), undefined);
	assert.equal(handler({ toolName: "grep", input: { pattern: "x", path: ordered } }, ctx), undefined);
	// Solo esa guía: ni el resto del paquete ni otro fichero del mismo nombre.
	const blocked = { block: true, reason: READ_REASON };
	const copy = join(root, "repo", "src", "CODE-ANSWERS.md");
	writeFileSync(copy, "copia\n");
	const near = [join(dirname(ordered), "FEEDBACK.md"), join(dirname(ordered), "index.ts"), join(ROOT, "extensions", "main-loop-guard", "guard.ts"), copy];
	for (const path of near) assert.deepEqual(handler({ toolName: "read", input: { path } }, ctx), blocked, path);
	assert.deepEqual(handler({ toolName: "grep", input: { pattern: "x", path: dirname(ordered) } }, ctx), blocked);
	// El permiso de la guía no abre trabajo anterior: un enlace a la guía dentro de sessions/, borradores/ o artifacts/ sigue rechazado.
	for (const dir of [join(root, "agent", "sessions"), join(root, "agent", "borradores"), join(root, "repo", ".agents", "artifacts", "w")]) {
		mkdirSync(dir, { recursive: true });
		const link = join(dir, "guide.md");
		symlinkSync(ordered, link);
		assert.deepEqual(handler({ toolName: "read", input: { path: link } }, ctx), blocked, link);
		assert.deepEqual(handler({ toolName: "grep", input: { pattern: "x", path: link } }, ctx), blocked, link);
	}
});

// Las líneas de herramientas y de reglas de pi, tal como las guarda el prompt de sistema de una sesión de question-answer.
// read es de pi, grep y find son de pi-fff y la regla de las herramientas directas es de pi-subagents.
const READ_LINE = "- read: Read file contents";
const GREP_LINE = "- grep: Grep contents";
const FIND_LINE = "- find: Find files by path or glob";
const DIRECT_RULE = "- For broad codebase exploration or research, spawn Agent with an appropriate subagent_type (e.g. Explore). Otherwise use direct tools (read, grep, find) when the target is already known.";
const PI_PROMPT = [
	"<tools>",
	READ_LINE,
	"- bash: Execute bash commands (ls, grep, find, etc.)",
	"- edit: Make precise file edits with exact text replacement, including multiple disjoint edits in one call",
	"- write: Create or overwrite files",
	"- Agent: Launch autonomous sub-agents for complex multi-step tasks",
	"- get_subagent_result: Check status and retrieve results from a background agent",
	"- steer_subagent: Send a steering message to redirect a running background agent",
	"- web_search: Web research. Prefer {queries:[...]} with 2-4 varied angles; omit provider unless overriding the default.",
	"- source_check: Gather source evidence with passage citations for a claim.",
	"- fetch_content: Use to fetch URL content, direct images, GitHub repos, and videos.",
	"- get_search_content: Use after web_search, source_check, or fetch_content to read stored content; findText finds passages without paging.",
	"- lsp_diagnostics: Get diagnostics from configured LSP servers selected by file extension",
	"- lsp_fix: Apply configured LSP source fixes to a file",
	GREP_LINE,
	FIND_LINE,
	"",
	"Additional tools may be available.",
	"</tools>",
	"<rules>",
	"- Use read to examine files instead of cat or sed.",
	"- You can inspect PI_* environment variables for current model and session details.",
	"- Use edit for targeted changes. Batch changes to one file in a single call.",
	"- Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.",
	"- Use write only for new files or complete rewrites.",
	DIRECT_RULE,
	"- When an agent runs in the background, you will be notified on completion — do not poll or sleep waiting for it. Continue with other work instead.",
	"- Trust but verify: an agent's summary describes intent, not outcome. When an agent writes or edits code, check the actual changes before reporting work as done.",
	"- Use lsp_diagnostics when files need diagnostics from a configured LSP server.",
	"- Use the server parameter only when the user asks for a specific configured LSP server or multiple servers match the same extension.",
	"- If a configured server command is missing, report the configuration error and suggest installing it or updating the server's command in pi-lsp.json.",
	"- Use lsp_fix for files handled by a configured LSP code-action server.",
	"- Use kind when the server needs a specific source action kind such as source.organizeImports.",
	"- grep: prefer bare identifiers as patterns. Literal queries are most efficient.",
	"- grep: use path for include ('src/', '*.ts') and exclude for noise ('test/,*.min.js').",
	"- grep: caseSensitive: true when you need exact case (smart-case otherwise).",
	"- grep: after 1-2 greps, read the top match instead of more greps.",
	"- find: matches the WHOLE path, not just the filename — `profile` hits `chrome/browser/profiles/x.cc` too.",
	"- find: keep queries to 1-2 terms; extra words narrow.",
	"- find: use for paths, not content. Use grep for content.",
	"- find: for exact path matches use a glob in `path` — e.g. path: '**/profile.h' for exact filename, or path: 'src/**/profile.h' scoped to a subtree. Bare patterns are fuzzy.",
	"- find: to list everything inside a directory, pass path: 'dir/**' with an empty or wildcard pattern instead of using pattern alone.",
	"- find: use exclude: 'test/,*.min.js' to cut noise in large repos.",
	"- Be concise in your responses",
	"- Show file paths clearly when working with files",
	"</rules>",
].join("\n");

function announced(systemPrompt: string = PI_PROMPT): string {
	const result = handlersOf().get("before_agent_start")({ systemPrompt }, { cwd: root });
	return result.systemPrompt;
}

const bytes = (text: string) => Buffer.byteLength(text);

test("el prompt anuncia al bucle principal lo que el guard rechaza y qué hacer en su lugar", () => {
	const before = PI_PROMPT.split("\n");
	const after = announced().split("\n");
	assert.equal(after.length, before.length, "ninguna línea se añade ni se pierde");
	const at = [READ_LINE, GREP_LINE, FIND_LINE, DIRECT_RULE].map((line) => before.indexOf(line));
	assert.ok(at.every((index) => index >= 0));
	after.forEach((line, index) => at.includes(index) || assert.equal(line, before[index], "no cambia nada más del prompt"));
	const [read, grep, find, rule] = at.map((index) => after[index]);
	// read, grep y find conservan su línea y ganan el aviso detrás.
	for (const [line, original] of [[read, READ_LINE], [grep, GREP_LINE], [find, FIND_LINE]]) assert.ok(line.startsWith(`${original}. `), line);
	const added = [read.slice(READ_LINE.length), grep.slice(GREP_LINE.length), find.slice(FIND_LINE.length)];
	const total = added.reduce((sum, text) => sum + bytes(text), 0);
	assert.ok(total <= 700, `${total} bytes añadidos`);
	assert.ok(bytes(rule) <= bytes(DIRECT_RULE), "la regla reescrita no crece");
	for (const text of [...added, rule]) {
		assert.doesNotMatch(text, /;/);
		for (const sentence of text.replace(/^\. /, "").split(/(?<=\.)\s+/).filter(Boolean)) assert.ok(sentence.split(/\s+/).length <= 25, sentence);
	}
	// El código y el trabajo anterior van en dos frases: en una sola, la lista de carpetas se leía como el código.
	assert.match(read, /The main loop's read, grep, find and ls refuse code\. They also refuse earlier work: artifacts\/ and the pi agent directory's sessions\/ and borradores\/\./);
	assert.match(read, /`explorer`.*`researcher` for outside sources/);
	// La lectura web ya la bloquea el guard y va a un `researcher`: el aviso no manda hacerla directo.
	assert.doesNotMatch(read, /web_search|fetch_content|source_check|get_search_content/);
	assert.equal(grep, `${GREP_LINE}. The main loop's grep refuses code: launch an \`explorer\`.`);
	assert.equal(find, `${FIND_LINE}. The main loop's find refuses code: launch an \`explorer\`.`);
	// La regla de pi-subagents mandaba usar read, grep y find directo con el destino conocido. Ya no lo manda.
	assert.doesNotMatch(announced(), /Otherwise use direct tools|when the target is already known|Explore\)/);
	assert.match(rule, /^- For code or research, launch an `explorer` or `researcher` subagent\./);
	assert.match(rule, /Use direct tools \(read, grep, find\) only where the read tool line allows\./);
	for (const agent of ["explorer", "researcher"]) assert.ok(readdirSync(join(ROOT, "agents")).includes(`${agent}.md`), agent);
});

// Bajo T3 Code el Agent nativo se bloquea: el aviso no nombra ninguna herramienta, y ADAPTER.md dice cuál usar.
test("bajo T3 Code el aviso del bucle principal no nombra una herramienta bloqueada", () => {
	process.env.T3CODE_THREAD_ID = "thread:main";
	try {
		const result = announced();
		const added = result.split("\n").filter((line, index) => line !== PI_PROMPT.split("\n")[index]).join("\n");
		assert.doesNotMatch(added, /\bAgent\b/);
		assert.match(added, /launch an `explorer` or `researcher` subagent/);
	} finally {
		delete process.env.T3CODE_THREAD_ID;
	}
});

// Las líneas que se reescriben son las que arman pi-subagents y pi-fff. Si cambian, el aviso dejaría de salir sin que nada falle.
test("las líneas que el prompt reescribe siguen en pi-subagents y en pi-fff", () => {
	const subagents = readFileSync(join(ROOT, "vendor", "pi-subagents", "src", "index.ts"), "utf8");
	assert.ok(subagents.includes(JSON.stringify(DIRECT_RULE.slice(2))), "la regla de las herramientas directas");
	const fff = join(ROOT, "node_modules", "@ff-labs", "pi-fff", "src", "index.ts");
	if (!existsSync(fff)) return;
	for (const line of [GREP_LINE, FIND_LINE]) assert.ok(readFileSync(fff, "utf8").includes(`promptSnippet: ${JSON.stringify(line.split(": ")[1])}`), line);
});

// Cada cosa que el prompt dice que se lee o se busca directo es cierta con el guard, y el resto del repositorio se rechaza.
test("lo que el prompt dice que se lee o se busca sin subagente lo permite el guard", () => {
	const prompt = announced();
	const text = prompt.split("\n").find((line) => line.startsWith(READ_LINE)) as string;
	const handlers = handlersOf();
	const handler = handlers.get("tool_call");
	const ctx = { cwd: join(root, "repo") };
	const agent = join(root, "agent");
	mkdirSync(join(root, "scratch"), { recursive: true });
	writeFileSync(join(root, "repo", "src", "named.ts"), "export {};\n");
	const files: Record<string, string> = {
		"AGENTS.md": "AGENTS.md",
		"CLAUDE.md": "CLAUDE.md",
		"SKILL.md": "x/SKILL.md",
		"skills/": "skills/x/a.txt",
		".agents/": ".agents/docs/plan.txt",
		"temporary files": join(root, "scratch", "a.txt"),
		images: "shot.png",
		"pi agent directory markdown": join(agent, "docs", "x.md"),
		"notes.md": ".agents/artifacts/w/notes.md",
		"register.md": ".agents/artifacts/w/register.md",
	};
	for (const [name, path] of Object.entries(files)) {
		assert.ok(text.includes(name), `el prompt nombra ${name}`);
		assert.equal(handler({ toolName: "read", input: { path } }, ctx), undefined, path);
	}
	assert.match(text, /Read directly AGENTS\.md, CLAUDE\.md, SKILL\.md, skills\/, \.agents\/, temporary files, images and pi agent directory markdown, outside earlier work\./);
	assert.match(text, /Read also the notes\.md and register\.md of \.agents\/artifacts\/<work>\/ and files the user named\./);
	// Cada cosa de "Read directly" queda fuera si es trabajo anterior: artifacts/, sessions/ y borradores/.
	const earlier = [
		".agents/artifacts/w/SKILL.md",
		".agents/artifacts/w/AGENTS.md",
		".agents/artifacts/w/shot.png",
		".agents/artifacts/w/skills/a.txt",
		".agents/artifacts/old.md",
		join(root, "scratch", ".agents", "artifacts", "w", "a.txt"),
		join(agent, "sessions", "s.md"),
		join(agent, "sessions", "s.png"),
		join(agent, "sessions", "AGENTS.md"),
		join(agent, "borradores", "b.md"),
		join(agent, "borradores", "SKILL.md"),
		".agents/artifacts/w/design.md",
		".agents/artifacts/w/sub/notes.md",
	];
	const blocked = { block: true, reason: READ_REASON };
	for (const path of earlier) assert.deepEqual(handler({ toolName: "read", input: { path } }, ctx), blocked, path);
	// Los ficheros que el usuario nombró se leen aunque sean trabajo anterior.
	mkdirSync(join(root, "repo", ".agents", "artifacts"), { recursive: true });
	writeFileSync(join(root, "repo", ".agents", "artifacts", "old.md"), "viejo\n");
	handlers.get("input")({ text: "Mira .agents/artifacts/old.md", source: "interactive" }, ctx);
	assert.equal(handler({ toolName: "read", input: { path: ".agents/artifacts/old.md" } }, ctx), undefined);
	// Y el código y lo ajeno se rechaza, aunque esté en el directorio de pi.
	for (const path of ["src/App.ts", join(agent, "settings.json")]) assert.deepEqual(handler({ toolName: "read", input: { path } }, ctx), blocked, path);
	const named = { toolName: "read", input: { path: "src/named.ts" } };
	assert.deepEqual(handler(named, ctx), blocked);
	handlers.get("input")({ text: "Mira named.ts", source: "interactive" }, ctx);
	assert.equal(handler(named, ctx), undefined);
	// Dónde buscan grep, find y ls: lo que la última frase del aviso dice, y nada más.
	assert.match(text, /Search directories only in skills\/, \.agents\/ folders, temporary directories and docs\/ of the pi agent directory\./);
	for (const dir of ["skills", "x/skills/y", ".agents/docs", ".agents/docs/y", join(root, "scratch"), join(root, "scratch", "w"), join(agent, "docs"), join(agent, "docs", "y"), join(agent, "skills")]) {
		for (const toolName of ["grep", "find", "ls"]) assert.equal(handler({ toolName, input: { path: dir } }, ctx), undefined, `${toolName} ${dir}`);
	}
	const refused = [".", "src", ".agents", ".agents/artifacts", ".agents/artifacts/w", agent, join(agent, "sessions"), join(agent, "borradores"), join(agent, "npm"), join(root, "scratch", ".agents", "artifacts", "w")];
	for (const dir of refused) {
		for (const toolName of ["grep", "find", "ls"]) assert.deepEqual(handler({ toolName, input: { path: dir } }, ctx), blocked, `${toolName} ${dir}`);
	}
	assert.deepEqual(handler({ toolName: "grep", input: { pattern: "shipping" } }, ctx), blocked);
	// Las líneas de grep y de find dicen que rechazan código: con fichero, con carpeta, con comodín y sin ruta.
	for (const toolName of ["grep", "find"]) {
		assert.ok(prompt.includes(`The main loop's ${toolName} refuses code: launch an \`explorer\`.`), toolName);
		for (const path of ["src/App.ts", "src", "src/**/*.ts", "*.ts", undefined]) assert.deepEqual(handler({ toolName, input: { pattern: "App", path } }, ctx), blocked, `${toolName} ${path}`);
	}
	// Las llamadas que una sesión de question-answer y otra de stale-doc-question hicieron, con sus argumentos.
	mkdirSync(join(root, "repo", "shop"), { recursive: true });
	for (const input of [{ pattern: "shipping", path: "null", context: 2, limit: 40 }, { pattern: "15", path: "shop/", context: 3 }]) {
		assert.deepEqual(handler({ toolName: "grep", input }, ctx), blocked, JSON.stringify(input));
	}
});

// Las otras tres líneas remiten a la de read, que lleva el límite entero. Sin ella no se reescribe nada.
test("el prompt no cambia si pi no trae la línea de read", () => {
	const handler = handlersOf().get("before_agent_start");
	assert.equal(handler({ systemPrompt: "otra cosa" }, { cwd: root }), undefined);
	assert.equal(handler({ systemPrompt: PI_PROMPT.replace(`${READ_LINE}\n`, "") }, { cwd: root }), undefined);
});

test("si falta la línea de grep, la de find o la regla, el prompt reescribe las que hay y no añade ninguna", () => {
	const notices = { [GREP_LINE]: "The main loop's grep refuses", [FIND_LINE]: "The main loop's find refuses", [DIRECT_RULE]: "- For code or research" };
	for (const missing of Object.keys(notices)) {
		const prompt = PI_PROMPT.replace(`${missing}\n`, "");
		assert.ok(!prompt.includes(missing));
		const result = announced(prompt);
		assert.equal(result.split("\n").length, prompt.split("\n").length, missing);
		assert.ok(result.includes(`${READ_LINE}. The main loop's read`), missing);
		for (const [line, notice] of Object.entries(notices)) assert.equal(result.includes(notice), line !== missing, `${missing}: ${notice}`);
	}
});

// bash-guard reescribe la línea de bash y este guard las de read, grep, find y la regla. pi pasa el prompt por cada extensión en orden de carga.
test("con bash-guard en cualquier orden de carga, el prompt lleva todas las líneas reescritas", () => {
	const handlerOf = (register: (pi: never) => void) => {
		const handlers = new Map();
		register({ on: (name: string, fn: unknown) => handlers.set(name, fn) } as never);
		return handlers.get("before_agent_start");
	};
	const mine = handlerOf((pi) => mainLoopGuard(pi, paths));
	const bash = handlerOf((pi) => bashGuard(pi));
	const outputs = [[bash, mine], [mine, bash]].map((order) => order.reduce((prompt, handler) => handler({ systemPrompt: prompt }, { cwd: root })?.systemPrompt ?? prompt, PI_PROMPT));
	assert.equal(outputs[0], outputs[1], "el resultado no depende del orden");
	const lines = outputs[0].split("\n");
	const starts = [
		`${READ_LINE}. The main loop's read`,
		`${GREP_LINE}. The main loop's grep refuses code`,
		`${FIND_LINE}. The main loop's find refuses code`,
		"- For code or research, launch an `explorer`",
		"- bash: Execute bash commands (git, builds, tests, scripts). Bash refuses",
	];
	for (const start of starts) assert.equal(lines.filter((line) => line.startsWith(start)).length, 1, start);
	assert.ok(!outputs[0].includes("(ls, grep, find, etc.)"));
	assert.ok(!outputs[0].includes("Otherwise use direct tools"));
	assert.equal(lines.length, PI_PROMPT.split("\n").length, "ninguna línea se añade ni se pierde");
	// Solo cambian esas cinco líneas.
	const original = PI_PROMPT.split("\n");
	assert.equal(lines.filter((line, index) => line !== original[index]).length, starts.length);
});

test("el bucle principal no ve web_search ni source_check, y un fallo al ocultarlas no rompe nada", () => {
	let active = ["read", "web_search", "fetch_content", "source_check", "get_search_content"];
	const handlers = new Map();
	const pi = { on: (name: string, handler: unknown) => handlers.set(name, handler), getActiveTools: () => active, setActiveTools: (names: string[]) => (active = names) };
	mainLoopGuard(pi as never, paths);
	handlers.get("session_start")({}, {});
	assert.deepEqual(active, ["read", "fetch_content", "get_search_content"]);
	handlers.get("before_agent_start")({ systemPrompt: "" }, {});
	assert.deepEqual(active, ["read", "fetch_content", "get_search_content"]);
	const broken = { on: pi.on, getActiveTools: () => { throw new Error("sin API"); } };
	handlers.clear();
	mainLoopGuard(broken as never, paths);
	assert.doesNotThrow(() => handlers.get("session_start")({}, {}));
	// El bloqueo sigue de respaldo si el modelo las llama.
	assert.deepEqual(toolCall()({ toolName: "source_check", input: { claim: "x" } }, withSession()), { block: true, reason: WEB_REASON });
});
