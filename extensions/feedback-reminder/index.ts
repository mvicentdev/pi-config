/**
 * Cómo escribe el agente al usuario. FEEDBACK.md entra en el prompt de sistema.
 * Un recordatorio acompaña a cada mensaje del usuario, porque en una sesión larga el prompt queda enterrado.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isT3Child } from "../shared/t3.ts";
import { DIRECTORY } from "./location.ts";

export const FEEDBACK = readFileSync(join(DIRECTORY, "FEEDBACK.md"), "utf8").trim().replaceAll("{dir}", DIRECTORY);

export const REMINDER =
	"<system-reminder>Reply in Castilian Spanish and apply the Feedback rules of your instructions: the answer first, each fact once, one fact per sentence, plain words, and at most 40 words of prose for an answer or a question, 60 for finished work or a request for go and 120 for any other report.</system-reminder>";

export default function feedbackReminder(pi: ExtensionAPI) {
	// Un hilo hijo de T3 Code es el propio subagente: su respuesta es su informe al bucle principal. Estas reglas lo reescribirían.
	if (isT3Child()) return;
	pi.on("before_agent_start", (event) => ({ systemPrompt: `${event.systemPrompt}\n\n${FEEDBACK}` }));

	// `context` recibe un clon: el recordatorio no llega a la sesión guardada ni a la pantalla.
	// En todos los mensajes, no solo en el último: un prefijo idéntico entre turnos conserva la caché de prompt.
	pi.on("context", (event) => {
		for (const message of event.messages) {
			if (message.role !== "user") continue;
			message.content =
				typeof message.content === "string"
					? `${message.content}\n\n${REMINDER}`
					: [...message.content, { type: "text", text: REMINDER }];
		}
		return { messages: event.messages };
	});
}
