#!/usr/bin/env node
// El "corazón" del bot (npm start). Un solo proceso que:
//   1. abre el navegador del bot (o reutiliza el que ya esté abierto),
//   2. mantiene viva la sesión: un "latido" cada pocos minutos y reingreso automático con Google,
//   3. vigila tu aula y avisa por Telegram de lo nuevo,
//   4. atiende los botones y comandos de Telegram.
// Mientras corre, deja una "señal de vida" en datos/servicio.json para que el servidor MCP
// sepa que no debe escuchar Telegram por su cuenta (Telegram solo admite un oyente por bot).
import fs from 'node:fs';
import path from 'node:path';
import { config, carpeta, telegramActivo, exigirMoodle } from './config.js';
import { abrirNavegador, conectar, conContexto, estaLogueado, esperarSesion, reingresarConSSO } from './navegador.js';
import * as tg from './telegram.js';
import { revisar } from './vigilante.js';
import { manejarTelegram } from './comandos.js';

const MIN = 60 * 1000;
const LATIDO = Number(process.env.LATIDO_MINUTOS || 15) * MIN;
const VIGILAR = Number(process.env.VIGILAR_MINUTOS || 30) * MIN;
const hora = () => new Date().toLocaleTimeString('es');
const log = (...a) => console.log(`[${hora()}]`, ...a);

// --- señal de vida ---
const archivoVida = path.join(carpeta(), 'servicio.json');
const latir = () => fs.writeFileSync(archivoVida, JSON.stringify({ pid: process.pid, ts: Date.now() }));
const salir = () => { try { fs.unlinkSync(archivoVida); } catch {} process.exit(0); };
process.on('SIGINT', salir);
process.on('SIGTERM', salir);

// --- una cosa a la vez: así nunca hay dos pestañas trabajando (cuida la RAM) ---
let cola = Promise.resolve();
const enCola = (fn) => (cola = cola.then(fn).catch((e) => log('⚠️', e.message)));

async function asegurarNavegador() {
  try {
    const { browser } = await conectar();
    await browser.close();
    log('Uso la ventana del bot que ya estaba abierta.');
  } catch {
    const { ctx } = await abrirNavegador();
    ctx.on('close', () => { log('Se cerró la ventana del bot. Fin.'); salir(); });
    log('Abrí la ventana del bot.');
  }
}

// Visita /my/ en la pestaña principal: eso renueva la sesión. Si venció, intenta reingresar.
let avisadoLogin = false;
async function asegurarSesion() {
  await conContexto(async (ctx) => {
    const page = ctx.pages()[0] || (await ctx.newPage());
    await page.goto(config.moodleUrl + '/my/', { waitUntil: 'domcontentloaded' });
    if (await estaLogueado(page)) { avisadoLogin = false; return; }

    log('La sesión venció. Intento reingresar con Google/Microsoft…');
    if (/login/.test(page.url()) && (await reingresarConSSO(page))) {
      log('🔑 Reingresé solo.');
      tg.registrar('🔑 La sesión había vencido: volví a entrar solo.');
      return;
    }
    log('No pude reingresar solo: inicia sesión en la ventana del bot.');
    if (!avisadoLogin) {
      await tg.mensaje('🔐 Necesito que inicies sesión en la ventana del bot (en tu PC). Te aviso cuando vuelva.').catch(() => {});
      avisadoLogin = true;
    }
    await esperarSesion(page, 12 * 60 * MIN);
    log('Sesión recuperada.');
    await tg.mensaje('✅ Sesión recuperada. Sigo vigilando.').catch(() => {});
  });
}

async function vigilar() {
  const r = await revisar();
  log(`Revisión: ${r.total} actividades, ${r.nuevos} nuevas, ${r.cambiados} con fecha cambiada.`);
}

// --- arranque ---
exigirMoodle();
latir();
setInterval(latir, MIN);
await asegurarNavegador();
await enCola(asegurarSesion);
log(`Listo. Latido cada ${LATIDO / MIN} min, vigilante cada ${VIGILAR / MIN} min.`);

if (telegramActivo()) {
  await tg.mensaje('💀 Daemon en línea y vigilando tu aula. Escribe /ayuda.').catch((e) => log('Telegram:', e.message));
  await enCola(vigilar);
  setInterval(() => enCola(vigilar), VIGILAR);
  // los comandos de Telegram también pasan por la cola
  // (try/finally: si un comando falla, el oyente igual sigue con el siguiente mensaje)
  tg.escuchar((ev) => new Promise((ok) => enCola(async () => {
    try { await manejarTelegram(ev); }
    catch (e) { await tg.mensaje('⚠️ ' + e.message).catch(() => {}); }
    finally { ok(); }
  })));
} else {
  log('Telegram no está configurado: solo mantengo la sesión viva (ver docs/TELEGRAM.md).');
}
setInterval(() => enCola(asegurarSesion), LATIDO);

export {}; // módulo ES
