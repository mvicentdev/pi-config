// El agente, tras un bloqueo, a veces lee lo mismo de otra forma: un `cat` bloqueado y luego `python3 -c open(...)`.
// Cada guard bloquea por su cuenta y el primero que bloquea corta a los demás, así que ninguno ve los bloqueos del resto.
// Una llamada bloqueada tampoco llega a tool_result. tool_execution_end las ve todas, y una bloqueada acaba sin durationMs.
// Tras tres bloqueos seguidos, o tres llamadas idénticas seguidas, el resultado de esa llamada lleva STOP al modelo.
// El hook context lo añade al mensaje, porque ni tool_execution_end ni tool_result pueden cambiar el de un bloqueo.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const LIMIT = 3;
export const STOP =
	"Stop. Do not try another way to do the same thing. Tell the user in one line what you were trying to do, and ask how to go on.";

export default function blockStop(pi: ExtensionAPI) {
	const started = new Map<string, string>();
	const stopped = new Set<string>();
	let blocks = 0;
	let repeats = 0;
	let last: string | undefined;

	// Cada mensaje del usuario abre una cuenta nueva: dos bloqueos de un turno y uno del siguiente no son tres seguidos.
	pi.on("before_agent_start", () => {
		blocks = repeats = 0;
		last = undefined;
	});
	pi.on("tool_execution_start", (event) => {
		// Una llamada de otra herramienta (parentToolCallId) no sale en la conversación.
		if (!("parentToolCallId" in event)) started.set(event.toolCallId, JSON.stringify([event.toolName, event.args]));
	});
	pi.on("tool_execution_end", (event) => {
		const key = started.get(event.toolCallId);
		if (key === undefined) return;
		started.delete(event.toolCallId);
		repeats = key === last ? repeats + 1 : 1;
		last = key;
		// ponytail: un error de validación o un aborto también acaba sin durationMs y cuenta como bloqueo.
		if (event.isError && event.durationMs === undefined) blocks++;
		else if (!event.isError) blocks = 0;
		if (blocks >= LIMIT || repeats >= LIMIT) stopped.add(event.toolCallId);
	});
	pi.on("context", (event) => {
		if (!stopped.size) return undefined;
		const messages = event.messages.map((m: any) =>
			m.role === "toolResult" && stopped.has(m.toolCallId) ? { ...m, content: [...m.content, { type: "text", text: STOP }] } : m,
		);
		return { messages };
	});
}
