// Impide leer ~/.zshrc, que guarda credenciales, en bash y con las herramientas read y grep.
// Lo cargan el bucle principal y todos los subagentes. Ningún agente la excluye con exclude_extensions.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { homedir } from "node:os";
import { credentialsPathReason, credentialsReason } from "./credentials.ts";

export default function credentialsGuard(pi: ExtensionAPI) {
	pi.on("tool_call", (event, ctx) => {
		if (event.toolName !== "bash") {
			const path = typeof event.input.path === "string" ? event.input.path : undefined;
			const reason = credentialsPathReason(event.toolName, path, homedir(), ctx.cwd);
			return reason ? { block: true, reason } : undefined;
		}
		const reason = credentialsReason(String(event.input.command ?? ""));
		return reason ? { block: true, reason } : undefined;
	});
}
