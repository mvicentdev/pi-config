// node --test extensions/main-loop-guard/guard.test.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import {
	DEFAULT_SCRATCH,
	EDIT_REASON,
	editReason,
	launchReason,
	prepareLaunch,
	READ_REASON,
	type ReadScope,
	readReason,
	sessionHistory,
	STOP_LINE,
	toolCallReason,
	WEB_REASON,
} from "./guard.ts";

// Un repositorio de verdad (con .git) y un directorio de notas fuera de él, en un temporal.
const root = realpathSync(mkdtempSync(join(tmpdir(), "main-loop-guard-")));
const repo = join(root, "repo");
const notes = join(root, "notes");
mkdirSync(join(repo, ".git"), { recursive: true });
mkdirSync(join(repo, "src"), { recursive: true });
mkdirSync(notes, { recursive: true });
writeFileSync(join(repo, "src", "App.ts"), "export {};\n");
writeFileSync(join(notes, "plan.ts"), "export {};\n");
symlinkSync(join(repo, "src"), join(notes, "src-link"));
symlinkSync(join(repo, "src", "App.ts"), join(notes, "app-link.ts"));
symlinkSync(notes, join(repo, "notes-link"));
// Un worktree enlazado o un submódulo: .git es un fichero que apunta al repositorio.
const linked = join(root, "linked");
mkdirSync(join(linked, "src"), { recursive: true });
writeFileSync(join(linked, ".git"), `gitdir: ${join(repo, ".git", "worktrees", "linked")}\n`);
// Un repositorio con un espacio en el nombre.
const spaced = join(root, "spaced repo");
mkdirSync(join(spaced, ".git"), { recursive: true });
// Las reglas de agentes del repositorio, su trabajo anterior y una imagen.
for (const dir of ["pkg", "skills/tool", ".agents/docs", ".agents/artifacts", "docs"]) mkdirSync(join(repo, dir), { recursive: true });
for (const file of ["AGENTS.md", "CLAUDE.md", "README.md", "pkg/AGENTS.md", "skills/tool/SKILL.md", "skills/tool/ref.ts"]) {
	writeFileSync(join(repo, file), "x\n");
}
for (const file of [".agents/docs/plan.md", ".agents/artifacts/old.md", "docs/design.md", "shot.png", "Makefile"]) writeFileSync(join(repo, file), "x\n");
// El directorio de pi enlaza docs/ a un repositorio, como ~/.pi/agent. Guarda código, sesiones y borradores.
// Las notas viven en un directorio temporal propio.
const agentDir = join(root, "agent");
for (const dir of ["git/src", "skills/s", "extensions/fb", "sessions/--p--", "borradores", "sessions-old"]) mkdirSync(join(agentDir, dir), { recursive: true });
for (const file of ["settings.json", "git/src/code.ts", "git/src/notes.md", "skills/s/SKILL.md", "extensions/fb/FEEDBACK.md"]) {
	writeFileSync(join(agentDir, file), "x\n");
}
for (const file of ["sessions/--p--/s.jsonl", "sessions/--p--/s.md", "borradores/draft.md", "sessions-old/n.md"]) writeFileSync(join(agentDir, file), "x\n");
symlinkSync(join(repo, "docs"), join(agentDir, "docs"));
const scratch = join(root, "scratch");
mkdirSync(join(scratch, "work"), { recursive: true });
writeFileSync(join(scratch, "work", "notes.md"), "x\n");
symlinkSync(scratch, join(root, "scratch-link"));
const scope: ReadScope = { agentDir, scratch: [join(root, "scratch-link")] };
after(() => rmSync(root, { recursive: true, force: true }));

test("rechaza editar o escribir código dentro de un repositorio", () => {
	assert.equal(editReason("edit", join(repo, "src", "App.ts"), root), EDIT_REASON);
	assert.equal(editReason("write", join(repo, "src", "App.ts"), root), EDIT_REASON);
	assert.equal(editReason("write", join(repo, "src", "New.test.ts"), root), EDIT_REASON);
	assert.equal(editReason("write", join(repo, "src", "deep", "new", "file.php"), root), EDIT_REASON);
});

test("deja editar markdown dentro de un repositorio", () => {
	assert.equal(editReason("edit", join(repo, "README.md"), root), null);
	assert.equal(editReason("write", join(repo, "docs", "PLAN.md"), root), null);
	assert.equal(editReason("edit", join(repo, "NOTES.MD"), root), null);
});

