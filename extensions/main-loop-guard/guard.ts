import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CODE_ANSWERS } from "../feedback-reminder/location.ts";

export const EDIT_REASON =
	"Blocked before writing: the main loop does not change code or tests in a repository. Hand this change to a `worker` subagent with a complete brief: the goal, the exact paths, what stays untouched and the command that proves it.";

export const READ_REASON =
	"Blocked before reading: launch an `explorer` for code and earlier work, or a `researcher` for outside sources, with a self-contained prompt. Read directly only AGENTS.md, CLAUDE.md, SKILL.md, files in skills/, files in .agents/ outside artifacts/, and markdown in the pi agent directory outside sessions/ and borradores/. Read also the notes.md and register.md of .agents/artifacts/<work>/, temporary files, images and a file the user named. Search only inside skills/, a folder of .agents/ other than artifacts/, a temporary directory, or the docs/ and skills/ of the pi agent directory.";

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

// Lo que el bucle principal lee sin subagente. agentDir es el directorio de pi (getAgentDir).
// scratch son los temporales: sus notas y el registro que pi deja al truncar la salida de bash ($TMPDIR/pi-bash-*.log).
// userText es el último mensaje del usuario. home sustituye a ~ en las pruebas.
export interface ReadScope {
	agentDir: string;
	scratch: string[];
	userText?: string;
	home?: string;
}

export const DEFAULT_SCRATCH = ["/tmp", "/private/tmp", tmpdir()];

// Trabajo anterior dentro del directorio de pi: las sesiones pasadas y los borradores.
const PRIOR_WORK = ["sessions", "borradores"];
// Las áreas del directorio de pi donde se busca sin subagente: no guardan nada bloqueado.
const AGENT_SEARCH_AREAS = ["docs", "skills"];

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

// .agents/artifacts guarda trabajo anterior: es contexto que reúne un subagente, no una regla.
// Solo las notas y el registro del trabajo en curso se leen directo (isWorkNote).
function inArtifacts(path: string): boolean {
	const parts = path.split(sep);
	const agents = parts.indexOf(".agents");
	return agents >= 0 && parts[agents + 1] === "artifacts";
}

// Las notas y el registro del propio trabajo: notes.md o register.md justo dentro de .agents/artifacts/<trabajo>/.
// Una nota con otro nombre, otra profundidad o un enlace a fuera de esa carpeta sigue siendo trabajo anterior.
const WORK_NOTES = new Set(["notes.md", "register.md"]);
function isWorkNote(path: string): boolean {
	const parts = path.split(sep);
	const agents = parts.indexOf(".agents");
	return agents >= 0 && parts[agents + 1] === "artifacts" && parts.length === agents + 4 && !!parts[agents + 2] && WORK_NOTES.has(parts[agents + 3]);
}

// Dentro de una carpeta skills/, o de una carpeta de .agents/ que no es artifacts/.
function inRuleArea(path: string): boolean {
	const parts = path.split(sep);
	const agents = parts.indexOf(".agents");
	return parts.includes("skills") || (agents >= 0 && agents + 1 < parts.length && parts[agents + 1] !== "artifacts");
}

