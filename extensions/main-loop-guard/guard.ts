import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const EDIT_REASON =
	"Blocked before writing: the main loop does not change code or tests in a repository. Hand this change to a `worker` subagent with a complete brief: the goal, the exact paths, what stays untouched and the command that proves it.";

export const READ_REASON =
	"Blocked before reading: the main loop gathers no context itself. Launch an `explorer` for code, notes, earlier work or git history, or a `researcher` for outside sources, with a self-contained prompt. Read directly only rule documents, skills, a file the user named and your notes under /tmp.";

export const STOP_LINE = "Stop and report any fact that breaks this plan.";

// pi deja cambiar event.input en tool_call, y el Agent corre con la entrada cambiada. Por eso se corrige y no se bloquea.
// Cada Agent, nuevo o reanudado, corre en primer plano y acaba con STOP_LINE.
// Una definición de agente con run_in_background: true gana a la entrada. Ninguna de agents/ lo fija.
export function prepareLaunch(toolName: string, input: unknown): void {
	if (toolName !== "Agent" || !input || typeof input !== "object") return;
	const fields = input as Record<string, unknown>;
	fields.run_in_background = false;
	if (typeof fields.prompt !== "string" || fields.prompt.trimEnd().endsWith(STOP_LINE)) return;
	fields.prompt = `${fields.prompt.trimEnd()}\n\n${STOP_LINE}`;
}

const WRITE_TOOLS = new Set(["edit", "write"]);
const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

// .git es un directorio en un repositorio y un fichero en un worktree enlazado o un submódulo. existsSync acepta los dos.
export function insideWorkingTree(path: string): boolean {
	for (let dir = path; ; dir = dirname(dir)) {
		if (existsSync(join(dir, ".git"))) return true;
		if (dirname(dir) === dir) return false;
	}
}

// Un fichero nuevo aún no existe: se resuelve el antepasado más cercano que existe y se le añade el resto.
export function realLocation(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		const parent = dirname(path);
		return parent === path ? path : join(realLocation(parent), basename(path));
	}
}

// Copia de resolveToCwd de pi (dist/core/tools/path-utils.js y dist/utils/paths.js), que su punto de entrada no exporta.
// Cambia los espacios Unicode por espacios, quita la @ inicial, expande ~ y traduce file://. Omite las rutas de shell de Windows.
function absolute(path: string, cwd: string, home: string): string {
	let bare = path.replace(UNICODE_SPACES, " ");
	if (bare.startsWith("@")) bare = bare.slice(1);
	if (bare === "~") bare = home;
	else if (bare.startsWith("~/")) bare = join(home, bare.slice(2));
	else if (bare.startsWith("file://")) bare = fileURLToPath(bare);
	return resolve(cwd, bare);
}

function judge(target: string): string | null {
	const real = realLocation(target);
	if (extname(real).toLowerCase() === ".md") return null;
	return insideWorkingTree(real) ? EDIT_REASON : null;
}

export function editReason(toolName: string, path: unknown, cwd: string, home: string = homedir()): string | null {
	if (!WRITE_TOOLS.has(toolName) || typeof path !== "string" || !path) return null;
	return judge(absolute(path, cwd, home));
}

// lsp_fix de @narumitw/pi-lsp escribe el arreglo en el fichero solo con write: true. Sin él solo lo muestra.
// Resuelve path contra root, y root contra el directorio de la sesión, sin ~, @ ni file://.
export function lspFixReason(input: Record<string, unknown>, cwd: string): string | null {
	const { path, root, write } = input;
	if (write !== true || typeof path !== "string" || !path) return null;
	const base = resolve(cwd, (typeof root === "string" && root.trim()) || ".");
	return judge(resolve(base, path));
}

// Lo que el bucle principal lee sin subagente. agentDir es el directorio de pi (getAgentDir). scratch son sus notas (/tmp).
// userText es el último mensaje del usuario. home sustituye a ~ en las pruebas.
export interface ReadScope {
	agentDir: string;
	scratch: string[];
	userText?: string;
	home?: string;
}

export const DEFAULT_SCRATCH = ["/tmp"];

const LOOKUP_TOOLS = new Set(["read", "grep", "find", "ls"]);
const RULE_FILES = new Set(["AGENTS.md", "CLAUDE.md", "SKILL.md"]);
const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);

function within(path: string, root: string): boolean {
	const rel = relative(root, path);
	return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

// Cada raíz cuenta por su ruta escrita y por su ruta real: ~/.pi/agent enlaza docs/ y AGENTS.md, y /tmp es /private/tmp en macOS.
function underAny(paths: string[], roots: string[]): boolean {
	const all = roots.flatMap((root) => [resolve(root), realLocation(resolve(root))]);
	return paths.some((path) => all.some((root) => within(path, root)));
}

// .agents/artifacts guarda trabajo anterior y notas: es contexto que reúne un subagente, no una regla.
function ruleDocument(path: string): boolean {
	const parts = path.split(sep);
	const agents = parts.indexOf(".agents");
	if (agents >= 0 && parts[agents + 1] === "artifacts") return false;
	return RULE_FILES.has(basename(path)) || parts.includes("skills") || agents >= 0;
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function mentions(text: string, name: string): boolean {
	return new RegExp(`(?<![\\w-])${escapeRegExp(name)}(?![\\w-])`).test(text);
}

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

// El usuario nombró el objetivo cuando su mensaje cita la ruta pasada o, para un fichero, su nombre.
// Un grep sin ruta no pasa por aquí: el directorio de la sesión no lo nombra el usuario.
function userNamed(given: string | undefined, paths: string[], text: string | undefined): boolean {
	if (!text || !given) return false;
	const bare = given.trim().replace(/^@/, "");
	if (bare && bare !== "." && bare !== ".." && mentions(text, bare)) return true;
	return paths.some((path) => mentions(text, path) || (isFile(path) && mentions(text, basename(path))));
}

export function readReason(toolName: string, input: unknown, cwd: string, scope: ReadScope): string | null {
	if (!LOOKUP_TOOLS.has(toolName) || !input || typeof input !== "object") return null;
	const raw = (input as Record<string, unknown>).path;
	const given = typeof raw === "string" && raw.trim() ? raw : undefined;
	if (!given && toolName === "read") return null;
	const target = absolute(given ?? ".", cwd, scope.home ?? homedir());
	const paths = [target, realLocation(target)];
	// Las sesiones pasadas son contexto de trabajo anterior: las reúne un subagente.
	const sessions = underAny(paths, [join(scope.agentDir, "sessions")]);
	if (!sessions && underAny(paths, [scope.agentDir])) return null;
	if (underAny(paths, scope.scratch)) return null;
	if (paths.some(ruleDocument)) return null;
	if (paths.some((path) => IMAGE_EXTENSIONS.has(extname(path).toLowerCase()))) return null;
	if (userNamed(given, paths, scope.userText)) return null;
	return READ_REASON;
}

export function toolCallReason(
	toolName: string,
	input: unknown,
	cwd: string,
	home: string = homedir(),
	scope?: ReadScope,
): string | null {
	if (!input || typeof input !== "object") return null;
	const fields = input as Record<string, unknown>;
	if (toolName === "lsp_fix") return lspFixReason(fields, cwd);
	if (scope && LOOKUP_TOOLS.has(toolName)) return readReason(toolName, fields, cwd, { ...scope, home: scope.home ?? home });
	return editReason(toolName, fields.path, cwd, home);
}
