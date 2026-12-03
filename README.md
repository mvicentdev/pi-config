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
| `extensions/` | Extensiones propias, que detalla la tabla siguiente | Paquete |
| `vendor/pi-subagents/` | Copia propia de `@tintinweb/pi-subagents` 0.19.0 (MIT), que se cambia aquí | Paquete |
| `skills/` | `find-docs`, `recap` y `research` | Paquete |
| `themes/` | Temas `Gentleman-Sexy` y `ghostty-acid-lime-magenta` | Paquete |
| `package.json`, `.npmrc` | Paquetes de terceros que carga pi y opciones de npm | Paquete |
| `evals/` | Evaluaciones de cómo siguen los agentes las instrucciones | No se carga |

Un `AGENTS.md` personal previo pasa a `APPEND_SYSTEM.md`.

## Extensiones

| Extensión | Función |
|---|---|
| `advisor` | `/advisor`: el agente consulta a un modelo más capaz en los pasos decisivos |
| `autocorrect` | `/autocorrect`: corrige la ortografía, solo en macOS |
| `bash-guard` | En el bucle principal, rechaza leer y buscar ficheros de un repositorio con bash |
| `cache-retention` | Caché de prompt de 1 hora, salvo que el usuario exporte otro `PI_CACHE_RETENTION` |
| `credentials-guard` | Rechaza leer `~/.zshrc`, que guarda credenciales, también en los subagentes |
| `feedback-reminder` | Fija cómo escribe el agente al usuario y lo recuerda en cada mensaje |
| `inline-skills` | Invoca skills con `/skill:nombre` en mitad del mensaje |
| `main-loop-guard` | En el bucle principal, manda el código a un `worker` y la lectura a un `explorer` o un `researcher` |
| `max-width` | `/max-width 120`: ancho máximo |
| `orca-liveness` | Avisa a Orca de que quedan subagentes en segundo plano, para que no apague pi |
| `plain-spanish` | Revisa frases, párrafos y puntos y coma de lo que escribe el agente. `/ase off` lo desactiva |
| `review-guard` | En el bucle principal, rechaza publicar un cambio sin un `verifier` que pasa y un mensaje posterior del usuario |
| `status-line` | `/statusline`: línea de estado |
| `subagent-models` | `/subagent-models`: modelo y razonamiento de cada subagente |
| `subagents-panel` | Panel de subagentes bajo el editor. `Ctrl+Shift+R` entra en la lista |

## Ficheros de cada usuario

Siguen en `~/.pi/agent`, fuera de este repositorio.

| Fichero | Contenido |
|---|---|
| `auth.json` | Credenciales |
| `settings.json` | Tema, modelo y razonamiento por defecto, y paquetes propios |
| `models.json` | Modelos propios |
| `APPEND_SYSTEM.md` | Instrucciones personales |
| `status-line.json`, `max-width.json`, `autocorrect.json`, `advisor.json` | Lo que guardan las extensiones |
| `subagent-models.json` | Solo las entradas que cambian respecto del común. `/subagent-models` lo escribe así |

## Cambios en la configuración común

El clon que gestiona pi no se edita, porque pi lo reinicia y lo limpia al actualizarse. Se trabaja en
un clon propio y se publica con `git push`. Los paquetes se gestionan con `packages.sh`, que ejecuta
npm en el clon y regenera el manifiesto `pi` de `package.json`:

```bash
./packages.sh install pi-btw
```
