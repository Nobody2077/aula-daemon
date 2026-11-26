// Vigilante: compara los pendientes de ahora con los de la última revisión
// y avisa por Telegram de actividades nuevas o fechas que cambiaron.
// Guarda lo ya visto en datos/vistos.json para no repetir avisos.
import fs from 'node:fs';
import path from 'node:path';
import { carpeta } from './config.js';
import * as moodle from './moodle.js';
import * as tg from './telegram.js';

const archivo = () => path.join(carpeta(), 'vistos.json');
const leer = () => { try { return JSON.parse(fs.readFileSync(archivo(), 'utf8')); } catch { return null; } };
const clave = (p) => `${p.tipo}:${p.cmid ?? p.nombre}`;

export async function revisar({ avisarSiNoHayNada = false } = {}) {
  const ahora = await moodle.pendientes({ dias: 90, atrasadas: 0 });
  const antes = leer();
  const nuevos = [], cambiados = [];
  const vistos = {};
  for (const p of ahora) {
    const k = clave(p);
    vistos[k] = { nombre: p.nombre, vence: p.vence };
    if (!antes) continue;                                   // primera vez: solo memorizar
    if (!antes[k]) nuevos.push(p);
    else if (antes[k].vence !== p.vence) cambiados.push({ ...p, antes: antes[k].vence });
  }
  // conservamos lo visto antes (lo que ya venció sale de la lista, pero no debe "renacer")
  fs.writeFileSync(archivo(), JSON.stringify({ ...(antes || {}), ...vistos }, null, 2));

  if (!antes) {
    await tg.mensaje(`👁️ Vigilante activado: memoricé ${ahora.length} actividades con fecha. Te aviso cuando aparezca algo nuevo.`);
  }
  for (const p of nuevos) {
    await tg.mensaje(`🆕 NUEVA ACTIVIDAD\n${p.nombre}\n📚 ${p.curso}\n⏰ Vence: ${p.vence}\n${p.url}`);
  }
  for (const p of cambiados) {
    await tg.mensaje(`📅 CAMBIÓ LA FECHA\n${p.nombre}\n📚 ${p.curso}\nAntes: ${p.antes}\nAhora: ${p.vence}`);
  }
  if (antes && avisarSiNoHayNada && !nuevos.length && !cambiados.length) {
    await tg.mensaje('✅ Revisé tu aula: no hay nada nuevo.');
  }
  return { total: ahora.length, nuevos: nuevos.length, cambiados: cambiados.length };
}
