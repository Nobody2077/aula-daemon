// Puerta de aprobación humana.
//
// Regla de oro: la IA puede PREPARAR una entrega, pero nunca guardarla por su cuenta.
// - Con Telegram configurado: llega la captura al celular con botones ✅ / ❌ y es ese botón
//   (no la IA) el que ejecuta "Guardar cambios".
// - Sin Telegram: la IA solo puede confirmar después de que el estudiante diga "sí" en el chat,
//   y la app de IA (Claude Code, Gemini CLI…) además pide permiso antes de usar la herramienta.
import * as tg from './telegram.js';
import * as moodle from './moodle.js';
import { telegramActivo } from './config.js';

const solicitudes = new Map(); // cmid -> { titulo, archivos, estado, resultado, creada }

export const estadoSolicitud = (cmid) => solicitudes.get(Number(cmid)) || null;

export async function solicitarEntrega(cmid, archivo) {
  cmid = Number(cmid);
  const prep = await moodle.prepararEntrega(cmid, archivo);
  const sol = { ...prep, estado: 'esperando', resultado: null, creada: new Date().toISOString() };
  solicitudes.set(cmid, sol);

  if (telegramActivo()) {
    await tg.foto(
      prep.captura,
      `📝 Entrega lista para revisar\n${prep.titulo}\nArchivo: ${prep.archivos.join(', ')}\n\n¿La entrego?`,
      { botones: [[{ text: '✅ Entregar', callback_data: `si:${cmid}` }, { text: '❌ Cancelar', callback_data: `no:${cmid}` }]] },
    );
    sol.canal = 'telegram';
  } else {
    sol.canal = 'chat';
  }
  return sol;
}

// Ejecuta la decisión humana. Desde Telegram la llama el botón; sin Telegram, la herramienta MCP.
export async function decidir(cmid, aprobar) {
  cmid = Number(cmid);
  const sol = solicitudes.get(cmid);
  if (!sol || sol.estado !== 'esperando') {
    return { error: `No hay una entrega esperando aprobación para la tarea ${cmid}` };
  }
  if (!aprobar) {
    await moodle.cancelarEntrega(cmid);
    sol.estado = 'cancelada';
    return sol;
  }
  sol.estado = 'guardando';
  try {
    sol.resultado = await moodle.confirmarEntrega(cmid);
    sol.estado = 'entregada';
  } catch (err) {
    sol.estado = 'error';
    sol.resultado = { error: err.message };
  }
  return sol;
}

const AYUDA = `🤖 MoodleBot — comandos:
/pendientes — tareas y fechas de los próximos 14 días
/captura — foto de lo que ve ahora el navegador del bot
/solicitudes — entregas esperando tu aprobación
/ayuda — este mensaje`;

// Atiende lo que llega desde Telegram (solo del chat autorizado).
export async function manejarTelegram(ev) {
  if (ev.tipo === 'boton') {
    const [accion, cmid] = ev.datos.split(':');
    await tg.quitarBotones(ev.query.message); // evita doble clic
    await tg.responderBoton(ev.query.id, accion === 'si' ? 'Entregando…' : 'Cancelando…');
    const sol = await decidir(cmid, accion === 'si');
    if (sol.error) return tg.mensaje('⚠️ ' + sol.error);
    if (sol.estado === 'cancelada') return tg.mensaje(`❌ Entrega cancelada: ${sol.titulo}. No se guardó nada.`);
    if (sol.estado === 'error') return tg.mensaje(`⚠️ No se pudo entregar ${sol.titulo}: ${sol.resultado.error}`);
    return tg.foto(sol.resultado.captura, `✅ Entregada: ${sol.titulo}${sol.resultado.aviso ? '\n⚠️ ' + sol.resultado.aviso : ''}`);
  }

  const comando = ev.texto.split(/\s|@/)[0].toLowerCase();
  if (comando === '/pendientes') {
    const lista = await moodle.pendientes({ dias: 14, atrasadas: 7 });
    if (!lista.length) return tg.mensaje('🎉 No tienes nada pendiente en los próximos 14 días.');
    return tg.mensaje(
      lista.map((p) => `${p.atrasada ? '🔴' : '🟡'} ${p.vence} — ${p.nombre}\n   ${p.curso}`).join('\n'),
    );
  }
  if (comando === '/captura') {
    const { captura, url } = await moodle.capturaActual();
    return tg.foto(captura, url);
  }
  if (comando === '/solicitudes') {
    const esperando = [...solicitudes.values()].filter((s) => s.estado === 'esperando');
    return tg.mensaje(esperando.length ? esperando.map((s) => `⏳ ${s.titulo} (${s.archivos.join(', ')})`).join('\n') : 'No hay entregas esperando.');
  }
  return tg.mensaje(AYUDA);
}
