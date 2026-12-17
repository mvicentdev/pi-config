// Un resultado largo de subagente llena el contexto del bucle principal, que ya pesa decenas de miles de tokens al recibirlo.
// Llega de tres formas: el resultado de Agent y de get_subagent_result, el de task_status de T3 y el mensaje de usuario con que T3 despierta al padre.
// pi-subagents ya recorta su aviso de fin en segundo plano a 500 caracteres, así que ese no se toca.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { capResult } from "../shared/result-cap.ts";
import { parseWake } from "../shared/t3.ts";

const TOOLS = /^(Agent|get_subagent_result)$|task_status$/;

export default function resultCap(pi: ExtensionAPI) {
	pi.on("tool_result", (event) => {
		if (!TOOLS.test(event.toolName)) return undefined;
		let changed = false;
		const content = event.content.map((block) => {
			if (block.type !== "text") return block;
			const text = capResult(block.text);
			changed ||= text !== block.text;
			return { ...block, text };
		});
		return changed ? { content } : undefined;
	});
	// El despertar solo se reconoce por su cabecera. Un mensaje largo del usuario pasa tal cual.
	pi.on("input", (event) => {
		if (!parseWake(event.text)) return { action: "continue" as const };
		const text = capResult(event.text);
		return text === event.text ? { action: "continue" as const } : { action: "transform" as const, text };
	});
}
