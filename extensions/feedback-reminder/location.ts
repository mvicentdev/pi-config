// Dónde está esta extensión en el disco. FEEDBACK.md ordena abrir CODE-ANSWERS.md en esta ruta.
// main-loop-guard deja leer la guía con la misma ruta, así que el aviso y el permiso no se separan.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const DIRECTORY = dirname(fileURLToPath(import.meta.url));
export const CODE_ANSWERS = join(DIRECTORY, "CODE-ANSWERS.md");
