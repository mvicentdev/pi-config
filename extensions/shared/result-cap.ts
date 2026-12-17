import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// El resultado de un subagente entra entero en el contexto del bucle principal. Pasadas estas palabras se corta.
export const WORD_CAP = 400;
const VERDICT = /^\s*(?:\*\*)?Verdict:.*$/gm;

// El texto entero va a un fichero cuyo nombre sale de su hash: el mismo texto da la misma ruta y no se escribe dos veces.
export function capResult(text: string, cap = WORD_CAP): string {
	const words = [...text.matchAll(/\S+/g)];
	if (words.length <= cap) return text;
	const end = words[cap - 1].index + words[cap - 1][0].length;
	const head = text.slice(0, end);
	const verdict = [...text.slice(end).matchAll(VERDICT)].at(-1)?.[0].trim();
	const dir = join(tmpdir(), "pi-results");
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	const path = join(dir, `${createHash("sha1").update(text).digest("hex").slice(0, 12)}.md`);
	writeFileSync(path, text);
	return `${head}${verdict && !head.match(VERDICT) ? `\n${verdict}` : ""}\n\n[Cut at ${cap} of ${words.length} words. Full text: ${path} (read it with the read tool)]`;
}
