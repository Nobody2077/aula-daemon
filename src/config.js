// Configuración central: lee el archivo .env de la raíz del proyecto.
// Nada de contraseñas aquí: el login de Moodle siempre lo hace el estudiante a mano.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const archivoEnv = path.join(RAIZ, '.env');
if (fs.existsSync(archivoEnv)) process.loadEnvFile(archivoEnv);

const e = process.env;

export const config = {
  moodleUrl: (e.MOODLE_URL || '').trim().replace(/\/+$/, ''),
  navegador: (e.NAVEGADOR || 'msedge').trim(),        // msedge | chrome | chromium
  puertoCdp: Number(e.PUERTO_CDP || 9333),
  datos: path.resolve(RAIZ, e.CARPETA_DATOS || 'datos'),
  telegram: {
    token: (e.TELEGRAM_TOKEN || '').trim(),
    chatId: (e.TELEGRAM_CHAT_ID || '').trim(),
    registro: e.TELEGRAM_REGISTRO !== '0',            // avisar cada acción del bot
  },
};

export const carpeta = (...partes) => {
  const ruta = path.join(config.datos, ...partes);
  fs.mkdirSync(ruta, { recursive: true });
  return ruta;
};

export function exigirMoodle() {
  if (!config.moodleUrl) {
    throw new Error('Falta MOODLE_URL. Copia .env.example como .env y pon la dirección de tu Moodle.');
  }
}

export const telegramActivo = () => Boolean(config.telegram.token && config.telegram.chatId);
