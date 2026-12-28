// Escribe en la salida el package.json con el manifiesto "pi" regenerado con los recursos de cada paquete instalado.
// No toca ningún fichero: lo usan packages.sh y la prueba de docs/manifest.test.mjs.
import fs from "node:fs";
import path from "node:path";

const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
// La extensión vendida de pi-subagents sustituye a la del paquete original. agent-simple-english solo se usa como biblioteca.
const pi = { extensions: ["./extensions", "./vendor/pi-subagents/src/index.ts"], skills: ["./skills"] };
const NO_EXTENSION = ["agent-simple-english"];
for (const name of Object.keys(pkg.dependencies ?? {})) {
  const root = path.posix.join("node_modules", name);
  const dep = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  for (const type of Object.keys(pi)) {
    if (type === "extensions" && NO_EXTENSION.includes(name)) continue;
    const entries = dep.pi?.[type] ?? (fs.existsSync(path.join(root, type)) ? [type] : []);
    for (const entry of entries) {
      const [, prefix, rest] = entry.match(/^([!+-]?)(.*)$/);
      pi[type].push(prefix + "./" + path.posix.join(root, rest));
    }
  }
}
process.stdout.write(JSON.stringify({ ...pkg, pi }, null, 2) + "\n");
