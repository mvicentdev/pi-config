# pi-config

Configuración común de [pi](https://pi.dev) para todos sus usuarios, en cualquier máquina. Cada usuario
la instala como paquete de pi desde este repositorio y conserva en su `~/.pi/agent` lo que es suyo.

```bash
curl -fsSL https://raw.githubusercontent.com/mvicentdev/pi-config/main/install.sh | bash
```

El script instala pi si falta (requiere Node.js 22.19+, npm y git) y ejecuta
`pi install git:github.com/mvicentdev/pi-config`. pi clona así el repositorio en
`~/.pi/agent/git/github.com/mvicentdev/pi-config` e instala sus dependencias, y el script enlaza desde
`~/.pi/agent` los ficheros comunes que pi solo lee de ahí. Después, `/login` dentro de pi. Cada usuario
lo ejecuta con su cuenta. `pi update git:github.com/mvicentdev/pi-config` trae la última versión
publicada (`pi update` a secas solo actualiza pi), y volver a ejecutar el script también la trae y
rehace los enlaces.

Un agente que instale esta configuración sigue [INSTALL.md](INSTALL.md).

## Qué es común y qué es de cada usuario

El paquete carga `extensions/`, `skills/`, `prompts/`, `themes/` y los recursos de sus dependencias.
`install.sh` enlaza además `AGENTS.md` en `~/.pi/agent` (o `$PI_CODING_AGENT_DIR`), y también
`subagents.json`, `pi-fff.json`, `agents/` y `docs/` salvo que el usuario tenga los suyos. Un `AGENTS.md`
personal previo pasa a `APPEND_SYSTEM.md`.

| Ruta | Contenido |
|---|---|
| `AGENTS.md` | Instrucciones globales del agente |
| `agents/` | Subagentes `explorer`, `researcher`, `worker` y `verifier` |
| `docs/` | Documentos que cita `AGENTS.md`: `WORKFLOW.md` (los ocho pasos de un cambio, de la petición al cierre, con la herramienta de cada uno) y `ORCHESTRATION.md` (cómo se delega en subagentes: roles, lectura, lanzamiento y encargo). También `PLANNING.md` (cuánto diseño recibe un cambio antes de construirse, qué contiene y cómo se divide en rebanadas), `PREFERENCES.md` (preferencias sobre documentos, reglas y páginas HTML) y `SKILLS.md` (gestión de skills globales) |
| `themes/` | Temas `Gentleman-Sexy` y `ghostty-acid-lime-magenta` |
| `skills/` | `find-docs`, documentación de librerías con Context7, que precarga `researcher`. `recap`, resumen en castellano de dónde está el trabajo. `research`, investigación amplia en la web y en el código con un informe verificado |
| `subagents.json`, `pi-fff.json` | Ajustes de pi-subagents y pi-fff |
| `subagent-models.json` | Modelo y razonamiento de cada subagente por proveedor |
| `extensions/` | `advisor` (`/advisor`: el agente consulta a un modelo más capaz en los pasos decisivos), `inline-skills` (invoca skills con `/skill:nombre` en mitad del mensaje), `status-line` (`/statusline`), `max-width` (`/max-width 120`), `autocorrect` (`/autocorrect`, solo macOS), `subagent-models` (`/subagent-models`), `bash-guard` (en el bucle principal, no en los subagentes, rechaza en bash `cat`, `sed`, `grep`, `rg`, `find`, `head` y `tail` sobre ficheros), `credentials-guard` (en el bucle principal y en todos los subagentes, rechaza leer `~/.zshrc`, que guarda credenciales, en bash y con `read` y `grep`), `main-loop-guard` (en el bucle principal, no en los subagentes, rechaza `edit`, `write` y `lsp_fix` con `write: true` sobre un fichero de un repositorio que no es markdown, y manda el cambio a un `worker`. Rechaza también `read`, `grep`, `find` y `ls` y manda reunir el contexto a un `explorer` o un `researcher`. Deja leer `AGENTS.md`, `CLAUDE.md`, `SKILL.md`, los ficheros de `skills/` y los de `.agents/` salvo `.agents/artifacts/`, de donde solo deja leer `notes.md` y `register.md` directamente dentro de `.agents/artifacts/<trabajo>/`. También deja leer el markdown de `~/.pi/agent` salvo `sessions/` y `borradores/`, los temporales (`/tmp`, `/private/tmp` y `$TMPDIR`) y las imágenes. También deja leer un fichero que existe y que el usuario nombró en su último mensaje, por su ruta completa o por su nombre con extensión. Deja buscar y listar solo dentro de `skills/`, de una carpeta de `.agents/` que no sea `artifacts/`, de un temporal, o de `docs/` y `skills/` de `~/.pi/agent`. Lanza y reanuda cada `Agent` en primer plano, y acaba su prompt con la orden de parar e informar), `review-guard` (en el bucle principal, no en los subagentes, rechaza `git push`, `glab mr create`, `gh pr create` y fusionar en la rama por defecto. Lo hace mientras un cambio de la sesión no tenga detrás un `verifier` que pasa. Cuentan como cambio `edit`, `write`, `lsp_fix` con `write: true` y un `worker` que acaba. Tras el último cambio pide además un mensaje escrito por el usuario. No cuentan los avisos de Orca, de las extensiones ni de los subagentes. Un commit y traer el remoto propio no publican), `cache-retention` (caché de prompt de 1 hora salvo que el usuario exporte otro `PI_CACHE_RETENTION`) y `feedback-reminder` (fija cómo escribe el agente al usuario: carga `FEEDBACK.md` en el prompt de sistema y lo recuerda en cada mensaje enviado al modelo), `plain-spanish` (adapta al castellano el adaptador de agent-simple-english: revisa frases, párrafos y puntos y coma en escrituras, ediciones, commits y respuestas, no revisa las carpetas `vendor/`, y `/ase off` lo desactiva) y `subagents-panel` (panel de subagentes bajo el editor en lugar de la lista y el widget de pi-subagents; `↓` con el prompt vacío o `Ctrl+Shift+R` entra en la lista, `↑`/`↓` elige, `Enter` abre la conversación del agente y `Esc` vuelve) y `orca-liveness` (avisa a Orca de que quedan subagentes en segundo plano, para que no apague pi por inactividad) |
| `vendor/pi-subagents/` | Copia propia de `@tintinweb/pi-subagents` 0.19.0 (MIT), sin vínculo con el original; los cambios se hacen aquí |
| `package.json` | Paquetes de terceros que carga pi; `.npmrc` fija las opciones de npm |

Siguen siendo de cada usuario, en su `~/.pi/agent` y fuera de este repositorio: credenciales
(`auth.json`), `settings.json` (tema, modelo y razonamiento por defecto, paquetes propios),
`models.json`, `APPEND_SYSTEM.md` con sus instrucciones, y lo que guardan las extensiones:
`status-line.json`, `max-width.json`, `autocorrect.json`, `advisor.json`. Un `subagent-models.json` propio lleva solo
las entradas que cambian respecto del común; `/subagent-models` lo escribe así.

## Cambiar la configuración común

El clon que gestiona pi no se edita: al actualizarse, pi lo reinicia y lo limpia. Se trabaja en un
clon propio, se publica con `git commit` y `git push`, y cada usuario lo recibe con
`pi update git:github.com/mvicentdev/pi-config`. Los paquetes se gestionan con `packages.sh`, que
ejecuta npm en el clon y regenera el manifiesto `pi` de `package.json`:

```bash
./packages.sh install pi-btw
```
