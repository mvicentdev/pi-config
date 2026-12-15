// El bucle principal no escribe código ni pruebas: un subagente `worker` los construye en su propio contexto.
// La regla escrita no bastaba, así que edit y write la aplican sobre ficheros de un repositorio que no son markdown.
// lsp_fix también, cuando escribe el arreglo en el fichero (write: true).
// Cada agente de agents/ la excluye con exclude_extensions, así que solo actúa en el bucle principal.
// Las escrituras por bash (sed -i, cat >, tee) quedan fuera.

// Tampoco bastaba escribir que cada subagente corre en primer plano y acaba con la orden de parar e informar.
// Cada Agent pasa a run_in_background: false y lleva al final STOP_LINE.

// El bucle principal llenó su contexto al reunir él mismo el trabajo anterior y sus notas.
// Así que read, grep, find y ls solo llegan a las reglas, las skills, el markdown de pi, los temporales y las imágenes.
// También llegan a un fichero que el usuario nombró en su último mensaje.
// El resto lo reúne un `explorer` o un `researcher`.

// pi pasa el texto de input por cada extensión en orden de carga, y cada una ve el texto que dejó la anterior.
// inline-skills carga antes y antepone bloques <skill>. Se quitan para quedarse con lo que escribió el usuario.
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { injected } from "../shared/injected.ts";
import { DEFAULT_SCRATCH, prepareLaunch, READ_SNIPPET, readNotice, SKILL_BLOCK, sessionHistory, toolCallReason } from "./guard.ts";

export interface GuardPaths {
	agentDir?: string;
	scratch?: string[];
}

export default function mainLoopGuard(pi: ExtensionAPI, paths: GuardPaths = {}) {
	// El agente se enteraba del límite al recibir el rechazo. Ahora lo lee en la línea de read, antes de su primera llamada.
	pi.on("before_agent_start", (event) => {
		const lines = event.systemPrompt.split("\n");
		const at = lines.indexOf(READ_SNIPPET);
		if (at < 0) return undefined;
		lines[at] = `${READ_SNIPPET} ${readNotice()}`;
		return { systemPrompt: lines.join("\n") };
	});

	let userText = "";
	pi.on("input", (event) => {
		if (event.source !== "extension" && !injected(event.text)) userText = event.text.replace(SKILL_BLOCK, "");
	});
	pi.on("tool_call", (event, ctx) => {
		prepareLaunch(event.toolName, event.input);
		const agentDir = paths.agentDir ?? getAgentDir();
		const scope = { agentDir, scratch: paths.scratch ?? DEFAULT_SCRATCH, userText, history: () => sessionHistory(ctx.sessionManager.getBranch(), ctx.cwd, agentDir) };
		const reason = toolCallReason(event.toolName, event.input, ctx.cwd, undefined, scope);
		return reason ? { block: true, reason } : undefined;
	});
}
