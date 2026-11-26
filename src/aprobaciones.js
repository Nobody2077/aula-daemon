// Puerta de aprobación humana.
//
// Regla de oro: la IA puede PREPARAR una entrega, pero nunca guardarla por su cuenta.
// - Con Telegram configurado: llega la captura al celular con botones ✅ / ❌ y es ese botón
//   (no la IA) el que ejecuta "Guardar cambios".
// - Sin Telegram: la IA solo puede confirmar después de que el estudiante diga "sí" en el chat,
//   y la app de IA (Claude Code, Gemini CLI…) además pide permiso antes de usar la herramienta.
import fs from 'node:fs';
import path from 'node:path';
import * as tg from './telegram.js';
import * as moodle from './moodle.js';
import { carpeta, telegramActivo } from './config.js';

// Las solicitudes viven en un archivo (no en memoria) porque las comparten dos procesos:
// el servidor MCP (que las crea) y el servicio (que recibe el botón de Telegram).
const archivo = () => path.join(carpeta(), 'solicitudes.json');
const todas = () => { try { return JSON.parse(fs.readFileSync(archivo(), 'utf8')); } catch { return {}; } };
const guardar = (sol) => fs.writeFileSync(archivo(), JSON.stringify({ ...todas(), [sol.cmid]: sol }, null, 2));

export const estadoSolicitud = (cmid) => todas()[Number(cmid)] || null;

// ¿Está corriendo el servicio (npm start)? Él deja su pid y la hora en datos/servicio.json.
export function servicioVivo() {
  try {
    const { pid, ts } = JSON.parse(fs.readFileSync(path.join(carpeta(), 'servicio.json'), 'utf8'));
    process.kill(pid, 0); // lanza error si ese proceso ya no existe
    return Date.now() - ts < 3 * 60 * 1000;
  } catch {
    return false;
  }
}

export async function solicitarEntrega(cmid, archivo) {
  cmid = Number(cmid);
  const prep = await moodle.prepararEntrega(cmid, archivo);
  const sol = { ...prep, estado: 'esperando', resultado: null, creada: new Date().toISOString() };
  guardar(sol);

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
  guardar(sol);
  return sol;
}

// Ejecuta la decisión humana. Desde Telegram la llama el botón; sin Telegram, la herramienta MCP.
export async function decidir(cmid, aprobar) {
  cmid = Number(cmid);
  const sol = estadoSolicitud(cmid);
  if (!sol || sol.estado !== 'esperando') {
    return { error: `No hay una entrega esperando aprobación para la tarea ${cmid}` };
  }
  if (!aprobar) {
    await moodle.cancelarEntrega(cmid);
    sol.estado = 'cancelada';
    guardar(sol);
    return sol;
  }
  sol.estado = 'guardando';
  guardar(sol); // marca antes de actuar: un doble clic no guarda dos veces
  try {
    sol.resultado = await moodle.confirmarEntrega(cmid);
    sol.estado = 'entregada';
  } catch (err) {
    sol.estado = 'error';
    sol.resultado = { error: err.message };
  }
  guardar(sol);
  return sol;
}

export const solicitudesEsperando = () => Object.values(todas()).filter((s) => s.estado === 'esperando');
