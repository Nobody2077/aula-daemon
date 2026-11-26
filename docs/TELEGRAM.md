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
| `/revisar` | Busca ya mismo actividades nuevas (el vigilante lo hace solo cada 30 min) |
| `/entregar` | Eliges la tarea → le mandas el archivo o eliges uno de tu carpeta de entregas → ves la captura → ✅ |
| `/foro <enlace>` | Escribes tu respuesta → ves la vista previa → ✅ Publicar |
| `/captura` | Foto de lo que se ve ahora en el navegador del bot |
| `/solicitudes` | Entregas esperando tu aprobación |
| `/cancelar` | Sale de lo que estés haciendo |

### Ejemplo: estás en el trabajo y no llegas a casa antes del cierre

1. `/entregar` → tocas la tarea.
2. Le mandas tu PDF al bot (o lo eliges de tu carpeta de entregas; si esa carpeta está
   sincronizada con Google Drive u OneDrive, puedes subirlo desde el celular).
3. El bot lo adjunta en Moodle y te manda la captura **sin guardar**.
4. Revisas y tocas **✅ Entregar**. Te llega la captura final con el estado de la entrega.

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
npm run cli -- telegram-prueba   # te llega "¡Funciona!"
npm start                        # el bot queda en línea
```

Escribe `/pendientes` en Telegram.

## ¿Quién escucha a Telegram?

Telegram deja que **un solo** programa escuche a cada bot:

- Si el servicio (`npm start`) está corriendo, él atiende todo.
- Si no, el servidor MCP de tu IA atiende los botones mientras la IA esté abierta.
- El servicio deja una "señal de vida" en `datos/servicio.json`; así el MCP sabe cuándo apartarse.

## Seguridad

- El bot **solo obedece a tu chat id**. Si otra persona encuentra tu bot y le escribe, se ignora.
- Si filtras el token, revócalo en @BotFather con `/revoke` y pon el nuevo en `.env`.
