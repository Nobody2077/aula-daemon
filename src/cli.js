#!/usr/bin/env node
// Línea de comandos: usar Daemon sin IA, o probar cada pieza por separado.
import readline from 'node:readline/promises';
import path from 'node:path';
import { config, carpeta, telegramActivo } from './config.js';
import { abrirNavegador, esperarSesion } from './navegador.js';
import * as moodle from './moodle.js';
import * as archivos from './archivos.js';
import * as tg from './telegram.js';
import { solicitarEntrega, decidir, servicioVivo } from './aprobaciones.js';
import { manejarTelegram } from './comandos.js';
import { revisar } from './vigilante.js';

const AYUDA = `Daemon — uso: npm run cli -- <comando>  (o: node src/cli.js <comando>)
Para dejar el bot funcionando (sesión viva + vigilante + Telegram): npm start

  login                      solo abre el navegador para iniciar sesión (déjalo abierto)
  diagnostico                revisa la configuración
  cursos                     lista tus cursos
  pendientes [dias]          actividades con fecha (por defecto 30 días)
  estado <cmid>              estado de entrega de una tarea
  leer <url>                 texto de una página de Moodle
  bajar <url> [subcarpeta]   descarga los archivos de una página
  archivo <ruta>             texto de un PDF / XLSX / TXT
  pdf <html> <salida> [pie]  convierte HTML en PDF A4
  entregar <cmid> <archivo> [--simulacro]
                             prepara la entrega y pide tu aprobación (aquí o en Telegram);
                             con --simulacro hace todo el recorrido pero NO se puede guardar
  revisar                    busca actividades nuevas y avisa por Telegram
  telegram-id                te dice el chat id para el .env
  telegram-prueba            manda un mensaje de prueba a tu Telegram`;

const [cmd, ...args] = process.argv.slice(2);
const mostrar = (d) => console.log(typeof d === 'string' ? d : JSON.stringify(d, null, 2));

async function preguntar(texto) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const r = await rl.question(texto);
  rl.close();
  return /^s(i|í)?$/i.test(r.trim());
}

const comandos = {
  async login() {
    const { ctx, page } = await abrirNavegador();
    console.log('Inicia sesión en la ventana del navegador…');
    await esperarSesion(page, 0); // 0 = sin límite: espera lo que tarde la persona
    console.log(`SESIÓN LISTA (puerto ${config.puertoCdp}). No cierres la ventana: si la cierras, se cierra la sesión.`);
    ctx.on('close', () => process.exit(0));
  },
  async diagnostico() {
    mostrar({
      moodle: config.moodleUrl || 'FALTA MOODLE_URL',
      navegador: config.navegador,
      datos: config.datos,
      telegram: telegramActivo() ? 'activo' : 'no configurado (opcional)',
    });
    try { mostrar(`Sesión OK: ${(await moodle.cursos()).length} cursos.`); } catch (e) { mostrar('Sesión: ' + e.message); }
  },
  cursos: async () => mostrar(await moodle.cursos()),
  async pendientes([dias]) {
    for (const p of await moodle.pendientes({ dias: Number(dias) || 30 })) {
      console.log(`${p.atrasada ? 'ATRASADA ' : ''}${p.vence} | ${p.cmid} | ${p.tipo} | ${p.nombre} | ${p.curso}`);
    }
  },
  estado: async ([cmid]) => mostrar(await moodle.estadoTarea(Number(cmid))),
  async leer([url]) {
    const r = await moodle.leer(url);
    console.log(`=== ${r.titulo}\n${r.texto}\n\n=== ACTIVIDADES`);
    for (const a of r.actividades) console.log(`- ${a.nombre} -> ${a.href}`);
  },
  bajar: async ([url, sub]) => mostrar(await moodle.descargar(url, sub)),
  archivo: async ([ruta]) => mostrar(await archivos.leerArchivo(ruta, { max: Infinity })),
  async pdf([html, salida, pie]) {
    mostrar(await archivos.generarPdf(html, path.isAbsolute(salida) ? salida : path.join(carpeta('pdf'), salida), pie));
  },
  async entregar([cmid, archivo, opcion]) {
    const simulacro = opcion === '--simulacro';
    const sol = await solicitarEntrega(cmid, archivo, { simulacro });
    if (simulacro) console.log('🧪 SIMULACRO: es imposible guardar esta entrega.');
    console.log(`Preparada: ${sol.titulo}\nArchivos: ${sol.archivos.join(', ')}\nCaptura: ${sol.captura}`);
    if (sol.canal === 'telegram') {
      console.log('Te llegó la captura a Telegram: aprueba o cancela desde ahí.');
      if (servicioVivo()) return console.log('El servicio (npm start) atenderá tu respuesta.');
      console.log('(Esperando tu respuesta… Ctrl+C para salir)');
      return tg.escuchar(async (ev) => {
        await manejarTelegram(ev);
        if (ev.tipo === 'boton') process.exit(0);
      });
    }
    const si = await preguntar('Revisa la pestaña del navegador. ¿Guardar la entrega? (s/n) ');
    mostrar(await decidir(cmid, si));
  },
  async 'telegram-id'() {
    const r = await tg.descubrirChatId();
    console.log(`\nHola ${r.nombre}. Pon esto en tu .env:\nTELEGRAM_CHAT_ID=${r.chatId}`);
  },
  async 'telegram-prueba'() {
    if (!telegramActivo()) throw new Error('Falta TELEGRAM_TOKEN o TELEGRAM_CHAT_ID en el .env');
    await tg.mensaje('👋 ¡Funciona! Este es tu bot. Arranca el servicio con: npm start');
    console.log('Mensaje enviado: revisa Telegram.');
  },
  async revisar() {
    mostrar(await revisar({ avisarSiNoHayNada: true }));
  },
};

const fn = comandos[cmd];
if (!fn) {
  console.log(AYUDA);
} else {
  try {
    await fn(args);
  } catch (err) {
    console.error('ERROR:', err.message);
    process.exitCode = 1;
  }
}
