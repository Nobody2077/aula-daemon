# 💀 Daemon

> *El daemon que vigila tu aula mientras tú trabajas.* Un asistente para Moodle.

**Tu Moodle + la IA que tú elijas + tú al mando desde el celular.**

<p align="center">
  <img src="docs/marco.svg" width="100%" alt="Daemon: avisos por Telegram, aprobación de entregas con captura e IA conectada por MCP (datos de ejemplo)">
</p>

Daemon conecta tu aula virtual Moodle con un asistente de IA para que te ayude a
**organizarte y estudiar**: te muestra qué tienes pendiente, lee consignas y materiales,
te ayuda a entenderlos, da formato a tus documentos y prepara tus entregas.
**Nada se entrega sin tu aprobación**: te llega una captura a Telegram y tú decides con un botón.

```
 ┌──────────────┐   MCP    ┌──────────────┐  Playwright  ┌──────────┐
 │ Tu IA        │ ───────▶ │  Daemon   │ ───────────▶ │  Moodle  │
 │ (Claude,     │          │  (tu PC)     │              │          │
 │  Gemini,     │          └──────┬───────┘              └──────────┘
 │  Copilot…)   │                 │ captura + ✅/❌
 └──────────────┘                 ▼
                           📱 Telegram (tú apruebas)
```

## ✨ Qué hace

| | |
|---|---|
| 📋 **Pendientes** | Todas las actividades con fecha de todos tus cursos, en un solo lugar |
| 📖 **Leer** | Consignas, foros y páginas del curso; materiales en PDF y Excel |
| 📥 **Descargar** | Los archivos adjuntos de una actividad |
| 📄 **PDF** | Convierte tu documento HTML en un PDF A4 con pie de página |
| 🔔 **Vigilante** | Te avisa por Telegram cuando aparece una actividad nueva o cambia una fecha |
| 🔑 **Sesión siempre viva** | Latido cada 15 min y reingreso automático si tu Moodle usa "Ingresar con Google/Microsoft" |
| 📝 **Entregar con aprobación** | Prepara la entrega, te manda la captura y espera tu ✅ |
| 📱 **Desde el celular** | `/entregar` un trabajo tuyo, `/foro` con tu respuesta, `/pendientes`, `/captura` |

## 🎓 Uso responsable (léelo, en serio)

Daemon es un **asistente de estudio**, no un "haz-mis-tareas".

- El trabajo que entregas tiene que ser **tuyo**: úsalo para entender, organizarte y mejorar,
  no para entregar algo que no escribiste ni revisaste.
- Revisa las normas de tu universidad sobre el uso de IA. Muchas lo permiten como apoyo
  y piden que lo declares.
- El bot **no entrega nada sin tu aprobación** y en los foros **solo publica el texto que tú
  escribiste**, después de mostrarte la vista previa. La IA no tiene ninguna herramienta para
  publicar en foros: esto es a propósito.
- Tu contraseña **nunca** la ve ni la guarda el bot: inicias sesión tú, a mano, en una ventana normal.

## 🚀 Instalación

Necesitas [Node.js 20.12 o superior](https://nodejs.org) y Microsoft Edge o Google Chrome.

```bash
git clone https://github.com/<tu-usuario>/aula-daemon.git
cd aula-daemon
npm install
cp .env.example .env        # en Windows: copy .env.example .env
```

Abre `.env` y pon la dirección de tu Moodle:

```env
MOODLE_URL=https://aula.tu-universidad.edu
```

## ▶️ Uso

**1. Arranca el bot e inicia sesión** en la ventana que se abre (déjala abierta, puedes minimizarla):

```bash
npm start
```

Esto mantiene tu sesión viva, vigila tu aula y atiende Telegram. Requisitos: tu PC encendida,
con internet y con esta ventana abierta.

**2. Conecta tu IA**: mira **[docs/IAS.md](docs/IAS.md)**. Hay opciones gratuitas.
Por ejemplo, con Claude Code:

```bash
claude mcp add daemon -- node /ruta/a/aula-daemon/src/mcp.js
```

Y luego pídele cosas como:

> "¿Qué tengo pendiente esta semana?"
> "Lee la consigna de la tarea de Base de Datos y explícame qué piden."
> "Convierte mi informe.html en PDF y prepara la entrega."

**3. (Opcional) Telegram**: para aprobar desde el celular: **[docs/TELEGRAM.md](docs/TELEGRAM.md)**.

### Sin IA (línea de comandos)

```bash
npm run cli -- pendientes
npm run cli -- leer "/course/view.php?id=123"
npm run cli -- entregar 4567 mi_informe.pdf
npm run cli                # lista todos los comandos
```

## 🧰 Herramientas MCP

| Herramienta | Qué hace |
|---|---|
| `moodle_abrir_navegador` | Abre la ventana para iniciar sesión |
| `moodle_cursos` | Tus cursos |
| `moodle_pendientes` | Actividades con fecha (línea de tiempo) |
| `moodle_estado_tarea` | Estado de entrega de una tarea |
| `moodle_leer` | Texto de una página del Moodle |
| `moodle_descargar` | Descarga los adjuntos de una página |
| `leer_archivo` | Texto de un PDF, XLSX o TXT |
| `generar_pdf` | HTML → PDF A4 |
| `moodle_preparar_entrega` | Adjunta el archivo y **se detiene** antes de guardar |
| `moodle_estado_aprobacion` | ¿Aprobaste, cancelaste o sigue esperando? |
| `moodle_confirmar_entrega` | Solo sin Telegram y tras tu "sí" explícito |
| `moodle_cancelar_entrega` | Descarta la entrega preparada |
| `telegram_avisar` | Te manda un mensaje al celular |

## 🔒 Seguridad y privacidad

- **Sin contraseñas**: el login lo haces tú. El bot reutiliza esa ventana (CDP en `127.0.0.1`, solo tu PC).
- **Solo tu Moodle**: el bot se niega a navegar a otros sitios con tu sesión.
- **Telegram blindado**: el bot solo obedece a tu `TELEGRAM_CHAT_ID`; cualquier otra persona es ignorada.
- **Nada personal en git**: `.env` y `datos/` (perfil del navegador, descargas, capturas) están en `.gitignore`.
- Tu IA sí ve lo que lee el bot (consignas, materiales): elige un proveedor en el que confíes.

## 🛠️ Cómo funciona por dentro

- **Playwright** controla Edge/Chrome. `npm run login` abre una ventana con un puerto de
  depuración local; cada acción se "engancha" a ella, abre **una** pestaña y la cierra.
- Para listar cursos y pendientes usa los **servicios AJAX de Moodle** (los mismos que usa la
  página por dentro), así funciona en cualquier idioma o tema visual.
- **MCP** (Model Context Protocol) es el estándar que permite que cualquier IA use estas herramientas.
- **Telegram** se usa con *long polling* (`getUpdates`): no hace falta servidor ni abrir puertos.

Probado con Moodle 4.x. Si algo no funciona en tu Moodle, abre un *issue* con la versión.

## 📜 Licencia

MIT. Úsalo, apréndelo, mejóralo.
