// El navegador del bot: una ventana visible donde el estudiante inicia sesión a mano.
// Queda abierta con un puerto de control (CDP) y el resto del código se "engancha" a ella.
// Las cookies de sesión de Moodle mueren al cerrar el navegador: por eso no se cierra.
import { chromium } from 'playwright';
import path from 'node:path';
import { config, carpeta, exigirMoodle } from './config.js';

export class NavegadorCerrado extends Error {}
export class SesionVencida extends Error {}

const canal = () => (config.navegador === 'chromium' ? undefined : config.navegador);

export async function abrirNavegador() {
  exigirMoodle();
  const ctx = await chromium.launchPersistentContext(path.join(carpeta(), 'perfil-navegador'), {
    channel: canal(),
    headless: false,
    viewport: null,
    args: [`--remote-debugging-port=${config.puertoCdp}`],
  });
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(config.moodleUrl + '/my/');
  return { ctx, page };
}

// Logueado = aparece el menú de usuario (Moodle 3.x y 4.x). Mirar la URL no basta.
export const esperarSesion = (page, ms = 10 * 60 * 1000) =>
  page.waitForSelector('#user-menu-toggle, .usermenu .userbutton', { timeout: ms });

export async function conectar() {
  try {
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${config.puertoCdp}`);
    return { browser, ctx: browser.contexts()[0] };
  } catch {
    throw new NavegadorCerrado('El navegador del bot está cerrado. Ábrelo con: npm run login');
  }
}

// Abre UNA pestaña, ejecuta fn y la cierra siempre (aunque falle): cuida la RAM.
// browser.close() en una conexión CDP solo desconecta; la ventana sigue viva.
export async function conPestana(fn) {
  const { browser, ctx } = await conectar();
  const page = await ctx.newPage();
  try {
    return await fn(page, ctx);
  } finally {
    await page.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}

// Para cosas que deben sobrevivir a la función (la pestaña de una entrega preparada).
export async function conContexto(fn) {
  const { browser, ctx } = await conectar();
  try {
    return await fn(ctx);
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function irA(page, url, waitUntil = 'domcontentloaded') {
  await page.goto(url, { waitUntil });
  if (/\/login\/index\.php/.test(page.url())) {
    throw new SesionVencida('La sesión de Moodle venció: vuelve a iniciar sesión en la ventana del bot.');
  }
}
