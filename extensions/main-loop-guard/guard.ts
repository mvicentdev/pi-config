import { existsSync, realpathSync, statSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CODE_ANSWERS } from "../feedback-reminder/location.ts";
import { injected } from "../shared/injected.ts";

export const EDIT_REASON =
	"Blocked before writing: the main loop does not change code or tests in a repository. Hand this change to a `worker` subagent with a complete brief: the goal, the exact paths, what stays untouched and the command that proves it.";

export const READ_REASON =
	"Blocked before reading: launch an `explorer` for code and earlier work, or a `researcher` for outside sources, with a self-contained prompt. Read directly only AGENTS.md, CLAUDE.md, SKILL.md, files in skills/, files in .agents/ outside artifacts/, and markdown in the pi agent directory outside sessions/ and borradores/. Read also the notes.md and register.md of .agents/artifacts/<work>/, temporary files, images and a file the user named. Search only inside skills/, a folder of .agents/ other than artifacts/, a temporary directory, or the docs/ and skills/ of the pi agent directory.";

export const WEB_REASON =
	"Blocked before reading: a `researcher` subagent does web reading. Launch one with the question.";

export const launchReason = (agentDir: string) =>
	`Blocked before launching: read ${join(agentDir, "docs", "ORCHESTRATION.md")} first, then launch again.`;

export const STOP_LINE = "Stop and report any fact that breaks this plan.";

