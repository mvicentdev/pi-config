import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";

export const FILE_COMMANDS = new Set(["cat", "sed", "grep", "egrep", "rg", "find", "head", "tail"]);
const KEYWORDS = new Set(["do", "then", "else", "time", "!", "{", "("]);

// Heredocs y cadenas son texto. Se conserva lo que sigue al delimitador, como una redirección.
const stripLiterals = (command: string) =>
	command
		.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, " $3")
		.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''");

// Los tramos de una orden compuesta, sin el texto de cadenas ni heredocs. Cada uno puede ser una tubería.
export const commandSegments = (command: string) => stripLiterals(command).split(/&&|\|\||;|&|\n|\$\(|`/);
// Las palabras de una orden simple, sin prefijos de entorno (`VAR=x`) ni palabras clave de shell.
export const commandWords = (simple: string) => simple.trim().split(/\s+/).filter((word) => !/^\w+=/.test(word) && !KEYWORDS.has(word));

// Un `cat` que redirige a un fichero escribe sin imprimir. /dev/stdout y `>(…)` sí imprimen.
const isFile = (target: string | undefined) => !!target && !/^[&>(]/.test(target) && !target.startsWith("/dev/");
const writesToFile = (words: readonly string[]) =>
	words.some((word, index) => {
		const redirect = word.match(/^1?>>?(.*)$/);
		return !!redirect && isFile(redirect[1] || words[index + 1]);
	});

export function insideRepository(path: string): boolean {
	for (let dir = path; ; dir = dirname(dir)) {
		if (existsSync(join(dir, ".git"))) return true;
		if (dirname(dir) === dir) return false;
	}
}

const expandHome = (word: string) => (word === "~" || word.startsWith("~/") ? homedir() + word.slice(1) : word);

const PATTERN_FIRST = new Set(["grep", "egrep", "rg", "sed"]);
const PATTERN_OPTION = /^(-[a-zA-Z]*[ef]|--(regexp|file|expression))/;

// Una cadena o una variable cuentan como ruta relativa.
function operands(name: string, args: readonly string[]): string[] {
	const paths: string[] = [];
	let skipPattern = PATTERN_FIRST.has(name) && !args.some((arg) => PATTERN_OPTION.test(arg));
	const rest = [...args];
	while (rest.length) {
		const arg = rest.shift() as string;
		if (/^\d*>/.test(arg)) {
			if (/^\d*>>?&?$/.test(arg)) rest.shift();
			continue;
		}
		if (arg.startsWith("<")) {
			paths.push(arg.slice(1) || rest.shift() || "");
			continue;
		}
		if (name === "find" && /^[-(!]/.test(arg)) break;
		// `-e` toma el patrón como palabra siguiente.
		if (PATTERN_FIRST.has(name) && /^(-e|--regexp|--expression)$/.test(arg)) {
			if (!/^\d*</.test(rest[0] ?? "")) rest.shift();
			continue;
		}
		if (arg.startsWith("-") || /^\d+$/.test(arg)) continue;
		if (skipPattern) skipPattern = false;
		else paths.push(arg);
	}
	return paths;
}

// Devuelve las rutas absolutas que lee dentro de un repositorio, o null. Sin operandos lee cwd y no nombra ninguna.
function readsRepository(name: string, args: readonly string[], cwd: string, inRepo: (path: string) => boolean): string[] | null {
	const paths = operands(name, args).map((path) => resolve(cwd, expandHome(path)));
	const inside = paths.filter(inRepo);
	return inside.length || (!paths.length && inRepo(cwd)) ? inside : null;
}

function changeDirectory(cwd: string, args: readonly string[]): string {
	const target = args.find((arg) => !arg.startsWith("-") || arg === "-");
	if (target === "-") return cwd;
	return resolve(cwd, expandHome(target ?? "~"));
}

// fff indexa por ruta absoluta cualquier copia de trabajo, sin `cd`.
export function blockReason({ name, directory, paths }: { name: string; directory: string | null; paths: readonly string[] }, cwd: string): string {
	const where = directory && directory !== cwd ? ` For ${directory}, pass absolute paths under it to read, grep and find.` : "";
	const files = paths.join(", ");
	return [
		`Blocked before running: no part of this command ran. \`${name}\` is not run through bash inside a repository.`,
		name === "sed -i"
			? `Change ${files || "a file"} with the edit tool, one call per file with all its edits.`
			: files
				? `Read ${files} with the read tool, one call per file in the same block, using offset/limit for a range.`
				: "Read a file with the read tool, using offset/limit for a range. For several files, call read once per file in the same block.",
		`Search contents with the grep tool and paths with the find tool.${where}`,
		"Rerun git, builds and the other parts in a bash call of their own.",
		"Piping another command's output (`cmd | tail`), exact counts (`… | wc -l`), `cat > file` writes and reads outside any repository are allowed.",
	].join(" ");
}

