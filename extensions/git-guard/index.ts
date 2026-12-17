// Bloquea en bash las órdenes git que pierden trabajo: stash, reset --hard, clean -f, checkout --, restore, push --force, branch -D, worktree remove --force.
// Varios agentes comparten un repositorio por worktrees y un stash o un reset borra lo del otro.
// Lo cargan el bucle principal y todos los subagentes. Ningún agente la excluye con exclude_extensions.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { gitReason } from "./guard.ts";

export default function gitGuard(pi: ExtensionAPI) {
	pi.on("tool_call", (event) => {
		if (event.toolName !== "bash") return undefined;
		const reason = gitReason(String(event.input.command ?? ""));
		return reason ? { block: true, reason } : undefined;
	});
}