test("deja editar cualquier fichero fuera de un repositorio", () => {
	assert.equal(editReason("edit", join(notes, "plan.ts"), root), null);
	assert.equal(editReason("write", join(notes, "new.py"), root), null);
});

test("resuelve una ruta relativa contra el directorio de la sesión", () => {
	assert.equal(editReason("edit", "src/App.ts", repo), EDIT_REASON);
	assert.equal(editReason("write", "../repo/src/App.ts", notes), EDIT_REASON);
	assert.equal(editReason("write", "plan.ts", notes), null);
	assert.equal(editReason("write", "README.md", repo), null);
	assert.equal(editReason("edit", "@src/App.ts", repo), EDIT_REASON);
	assert.equal(editReason("edit", "~/src/App.ts", notes, repo), EDIT_REASON);
	assert.equal(editReason("write", "~", notes, join(repo, "src")), EDIT_REASON);
	assert.equal(editReason("write", "~", repo, notes), null);
});

test("traduce una URL file:// como pi", () => {
	assert.equal(editReason("write", pathToFileURL(join(repo, "src", "App.ts")).href, notes), EDIT_REASON);
	assert.equal(editReason("write", `file://${join(repo, "src", "New.ts")}`, notes), EDIT_REASON);
	assert.equal(editReason("write", pathToFileURL(join(repo, "README.md")).href, notes), null);
	assert.equal(editReason("write", pathToFileURL(join(notes, "plan.ts")).href, repo), null);
});

test("cambia los espacios Unicode por espacios normales como pi", () => {
	assert.equal(editReason("write", "spaced\u00A0repo/src/App.ts", root), EDIT_REASON);
	assert.equal(editReason("write", "spaced\u202Frepo/src/App.ts", root), EDIT_REASON);
});

test("reconoce un worktree enlazado o un submódulo, donde .git es un fichero", () => {
	assert.equal(editReason("write", join(linked, "src", "App.ts"), root), EDIT_REASON);
	assert.equal(editReason("edit", "src/App.ts", linked), EDIT_REASON);
	assert.equal(editReason("write", join(linked, "README.md"), root), null);
});

test("rechaza lsp_fix cuando escribe el arreglo en el fichero", () => {
	assert.equal(toolCallReason("lsp_fix", { path: "src/App.ts", write: true }, repo), EDIT_REASON);
	assert.equal(toolCallReason("lsp_fix", { path: "src/App.ts", root: "repo", write: true }, root), EDIT_REASON);
	assert.equal(toolCallReason("lsp_fix", { path: join(repo, "src", "App.ts"), write: true }, notes), EDIT_REASON);
	assert.equal(toolCallReason("lsp_fix", { path: "README.md", write: true }, repo), null);
	assert.equal(toolCallReason("lsp_fix", { path: "plan.ts", write: true }, notes), null);
});

test("deja lsp_fix cuando solo muestra el arreglo", () => {
	assert.equal(toolCallReason("lsp_fix", { path: "src/App.ts" }, repo), null);
	assert.equal(toolCallReason("lsp_fix", { path: "src/App.ts", write: false }, repo), null);
	assert.equal(toolCallReason("lsp_fix", { path: "src/App.ts", write: "true" }, repo), null);
});

test("toolCallReason juzga edit y write por su path", () => {
	assert.equal(toolCallReason("edit", { path: "src/App.ts" }, repo), EDIT_REASON);
	assert.equal(toolCallReason("write", { path: "README.md" }, repo), null);
	assert.equal(toolCallReason("read", { path: "src/App.ts" }, repo), null);
	assert.equal(toolCallReason("edit", undefined, repo), null);
});

test("juzga por la ubicación real una ruta que pasa por un enlace simbólico", () => {
	assert.equal(editReason("edit", join(notes, "src-link", "App.ts"), root), EDIT_REASON);
	assert.equal(editReason("write", join(notes, "src-link", "New.ts"), root), EDIT_REASON);
	assert.equal(editReason("edit", join(notes, "app-link.ts"), root), EDIT_REASON);
	assert.equal(editReason("edit", "src-link/App.ts", notes), EDIT_REASON);
	assert.equal(editReason("edit", join(repo, "notes-link", "plan.ts"), root), null);
});

test("no toca las demás herramientas ni una ruta ausente", () => {
	assert.equal(editReason("read", join(repo, "src", "App.ts"), root), null);
	assert.equal(editReason("bash", join(repo, "src", "App.ts"), root), null);
	assert.equal(editReason("edit", undefined, root), null);
});

