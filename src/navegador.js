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

// ¿Hay sesión? No miramos el menú de usuario (cada tema visual lo dibuja distinto y algunos
// lo esconden): Moodle pone la clase "notloggedin" en <body> si no hay sesión, y la
// sesskey solo existe con sesión iniciada. Funciona con cualquier tema.
const haySesion = () =>
  typeof M !== 'undefined' && !!M.cfg?.sesskey &&
  !document.body.classList.contains('notloggedin') && !/\/login\//.test(location.pathname);

export const estaLogueado = (page) => page.evaluate(haySesion).catch(() => false);

// Espera a que la persona inicie sesión (ms = 0: sin límite). Revisa cada 2 s y aguanta
// las navegaciones del login (que destruyen la página mientras tanto).
export async function esperarSesion(page, ms = 10 * 60 * 1000) {
  const limite = ms ? Date.now() + ms : Infinity;
  while (Date.now() < limite) {
    if (await estaLogueado(page)) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('Se acabó el tiempo esperando el inicio de sesión');
}

// Reingreso sin contraseña: si el Moodle usa "Ingresar con Google/Microsoft", la cookie de
// ese proveedor sí sobrevive días en el perfil del bot (la de Moodle no). Pulsamos el botón
// y, si aparece el selector de cuentas, elegimos la cuenta recordada.
// Si el proveedor pide contraseña o verificación, devolvemos false: eso lo hace el humano.
export async function reingresarConSSO(page) {
  const boton = page.locator('a.login-identityprovider-btn, .potentialidp a', { hasText: /google|microsoft|office/i }).first();
  if (!(await boton.count())) return false;
  await boton.click();
  const moodle = new URL(config.moodleUrl).host;
  const volvio = (u) => u.host === moodle && !/login/.test(u.pathname);
  try {
    await page.waitForURL(volvio, { timeout: 10000 });
  } catch {
    const cuenta = page.locator('[data-identifier], [data-email]').first(); // selector de cuentas de Google
    if (!(await cuenta.isVisible().catch(() => false))) return false;
    await cuenta.click();
    try { await page.waitForURL(volvio, { timeout: 30000 }); } catch { return false; }
  }
  return estaLogueado(page);
}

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
    await fijarTamano(page); // la pestaña se cierra al final, no hace falta soltarlo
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

// Foto con tamaño fijo, sin importar cómo tengas la ventana: por un momento "emulamos" un
// monitor de ancho x alto (como el modo responsive de F12), tomamos la foto y lo quitamos.
// `foco` = selector que debe quedar a la vista en la foto (p. ej. el gestor de archivos).
export async function capturar(page, ruta, { ancho = 1280, alto = 1000, foco } = {}) {
  const soltar = await fijarTamano(page, ancho, alto);
  try {
    if (foco) await page.locator(foco).first().scrollIntoViewIfNeeded().catch(() => {});
    await page.screenshot({ path: ruta });
  } finally {
    await soltar();
  }
  return ruta;
}

// Hace que una pestaña se comporte como un monitor de escritorio aunque tu ventana sea chica.
// Sin esto, con la ventana reducida el tema pasa a diseño "móvil" y su menú lateral queda
// ENCIMA de los botones: los clics chocan contra el menú. Devuelve una función para soltarlo.
export async function fijarTamano(page, ancho = 1280, alto = 1000) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: ancho, height: alto, deviceScaleFactor: 1, mobile: false });
  await page.waitForTimeout(500); // que el tema reacomode el diseño al nuevo tamaño
  return async () => {
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
    await cdp.detach().catch(() => {});
  };
}

export async function irA(page, url, waitUntil = 'domcontentloaded') {
  await page.goto(url, { waitUntil });
  if (/\/login\/index\.php/.test(page.url())) {
    throw new SesionVencida('La sesión de Moodle venció: vuelve a iniciar sesión en la ventana del bot.');
  }
}
