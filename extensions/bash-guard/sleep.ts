// Un `sleep` largo espera todo su tiempo aunque el trabajo haya acabado mucho antes, y la llamada queda parada.
// Dentro de un bucle es un sondeo, y tras un `&` no detiene la llamada. Los dos corren.
import { stripHeredocs } from "./guard.ts";

const LONG_SLEEP = 60;
const UNITS: Record<string, number> = { "": 1, s: 1, m: 60, h: 3600, d: 86400 };
const DURATION = /^(\d+(?:\.\d*)?|\.\d+)([smhd]?)$/;
// Una palabra incluye sus cadenas, escapes y `${…}`. Comentarios y redirecciones, con su destino, no son órdenes.
const WORD = /(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|\$\{[^}]*\}|[^\s;&|()<>'"\\`])+/.source;
const TOKEN = new RegExp(String.raw`(?<comment>#[^\n]*)|(?<redirect>(?:\d*(?:>>|>\||<<<|<<|<>|>|<)&?|&>>?)[ \t]*(?:${WORD})?)|(?<operator>&&|\|\||;;|\|&|[;&|()\n\x60])|(?<word>${WORD})`, "g");
const CLOSERS: Record<string, string> = { "(": ")", "{": "}", if: "fi", case: "esac", for: "done", select: "done", while: "done", until: "done" };
// Tras estas palabras sigue una lista de datos, no una orden.
const LISTS = new Set(["for", "select", "case"]);
const PREFIX = /^(do|then|else|elif|time|!|command|\w+\+?=.*)$/;

// Los segundos del primer `sleep` de 60 o más que detiene la llamada, o null.
export function fixedSleep(command: string): number | null {
	// Un marco por bloque abierto. `list` es la lista en curso, que un `&` desengancha entera.
	const frames = [{ closer: "", list: [] as number[], done: [] as number[] }];
	const top = () => frames[frames.length - 1];
	const open = (opener: string) => frames.push({ closer: CLOSERS[opener], list: [], done: [] });
	// Lo que hay en un bucle se descarta. Un `)` de `case` no cierra nada.
	const close = (closer: string) => {
		if (top().closer !== closer) return;
		const block = frames.pop()!;
		if (closer !== "done") top().list.push(...block.done, ...block.list);
	};
	let words: string[] = [];
	const endCommand = () => {
		while (words.length) {
			const word = words[0];
			if (Object.hasOwn(CLOSERS, word)) open(word);
			else if (["}", "fi", "esac", "done"].includes(word)) close(word);
			else if (!PREFIX.test(word)) break;
			words = LISTS.has(word) ? [] : words.slice(1);
		}
		const [name, ...args] = words.map((word) => word.replace(/['"]/g, ""));
		words = [];
		if (name?.replace(/^.*\//, "") !== "sleep") return;
		const durations = args.map((arg) => arg.match(DURATION));
		if (!durations.every((duration) => !!duration)) return;
		const seconds = durations.reduce((sum, [, number, unit]) => sum + Number(number) * UNITS[unit], 0);
		if (seconds >= LONG_SLEEP) top().list.push(seconds);
	};
	// Tras `&&`, `||` o `|`, un salto de línea no acaba la lista.
	let continues = false;
	for (const { groups } of stripHeredocs(command).replace(/\\\n/g, " ").matchAll(TOKEN)) {
		const { word, operator } = groups as { word?: string; operator?: string };
		if (word) words.push(word);
		if (word) continues = false;
		if (!operator || (operator === "\n" && continues)) continue;
		endCommand();
		continues = ["&&", "||", "|", "|&"].includes(operator);
		if (operator === "(") open("(");
		else if (operator === ")") close(")");
		else if (operator === "&") top().list = [];
		else if ([";", ";;", "\n"].includes(operator)) top().done.push(...top().list.splice(0));
	}
	endCommand();
	while (frames.length > 1) close(top().closer);
	return [...frames[0].done, ...frames[0].list][0] ?? null;
}

const REASON = [
	"Blocked before running: no part of this command ran. A `sleep` of 60 s or more outside a loop lasts its whole time, even when the work ended long before.",
	"Run the command itself in the foreground, with a `timeout` on the bash call, so it returns as soon as it ends.",
	"For a process already started, wait for its end with a loop that checks every 2 s and has a limit: `for i in $(seq 900); do kill -0 PID 2>/dev/null || break; sleep 2; done`.",
	"For anything else, such as a pipeline or a server, loop the same way on its own check.",
].join(" ");

export const fixedSleepBlock = (command: string) => (fixedSleep(command) === null ? undefined : { block: true, reason: REASON });
