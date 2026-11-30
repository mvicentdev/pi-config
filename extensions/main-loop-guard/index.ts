// El bucle principal no escribe código ni pruebas: un subagente `worker` los construye en su propio contexto.
// La regla escrita no bastaba, así que edit y write la aplican sobre ficheros de un repositorio que no son markdown.
// lsp_fix también, cuando escribe el arreglo en el fichero (write: true).
// Cada agente de agents/ la excluye con exclude_extensions, así que solo actúa en el bucle principal.
// Las escrituras por bash (sed -i, cat >, tee) quedan fuera.

// Tampoco bastaba escribir que cada subagente corre en primer plano y acaba con la orden de parar e informar.
// Cada Agent pasa a run_in_background: false y lleva al final STOP_LINE.

// El bucle principal llenó su contexto al reunir él mismo el trabajo anterior y sus notas.
// Así que read, grep, find y ls solo llegan a las reglas, las skills, sus notas en /tmp y las imágenes.
// También llegan a un fichero que el usuario nombró en su último mensaje.
// El resto lo reúne un `explorer` o un `researcher`.
// El evento input da el texto que escribió el usuario, antes de expandir skills y plantillas.
import { type ExtensionAPI, getAgentDir } from "@earendil-works/pi-coding-agent";
import { DEFAULT_SCRATCH, prepareLaunch, toolCallReason } from "./guard.ts";

export interface GuardPaths {
	agentDir?: string;
	scratch?: string[];
}

export default function mainLoopGuard(pi: ExtensionAPI, paths: GuardPaths = {}) {
	let userText = "";
	pi.on("input", (event) => {
		if (event.source !== "extension") userText = event.text;
	});
	pi.on("tool_call", (event, ctx) => {
		prepareLaunch(event.toolName, event.input);
		const scope = { agentDir: paths.agentDir ?? getAgentDir(), scratch: paths.scratch ?? DEFAULT_SCRATCH, userText };
		const reason = toolCallReason(event.toolName, event.input, ctx.cwd, undefined, scope);
		return reason ? { block: true, reason } : undefined;
	});
}
