// Bloquea en bash leer ficheros de un repositorio: llenaba el contexto sin límite y cada llamada lo releía de la caché.
// Fuera de un repositorio fff no indexa y la orden corre, salvo un grep lento. El aviso dice que nada corrió, para que el agente no lo compruebe.
// El prompt pide rutas absolutas porque los `cd` a otra copia causaban la mayoría de los bloqueos.
// Una orden que bloquea credentials-guard se le deja a él, para que su aviso no dependa del orden de carga.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { fixedSleepBlock } from "./sleep.ts";
import { credentialsReason } from "../credentials-guard/credentials.ts";
import { excludedInChild } from "../shared/t3.ts";
import { blockReason, FILE_COMMANDS, fileCommand, slowSearchBlock } from "./guard.ts";

const DEFAULT_SNIPPET = "- bash: Execute bash commands (ls, grep, find, etc.)";
// La lista sale de la que usa el guard para decidir, así que el prompt y el bloqueo no se separan.
const names = [...FILE_COMMANDS];
const GUARDED_SNIPPET = [
	"- bash: Execute bash commands (git, builds, tests, scripts).",
	`Bash refuses ${names.slice(0, -1).join(", ")} and ${names.at(-1)} on a repository's files, and the whole compound command then runs no part.`,
	"Use the read tool for files, the grep tool for contents and the find tool for paths, with absolute paths for another directory.",
	"`git check-ignore <path>` prints the path when it is ignored.",
].join(" ");

export default function bashGuard(pi: ExtensionAPI) {
	// En un hilo hijo de T3 Code, el rol que excluye bash-guard la apaga, como a un subagente nativo.
	pi.on("before_agent_start", (event, ctx) => {
		if (excludedInChild("bash-guard", ctx) || !event.systemPrompt.includes(DEFAULT_SNIPPET)) return undefined;
		return { systemPrompt: event.systemPrompt.replace(DEFAULT_SNIPPET, GUARDED_SNIPPET) };
	});

	pi.on("tool_call", (event, ctx) => {
		if (event.toolName !== "bash" || excludedInChild("bash-guard", ctx)) return undefined;
		if (credentialsReason(String(event.input.command ?? ""))) return undefined;
		const waiting = fixedSleepBlock(String(event.input.command ?? ""));
		if (waiting) return waiting;
		const blocked = fileCommand(String(event.input.command ?? ""), ctx.cwd);
		if (!blocked) return slowSearchBlock(String(event.input.command ?? ""), ctx.cwd);
		return { block: true, reason: blockReason(blocked, ctx.cwd) };
	});
}
