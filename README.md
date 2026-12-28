# pi-config

Configuración común de [pi](https://pi.dev) para todos sus usuarios, en cualquier máquina. Cada usuario
conserva en su `~/.pi/agent` lo que es suyo.

## Instalación

```bash
curl -fsSL https://raw.githubusercontent.com/mvicentdev/pi-config/main/install.sh | bash
```

El script requiere Node.js 22.19+, npm y git, e instala pi si falta. Instala este repositorio como
paquete de pi, que lo clona en `~/.pi/agent/git/github.com/mvicentdev/pi-config`. Cada usuario lo
ejecuta con su cuenta y después hace `/login` dentro de pi.

Volver a ejecutarlo trae la última versión publicada y rehace los enlaces.
`pi update git:github.com/mvicentdev/pi-config` solo trae la versión, y `pi update` a secas solo
actualiza pi.

Un agente que instale esta configuración sigue [INSTALL.md](INSTALL.md).

## Composición

pi carga como paquete lo que la tabla marca así. El script enlaza en `~/.pi/agent`, o en
`$PI_CODING_AGENT_DIR`, lo que pi solo lee de ahí.

| Ruta | Contenido | Cómo llega |
|---|---|---|
| `AGENTS.md` | Instrucciones globales del agente | Enlace |
| `docs/` | Documentos que cita `AGENTS.md` | Enlace, salvo copia propia |
| `agents/` | Subagentes `explorer`, `researcher`, `worker` y `verifier` | Enlace, salvo copia propia |
| `subagents.json`, `pi-fff.json` | Ajustes de pi-subagents y pi-fff | Enlace, salvo copia propia |
| `subagent-models.json` | Modelo y razonamiento de cada subagente por proveedor | Paquete |
| `extensions/` | Extensiones propias, que indexa la sección siguiente | Paquete |
| `vendor/pi-subagents/` | Copia propia de `@tintinweb/pi-subagents` 0.19.0 (MIT), que se cambia aquí | Paquete |
| `skills/` | `find-docs` y `research` | Paquete |
| `package.json`, `.npmrc` | Paquetes de terceros que carga pi y opciones de npm | Paquete |
| `evals/` | Evaluaciones de cómo siguen los agentes las instrucciones | No se carga |
| `install.sh`, `packages.sh` | Instalar la configuración y gestionar sus paquetes de terceros | No se carga |

Un `AGENTS.md` personal previo pasa a `APPEND_SYSTEM.md`.

## Extensiones

pi descubre las extensiones a un nivel de profundidad, así que `extensions/` es plana. Los contextos de
abajo solo ordenan este índice.

### Guardas

Impiden al agente lo que perdería trabajo, llenaría el contexto o saltaría una regla.

| Extensión | Función |
|---|---|
| `bash-guard` | En el bucle principal, rechaza leer y buscar ficheros de un repositorio con bash, y un `sleep` de 60 s o más fuera de un bucle. Fuera de un repositorio, rechaza un `grep` recursivo del historial de sesiones y un `grep` de un fichero de 50 MB o más |
| `block-stop` | Tras tres bloqueos seguidos o tres llamadas idénticas, manda al agente parar y preguntar al usuario |
| `credentials-guard` | Rechaza leer `~/.zshrc`, que guarda credenciales, también en los subagentes |
| `git-guard` | Rechaza las órdenes git que pierden trabajo, como `stash`, `reset --hard` o `push --force`, también en los subagentes |
| `main-loop-guard` | En el bucle principal, manda el código a un `worker` y la lectura a un `explorer` o un `researcher` |
| `review-guard` | En el bucle principal, rechaza publicar un cambio sin un `verifier` que pasa y un mensaje posterior del usuario |

### Conversación

Cuidan lo que el agente escribe, lo que lee y lo que cuesta mantener la sesión.

| Extensión | Función |
|---|---|
| `cache-retention` | En el bucle principal, caché de prompt de 1 hora. Los subagentes usan la de 5 minutos. Un `PI_CACHE_RETENTION` propio se respeta |
| `feedback-reminder` | Fija cómo escribe el agente al usuario y lo recuerda en cada mensaje |
| `inline-skills` | Invoca skills con `/skill:nombre` en mitad del mensaje |
| `plain-spanish` | Revisa frases, párrafos y puntos y coma de lo que escribe el agente. `/ase off` lo desactiva |
| `result-cap` | Recorta los resultados largos de subagente antes de que llenen el contexto del bucle principal |
| `work-state` | Apunta cada evento de la sesión en un registro y, tras compactar el contexto, devuelve un resumen |

### Subagentes y modelos

| Extensión | Función |
|---|---|
| `advisor` | `/advisor`: el agente consulta a un modelo más capaz en los pasos decisivos |
| `subagent-models` | `/subagent-models`: modelo y razonamiento de cada subagente |

### Anfitrión

Adaptan pi a la aplicación que lo ejecuta. Fuera de ella no hacen nada.

| Extensión | Función |
|---|---|
| `_t3-threads` | Dentro de T3 Code, cada subagente corre en su propio hilo, con el modelo y el razonamiento de su rol |
| `orca-liveness` | Avisa a Orca de que quedan subagentes en segundo plano, para que no apague pi |

`_t3-threads` lleva guion bajo para listarse antes que las demás. Pi no ordena las extensiones, y sus hooks `input` y `tool_call` pueden depender de ese orden.

`shared/` no es una extensión. Guarda el código que importan las demás.

## Ficheros de cada usuario

Siguen en `~/.pi/agent`, fuera de este repositorio.

| Fichero | Contenido |
|---|---|
| `auth.json` | Credenciales |
| `settings.json` | Modelo y razonamiento por defecto, y paquetes propios |
| `models.json` | Modelos propios |
| `APPEND_SYSTEM.md` | Instrucciones personales |
| `advisor.json` | Lo que guarda la extensión `advisor` |
| `subagent-models.json` | Solo las entradas que cambian respecto del común. `/subagent-models` lo escribe así |

## Desarrollo

El clon que gestiona pi, en `~/.pi/agent/git/github.com/mvicentdev/pi-config`, no se edita. `pi update` hace
`git fetch`, `git reset --hard` al commit remoto y `git clean -fdx`, así que borra lo no publicado.

Se trabaja en otro clon, `~/src/pi-config`, con la identidad de GitHub `mvicentdev`:

```bash
git clone https://github.com/mvicentdev/pi-config.git ~/src/pi-config
cd ~/src/pi-config
git config user.name mvicentdev
git config user.email 142339502+mvicentdev@users.noreply.github.com
npm ci
npm test
```

`npm test` ejecuta todas las pruebas. Necesita pi instalado, porque `test-loader.mjs` carga sus módulos desde `npm root -g`.
Una prueba nueva se llama `*.test.ts`, junto al fichero que prueba. `npm test` la encuentra sin cambiar `package.json`.

Cada cambio va en un worktree propio, que comparte los módulos del clon:

```bash
git worktree add ~/src/pi-config-wt/<nombre> -b <rama>
ln -s ~/src/pi-config/node_modules ~/src/pi-config-wt/<nombre>/node_modules
```

Antes de fusionar, la rama se prueba sin tocar tu `~/.pi/agent`. Una evaluación usa un directorio de agente
desechable. Una sola extensión se prueba con `pi -ne -e`:

```bash
python3 evals/tasks/run.py run --rules ~/src/pi-config-wt/<nombre> …
pi -ne -e ~/src/pi-config-wt/<nombre>/extensions/<extensión>/index.ts --no-session -p "…"
```

Para publicar, el título del commit sigue Conventional Commits. Se fusiona la rama en `main` y se hace
`git push`. Cada máquina recibe el cambio al actualizar, como explica la sección Instalación.
Un `push` a `main` espera el visto bueno del usuario, que llega tras una revisión que pasa.

Los paquetes de terceros se añaden con `./packages.sh install <paquete>`, nunca con `npm` directamente.
Regenera el manifiesto `pi` de `package.json`.
