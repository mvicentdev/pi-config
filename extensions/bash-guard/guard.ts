import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";

export const FILE_COMMANDS = new Set(["cat", "sed", "grep", "egrep", "rg", "find", "head", "tail"]);
const KEYWORDS = new Set(["do", "then", "else", "time", "!", "{", "("]);

// Heredocs y cadenas son texto. Se conserva lo que sigue al delimitador, como una redirección.
export const stripHeredocs = (command: string) => command.replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, " $3");
const stripLiterals = (command: string) =>
	stripHeredocs(command)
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

// Un grep recursivo del historial de sesiones, o de un fichero enorme, tarda hasta minutos. rg tarda una fracción.
const HISTORY = [".pi/agent/sessions", ".claude/projects", ".codex/sessions"].map((dir) => join(homedir(), dir, "/"));
// Comentarios, palabras con sus comillas y escapes, y separadores de órdenes. El `&` de una redirección es parte de la palabra.
const TOKEN = /(?<![^\s;&|()])#[^\n]*|(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[<>]&|&>|[^\s;&|()'"\\<>]+|[<>])+|&&|\|\||[;&|()\n]/g;
// Delante de una orden pueden ir entornos, palabras de shell y `timeout`, con sus opciones.
const PREFIX = /^(\w+=.*|if|then|elif|else|do|while|until|time|command|g?timeout|-.*|\d+(\.\d+)?[smhd]?|!|\{)$/;
// `-r` o `-R`, sueltas o agrupadas. Tras una letra que toma valor (`-e`, `-A`), el resto de la palabra es ese valor.
const RECURSIVE = /^(-[^-efmABCdD]*[rR]|--(dereference-)?recursive$)/;
const NUMBER = /^\d+$/;
// Opciones cuyo valor es la palabra siguiente. Un `-e` suelto lo trata `operands`.
const TAKES_VALUE = /^(-[^-]*[mABCdD]|-[^-]+e|--(max-count|after-context|before-context|context))$/;

// Un fichero cuenta por su tamaño. Un árbol, o lo que no existe, si el grep es recursivo y alcanza el historial.
function isSlowTarget(path: string, recursive: boolean, inRepo: (path: string) => boolean): boolean {
	try {
		const stats = statSync(path);
		if (stats.isFile()) return stats.size >= 50 * 1024 * 1024 && !inRepo(path);
	} catch {}
	return recursive && HISTORY.some((root) => join(path, "/").startsWith(root) || root.startsWith(join(path, "/")));
}

// Tras una tubería, un grep sin ficheros filtra y no recorre nada.
export function slowSearch(command: string, cwd: string, inRepo: (path: string) => boolean = insideRepository): boolean {
	const source = stripHeredocs(command.replace(/\\\n/g, " ")).replace(/`([^`]*)`/g, "$$($1)");
	const outer: { cwd: string; words: string[]; piped: boolean }[] = [];
	let words: string[] = [];
	let piped = false;
	let closed = -1;
	for (const { 0: token, index } of `${source}\n`.matchAll(TOKEN)) {
		if (token.startsWith("#")) continue;
		if (!/^([;&|()\n]|&&|\|\|)$/.test(token)) {
			// La palabra como la recibe la orden. Entre comillas, `-…` y `<…` no son opción ni redirección.
			const word = token.replace(/'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)/g, "$1$2$3").replace(/^\$(HOME\b|\{HOME\})/, "~");
			const argument = /^['"](-|\d*[<>])/.test(token) ? "''" : word;
			// Lo pegado al `)` de un `$(…)` es parte de la misma palabra.
			if (index === closed && words.length) words[words.length - 1] += argument;
			else words.push(argument);
			continue;
		}
		// `$(…)` va dentro de una orden, que sigue al cerrarse.
		if (token === "(" && words.at(-1)?.endsWith("$")) {
			outer.push({ cwd, words, piped });
			words = [];
			piped = false;
			continue;
		}
		while (words.length && PREFIX.test(words[0])) words.shift();
		const name = words.shift()?.replace(/^.*\//, "");
		if (name === "cd" && !piped) cwd = changeDirectory(cwd, words);
		if (name === "grep" || name === "egrep") {
			const recursive = words.some((word) => RECURSIVE.test(word));
			// `operands` descarta los números. Uno que no es el valor de una opción es aquí el patrón o una ruta.
			const args = words.filter((word, i) => !NUMBER.test(word) || !TAKES_VALUE.test(words[i - 1] ?? ""));
			const named = operands(name, args.map((word) => (NUMBER.test(word) ? `./${word}` : word)));
			// De una ruta que empieza por variable, o relativa tras un `cd` a una, no se sabe dónde está.
			const known = (!named.length && recursive && !piped ? ["."] : named).map(expandHome).filter((path) => !path.startsWith("$") && (isAbsolute(path) || !cwd.includes("/$")));
			const slow = known.some((path) => isSlowTarget(resolve(cwd, path), recursive, inRepo));
			if (slow) return (process.env.PATH ?? "").split(delimiter).some((dir) => !!dir && existsSync(join(dir, "rg")));
		}
		piped = token === "|" || (piped && token === "\n" && !name);
		words = [];
		if (token === "(") outer.push({ cwd, words: [], piped: false });
		else if (token === ")") {
			// Un `cd` entre paréntesis no sale de ellos.
			({ cwd, words, piped } = outer.pop() ?? { cwd, words, piped });
			closed = index + 1;
		}
	}
	return false;
}

const SLOW_SEARCH_REASON = [
	"Blocked before running: no part of this command ran. This `grep` searches the session history or a file of 50 MB or more; rg is many times faster.",
	"Run it as `rg -uuu <pattern> <paths>`: `-uuu` searches ignored, hidden and binary files, as grep does.",
	"Drop -r, -E, -h and -I (in rg they mean something else; --no-filename replaces -h) and use `--glob='<glob>'` for --include.",
	"rg takes extended syntax: `|`, `{n,m}`, `+`, `?` and `( )` are operators without a backslash, and a backslash makes them literal.",
].join(" ");

export const slowSearchBlock = (command: string, cwd: string) => (slowSearch(command, cwd) ? { block: true, reason: SLOW_SEARCH_REASON } : undefined);
