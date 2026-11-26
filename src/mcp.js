#!/usr/bin/env node
// Servidor MCP (Model Context Protocol): expone MoodleBot como "herramientas" que
// cualquier IA compatible puede usar (Claude, Gemini CLI, Codex, Copilot, LM Studio…).
// Se comunica por stdin/stdout, así que NUNCA hay que escribir en stdout con console.log.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { RAIZ, carpeta, telegramActivo } from './config.js';
import * as moodle from './moodle.js';
import * as archivos from './archivos.js';
import * as tg from './telegram.js';
import { solicitarEntrega, decidir, estadoSolicitud, servicioVivo } from './aprobaciones.js';
import { manejarTelegram } from './comandos.js';

console.log = console.error; // por si alguna librería imprime: stdout es del protocolo

const INSTRUCCIONES = `MoodleBot es un ASISTENTE DE ESTUDIO conectado al Moodle del estudiante.
Úsalo para: listar pendientes y fechas, leer consignas y materiales, explicar temas,
ayudar con borradores que el estudiante revisa y completa, dar formato y preparar entregas.
Reglas:
1. El trabajo académico es del estudiante. Ayuda a entender y a mejorar; no presentes como suyo
   un trabajo que no revisó. Ante la duda, pregúntale.
2. Nunca des por entregada una tarea: moodle_preparar_entrega solo deja todo listo.
   Si Telegram está activo, la entrega se aprueba con el botón del celular.
   Si no, usa moodle_confirmar_entrega SOLO después de que el estudiante escriba un "sí" explícito.
3. Si aparece "navegador cerrado" o "sesión vencida", pide al estudiante que inicie sesión;
   nunca le pidas su contraseña.`;

const server = new McpServer({ name: 'moodlebot', version: '0.1.0' }, { instructions: INSTRUCCIONES });

const texto = (dato) => ({
  content: [{ type: 'text', text: typeof dato === 'string' ? dato : JSON.stringify(dato, null, 2) }],
});
const imagen = (ruta, dato) => ({
  content: [
    ...texto(dato).content,
    { type: 'image', data: fs.readFileSync(ruta).toString('base64'), mimeType: 'image/png' },
  ],
});

// Envuelve cada herramienta: avisa a Telegram qué hace el bot y convierte errores en mensajes.
function herramienta(nombre, titulo, descripcion, esquema, fn, aviso) {
  server.registerTool(nombre, { title: titulo, description: descripcion, inputSchema: esquema }, async (args) => {
    if (aviso) tg.registrar(typeof aviso === 'function' ? aviso(args) : aviso);
    try {
      return await fn(args);
    } catch (err) {
      return { ...texto(`ERROR: ${err.message}`), isError: true };
    }
  });
}

herramienta('moodle_abrir_navegador', 'Abrir navegador del bot',
  'Abre la ventana del navegador del bot para que el estudiante inicie sesión en Moodle a mano. Úsala si otra herramienta dice que el navegador está cerrado.',
  {}, async () => {
    try {
      await moodle.cursos();
      return texto('El navegador ya está abierto y con la sesión iniciada.');
    } catch {}
    const hijo = spawn(process.execPath, [path.join(RAIZ, 'src', 'cli.js'), 'login'], { detached: true, stdio: 'ignore' });
    hijo.unref();
    return texto('Abrí la ventana del bot. Pide al estudiante que inicie sesión ahí y que NO la cierre.');
  }, '🌐 Abriendo el navegador del bot');

herramienta('moodle_cursos', 'Mis cursos', 'Lista los cursos en los que está inscrito el estudiante.',
  {}, async () => texto(await moodle.cursos()), '📚 Revisando tus cursos');

herramienta('moodle_pendientes', 'Pendientes', 'Lista actividades con fecha (tareas, cuestionarios, foros) de todos los cursos, como la "línea de tiempo" de Moodle. "cmid" es el id para las demás herramientas.',
  { dias: z.number().int().min(1).max(180).optional().describe('Días hacia adelante (por defecto 30)') },
  async ({ dias }) => texto(await moodle.pendientes({ dias })), '📋 Revisando tus pendientes');

herramienta('moodle_estado_tarea', 'Estado de una tarea', 'Muestra fechas y estado de entrega de una tarea (assign) por su cmid.',
  { cmid: z.number().int() }, async ({ cmid }) => texto(await moodle.estadoTarea(cmid)),
  ({ cmid }) => `🔎 Revisando el estado de la tarea ${cmid}`);

herramienta('moodle_leer', 'Leer página de Moodle', 'Devuelve el texto de una página del Moodle (consigna, curso, foro) y los enlaces a actividades. Solo acepta direcciones del Moodle configurado.',
  { url: z.string().describe('URL completa o ruta como /mod/assign/view.php?id=123') },
  async ({ url }) => texto(await moodle.leer(url)), ({ url }) => `📖 Leyendo ${url}`);

