// Cliente mínimo de la API de bots de Telegram (solo fetch, sin librerías).
// Seguridad: el bot SOLO obedece al chat configurado en TELEGRAM_CHAT_ID;
// cualquier otra persona que le escriba es ignorada.
import fs from 'node:fs';
import path from 'node:path';
import { config, telegramActivo } from './config.js';

const api = (metodo) => `https://api.telegram.org/bot${config.telegram.token}/${metodo}`;
const log = (...a) => console.error('[telegram]', ...a); // stderr: stdout es del protocolo MCP

async function llamar(metodo, cuerpo) {
  const esForm = cuerpo instanceof FormData;
  const r = await fetch(api(metodo), {
    method: 'POST',
    headers: esForm ? undefined : { 'Content-Type': 'application/json' },
    body: esForm ? cuerpo : JSON.stringify(cuerpo),
  });
  const j = await r.json();
  if (!j.ok) {
    const err = new Error(`Telegram ${metodo}: ${j.description}`);
    err.codigo = j.error_code;
    throw err;
  }
  return j.result;
}

const teclado = (botones) => (botones ? { inline_keyboard: botones } : undefined);

export async function mensaje(texto, { botones, silencioso = false } = {}) {
  if (!telegramActivo()) return null;
  return llamar('sendMessage', {
    chat_id: config.telegram.chatId,
    text: texto.slice(0, 4000),
    reply_markup: teclado(botones),
    disable_notification: silencioso,
  });
}

export async function foto(ruta, texto = '', { botones } = {}) {
  if (!telegramActivo()) return null;
  const armar = (campo) => {
    const fd = new FormData();
    fd.append('chat_id', config.telegram.chatId);
    fd.append('caption', texto.slice(0, 1000));
    if (botones) fd.append('reply_markup', JSON.stringify(teclado(botones)));
    fd.append(campo, new Blob([fs.readFileSync(ruta)]), path.basename(ruta));
    return fd;
  };
  try {
    return await llamar('sendPhoto', armar('photo'));
  } catch (err) {
    log('sendPhoto falló, envío como documento:', err.message); // p. ej. imagen demasiado alta
    return llamar('sendDocument', armar('document'));
  }
}

// Registro de actividad: un mensaje silencioso por cada acción del bot.
export function registrar(texto) {
  if (!telegramActivo() || !config.telegram.registro) return;
  mensaje(texto, { silencioso: true }).catch((e) => log(e.message));
}

// Baja a disco un archivo que te mandaron al bot (la API de bots permite hasta 20 MB).
export async function descargarArchivo(fileId, destino) {
  const { file_path } = await llamar('getFile', { file_id: fileId });
  const r = await fetch(`https://api.telegram.org/file/bot${config.telegram.token}/${file_path}`);
  if (!r.ok) throw new Error(`No pude bajar el archivo de Telegram (${r.status})`);
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
  return destino;
}

export const responderBoton = (id, texto) =>
  llamar('answerCallbackQuery', { callback_query_id: id, text: texto }).catch(() => {});

export const quitarBotones = (msg) =>
  llamar('editMessageReplyMarkup', { chat_id: msg.chat.id, message_id: msg.message_id, reply_markup: { inline_keyboard: [] } })
    .catch(() => {});

// Bucle de "long polling": pregunta a Telegram por novedades (espera hasta 30 s por respuesta).
// manejar({ tipo: 'boton' | 'comando', ... }) recibe solo lo que viene del chat autorizado.
// "generacion" identifica al bucle vigente: si se apaga y se vuelve a encender, el bucle
// viejo nota que ya no es el actual y termina (nunca quedan dos escuchando a la vez).
let escuchando = false;
let generacion = 0;
let offset = 0; // id de la próxima novedad: compartido para no procesar dos veces la misma
export async function escuchar(manejar) {
  if (!telegramActivo() || escuchando) return;
  escuchando = true;
  const mia = ++generacion;
  while (escuchando && mia === generacion) {
    try {
      const novedades = await llamar('getUpdates', { offset, timeout: 30, allowed_updates: ['message', 'callback_query'] });
      if (mia !== generacion) break; // me apagaron mientras esperaba: que lo atienda el otro
      for (const n of novedades) {
        offset = n.update_id + 1;
        const chat = n.callback_query?.message?.chat?.id ?? n.message?.chat?.id;
        if (String(chat) !== config.telegram.chatId) continue; // desconocido: se ignora
        try {
          if (n.callback_query) await manejar({ tipo: 'boton', datos: n.callback_query.data, query: n.callback_query });
          else if (n.message?.document) await manejar({ tipo: 'archivo', documento: n.message.document });
          else if (n.message?.text) await manejar({ tipo: 'texto', texto: n.message.text.trim() });
        } catch (err) {
          log('error al manejar:', err.message);
          await mensaje('⚠️ ' + err.message).catch(() => {});
        }
      }
    } catch (err) {
      // 409 = otro proceso está escuchando al mismo bot (p. ej. dos sesiones de IA abiertas)
      log(err.codigo === 409 ? 'otro proceso usa este bot; reintento en 15 s' : err.message);
      await new Promise((r) => setTimeout(r, err.codigo === 409 ? 15000 : 5000));
    }
  }
}

export const dejarDeEscuchar = () => { escuchando = false; generacion++; };

// Ayuda para la configuración: espera a que le escribas al bot y te dice tu chat id.
export async function descubrirChatId() {
  if (!config.telegram.token) throw new Error('Primero pon TELEGRAM_TOKEN en el .env');
  const yo = await llamar('getMe', {});
  console.log(`Escríbele cualquier cosa a @${yo.username} en Telegram…`);
  let offset = 0;
  for (;;) {
    const novedades = await llamar('getUpdates', { offset, timeout: 30 });
    for (const n of novedades) {
      offset = n.update_id + 1;
      if (n.message) return { chatId: n.message.chat.id, nombre: n.message.from?.first_name, bot: yo.username };
    }
  }
}
