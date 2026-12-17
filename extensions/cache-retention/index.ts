// Caché de prompt de 1 hora en el bucle principal. Pi la pide solo con `PI_CACHE_RETENTION=long`, leído de `process.env` en cada petición.
// Tras una pausa de más de 5 minutos se lee el contexto en vez de reescribirlo. Cada escritura cuesta 2× la entrada, no 1,25×.
// Un `PI_CACHE_RETENTION` propio (por ejemplo `short`) se respeta.
// Un subagente usa los 5 minutos: casi ninguno pasa tanto tiempo parado y cada acierto renueva el plazo sin coste.
// El entorno sigue en `long` para que el calentador de caché de pi y el asesor vean 1 hora. Con 1 hora el calentador de un subagente no llega a calentar.
// Por eso aquí se quita el `ttl` de las peticiones de un subagente. pi-subagents marca sus sesiones con un AsyncLocalStorage compartido por `globalThis`.
// Un hilo hijo de T3 Code (T3CODE_THREAD_ID con prefijo de delegate_task) cuenta como subagente, el worker también.
// Un subagente sin esta extensión (aislado, o con una lista `extensions:` que no la incluye) conserva la hora. Solo cuesta más.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isT3Child } from "../shared/t3.ts";

type Block = { cache_control?: { type?: string; ttl?: string } } | null;
const inChildSession = () =>
	(globalThis as Record<symbol, { getStore(): unknown } | undefined>)[Symbol.for("pi-subagents.childSessionContext")]?.getStore() === true || isT3Child();

export default function cacheRetention(pi: ExtensionAPI) {
	process.env.PI_CACHE_RETENTION ??= "long";
	pi.on("before_provider_request", (event, ctx) => {
		if (ctx.model?.api !== "anthropic-messages" || !inChildSession()) return undefined;
		const payload = event.payload as { system?: unknown; tools?: unknown; messages?: { content?: unknown }[] };
		for (const list of [payload.system, payload.tools, ...(payload.messages ?? []).map((message) => message.content)]) {
			if (Array.isArray(list)) for (const block of list as Block[]) if (block?.cache_control) delete block.cache_control.ttl;
		}
		return payload;
	});
}
