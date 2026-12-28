// Un `sleep` largo espera todo su tiempo aunque el trabajo haya acabado mucho antes, y la llamada queda parada.
// Dentro de un bucle es un sondeo, y tras un `&` no detiene la llamada. Los dos corren.
// Un bloqueo falso cuesta más que una pausa que se escapa: lo que el análisis no entiende pasa.

const LONG_SLEEP = 60;
const UNITS: Record<string, number> = { "": 1, s: 1, m: 60, h: 3600, d: 86400 };
const DURATION = /^(\d+(?:\.\d*)?|\.\d+)([smhd]?)$/;
// Una cadena entre comillas dobles puede llevar `$(…)` o comillas invertidas, con sus propias cadenas.
const QUOTED = /"(?:\\.|[^"\\])*"|'[^']*'/.source;
const SUBSTITUTION = String.raw`\$\((?:${QUOTED}|\\.|\([^()"']*\)|[^()"'\\])*\)|\x60(?:\\.|[^\x60\\])*\x60`;
const STRING = String.raw`"(?:\\.|${SUBSTITUTION}|\$(?!\()|[^"\\$\x60])*"`;
// Una palabra incluye sus cadenas, escapes y `${…}`. Comentarios y redirecciones, con su destino, no son órdenes.
const WORD = String.raw`(?:\$'(?:\\.|[^'\\])*'|'[^']*'|${STRING}|\\.|\$\{[^{}]*\}|[^\s;&|()<>'"\\\x60])+`;
const TOKEN = new RegExp(String.raw`#[^\n]*|(?:\d*(?:>>|>\||<<<|<<|<>|>|<)&?|&>>?)[ \t]*(?:${WORD})?|(?<empty>\(\s*\))|(?<operator>&&|\|\||;;|\|&|[;&|()\n\x60])|(?<word>${WORD})|(?<stray>["'])`, "g");
const CLOSERS: Record<string, string> = { "(": ")", "\x60": "\x60", "{": "}", if: "fi", case: "esac", for: "done", select: "done", while: "done", until: "done" };
// Tras estas palabras sigue una lista de datos, no una orden.
const LISTS = new Set(["for", "select", "case"]);
const PREFIX = /^(do|then|else|elif|time|!|command|\w+\+?=.*)$/;
const HEREDOC = /(?<!<)<<(?!<)(-?)[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s'"\\;&|()<>]+))/g;

// Quita los cuerpos de los heredocs, que son texto. Sin su delimitador, el resto de la orden se descarta.
function withoutHeredocs(command: string): string {
	const pending: { tabs: string; end: string }[] = [];
	let next = 0;
	const code: string[] = [];
	for (const line of command.split("\n")) {
		if (next === pending.length) {
			code.push(line);
			for (const [, tabs, single, double, bare] of line.matchAll(HEREDOC)) pending.push({ tabs, end: single ?? double ?? bare });
			continue;
		}
		const { tabs, end } = pending[next];
		const text = tabs ? line.replace(/^\t+/, "") : line;
		if (text !== end && !text.startsWith(`${end})`)) continue;
		code.push(text.slice(end.length));
		next++;
	}
	return code.join("\n");
}

function scan(command: string): number | null {
	const source = withoutHeredocs(command).replace(/\\\n/g, " ");
	// Un marco por bloque abierto, con la orden que sigue al cerrarlo. `list` es la lista en curso, que un `&` desengancha entera.
	const frames = [{ closer: "", drop: false, outer: [] as string[], list: null as number | null, done: null as number | null }];
	const top = () => frames[frames.length - 1];
	// Tras `f()` o `function f` viene un cuerpo que no corre aquí.
	let definition = false;
	const open = (opener: string, outer: string[] = []) => {
		frames.push({ closer: CLOSERS[opener], drop: definition || CLOSERS[opener] === "done", outer, list: null, done: null });
		definition = false;
	};
	// Lo que hay en un bucle o en una función se descarta. Un `)` de `case` no cierra nada.
	const close = (closer: string) => {
		if (top().closer !== closer) return [];
		const block = frames.pop()!;
		if (!block.drop) top().list ??= block.done ?? block.list;
		return block.outer;
	};
	let words: string[] = [];
	const endCommand = () => {
		let start = 0;
		for (; start < words.length; start++) {
			const word = words[start];
			if (word === "function") {
				definition = true;
				start++;
			} else if (Object.hasOwn(CLOSERS, word)) open(word);
			else if (["}", "fi", "esac", "done"].includes(word)) close(word);
			else if (!PREFIX.test(word)) break;
			if (LISTS.has(word)) start = words.length;
		}
		const [name, ...args] = words.slice(start).map((word) => word.replace(/['"]/g, ""));
		words = [];
		if (name?.replace(/^.*\//, "") !== "sleep") return;
		const durations = args.map((arg) => arg.match(DURATION));
		if (!durations.every((duration) => !!duration)) return;
		const seconds = durations.reduce((sum, [, number, unit]) => sum + Number(number) * UNITS[unit], 0);
		if (seconds >= LONG_SLEEP) top().list ??= seconds;
	};
	// Tras `&&`, `||` o `|`, un salto de línea no acaba la lista.
	let continues = false;
	for (const { groups, index } of source.matchAll(TOKEN)) {
		const { word, operator, empty, stray } = groups as Record<string, string | undefined>;
		const inside = /[$<>=]/.test(source.charAt(index - 1));
		if (stray) return null; // Una comilla sin pareja.
		if (empty && !inside) {
			endCommand();
			definition = true;
		}
		if (word) {
			words.push(word);
			continues = false;
		}
		if (!operator || (operator === "\n" && continues)) continue;
		continues = ["&&", "||", "|", "|&"].includes(operator);
		// `$(…)`, `<(…)` y las comillas invertidas van dentro de una orden, que sigue al cerrarse.
		if (operator === ")" || (operator === "\x60" && top().closer === "\x60")) {
			endCommand();
			words = close(operator);
		} else if (operator === "\x60" || (operator === "(" && inside)) {
			open(operator, words);
			words = [];
		} else {
			endCommand();
			if (operator === "(") open("(");
			else if (operator === "&") top().list = null;
			else if ([";", ";;", "\n"].includes(operator)) {
				top().done ??= top().list;
				top().list = null;
			}
		}
	}
	endCommand();
	while (frames.length > 1) close(top().closer);
	return frames[0].done ?? frames[0].list;
}

// Los segundos del primer `sleep` de 60 o más que detiene la llamada, o null. Un fallo del análisis deja pasar.
export function fixedSleep(command: string): number | null {
	try {
		return scan(command);
	} catch {
		return null;
	}
}

const REASON = [
	"Blocked before running: no part of this command ran. A `sleep` of 60 s or more outside a loop lasts its whole time, even when the work ended long before.",
	"Run the command itself in the foreground, with a `timeout` on the bash call.",
	"For a process that must outlive the call, start it with `<command> > /tmp/run.log 2>&1 & echo $!`, which prints its PID (`$!` does not reach a later call).",
	"Wait for it in another call with `timeout: 1900`, that number in place of PID, in a loop that checks every 2 s and has a limit of 1800 s: `[ PID -gt 0 ] && for i in $(seq 900); do kill -0 PID 2>/dev/null || break; sleep 2; done`.",
	"For anything else, such as a server, loop the same way on its own check.",
].join(" ");

export const fixedSleepBlock = (command: string) => (fixedSleep(command) === null ? undefined : { block: true, reason: REASON });
