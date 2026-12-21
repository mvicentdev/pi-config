// El bucle principal llevaba a mano un fichero de notas y un registro de lo que creaba el trabajo.
// Olvidaba apuntes, los ficheros vivían en /tmp y la compactación perdía casi todos los detalles repetidos.
// Esta extensión apunta cada evento en una línea JSON de ~/.local/state/pi-work/<sesión>.jsonl y, tras compactar, devuelve un resumen.
// Nunca lanza: el agente en vivo carga este código, así que todo fallo de lectura o escritura se ignora.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { commandSegments, commandWords } from "../bash-guard/guard.ts";
import { isT3Child } from "../shared/t3.ts";

export interface Entry {
	ts?: string;
	kind: string;
	[field: string]: unknown;
}

const stateDir = () => process.env.PI_WORK_STATE_DIR || join(homedir(), ".local", "state", "pi-work");
export const ledgerPath = (sessionId: string) => join(stateDir(), `${sessionId.replace(/[^\w.-]/g, "_")}.jsonl`);

const args = (words: string[]) => words.filter((word) => !word.startsWith("-"));

// Los eventos de git de una orden bash. Cada tramo es una orden simple: `git [-C dir] <sub> ...`.
// ponytail: las comillas ya se quitaron, así que un nombre con espacios no se lee entero.
export function parseGit(command: string, cwd: string): Entry[] {
	const found: Entry[] = [];
	for (const segment of commandSegments(command)) {
		if (commandWords(segment)[0] !== "git") continue;
		// commandWords quita `clave=valor`, también el de `git -c clave=valor`. Se parte de nuevo desde `git`.
		let words = segment.trim().split(/\s+/);
		words = words.slice(words.indexOf("git"));
		let dir = cwd;
		words = words.slice(1);
		while (words[0] === "-C" || words[0] === "-c") {
			if (words[0] === "-C" && words[1]) dir = resolve(dir, words[1]);
			words = words.slice(2);
		}
		const [sub, ...rest] = words;
		const flag = (...names: string[]) => rest.some((w) => names.includes(w));
		const after = (...names: string[]) => rest[rest.findIndex((w) => names.includes(w)) + 1];
		if (sub === "worktree" && (rest[0] === "add" || rest[0] === "remove")) {
			const path = args(rest.slice(1).filter((w, i, all) => !/^-[bB]$/.test(all[i - 1] ?? "")))[0];
			if (path) found.push({ kind: `worktree_${rest[0]}`, path: resolve(dir, path) });
			const branch = after("-b", "-B");
			if (rest[0] === "add" && branch) found.push({ kind: "branch_add", branch });
		} else if (sub === "branch") {
			const names = args(rest);
			if (flag("-d", "-D", "--delete")) for (const branch of names) found.push({ kind: "branch_remove", branch });
			else if (!flag("-m", "-M", "-c", "-C", "-l", "--list", "-a", "-r", "--show-current") && names[0]) found.push({ kind: "branch_add", branch: names[0] });
		} else if (sub === "checkout" && flag("-b", "-B")) found.push({ kind: "branch_add", branch: after("-b", "-B") });
		else if (sub === "switch" && flag("-c", "-C", "--create")) found.push({ kind: "branch_add", branch: after("-c", "-C", "--create") });
		else if (sub === "commit" || sub === "merge" || sub === "push") found.push({ kind: sub });
	}
	return found.filter((e) => e.kind !== "branch_add" || typeof e.branch === "string");
}

const isLaunch = (toolName: string) => toolName === "Agent" || toolName.endsWith("delegate_task");
const text = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 120) : undefined);

// El id vuelve en el texto («Agent ID: x») o en details. delegate_task no fija formato, así que es lo que se encuentra.
function launchEntry(toolName: string, input: any, result: any): Entry {
	const output = JSON.stringify(result?.content ?? "");
	const id = result?.details?.agentId ?? result?.details?.threadId ?? /(?:Agent ID|thread ?Id|threadId)\W+([\w:.-]+)/i.exec(output.replace(/\\n/g, "\n"))?.[1];
	return { kind: "subagent", tool: toolName, title: text(input?.title ?? input?.description), role: text(input?.role ?? input?.subagent_type), id };
}