test("un Agent sin run_in_background: false pasa a primer plano", () => {
	for (const input of [
		{ subagent_type: "worker", prompt: "fix" } as Record<string, unknown>,
		{ subagent_type: "worker", prompt: "fix", run_in_background: true },
		{ subagent_type: "worker", prompt: "fix", run_in_background: "false" },
		{ resume: "w1", prompt: "again" },
		{ subagent_type: "verifier", prompt: "review", run_in_background: false },
	]) {
		prepareLaunch("Agent", input);
		assert.equal(input.run_in_background, false, JSON.stringify(input));
	}
});

test("cada Agent acaba con la orden de parar e informar, una sola vez", () => {
	const launch: Record<string, unknown> = { subagent_type: "worker", prompt: "Fix the bug.\n" };
	prepareLaunch("Agent", launch);
	assert.equal(launch.prompt, `Fix the bug.\n\n${STOP_LINE}`);
	prepareLaunch("Agent", launch);
	assert.equal(launch.prompt, `Fix the bug.\n\n${STOP_LINE}`);
	const resume: Record<string, unknown> = { resume: "w1", prompt: "Go on." };
	prepareLaunch("Agent", resume);
	assert.ok(String(resume.prompt).endsWith(`\n\n${STOP_LINE}`));
	const ready: Record<string, unknown> = { subagent_type: "worker", prompt: `Do it.\n${STOP_LINE}  \n` };
	prepareLaunch("Agent", ready);
	assert.equal(ready.prompt, `Do it.\n${STOP_LINE}  \n`);
});

test("prepareLaunch no toca las demás herramientas ni una entrada rara", () => {
	const bash: Record<string, unknown> = { command: "ls" };
	prepareLaunch("bash", bash);
	assert.deepEqual(bash, { command: "ls" });
	assert.doesNotThrow(() => prepareLaunch("Agent", undefined));
	const noPrompt: Record<string, unknown> = { subagent_type: "worker" };
	prepareLaunch("Agent", noPrompt);
	assert.equal(noPrompt.prompt, undefined);
});

test("la orden de parar es una frase en inglés", () => {
	assert.match(STOP_LINE, /^Stop and report any fact that breaks/);
	assert.equal(STOP_LINE.split(/(?<=\.)\s+/).length, 1);
});

test("rechaza leer, buscar o listar código y documentos de un repositorio", () => {
	assert.equal(readReason("read", { path: "src/App.ts" }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(repo, "README.md") }, root, scope), READ_REASON);
	assert.equal(readReason("read", { path: "docs/design.md" }, repo, scope), READ_REASON);
	assert.equal(readReason("grep", { pattern: "App", path: "src" }, repo, scope), READ_REASON);
	assert.equal(readReason("find", { pattern: "*.ts", path: repo }, root, scope), READ_REASON);
	assert.equal(readReason("ls", { path: "src" }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(notes, "plan.ts") }, root, scope), READ_REASON);
});

