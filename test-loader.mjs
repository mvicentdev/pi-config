// node --test --import ./test-loader.mjs: deja que las pruebas importen pi y typebox, que node no carga solo. jiti sí, como hace pi.
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const pi = join(execSync("npm root -g", { encoding: "utf8" }).trim(), "@earendil-works/pi-coding-agent");
const scoped = (name) => join(pi, "node_modules/@earendil-works", name);
process.env.JITI_ALIAS = JSON.stringify({
	"@earendil-works/pi-coding-agent": join(pi, "dist/index.js"),
	"@earendil-works/pi-ai": scoped("pi-ai"),
	"@earendil-works/pi-tui": scoped("pi-tui"),
	"@sinclair/typebox": createRequire(join(pi, "package.json")).resolve("typebox"),
});
await import(pathToFileURL(join(pi, "node_modules/jiti/lib/jiti-register.mjs")).href);

// El directorio de pi apunta a uno temporal: así ninguna prueba toca los ficheros del usuario.
const agentDir = mkdtempSync(join(tmpdir(), "pi-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
