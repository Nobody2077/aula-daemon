// Lo que puedes hacer desde Telegram. Solo llega aquí lo del chat autorizado.
//
// Algunas acciones son conversaciones de varios pasos (elegir tarea → elegir archivo → aprobar),
// así que guardamos "en qué paso estamos" en la variable `espera`.
import fs from 'node:fs';
import path from 'node:path';
import * as tg from './telegram.js';
import * as moodle from './moodle.js';
import { revisar } from './vigilante.js';
import { carpeta, config } from './config.js';
import { decidir, solicitarEntrega, solicitudesEsperando } from './aprobaciones.js';

const AYUDA = `💀 Daemon — comandos:
/pendientes — tareas y fechas de los próximos 14 días
/revisar — buscar ahora mismo actividades nuevas
/entregar — subir un trabajo TUYO a una tarea (tú apruebas al final)
/foro <enlace> — publicar TU respuesta en una discusión (tú apruebas)
/captura — foto de lo que ve ahora el navegador del bot
/solicitudes — entregas esperando tu aprobación
/cancelar — salir de lo que estés haciendo`;

const EXTENSIONES = /\.(pdf|docx?|odt|pptx?|xlsx?|zip|rar|txt|png|jpe?g)$/i;
// Puede ser cualquier carpeta, p. ej. una sincronizada con Google Drive / OneDrive:
// subes el trabajo desde el celular a la nube y aparece aquí en tu PC.
function carpetaEntregas() {
  const dir = path.resolve(config.datos, process.env.CARPETA_ENTREGAS || 'entregas');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

let espera = null; // { tipo: 'archivo', cmid, nombre, archivos } | { tipo: 'foro', d, asunto, texto? }

const corto = (s, n = 45) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Los archivos más recientes de tu carpeta de entregas (ahí dejas tus trabajos terminados).
function archivosDeEntrega() {
  const dir = carpetaEntregas();
  return fs.readdirSync(dir)
    .filter((f) => EXTENSIONES.test(f))
    .map((f) => ({ ruta: path.join(dir, f), nombre: f, t: fs.statSync(path.join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
    .slice(0, 8);
}

async function prepararYPedirAprobacion(cmid, ruta) {
  await tg.mensaje(`⏳ Abriendo la tarea y adjuntando ${path.basename(ruta)}… (no se guarda nada todavía)`);
  espera = null;
  await solicitarEntrega(cmid, ruta); // manda la captura con ✅ / ❌
}

// ---------- botones ----------
async function boton(datos, query) {
  await tg.quitarBotones(query.message); // evita el doble clic
  const [accion, a, b] = datos.split(':');

  if (accion === 'si' || accion === 'no') {
    await tg.responderBoton(query.id, accion === 'si' ? 'Entregando…' : 'Cancelando…');
    const sol = await decidir(a, accion === 'si');
    if (sol.error) return tg.mensaje('⚠️ ' + sol.error);
    if (sol.estado === 'cancelada') return tg.mensaje(`❌ Cancelada: ${sol.titulo}. No se guardó nada.`);
    if (sol.estado === 'error') return tg.mensaje(`⚠️ No se pudo entregar ${sol.titulo}: ${sol.resultado.error}`);
    return tg.foto(sol.resultado.captura, `✅ ENTREGADA: ${sol.titulo}${sol.resultado.aviso ? '\n⚠️ ' + sol.resultado.aviso : ''}`);
  }

  await tg.responderBoton(query.id, '');
  if (accion === 'x') { espera = null; return tg.mensaje('Listo, cancelado.'); }

  if (accion === 't') { // eligió la tarea
    const archivos = archivosDeEntrega();
    espera = { tipo: 'archivo', cmid: Number(a), archivos };
    const botones = archivos.map((f, i) => [{ text: '📄 ' + corto(f.nombre), callback_data: `f:${a}:${i}` }]);
    botones.push([{ text: '✖ Cancelar', callback_data: 'x' }]);
    return tg.mensaje(
      `📎 Envíame el archivo aquí mismo${archivos.length ? ', o elige uno de tu carpeta de entregas:' : '.\n(Tu carpeta de entregas está vacía.)'}`,
      { botones },
    );
  }

  if (accion === 'f') { // eligió un archivo de la carpeta
    const elegido = espera?.tipo === 'archivo' && espera.cmid === Number(a) ? espera.archivos[Number(b)] : null;
    if (!elegido) return tg.mensaje('Esa lista ya no es válida. Empieza otra vez con /entregar.');
    return prepararYPedirAprobacion(Number(a), elegido.ruta);
  }

  if (accion === 'fs' || accion === 'fn') { // publicar (o no) en el foro
    if (espera?.tipo !== 'foro' || !espera.texto) return tg.mensaje('No hay ninguna respuesta pendiente. Usa /foro <enlace>.');
    const { d, texto, asunto } = espera;
    espera = null;
    if (accion === 'fn') return tg.mensaje('❌ No se publicó nada.');
    const r = await moodle.responderForo(d, texto);
    return tg.mensaje(`✅ Publicado en «${asunto}»\n${r.url}`);
  }
}

// ---------- comandos de texto ----------
async function comando(texto) {
  const [cmd, ...resto] = texto.split(/\s+/);
  const nombre = cmd.split('@')[0].toLowerCase();

  if (nombre === '/cancelar') { espera = null; return tg.mensaje('Listo, cancelado.'); }

  if (nombre === '/pendientes') {
    const lista = await moodle.pendientes({ dias: 14, atrasadas: 7 });
    if (!lista.length) return tg.mensaje('🎉 No tienes nada pendiente en los próximos 14 días.');
    return tg.mensaje(lista.map((p) => `${p.atrasada ? '🔴' : '🟡'} ${p.vence} — ${p.nombre}\n   ${p.curso}`).join('\n'));
  }

  if (nombre === '/revisar') return revisar({ avisarSiNoHayNada: true });

  if (nombre === '/captura') {
    const { captura, url } = await moodle.capturaActual();
    return tg.foto(captura, url);
  }

  if (nombre === '/solicitudes') {
    const lista = solicitudesEsperando();
    return tg.mensaje(lista.length ? lista.map((s) => `⏳ ${s.titulo} (${s.archivos.join(', ')})`).join('\n') : 'No hay entregas esperando.');
  }

  if (nombre === '/entregar') {
    const tareas = (await moodle.pendientes({ dias: 60, atrasadas: 3 })).filter((p) => p.tipo === 'assign' && p.cmid);
    if (!tareas.length) return tg.mensaje('No encontré tareas con fecha para entregar.');
    const botones = tareas.slice(0, 10).map((p) => [{ text: `${p.atrasada ? '🔴' : '📝'} ${corto(p.nombre)}`, callback_data: `t:${p.cmid}` }]);
    botones.push([{ text: '✖ Cancelar', callback_data: 'x' }]);
    return tg.mensaje('¿A qué tarea quieres entregar?', { botones });
  }

  if (nombre === '/foro') {
    if (!resto.length) return tg.mensaje('Mándame el enlace de la discusión, así:\n/foro https://tu-aula/mod/forum/discuss.php?d=123');
    const disc = await moodle.verDiscusion(resto[0]);
    espera = { tipo: 'foro', ...disc };
    return tg.mensaje(`💬 Discusión: «${disc.asunto}»${disc.foro ? `\nForo: ${disc.foro}` : ''}\n\nEscribe tu respuesta en un solo mensaje. Te la mostraré antes de publicar.`);
  }

  return tg.mensaje(AYUDA);
}

// ---------- punto de entrada ----------
export async function manejarTelegram(ev) {
  if (ev.tipo === 'boton') return boton(ev.query.data, ev.query);

  if (ev.tipo === 'archivo') {
    if (espera?.tipo !== 'archivo') return tg.mensaje('Primero dime a qué tarea va: /entregar');
    const nombre = path.basename(ev.documento.file_name || `archivo_${Date.now()}`);
    if (ev.documento.file_size > 20 * 1024 * 1024) return tg.mensaje('⚠️ Telegram solo deja a los bots bajar archivos de hasta 20 MB.');
    const ruta = await tg.descargarArchivo(ev.documento.file_id, path.join(carpeta('recibidos'), nombre));
    return prepararYPedirAprobacion(espera.cmid, ruta);
  }

  if (ev.texto.startsWith('/')) return comando(ev.texto);

  if (espera?.tipo === 'foro') { // es la respuesta que escribió el estudiante
    espera.texto = ev.texto;
    return tg.mensaje(`👀 Vista previa — se publicará en «${espera.asunto}»:\n\n${ev.texto}\n\n¿La publico?`, {
      botones: [[{ text: '✅ Publicar', callback_data: 'fs' }, { text: '❌ No', callback_data: 'fn' }]],
    });
  }
  return tg.mensaje(AYUDA);
}