const short = (path: string) => path.split("/").slice(-2).join("/");

// El resumen que recibe el modelo tras compactar: menos de 150 palabras, líneas simples.
export function view(entries: Entry[], path: string): string {
	const worktrees = new Set<string>();
	const branches = new Set<string>();
	const last: Record<string, Entry> = {};
	const agents: Entry[] = [];
	for (const e of entries) {
		if (e.kind === "worktree_add") worktrees.add(String(e.path));
		else if (e.kind === "worktree_remove") worktrees.delete(String(e.path));
		else if (e.kind === "branch_add") branches.add(String(e.branch));
		else if (e.kind === "branch_remove") branches.delete(String(e.branch));
		else if (e.kind === "subagent") agents.push(e);
		else last[e.kind] = e;
	}
	const list = (items: Iterable<string>) => [...items].slice(-8).join(", ") || "none";
	const lines = [`Work ledger, kept outside the conversation. Read the rest at ${path}`];
	lines.push(`Open worktrees: ${list([...worktrees].map(short))}`);
	lines.push(`Open branches: ${list(branches)}`);
	lines.push(`Subagents launched: ${agents.length}${agents.length ? ". Latest: " + agents.slice(-4).map((a) => [a.role, a.title, a.id].filter(Boolean).join(" ").slice(0, 60)).join("; ") : ""}`);
	for (const kind of ["commit", "merge", "push"]) lines.push(`Last ${kind}: ${last[kind] ? `${last[kind].ts} exit ${last[kind].exit} in ${short(String(last[kind].cwd))}` : "none"}`);
	return lines.join("\n");
}

export function readLedger(path: string): Entry[] {
	try {
		return readFileSync(path, "utf8").split("\n").flatMap((line) => {
			try {
				return line ? [JSON.parse(line)] : [];
			} catch {
				return [];
			}
		});
	} catch {
		return [];
	}
}

export default function workState(pi: ExtensionAPI) {
	// Un hilo hijo de T3 Code es el subagente: no es el bucle principal.
	if (isT3Child()) return;
	const started = new Map<string, { toolName: string; input: any; cwd: string }>();
	let compacted = false;
	const pathOf = (ctx: any) => ledgerPath(String(ctx.sessionManager.getSessionId()));

	pi.on("tool_execution_start", (event: any, ctx: any) => {
		try {
			// Una llamada de otra herramienta (parentToolCallId) no es del bucle principal.
			if (!("parentToolCallId" in event) && (event.toolName === "bash" || isLaunch(event.toolName))) started.set(event.toolCallId, { toolName: event.toolName, input: event.args, cwd: ctx.cwd });
		} catch {}
	});
	pi.on("tool_execution_end", (event: any, ctx: any) => {
		try {
			const call = started.get(event.toolCallId);
			if (!call) return;
			started.delete(event.toolCallId);
			const output = JSON.stringify(event.result?.content ?? "");
			const exit = Number(/exited with code (\d+)/.exec(output)?.[1] ?? (event.isError ? 1 : 0));
			const entries = call.toolName === "bash" ? parseGit(String(call.input?.command ?? ""), call.cwd) : [launchEntry(call.toolName, call.input, event.result)];
			// Una llamada que no corrió (bloqueada) no crea nada.
			if (!entries.length || event.durationMs === undefined) return;
			const path = pathOf(ctx);
			mkdirSync(stateDir(), { recursive: true });
			const ts = new Date().toISOString();
			const command = call.toolName === "bash" ? String(call.input.command).slice(0, 300) : undefined;
			for (const e of entries) appendFileSync(path, JSON.stringify({ ts, ...e, command, cwd: call.cwd, exit }) + "\n");
		} catch {}
	});
	// session_compact fija la marca y el primer before_agent_start posterior añade el resumen una sola vez.
	pi.on("session_compact", () => {
		compacted = true;
	});
	pi.on("before_agent_start", (_event: any, ctx: any) => {
		if (!compacted) return undefined;
		compacted = false;
		try {
			const path = pathOf(ctx);
			const entries = readLedger(path);
			return entries.length ? { message: { customType: "work-state", content: view(entries, path), display: false } } : undefined;
		} catch {
			return undefined;
		}
	});
}