// Lo que sigue a `|` recorta la salida de otra orden, así que solo cuenta la primera.
export function fileCommand(
	command: string,
	cwd: string = process.cwd(),
	inRepo: (path: string) => boolean = insideRepository,
): { name: string; directory: string | null; paths: string[] } | null {
	for (const segment of commandSegments(command)) {
		const pipeline = segment.split("|");
		const last = pipeline.at(-1)?.trim().split(/\s+/)[0];
		if (pipeline.length > 1 && last === "wc") continue;
		const words = commandWords(pipeline[0]);
		const name = words[0]?.replace(/^.*\//, "");
		if (name === "cat" && pipeline.length === 1 && writesToFile(words)) continue;
		if (name === "cd") cwd = changeDirectory(cwd, words.slice(1));
		const shown = name === "sed" && words.some((word) => /^(-[a-zA-Z]*i|--in-place)/.test(word)) ? "sed -i" : name;
		const paths = name && FILE_COMMANDS.has(name) ? readsRepository(name, words.slice(1), cwd, inRepo) : null;
		// El aviso solo nombra rutas si todas son literales simples.
		if (paths) return { name: shown, directory: inRepo(cwd) ? cwd : null, paths: paths.every((path) => /^[\w./@:-]+$/.test(path)) ? [...new Set(paths)] : [] };
	}
	return null;
}

// Un grep que recorre directorios o lee un fichero enorme tarda hasta minutos, y rg hace lo mismo en una fracción del tiempo.
const GREPS = new Set(["grep", "egrep"]);
// `-r` o `-R`, sueltas o agrupadas. Tras una letra que toma valor (`-e`, `-A`), el resto de la palabra es ese valor.
const RECURSIVE = /^(-[^-efmABCdD]*[rR]|--(dereference-)?recursive$)/;
const LARGE_FILE = 50 * 1024 * 1024;

const onPath = (name: string) => (process.env.PATH ?? "").split(delimiter).some((dir) => !!dir && existsSync(join(dir, name)));

const FILE_GLOB = /[*?[][^/]*\.\w+$/;

// Solo mira el tamaño. Lo que no existe cuenta solo en un grep recursivo, salvo un glob de ficheros.
function isSlowTarget(path: string, recursive: boolean): boolean {
	if (FILE_GLOB.test(path)) return false;
	try {
		const stats = statSync(path);
		return stats.isFile() ? stats.size >= LARGE_FILE : recursive && stats.isDirectory();
	} catch {
		return recursive;
	}
}

// De una ruta que empieza por variable o cadena, o relativa tras un `cd` a una de ellas, no se sabe dónde está.
function searchTarget(path: string, cwd: string): string | null {
	const expanded = expandHome(path.replace(/^\$(HOME\b|\{HOME\})/, "~").replace(/\)+$/, ""));
	if (/^(\$|'')/.test(expanded) || (!isAbsolute(expanded) && /\/(\$|'')/.test(cwd))) return null;
	return resolve(cwd, expanded);
}

// Lo de dentro de un repositorio lo decide fileCommand. Tras una tubería, un grep sin ficheros filtra y no recorre nada.
export function slowSearch(command: string, cwd: string, inRepo: (path: string) => boolean = insideRepository): boolean {
	// Una sustitución parte el tramo. En su sitio queda una variable: de ese destino no se sabe nada, y no es `.` ni el HOME.
	for (const segment of commandSegments(command.replace(/(?<=[ \t])(?=\$\(|`)/g, "$_;"))) {
		for (const [position, simple] of segment.split("|").entries()) {
			const words = commandWords(simple);
			const name = words[0]?.replace(/^.*\//, "") ?? "";
			const args = words.slice(1);
			if (name === "cd" && !position) cwd = changeDirectory(cwd, args);
			if (!GREPS.has(name)) continue;
			const recursive = args.some((arg) => RECURSIVE.test(arg));
			const named = operands(name, args);
			const paths = !named.length && recursive && !position ? ["."] : named;
			const slow = paths.some((path) => {
				const target = searchTarget(path, cwd);
				return target !== null && !inRepo(target) && isSlowTarget(target, recursive);
			});
			if (slow) return onPath("rg");
		}
	}
	return false;
}

const SLOW_SEARCH_REASON = [
	"Blocked before running: no part of this command ran. This `grep` searches a directory tree or a file of 50 MB or more outside a repository, where rg is many times faster.",
	"Run it as `rg -uu <pattern> <paths>`: `-uu` includes ignored and hidden files, as grep does.",
	"rg is recursive by default, so drop -r (its -r replaces text). Use -g for --include, and -L to follow symlinks as -R does.",
	"In rg, write alternation as `a|b`, not `a\\|b`.",
].join(" ");

export const slowSearchBlock = (command: string, cwd: string) => (slowSearch(command, cwd) ? { block: true, reason: SLOW_SEARCH_REASON } : undefined);
