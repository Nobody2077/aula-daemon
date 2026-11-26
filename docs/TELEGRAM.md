# 📱 Aprobar desde el celular con Telegram

Con Telegram configurado:

- Cada vez que el bot prepara una entrega, te llega **la captura** con dos botones:
  **✅ Entregar** y **❌ Cancelar**. Solo ese botón guarda la entrega: la IA no puede saltárselo.
- Recibes un aviso silencioso por cada acción ("📖 Leyendo…", "📥 Descargando…").
  Desactívalo con `TELEGRAM_REGISTRO=0`.
- Puedes escribirle al bot:

| Comando | Qué hace |
|---|---|
| `/pendientes` | Tus actividades de los próximos 14 días |
| `/captura` | Foto de lo que se ve ahora en el navegador del bot |
| `/solicitudes` | Entregas esperando tu aprobación |
| `/ayuda` | Lista de comandos |

No hace falta abrir puertos ni instalar nada en tu PC: el bot le pregunta a Telegram por
novedades cada pocos segundos (*long polling*).

## Configuración (5 minutos)

**1. Crea tu bot.** En Telegram, abre [@BotFather](https://t.me/BotFather), envía `/newbot`,
elige un nombre y un usuario que termine en `bot`. Te dará un **token** como
`123456789:ABCdef...`. Es la llave de tu bot: **no la compartas ni la subas a GitHub**.

**2. Ponlo en tu `.env`:**

```env
TELEGRAM_TOKEN=123456789:ABCdef...
```

**3. Descubre tu chat id:**

```bash
npm run cli -- telegram-id
```

Escríbele cualquier cosa a tu bot en Telegram. El comando te mostrará una línea como
`TELEGRAM_CHAT_ID=987654321`: cópiala en tu `.env`.

**4. Pruébalo:**

```bash
npm run telegram
```

Te llegará "🤖 MoodleBot en línea". Escribe `/pendientes`.

## ¿Quién escucha a Telegram?

- Mientras tu IA está abierta, el **servidor MCP** atiende los botones y comandos.
- Sin IA, usa `npm run telegram`.
- Si hay **dos** abiertos a la vez, Telegram solo deja escuchar a uno: el otro espera y reintenta.
  Cierra uno de los dos.

## Seguridad

- El bot **solo obedece a tu chat id**. Si otra persona encuentra tu bot y le escribe, se ignora.
- Si filtras el token, revócalo en @BotFather con `/revoke` y pon el nuevo en `.env`.