function escapeRegExp(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Una ruta cuenta entera: no vale como cola de otra ruta, de ~/… ni de una URL. Un nombre suelo sí admite una / delante.
function mentions(text: string, name: string, whole: boolean): boolean {
	const before = whole ? "(?<![\\w\\-./~])" : "(?<![\\w\\-.~])";
	return new RegExp(`${before}${escapeRegExp(name)}(?![\\w\\-/]|\\.\\w)`).test(text);
}

function isFile(path: string): boolean {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

// El usuario nombró un fichero que existe cuando su mensaje cita su ruta completa: la escrita, la absoluta o la relativa a la sesión.
// También vale su nombre, si lleva extensión. Nunca abre un directorio, ni una ruta escrita con ~ o como URL.
function userNamed(given: string, target: string, cwd: string, text: string | undefined): boolean {
	if (!text || !isFile(target)) return false;
	const bare = given.trim().replace(/^@/, "");
	const written = bare.startsWith("~") || bare.startsWith("file:") ? [] : [bare];
	const rel = relative(cwd, target);
	if ([...written, target, rel].some((path) => path && mentions(text, path, true))) return true;
	const name = basename(target);
	return extname(name) !== "" && mentions(text, name, false);
}

// El trabajo anterior se bloquea antes de cada permiso: .agents/artifacts/ y las sesiones y borradores de pi.
function priorWork(paths: string[], scope: ReadScope): boolean {
	return paths.some(inArtifacts) || underAny(paths, PRIOR_WORK.map((dir) => join(scope.agentDir, dir)));
}

// Un fichero se lee sin subagente si es una regla, una skill, markdown de pi, un temporal, una imagen o lo nombró el usuario.
// Del trabajo anterior solo se lee el fichero que nombró el usuario.
function fileAllowed(given: string, target: string, cwd: string, scope: ReadScope): boolean {
	const paths = [target, realLocation(target)];
	if (paths.every(isWorkNote) && !underAny(paths, PRIOR_WORK.map((dir) => join(scope.agentDir, dir)))) return true;
	if (priorWork(paths, scope)) return userNamed(given, target, cwd, scope.userText);
	// El prompt de feedback-reminder ordena abrir esta guía. Se compara por la ruta real: el paquete de reglas puede estar fuera del directorio de pi.
	if (realLocation(target) === realLocation(CODE_ANSWERS)) return true;
	if (paths.every((path) => extname(path).toLowerCase() === ".md") && underAny(paths, [scope.agentDir])) return true;
	if (paths.some((path) => RULE_FILES.has(basename(path)))) return true;
	if (paths.some(inRuleArea)) return true;
	if (underAny(paths, scope.scratch)) return true;
	if (paths.some((path) => IMAGE_EXTENSIONS.has(extname(path).toLowerCase()))) return true;
	return userNamed(given, target, cwd, scope.userText);
}

// Un directorio se recorre sin subagente solo si queda dentro de un área que no guarda nada bloqueado.
// El directorio de pi, .agents y cualquier antepasado de un área bloqueada quedan fuera.
function directoryAllowed(target: string, scope: ReadScope): boolean {
	const paths = [target, realLocation(target)];
	if (priorWork(paths, scope)) return false;
	if (paths.some(inRuleArea)) return true;
	return underAny(paths, [...scope.scratch, ...AGENT_SEARCH_AREAS.map((dir) => join(scope.agentDir, dir))]);
}

const GLOB = /[*?[\]{}]/;

// pi-fff toma la ruta de grep, find y ls como un glob. Cuenta el directorio antes del primer tramo con un comodín.
function staticPrefix(path: string): string {
	const segments = path.split("/");
	const first = segments.findIndex((segment) => GLOB.test(segment));
	const prefix = segments.slice(0, first).join("/");
	return prefix || (path.startsWith("/") ? "/" : ".");
}

// El aviso del prompt de sistema, antes de la primera llamada. Cita los nombres de las listas con las que decide el guard.
// pi arma la línea de read con este texto, y el aviso va detrás. Los subagentes no lo reciben: no cargan la extensión.
export const READ_SNIPPET = "- read: Read file contents";

function listed(items: string[]): string {
	return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

export function readNotice(): string {
	// De AGENT_SEARCH_AREAS queda lo que no cuenta ya en cualquier sitio: docs/. skills/ vale en toda ruta (inRuleArea).
	const agentAreas = AGENT_SEARCH_AREAS.filter((dir) => !inRuleArea(join(sep, dir, "x"))).map((dir) => `${dir}/`);
	return [
		`The main loop's read, grep, find and ls refuse code and earlier work: artifacts/ and the pi agent directory's ${listed(PRIOR_WORK.map((dir) => `${dir}/`))}.`,
		"Launch an `explorer` for those, or a `researcher` for outside sources.",
		`Read directly ${[...RULE_FILES].join(", ")}, skills/, .agents/, temporary files, images and pi agent directory markdown, outside earlier work.`,
		`Read also the ${listed([...WORK_NOTES])} of .agents/artifacts/<work>/ and files the user named.`,
		`Search directories only in skills/, .agents/ folders, temporary directories and ${listed(agentAreas)} of the pi agent directory.`,
	].join(" ");
}

export function readReason(toolName: string, input: unknown, cwd: string, scope: ReadScope): string | null {
	if (!LOOKUP_TOOLS.has(toolName) || !input || typeof input !== "object") return null;
	const raw = (input as Record<string, unknown>).path;
	const given = typeof raw === "string" && raw.trim() ? raw : undefined;
	if (!given && toolName === "read") return null;
	if (given && toolName !== "read" && GLOB.test(given)) {
		const prefix = absolute(staticPrefix(given.trim()), cwd, scope.home ?? homedir());
		return directoryAllowed(prefix, scope) ? null : READ_REASON;
	}
	// grep, find y ls sin ruta recorren el directorio de la sesión.
	const target = absolute(given ?? ".", cwd, scope.home ?? homedir());
	const file = toolName === "read" || ((toolName === "grep" || toolName === "find") && isFile(target));
	const allowed = file ? fileAllowed(given ?? "", target, cwd, scope) : directoryAllowed(target, scope);
	return allowed ? null : READ_REASON;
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