// pi deja cambiar event.input en tool_call, y el Agent corre con la entrada cambiada. Por eso se corrige y no se bloquea.
// Cada Agent, nuevo o reanudado, corre en primer plano y acaba con STOP_LINE.
// Una definición de agente con run_in_background: true gana a la entrada. Ninguna de agents/ lo fija.
// delegate_task de T3 Code lleva el encargo en task y también acaba con STOP_LINE, pero conserva su modo.
export function prepareLaunch(toolName: string, input: unknown): void {
	const delegate = toolName.endsWith("__delegate_task");
	if ((toolName !== "Agent" && !delegate) || !input || typeof input !== "object") return;
	const fields = input as Record<string, unknown>;
	if (!delegate) fields.run_in_background = false;
	const key = delegate ? "task" : "prompt";
	const text = fields[key];
	if (typeof text !== "string" || text.trimEnd().endsWith(STOP_LINE)) return;
	fields[key] = `${text.trimEnd()}\n\n${STOP_LINE}`;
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
// history da lo que la sesión ya hizo. Se pide solo para las herramientas web y el Agent.
export interface ReadScope {
	agentDir: string;
	scratch: string[];
	userText?: string;
	home?: string;
	history?: () => History;
}

// Los mensajes del usuario sin skills expandidas ni mensajes inyectados, si la sesión leyó el docs/ORCHESTRATION.md instalado,
// y los responseId de fetch_content, los únicos que get_search_content abre.
export interface History {
	userTexts: string[];
	orchestrationRead: boolean;
	fetched: Set<string>;
}

// inline-skills antepone bloques <skill> al mensaje del usuario. Se quitan para quedarse con lo que escribió él.
export const SKILL_BLOCK = /<skill\s[^>]*>[\s\S]*?<\/skill>\s*/g;

// entries son las entradas de la rama de la sesión (ctx.sessionManager.getBranch()).
// Una read cuenta si su ruta llega al docs/ORCHESTRATION.md de agentDir y su resultado, con el mismo toolCallId, no es un error.
// pi-web-access deja el id del contenido guardado en details.responseId del resultado de fetch_content.
export function sessionHistory(entries: any[], cwd: string, agentDir: string, home: string = homedir()): History {
	const history: History = { userTexts: [], orchestrationRead: false, fetched: new Set() };
	const doc = realLocation(join(agentDir, "docs", "ORCHESTRATION.md"));
	const docReads = new Set<string>();
	for (const { type, message } of entries) {
		if (type !== "message") continue;
		if (message.role === "user") {
			const parts = typeof message.content === "string" ? [message.content] : message.content.map((block: any) => block.text ?? "");
			const text = parts.join("\n");
			if (!injected(text)) history.userTexts.push(text.replace(SKILL_BLOCK, ""));
		} else if (message.role === "assistant" && Array.isArray(message.content)) {
			for (const block of message.content) {
				const path = block.arguments?.path;
				if (block.type === "toolCall" && block.name === "read" && typeof path === "string" && realLocation(absolute(path, cwd, home)) === doc) docReads.add(block.id);
			}
		} else if (message.role === "toolResult" && !message.isError) {
			if (docReads.has(message.toolCallId)) history.orchestrationRead = true;
			const id = message.details?.responseId;
			if (message.toolName === "fetch_content" && typeof id === "string" && id) history.fetched.add(id);
		}
	}
	return history;
}

const WEB_TOOLS = new Set(["web_search", "fetch_content", "source_check", "get_search_content"]);
// webReason bloquea estas dos con cualquier entrada: el bucle principal no las ve (hideBlocked). Las otras dos pasan con URL o responseId.
export const ALWAYS_BLOCKED = ["web_search", "source_check"];

// fetch_content pasa si cada URL pedida está escrita tal cual en un mensaje del usuario, como el fichero nombrado.
// get_search_content pasa si su responseId salió de un fetch_content. Si no, solo lo reúne un `researcher`.
function webReason(toolName: string, fields: Record<string, unknown>, history: History): string | null {
	if (toolName === "fetch_content") {
		const urls = (Array.isArray(fields.urls) && fields.urls.length ? fields.urls : [fields.url]).map((url) => (typeof url === "string" ? url.trim() : ""));
		if (urls.every((url) => url && history.userTexts.some((text) => mentions(text, url, true)))) return null;
	} else if (toolName === "get_search_content") {
		const id = fields.responseId;
		if (typeof id === "string" && history.fetched.has(id)) return null;
	}
	return WEB_REASON;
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
const READ_SNIPPET = "- read: Read file contents";
// El agente decide buscar al leer las líneas de grep y de find, que arma pi-fff. Cada una lleva detrás su propio aviso.
const SEARCH_SNIPPETS = { grep: "- grep: Grep contents", find: "- find: Find files by path or glob" };
// pi-subagents manda usar read, grep y find directo cuando el destino se conoce. En el bucle principal el guard lo rechaza.
const DIRECT_RULE =
	"- For broad codebase exploration or research, spawn Agent with an appropriate subagent_type (e.g. Explore). Otherwise use direct tools (read, grep, find) when the target is already known.";
// Sin nombrar la herramienta: bajo T3 Code el Agent nativo se bloquea y ADAPTER.md dice cómo lanzar.
const GUARDED_RULE =
	"- For code or research, launch an `explorer` or `researcher` subagent. Use direct tools (read, grep, find) only where the read tool line allows.";

function listed(items: string[]): string {
	return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function readNotice(): string {
	// De AGENT_SEARCH_AREAS queda lo que no cuenta ya en cualquier sitio: docs/. skills/ vale en toda ruta (inRuleArea).
	const agentAreas = AGENT_SEARCH_AREAS.filter((dir) => !inRuleArea(join(sep, dir, "x"))).map((dir) => `${dir}/`);
	// El código y el trabajo anterior van en dos frases. En una sola, el agente leyó la lista de carpetas como todo lo rechazado.
	return [
		`The main loop's ${listed([...LOOKUP_TOOLS])} refuse code.`,
		`They also refuse earlier work: artifacts/ and the pi agent directory's ${listed(PRIOR_WORK.map((dir) => `${dir}/`))}.`,
		"Launch an `explorer` for those, or a `researcher` for outside sources.",
		`Read directly ${[...RULE_FILES].join(", ")}, skills/, .agents/, temporary files, images and pi agent directory markdown, outside earlier work.`,
		`Read also the ${listed([...WORK_NOTES])} of .agents/artifacts/<work>/ and files the user named.`,
		`Search directories only in skills/, .agents/ folders, temporary directories and ${listed(agentAreas)} of the pi agent directory.`,
	].join(" ");
}

// El prompt con el límite escrito en cada línea que lleva al agente a leer o a buscar. Cada línea se compara entera.
// Las otras remiten a la de read, que lleva el límite completo: sin ella no cambia nada. Una línea que falta se salta.
export function announce(systemPrompt: string): string | undefined {
	const lines = systemPrompt.split("\n");
	const read = lines.indexOf(READ_SNIPPET);
	if (read < 0) return undefined;
	lines[read] = `${READ_SNIPPET}. ${readNotice()}`;
	for (const [tool, snippet] of Object.entries(SEARCH_SNIPPETS)) {
		const at = lines.indexOf(snippet);
		if (at >= 0) lines[at] = `${snippet}. The main loop's ${tool} refuses code: launch an \`explorer\`.`;
	}
	const rule = lines.indexOf(DIRECT_RULE);
	if (rule >= 0) lines[rule] = GUARDED_RULE;
	return lines.join("\n");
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
	const history = (scope: ReadScope) => scope.history?.() ?? sessionHistory([], cwd, scope.agentDir, home);
	if (scope && WEB_TOOLS.has(toolName)) return webReason(toolName, fields, history(scope));
	// T3 Code lanza subagentes con la herramienta MCP delegate_task (mcp__t3-code__ o mcp__t3_code__).
	if (scope && (toolName === "Agent" || toolName.endsWith("__delegate_task"))) return history(scope).orchestrationRead ? null : launchReason(scope.agentDir);
	if (scope && LOOKUP_TOOLS.has(toolName)) return readReason(toolName, fields, cwd, { ...scope, home: scope.home ?? home });
	return editReason(toolName, fields.path, cwd, home);
}
