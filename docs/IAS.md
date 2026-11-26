# 🧠 Elige tu IA

MoodleBot es un **servidor MCP**: cualquier aplicación de IA que hable MCP puede usarlo.
Tú eliges cuál, según tu presupuesto y tu PC.

| IA / aplicación | Costo | Calidad | Notas |
|---|---|---|---|
| **Claude Code** / **Claude Desktop** | Suscripción de pago | ⭐⭐⭐⭐⭐ | La más capaz para tareas de varios pasos |
| **Gemini CLI** | Capa gratuita con cuenta de Google | ⭐⭐⭐⭐ | Muy buena opción gratis |
| **GitHub Copilot** (VS Code, modo agente) | Plan Free; **gratis con el GitHub Student Developer Pack** | ⭐⭐⭐⭐ | Si eres estudiante, pide el pack |
| **Codex CLI** (OpenAI) | Con cuenta de ChatGPT o API | ⭐⭐⭐⭐ | |
| **Cursor** | Plan gratuito limitado | ⭐⭐⭐⭐ | |
| **LM Studio** (IA local) | Gratis, sin internet | ⭐⭐ | Necesitas buena PC (16 GB de RAM o más) y un modelo con *tool calling* (p. ej. Qwen) |

> En todos los ejemplos, reemplaza `/ruta/a/moodlebot-asistente` por la carpeta donde clonaste
> el repo. En Windows puedes usar barras normales: `C:/Users/tu/moodlebot-asistente/src/mcp.js`.

---

## Claude Code

```bash
claude mcp add moodlebot -- node /ruta/a/moodlebot-asistente/src/mcp.js
```

## Claude Desktop

Ajustes → Desarrollador → Editar configuración (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "moodlebot": {
      "command": "node",
      "args": ["/ruta/a/moodlebot-asistente/src/mcp.js"]
    }
  }
}
```

## Gemini CLI

En `~/.gemini/settings.json` (en Windows: `C:\Users\<tú>\.gemini\settings.json`):

```json
{
  "mcpServers": {
    "moodlebot": {
      "command": "node",
      "args": ["/ruta/a/moodlebot-asistente/src/mcp.js"]
    }
  }
}
```

## GitHub Copilot en VS Code

Crea `.vscode/mcp.json` en tu carpeta de trabajo y usa el chat en **modo Agente**:

```json
{
  "servers": {
    "moodlebot": {
      "type": "stdio",
      "command": "node",
      "args": ["/ruta/a/moodlebot-asistente/src/mcp.js"]
    }
  }
}
```

## Codex CLI

En `~/.codex/config.toml`:

```toml
[mcp_servers.moodlebot]
command = "node"
args = ["/ruta/a/moodlebot-asistente/src/mcp.js"]
```

## Cursor

En `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "moodlebot": {
      "command": "node",
      "args": ["/ruta/a/moodlebot-asistente/src/mcp.js"]
    }
  }
}
```

## LM Studio (IA local, gratis)

1. Descarga un modelo con soporte de herramientas (por ejemplo, de la familia Qwen).
2. En la pestaña **Program → Install → Edit mcp.json**, agrega el mismo bloque `mcpServers` de Cursor.
3. Activa la herramienta `moodlebot` en el chat.

Los modelos locales pequeños se equivocan más al encadenar pasos: pídeles cosas concretas
("lista mis pendientes", "lee esta página").

---

## ✅ Probar que quedó conectado

1. `npm run login` e inicia sesión.
2. En tu IA escribe: **"usa moodlebot y dime qué tengo pendiente"**.
3. Si responde con tus actividades, ¡listo!

Si dice "navegador cerrado", vuelve al paso 1. Si dice "sesión vencida", inicia sesión otra vez en la ventana del bot.