herramienta('moodle_descargar', 'Descargar materiales', 'Descarga los archivos adjuntos de una página de Moodle a la carpeta de datos del bot.',
  { url: z.string(), carpeta: z.string().optional().describe('Subcarpeta dentro de datos/ (por defecto "descargas")') },
  async ({ url, carpeta: sub }) => texto(await moodle.descargar(url, sub)), ({ url }) => `📥 Descargando materiales de ${url}`);

herramienta('leer_archivo', 'Leer archivo', 'Extrae el texto de un PDF, Excel (.xlsx) o archivo de texto local.',
  { ruta: z.string(), desde: z.number().int().optional(), hasta: z.number().int().optional() },
  async ({ ruta, desde, hasta }) => texto(await archivos.leerArchivo(ruta, { desde, hasta })));

herramienta('generar_pdf', 'Generar PDF', `Convierte un HTML local en PDF A4 con pie de página numerado. Si "salida" no es absoluta, se guarda en ${path.join('datos', 'pdf')}.`,
  { html: z.string(), salida: z.string(), pie: z.string().optional() },
  async ({ html, salida, pie }) => {
    const destino = path.isAbsolute(salida) ? salida : path.join(carpeta('pdf'), salida);
    return texto(await archivos.generarPdf(html, destino, pie));
  }, ({ salida }) => `📄 Generando PDF ${path.basename(salida)}`);

herramienta('moodle_preparar_entrega', 'Preparar entrega', 'Abre la tarea, adjunta el archivo y se DETIENE antes de guardar. Con Telegram activo, el estudiante aprueba o cancela desde el celular. No entrega nada por sí sola.',
  { cmid: z.number().int(), archivo: z.string().describe('Ruta del archivo a adjuntar') },
  async ({ cmid, archivo }) => {
    const sol = await solicitarEntrega(cmid, archivo);
    const siguiente = sol.canal === 'telegram'
      ? 'Le llegó la captura al Telegram del estudiante: la entrega se guarda solo si pulsa ✅. Consulta con moodle_estado_aprobacion.'
      : 'Muestra la captura al estudiante y pregúntale si la entrega. Solo con un "sí" explícito usa moodle_confirmar_entrega.';
    return imagen(sol.captura, { titulo: sol.titulo, archivos: sol.archivos, estado: sol.estado, siguiente });
  }, ({ cmid }) => `📝 Preparando la entrega de la tarea ${cmid}`);

herramienta('moodle_estado_aprobacion', 'Estado de aprobación', 'Dice si una entrega preparada sigue esperando, fue entregada o cancelada.',
  { cmid: z.number().int() }, async ({ cmid }) => {
    const s = estadoSolicitud(cmid);
    return texto(s ? { titulo: s.titulo, estado: s.estado, resultado: s.resultado } : 'No hay entrega preparada para esa tarea.');
  });

herramienta('moodle_confirmar_entrega', 'Confirmar entrega', 'Guarda una entrega preparada. SOLO tras un "sí" explícito del estudiante en este chat. Si Telegram está activo no funciona: la aprobación se hace con el botón del celular.',
  { cmid: z.number().int() }, async ({ cmid }) => {
    if (telegramActivo()) return texto('Telegram está activo: el estudiante debe aprobar con el botón ✅ en su celular.');
    const s = await decidir(cmid, true);
    if (s.error) return { ...texto(s.error), isError: true };
    return s.resultado?.captura ? imagen(s.resultado.captura, { estado: s.estado, ...s.resultado }) : texto(s);
  }, ({ cmid }) => `✅ Guardando la entrega de la tarea ${cmid}`);

herramienta('moodle_cancelar_entrega', 'Cancelar entrega', 'Cierra una entrega preparada sin guardar nada.',
  { cmid: z.number().int() }, async ({ cmid }) => texto(await decidir(cmid, false)),
  ({ cmid }) => `❌ Cancelando la entrega preparada de la tarea ${cmid}`);

herramienta('telegram_avisar', 'Avisar por Telegram', 'Envía un mensaje corto al Telegram del estudiante (p. ej. "terminé el resumen").',
  { mensaje: z.string().max(3500) }, async ({ mensaje }) => {
    if (!telegramActivo()) return texto('Telegram no está configurado.');
    await tg.mensaje(`💬 ${mensaje}`);
    return texto('Enviado.');
  });

await server.connect(new StdioServerTransport());
process.stdin.on('close', () => process.exit(0)); // la app de IA se cerró
console.error('[moodlebot] servidor MCP listo', telegramActivo() ? '(Telegram activo)' : '(sin Telegram)');

// Telegram admite un solo oyente por bot. Si el servicio (npm start) está vivo, él atiende
// los botones; si no, los atiende este proceso. Se revisa cada minuto.
function decidirOyente() {
  if (servicioVivo()) tg.dejarDeEscuchar();
  else tg.escuchar(manejarTelegram);
}
decidirOyente();
setInterval(decidirOyente, 60 * 1000);