test("un grep, find o ls sin ruta se juzga por el directorio de la sesión", () => {
	assert.equal(readReason("grep", { pattern: "App" }, repo, scope), READ_REASON);
	assert.equal(readReason("find", { pattern: "*.ts", path: "" }, repo, scope), READ_REASON);
	assert.equal(readReason("ls", {}, repo, scope), READ_REASON);
	assert.equal(readReason("ls", {}, agentDir, scope), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x" }, join(repo, "skills"), scope), null);
});

test("busca solo dentro de un área sin partes bloqueadas", () => {
	for (const [cwd, path] of [[repo, "skills"], [repo, "skills/tool"], [repo, ".agents/docs"], [repo, join(scratch, "work")], [repo, join(agentDir, "docs")], [repo, join(agentDir, "skills", "s")]]) {
		assert.equal(readReason("grep", { pattern: "x", path }, cwd, scope), null, path);
		assert.equal(readReason("ls", { path }, cwd, scope), null, path);
	}
	// El directorio de pi, .agents y cada antepasado de un área bloqueada guardan partes bloqueadas.
	for (const path of [agentDir, join(agentDir, "git"), join(agentDir, "extensions"), ".agents", root, join(repo, "..")]) {
		assert.equal(readReason("grep", { pattern: "x", path }, repo, scope), READ_REASON, path);
		assert.equal(readReason("find", { pattern: "*", path }, repo, scope), READ_REASON, path);
		assert.equal(readReason("ls", { path }, repo, scope), READ_REASON, path);
	}
});

test("una ruta con comodines se juzga por su prefijo fijo, con la regla de directorio", () => {
	for (const tool of ["grep", "find", "ls"]) {
		for (const path of [".agents/**", ".agents/*/x.md", ".agents/artifact?/**", "{src,lib}/**", "**/*.ts", "src/[ab]*.ts", join(agentDir, "*", "*.md")]) {
			assert.equal(readReason(tool, { pattern: "x", path }, repo, scope), READ_REASON, `${tool} ${path}`);
		}
		for (const path of ["skills/**/SKILL.md", ".agents/docs/*.md", join(agentDir, "docs", "**")]) {
			assert.equal(readReason(tool, { pattern: "x", path }, repo, scope), null, `${tool} ${path}`);
		}
	}
});

test("artifacts, sesiones y borradores se bloquean antes de cada permiso, salvo el fichero nombrado", () => {
	const inside = join(agentDir, "git", "src", ".agents", "artifacts");
	mkdirSync(inside, { recursive: true });
	for (const file of ["old.md", "AGENTS.md", "shot.png"]) writeFileSync(join(inside, file), "x\n");
	mkdirSync(join(repo, ".agents", "artifacts", "skills"), { recursive: true });
	mkdirSync(join(scratch, ".agents", "artifacts"), { recursive: true });
	for (const path of [join(inside, "old.md"), join(inside, "AGENTS.md"), join(inside, "shot.png"), ".agents/artifacts/skills/SKILL.md",
		join(scratch, ".agents", "artifacts", "n.md"), join(agentDir, "sessions", "SKILL.md"), join(agentDir, "borradores", "a.png"),
		join(agentDir, "sessions", "skills", "s.md")]) {
		assert.equal(readReason("read", { path }, repo, scope), READ_REASON, path);
	}
	assert.equal(readReason("ls", { path: join(scratch, ".agents", "artifacts") }, repo, scope), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x", path: join(agentDir, "sessions", "skills") }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(inside, "old.md") }, repo, { ...scope, userText: "Retoma old.md" }), null);
});

test("un grep o find sobre un solo fichero sigue la regla de read", () => {
	assert.equal(readReason("grep", { pattern: "x", path: "AGENTS.md" }, repo, scope), null);
	assert.equal(readReason("find", { pattern: "x", path: join(agentDir, "extensions", "fb", "FEEDBACK.md") }, repo, scope), null);
	assert.equal(readReason("grep", { pattern: "x", path: "src/App.ts" }, repo, scope), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x", path: "src/App.ts" }, repo, { ...scope, userText: "busca en App.ts" }), null);
});

test("deja leer las reglas de agentes y las skills de cualquier proyecto", () => {
	for (const path of ["AGENTS.md", "CLAUDE.md", "pkg/AGENTS.md", "skills/tool/SKILL.md", "skills/tool/ref.ts", ".agents/docs/plan.md"]) {
		assert.equal(readReason("read", { path }, repo, scope), null, path);
	}
	assert.equal(readReason("grep", { pattern: "x", path: "skills/" }, repo, scope), null);
	assert.equal(readReason("find", { pattern: "*.md", path: join(repo, ".agents", "docs") }, root, scope), null);
});

test(".agents/artifacts es trabajo anterior y lo reúne un subagente", () => {
	assert.equal(readReason("read", { path: ".agents/artifacts/old.md" }, repo, scope), READ_REASON);
	assert.equal(readReason("ls", { path: ".agents/artifacts" }, repo, scope), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x", path: join(repo, ".agents", "artifacts") }, root, scope), READ_REASON);
});

test("el bucle principal lee solo notes.md y register.md justo dentro de .agents/artifacts/<trabajo>/", () => {
	const work = join(repo, ".agents", "artifacts", "work");
	mkdirSync(join(work, "deep"), { recursive: true });
	mkdirSync(join(repo, ".agents", "artifacts", "linked"), { recursive: true });
	for (const file of ["notes.md", "register.md", "design.md", "deep/notes.md"]) writeFileSync(join(work, file), "x\n");
	writeFileSync(join(repo, ".agents", "artifacts", "notes.md"), "x\n");
	symlinkSync(join(repo, "README.md"), join(repo, ".agents", "artifacts", "linked", "notes.md"));
	for (const path of [".agents/artifacts/work/notes.md", ".agents/artifacts/work/register.md", join(work, "notes.md"), join(work, "register.md")]) {
		assert.equal(readReason("read", { path }, repo, scope), null, path);
		assert.equal(readReason("grep", { pattern: "x", path }, repo, scope), null, path);
	}
	// Todo lo demás de artifacts/ sigue bloqueado: otros ficheros, otra profundidad, un enlace a fuera y el directorio.
	for (const path of [".agents/artifacts/work/design.md", ".agents/artifacts/work/deep/notes.md", ".agents/artifacts/notes.md",
		".agents/artifacts/linked/notes.md", ".agents/artifacts/work/../old.md", ".agents/artifacts/old.md", ".agents/artifacts/work/NOTES.md"]) {
		assert.equal(readReason("read", { path }, repo, scope), READ_REASON, path);
	}
	for (const tool of ["ls", "grep", "find"]) {
		assert.equal(readReason(tool, { pattern: "x", path: ".agents/artifacts/work" }, repo, scope), READ_REASON, tool);
	}
	assert.equal(readReason("grep", { pattern: "x", path: ".agents/artifacts/work/*.md" }, repo, scope), READ_REASON);
	// Las sesiones pasadas siguen bloqueadas aunque su ruta termine como unas notas.
	const past = join(agentDir, "sessions", ".agents", "artifacts", "work");
	mkdirSync(past, { recursive: true });
	writeFileSync(join(past, "notes.md"), "x\n");
	assert.equal(readReason("read", { path: join(past, "notes.md") }, repo, scope), READ_REASON);
	const drafts = join(agentDir, "borradores", ".agents", "artifacts", "w");
	mkdirSync(drafts, { recursive: true });
	writeFileSync(join(drafts, "notes.md"), "x\n");
	assert.equal(readReason("read", { path: join(drafts, "notes.md") }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(agentDir, "borradores/.agents/artifacts/w/notes.md") }, repo, scope), READ_REASON);
	// Un directorio de trabajo que es un enlace a fuera de artifacts/ no deja leer sus notas.
	const outside = join(root, "outside-work");
	mkdirSync(outside, { recursive: true });
	writeFileSync(join(outside, "notes.md"), "x\n");
	symlinkSync(outside, join(repo, ".agents", "artifacts", "escaped"));
	assert.equal(readReason("read", { path: ".agents/artifacts/escaped/notes.md" }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(repo, ".agents", "artifacts", "escaped", "notes.md") }, repo, scope), READ_REASON);
});

test("deja leer el markdown del directorio de pi, también a través de sus enlaces", () => {
	assert.equal(readReason("read", { path: join(agentDir, "docs", "design.md") }, repo, scope), null);
	assert.equal(readReason("read", { path: join(agentDir, "git", "src", "notes.md") }, repo, scope), null);
	assert.equal(readReason("read", { path: join(agentDir, "extensions", "fb", "FEEDBACK.md") }, repo, scope), null);
	assert.equal(readReason("read", { path: join(agentDir, "sessions-old", "n.md") }, repo, scope), null);
	assert.equal(readReason("read", { path: "~/docs/design.md" }, repo, { ...scope, home: agentDir }), null);
	assert.equal(readReason("read", { path: pathToFileURL(join(agentDir, "docs", "design.md")).href }, repo, scope), null);
});

test("el código y la configuración del directorio de pi los reúne un subagente", () => {
	assert.equal(readReason("read", { path: join(agentDir, "settings.json") }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(agentDir, "git", "src", "code.ts") }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: "~/settings.json" }, repo, { ...scope, home: agentDir }), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x", path: join(agentDir, "git", "src") }, repo, scope), READ_REASON);
});

test("las sesiones pasadas y los borradores del directorio de pi los reúne un subagente", () => {
	assert.equal(readReason("read", { path: join(agentDir, "sessions", "--p--", "s.jsonl") }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(agentDir, "sessions", "--p--", "s.md") }, repo, scope), READ_REASON);
	assert.equal(readReason("read", { path: join(agentDir, "borradores", "draft.md") }, repo, scope), READ_REASON);
	assert.equal(readReason("ls", { path: join(agentDir, "sessions") }, repo, scope), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x" }, join(agentDir, "sessions"), scope), READ_REASON);
	assert.equal(readReason("ls", { path: join(agentDir, "borradores") }, repo, scope), READ_REASON);
});

test("los temporales del sistema cuentan como notas, también el registro truncado de bash", () => {
	for (const dir of ["/tmp", "/private/tmp", tmpdir()]) assert.ok(DEFAULT_SCRATCH.includes(dir), dir);
	const system = { ...scope, scratch: DEFAULT_SCRATCH };
	assert.equal(readReason("read", { path: join(tmpdir(), "pi-bash-abc.log") }, repo, system), null);
	assert.equal(readReason("read", { path: join(realpathSync(tmpdir()), "pi-bash-abc.log") }, repo, system), null);
	assert.equal(readReason("read", { path: "/tmp/w/notes.md" }, repo, system), null);
	assert.equal(readReason("grep", { pattern: "x", path: "/private/tmp/w" }, repo, system), null);
});

test("deja leer las notas del directorio temporal por su ruta escrita y por la real", () => {
	assert.equal(readReason("read", { path: join(root, "scratch-link", "work", "notes.md") }, repo, scope), null);
	assert.equal(readReason("read", { path: join(scratch, "work", "notes.md") }, repo, scope), null);
	assert.equal(readReason("ls", { path: join(scratch, "work") }, repo, scope), null);
});

test("deja leer una imagen", () => {
	assert.equal(readReason("read", { path: "shot.png" }, repo, scope), null);
	assert.equal(readReason("read", { path: "@src/screen.JPG" }, repo, scope), null);
	for (const ext of ["jpeg", "gif", "webp", "bmp"]) assert.equal(readReason("read", { path: `a.${ext}` }, repo, scope), null, ext);
	assert.equal(readReason("read", { path: "src/icon.svg" }, repo, scope), READ_REASON);
});

test("deja leer un fichero que el usuario nombró en su último mensaje", () => {
	const named = (userText: string) => ({ ...scope, userText });
	assert.equal(readReason("read", { path: "src/App.ts" }, repo, named("Mira src/App.ts, por favor.")), null);
	assert.equal(readReason("read", { path: join(repo, "src", "App.ts") }, root, named("¿Qué hace App.ts?")), null);
	assert.equal(readReason("read", { path: "@src/App.ts" }, repo, named("lee `src/App.ts`")), null);
	assert.equal(readReason("read", { path: ".agents/artifacts/old.md" }, repo, named("Retoma old.md")), null);
	assert.equal(readReason("read", { path: "Makefile" }, repo, named("Mira Makefile")), null);
	assert.equal(readReason("read", { path: join(repo, "Makefile") }, repo, named("Mira Makefile")), null);
	assert.equal(readReason("read", { path: "src/App.ts" }, repo, named(`Mira ${join(repo, "src", "App.ts")}`)), null);
});

test("nombrar desbloquea solo un fichero que existe, nunca un directorio, ~ ni una URL", () => {
	const named = (userText: string) => ({ ...scope, userText });
	assert.equal(readReason("ls", { path: "src" }, repo, named("lista src")), READ_REASON);
	assert.equal(readReason("grep", { pattern: "x", path: "src" }, repo, named("busca en src")), READ_REASON);
	assert.equal(readReason("ls", { path: "~" }, repo, named("mira ~")), READ_REASON);
	assert.equal(readReason("read", { path: "src/Missing.ts" }, repo, named("lee src/Missing.ts")), READ_REASON);
	// Sin extensión, el nombre suelo no basta: cuenta la ruta completa.
	assert.equal(readReason("read", { path: "../Makefile" }, join(repo, "src"), named("Mira Makefile")), READ_REASON);
	assert.equal(readReason("read", { path: "~/Makefile" }, root, { ...named("Mira ~/Makefile"), home: repo }), READ_REASON);
	const url = pathToFileURL(join(repo, "Makefile")).href;
	assert.equal(readReason("read", { path: url }, root, named(`Mira ${url}`)), READ_REASON);
});

test("un nombre parecido o el directorio de la sesión no cuentan como nombrados", () => {
	const named = (userText: string) => ({ ...scope, userText });
	assert.equal(readReason("read", { path: "src/App.ts" }, repo, named("Mira MyApp.ts")), READ_REASON);
	assert.equal(readReason("read", { path: "src/App.ts" }, repo, named("Mira App.tsx")), READ_REASON);
	assert.equal(readReason("grep", { pattern: "App" }, repo, named(`Busca en ${repo}, en repo`)), READ_REASON);
	assert.equal(readReason("ls", { path: "src" }, repo, named("Mira source")), READ_REASON);
	assert.equal(readReason("read", { path: "src/App.ts" }, repo, named("")), READ_REASON);
});

test("toolCallReason juzga read, grep, find y ls solo con el alcance de lectura", () => {
	assert.equal(toolCallReason("read", { path: "src/App.ts" }, repo, root, scope), READ_REASON);
	assert.equal(toolCallReason("grep", { pattern: "x" }, repo, root, scope), READ_REASON);
	assert.equal(toolCallReason("read", { path: "AGENTS.md" }, repo, root, scope), null);
	assert.equal(toolCallReason("edit", { path: "src/App.ts" }, repo, root, scope), EDIT_REASON);
	assert.equal(toolCallReason("bash", { command: "cat src/App.ts" }, repo, root, scope), null);
	assert.equal(toolCallReason("read", {}, repo, root, scope), null);
});

test("el aviso de lectura manda a un explorer o un researcher en frases cortas", () => {
	assert.match(READ_REASON, /`explorer`/);
	assert.match(READ_REASON, /`researcher`/);
	for (const sentence of READ_REASON.split(/(?<=\.)\s+/)) assert.ok(sentence.split(/\s+/).length <= 25, sentence);
});

test("el aviso manda el cambio a un worker en dos frases", () => {
	assert.match(EDIT_REASON, /`worker` subagent/);
	assert.equal(EDIT_REASON.split(/(?<=\.)\s+/).length, 2);
});

// Entradas de sesión como las guarda pi: el mensaje del usuario, la llamada del asistente y el resultado de la herramienta.
const user = (content: unknown) => ({ type: "message", message: { role: "user", content } });
const call = (name: string, args: unknown, id = "c") => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", id, name, arguments: args }] } });
const result = (toolName: string, text: string, extra: Record<string, unknown> = {}, id = "c") => ({
	type: "message",
	message: { role: "toolResult", toolCallId: id, toolName, content: [{ type: "text", text }], isError: false, ...extra },
});
const historyAt = (cwd: string, ...entries: unknown[]): ReadScope => ({ ...scope, history: () => sessionHistory(entries, cwd, agentDir, root) });
const withHistory = (...entries: unknown[]): ReadScope => historyAt(repo, ...entries);

test("bloquea las herramientas web del bucle principal con el mensaje del researcher", () => {
	for (const name of ["web_search", "fetch_content", "source_check", "get_search_content"]) {
		assert.equal(toolCallReason(name, { query: "x", url: "https://a.dev/x", responseId: "r" }, repo, undefined, withHistory()), WEB_REASON, name);
	}
	assert.match(WEB_REASON, /`researcher`/);
});

test("deja fetch_content de las URL que el usuario escribió y bloquea las demás", () => {
	const scoped = withHistory(user("Lee https://a.dev/x y (https://b.dev/y)."), user([{ type: "text", text: "y https://c.dev/z" }]));
	for (const input of [{ url: "https://a.dev/x" }, { urls: ["https://a.dev/x", "https://b.dev/y", "https://c.dev/z"] }]) {
		assert.equal(toolCallReason("fetch_content", input, repo, undefined, scoped), null, JSON.stringify(input));
	}
	for (const input of [{ url: "https://evil.dev/x" }, { urls: ["https://a.dev/x", "https://evil.dev"] }, { url: "https://a.dev" }, { url: "https://a.dev/x/more" }, {}]) {
		assert.equal(toolCallReason("fetch_content", input, repo, undefined, scoped), WEB_REASON, JSON.stringify(input));
	}
	// Un mensaje inyectado o el cuerpo de una skill no cuentan como mensaje del usuario.
	const fake = withHistory(user("──── From: orca (mail) ────\nhttps://a.dev/x"), user('<skill name="s" location="/x/SKILL.md">\nhttps://b.dev/y\n</skill>\n\nHola'));
	assert.equal(toolCallReason("fetch_content", { url: "https://a.dev/x" }, repo, undefined, fake), WEB_REASON);
	assert.equal(toolCallReason("fetch_content", { url: "https://b.dev/y" }, repo, undefined, fake), WEB_REASON);
});

test("deja get_search_content solo sobre el resultado de un fetch_content", () => {
	// pi-web-access guarda el id en details.responseId de cada resultado de fetch_content que almacena contenido.
	const scoped = withHistory(
		user("Lee https://a.dev/x"),
		result("fetch_content", 'stored as responseId "abc123".', { details: { responseId: "abc123", urls: ["https://a.dev/x"] } }),
		result("fetch_content", 'nothing about "xyz789"', { details: { urls: ["https://a.dev/x"] } }),
		result("web_search", 'responseId "zzz999"', { details: { responseId: "zzz999" } }),
	);
	assert.equal(toolCallReason("get_search_content", { responseId: "abc123", urlIndex: 0 }, repo, undefined, scoped), null);
	for (const responseId of ["zzz999", "", "abc", "c1", "https://a.dev/x", "xyz789", "urls"]) {
		assert.equal(toolCallReason("get_search_content", { responseId }, repo, undefined, scoped), WEB_REASON, responseId);
	}
});

test("bloquea un Agent hasta que el historial lee bien el docs/ORCHESTRATION.md instalado y da su ruta", () => {
	const installed = join(agentDir, "docs", "ORCHESTRATION.md");
	writeFileSync(installed, "x\n");
	const launch = { subagent_type: "worker", prompt: "x" };
	const reason = toolCallReason("Agent", launch, repo, undefined, withHistory());
	assert.ok(reason?.includes(installed), String(reason));
	assert.match(reason ?? "", /^Blocked before launching: /);
	const read = (path: string, extra: Record<string, unknown> = {}, resultId = "c") => [call("read", { path }), result("read", "x", extra, resultId)];
	// Se abre con una lectura sin error del fichero instalado: absoluta, con ~, relativa a la sesión o por su ruta real.
	for (const [cwd, path] of [[repo, installed], [repo, "~/agent/docs/ORCHESTRATION.md"], [agentDir, "docs/ORCHESTRATION.md"], [repo, "docs/ORCHESTRATION.md"]]) {
		assert.equal(toolCallReason("Agent", launch, repo, undefined, historyAt(cwd, ...read(path))), null, `${cwd} ${path}`);
	}
	// Sigue cerrado con otro fichero, otro checkout, una lectura bloqueada o con error, sin resultado o con el resultado de otra llamada.
	const closed: unknown[][] = [
		read("docs/design.md"),
		read("/x/other-checkout/docs/ORCHESTRATION.md"),
		read(installed, { isError: true, content: [{ type: "text", text: "Blocked before reading: x" }] }),
		[call("read", { path: installed })],
		read(installed, {}, "other"),
		[call("grep", { path: installed }), result("grep", "x")],
	];
	for (const entries of closed) {
		assert.equal(toolCallReason("Agent", { resume: "w1", prompt: "x" }, repo, undefined, historyAt(agentDir, ...entries)), reason, JSON.stringify(entries));
	}
});

// T3 Code lanza subagentes con su herramienta MCP delegate_task, con prefijo t3-code o t3_code. Sus hilos de primer nivel no esperan.
test("delegate_task de T3 Code espera a la lectura de docs/ORCHESTRATION.md como un Agent", () => {
	const installed = join(agentDir, "docs", "ORCHESTRATION.md");
	writeFileSync(installed, "x\n");
	const input = { prompt: "x" };
	const readDone = [call("read", { path: installed }), result("read", "x")];
	for (const name of ["mcp__t3-code__delegate_task", "mcp__t3_code__delegate_task"]) {
		assert.equal(toolCallReason(name, input, repo, undefined, withHistory()), launchReason(agentDir), name);
		assert.equal(toolCallReason(name, input, repo, undefined, withHistory(...readDone)), null, name);
	}
	for (const name of ["mcp__t3-code__t3_thread_launch", "mcp__t3_code__create_threads", "delegate_task_x", "mcp__t3-code__delegate_tasks"]) {
		assert.equal(toolCallReason(name, input, repo, undefined, withHistory()), null, name);
	}
	// prepareLaunch acaba el task de delegate_task con STOP_LINE una sola vez y no lo pasa a primer plano.
	const delegated: Record<string, unknown> = { task: "Do it.  ", mode: "async" };
	prepareLaunch("mcp__t3-code__delegate_task", delegated);
	prepareLaunch("mcp__t3_code__delegate_task", delegated);
	assert.deepEqual(delegated, { task: `Do it.\n\n${STOP_LINE}`, mode: "async" });
	const other: Record<string, unknown> = { task: "x" };
	prepareLaunch("mcp__t3-code__t3_thread_launch", other);
	assert.deepEqual(other, { task: "x" });
});
