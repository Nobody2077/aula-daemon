// Acciones sobre Moodle. Cada función usa una pestaña y la cierra al terminar,
// salvo prepararEntrega, que deja la pestaña abierta esperando la aprobación humana.
//
// Siempre que se puede usamos los servicios AJAX de Moodle (los mismos que usa la
// página por dentro) en vez de leer el HTML: funcionan igual en cualquier idioma,
// tema visual o universidad.
import fs from 'node:fs';
import path from 'node:path';
import { config, carpeta, exigirMoodle } from './config.js';
import { conPestana, conContexto, irA, capturar, fijarTamano } from './navegador.js';

const url = (ruta) => {
  exigirMoodle();
  return config.moodleUrl + ruta;
};

const fecha = (ts) =>
  ts ? new Date(ts * 1000).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' }) : '-';

// Llama a un servicio AJAX de Moodle con la sesión del navegador (sesskey).
async function ajax(page, metodo, args) {
  return page.evaluate(
    async ({ metodo, args }) => {
      const r = await fetch(`${M.cfg.wwwroot}/lib/ajax/service.php?sesskey=${M.cfg.sesskey}&info=${metodo}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify([{ index: 0, methodname: metodo, args }]),
      });
      const j = await r.json();
      if (!Array.isArray(j) || j[0].error) throw new Error(`Moodle ${metodo}: ${JSON.stringify(j[0]?.exception || j)}`);
      return j[0].data;
    },
    { metodo, args },
  );
}

// Nombre de la actividad: el primer h1/h2 VISIBLE (los temas meten encabezados ocultos como
// "Blocks" para lectores de pantalla). Si no hay, sale del título de la pestaña:
// "Curso: Actividad - Acción | Sitio".
const tituloActividad = (page) =>
  page.evaluate(() => {
    const visible = [...document.querySelectorAll('#page-header h1, .page-header-headings, #region-main h1, #region-main h2')]
      .find((h) => !h.classList.contains('visually-hidden') && !h.classList.contains('sr-only') && h.offsetParent && h.innerText.trim());
    if (visible) return visible.innerText.trim();
    const t = document.title.split(' | ')[0];
    return t.slice(t.indexOf(': ') + 2).replace(/ - [^-]+$/, '').trim();
  });

// Solo dejamos navegar dentro del Moodle configurado (la sesión no se usa en otros sitios).
function dentroDeMoodle(direccion) {
  const u = new URL(direccion, config.moodleUrl + '/');
  if (u.origin !== new URL(config.moodleUrl).origin) {
    throw new Error(`Solo se permiten páginas de ${config.moodleUrl}`);
  }
  return u.href;
}

export async function cursos() {
  return conPestana(async (page) => {
    await irA(page, url('/my/'));
    const d = await ajax(page, 'core_course_get_enrolled_courses_by_timeline_classification', {
      offset: 0, limit: 0, classification: 'inprogress', sort: 'fullname',
    });
    return d.courses.map((c) => ({ id: c.id, nombre: c.fullname, url: c.viewurl }));
  });
}

// Lo mismo que muestra el bloque "Línea de tiempo": tareas, cuestionarios, foros con fecha.
export async function pendientes({ dias = 30, atrasadas = 14 } = {}) {
  return conPestana(async (page) => {
    await irA(page, url('/my/'));
    const ahora = Math.floor(Date.now() / 1000);
    const d = await ajax(page, 'core_calendar_get_action_events_by_timesort', {
      timesortfrom: ahora - atrasadas * 86400,
      timesortto: ahora + dias * 86400,
      limitnum: 50,
      limittononsuspendedevents: true,
    });
    return d.events.map((ev) => ({
      cmid: Number(new URL(ev.url).searchParams.get('id')) || null,
      tipo: ev.modulename,
      nombre: ev.activityname || ev.name,
      curso: ev.course?.fullname,
      vence: fecha(ev.timesort),
      atrasada: ev.timesort < ahora,
      accion: ev.action?.actionable ? ev.action.name : null,
      url: ev.url,
    }));
  });
}

// Estado de entrega de una tarea: copia la tabla de estado tal cual (sirve en cualquier idioma).
export async function estadoTarea(cmid) {
  return conPestana(async (page) => {
    await irA(page, url(`/mod/assign/view.php?id=${cmid}`));
    const datos = await page.evaluate(() => {
      const main = document.querySelector('#region-main') || document.body;
      const filas = [...main.querySelectorAll('.submissionstatustable tr, .generaltable tr')]
        .map((tr) => [tr.querySelector('th')?.innerText.trim(), tr.querySelector('td')?.innerText.trim()])
        .filter(([k, v]) => k && v)
        .map(([k, v]) => `${k}: ${v.replace(/\s+/g, ' ')}`);
      const fechas = main.querySelector('[data-region="activity-dates"], .activity-dates')?.innerText || '';
      return { fechas: fechas.replace(/\n+/g, ' | '), estado: [...new Set(filas)] };
    });
    return { titulo: await tituloActividad(page), ...datos };
  });
}

// Texto de cualquier página del Moodle + enlaces a actividades.
export async function leer(direccion, max = 15000) {
  const destino = dentroDeMoodle(direccion);
  return conPestana(async (page) => {
    await irA(page, destino);
    const main = page.locator('#region-main, [role=main]').first();
    const texto = (await main.innerText()).slice(0, max);
    const actividades = await main.locator('a[href*="/mod/"]').evaluateAll((as) =>
      [...new Map(as.map((a) => [a.href, a.innerText.replace(/\s+/g, ' ').trim()])).entries()].map(
        ([href, nombre]) => ({ nombre, href }),
      ),
    );
    return { titulo: await page.title(), texto, actividades };
  });
}

// Descarga los archivos (pluginfile.php) que haya en una página, con la sesión del navegador.
export async function descargar(direccion, subcarpeta = 'descargas') {
  const destino = dentroDeMoodle(direccion);
  const dir = carpeta(path.basename(subcarpeta));
  return conPestana(async (page, ctx) => {
    let directo = null; // los "recursos" a veces redirigen directo al archivo
    page.on('response', (r) => {
      const tipo = r.headers()['content-type'] || '';
      if (/pluginfile\.php/.test(r.url()) && !/text\/html/.test(tipo)) directo = r.url();
    });
    await page.goto(destino, { waitUntil: 'load' }).catch(() => {});
    const enlaces = new Set(
      await page.locator('a[href*="pluginfile.php"]').evaluateAll((as) => as.map((a) => a.href)),
    );
    if (directo) enlaces.add(directo);
    const guardados = [];
    for (const u of enlaces) {
      const res = await ctx.request.get(u);
      // path.basename evita que un nombre raro ("../../x") escriba fuera de la carpeta
      const nombre = path.basename(decodeURIComponent(new URL(u).pathname));
      const archivo = path.join(dir, nombre);
      const cuerpo = await res.body();
      fs.writeFileSync(archivo, cuerpo);
      guardados.push({ archivo, bytes: cuerpo.length });
    }
    return guardados;
  });
}

const esEdicion = (p, cmid) => p.url().includes('action=editsubmission') && p.url().includes(`id=${cmid}`);

// Abre "Agregar entrega", adjunta el archivo y SE DETIENE antes de "Guardar cambios".
// La pestaña queda abierta para que el estudiante (o su aprobación por Telegram) decida.
export async function prepararEntrega(cmid, archivo) {
  const ruta = path.resolve(archivo);
  if (!fs.existsSync(ruta)) throw new Error(`No existe el archivo: ${ruta}`);

  return conContexto(async (ctx) => {
    for (const p of ctx.pages()) if (esEdicion(p, cmid)) await p.close(); // intentos anteriores

    const page = await ctx.newPage();
    try {
      await fijarTamano(page); // escritorio durante todo el trabajo (los clics no chocan con el menú)
      await irA(page, url(`/mod/assign/view.php?id=${cmid}&action=editsubmission`), 'networkidle');
      const titulo = (await tituloActividad(page).catch(() => '')) || `Tarea ${cmid}`;

      // Gestor de archivos de Moodle (YUI): esperar a que cargue antes de tocarlo
      await page.locator('.filemanager.fm-loaded').first().waitFor();
      const agregar = page.locator('.filemanager .fp-btn-add a').first();
      await agregar.scrollIntoViewIfNeeded();
      const selector = page.locator('.file-picker').filter({ visible: true }).first();
      for (let intento = 1; ; intento++) {
        await agregar.click();
        try { await selector.waitFor({ timeout: 8000 }); break; } catch {
          if (intento === 3) throw new Error('El selector de archivos de Moodle no se abrió');
        }
      }
      // Elegir el repositorio "Subir un archivo" y esperar a que YUI redibuje su formulario
      await selector.locator('.fp-repo', { hasText: /Subir un archivo|Upload a file/i }).first().click();
      await selector.locator('.fp-upload-form').filter({ visible: true }).first().waitFor({ timeout: 15000 });
      await page.waitForTimeout(1500);
      const entrada = selector.locator('input[type=file][name="repo_upload_file"]').filter({ visible: true }).first();
      await entrada.setInputFiles(ruta);
      if (!(await entrada.evaluate((e) => e.files.length))) throw new Error('El campo de archivo quedó vacío');
      await selector.locator('.fp-upload-btn').filter({ visible: true }).first().click();

      const error = page.locator('.moodle-dialogue-confirm, .fp-msg-error, .moodle-exception').filter({ visible: true }).first();
      if (await error.isVisible({ timeout: 3000 }).catch(() => false)) {
        throw new Error('Moodle rechazó el archivo: ' + (await error.innerText()).replace(/\s+/g, ' '));
      }
      await page.locator('.filemanager .fp-file, .filemanager .fp-filename-icon').first().waitFor({ timeout: 60000 });

      const archivos = await page.locator('.filemanager .fp-filename').allInnerTexts();
      const captura = await capturar(page, path.join(carpeta('capturas'), `entrega_${cmid}_preparada.png`), { foco: '.filemanager' });
      return { cmid, titulo, archivos, captura };
    } catch (err) {
      await page.close().catch(() => {});
      throw err;
    }
  });
}

// Pulsa "Guardar cambios" en la pestaña preparada. Solo se llama tras la aprobación humana.
export async function confirmarEntrega(cmid) {
  return conContexto(async (ctx) => {
    const page = ctx.pages().find((p) => esEdicion(p, cmid));
    if (!page) throw new Error(`No hay ninguna entrega preparada para la tarea ${cmid}`);
    await fijarTamano(page);
    await page.locator('#id_submitbutton').click();
    await page.waitForLoadState('domcontentloaded');
    const estado = (await page.locator('.submissionstatustable').innerText().catch(() => ''))
      .replace(/\n{2,}/g, '\n').slice(0, 900);
    // Algunos cursos dejan la entrega como "borrador" y piden un segundo botón "Enviar tarea"
    const pideEnviar = await page
      .locator('button, input[type=submit]', { hasText: /Submit assignment|Enviar tarea/i })
      .count().catch(() => 0);
    const captura = await capturar(page, path.join(carpeta('capturas'), `entrega_${cmid}_guardada.png`), { foco: '.submissionstatustable' });
    await page.close();
    return {
      cmid, estado, captura,
      aviso: pideEnviar ? 'La entrega quedó como BORRADOR: este curso pide pulsar "Enviar tarea" en Moodle.' : null,
    };
  });
}

export async function cancelarEntrega(cmid) {
  return conContexto(async (ctx) => {
    let cerradas = 0;
    for (const p of ctx.pages()) if (esEdicion(p, cmid)) { await p.close(); cerradas++; }
    return { cmid, cerradas };
  });
}

// --- Foros: el bot solo publica un texto que ESCRIBIÓ el estudiante, tras su aprobación ---

function idDiscusion(direccion) {
  const d = Number(/^\d+$/.test(String(direccion)) ? direccion : new URL(dentroDeMoodle(direccion)).searchParams.get('d'));
  if (!d) throw new Error('Necesito el enlace de una discusión del foro (…/mod/forum/discuss.php?d=123)');
  return d;
}

// Datos de la discusión para mostrar la vista previa antes de publicar.
export async function verDiscusion(direccion) {
  const d = idDiscusion(direccion);
  return conPestana(async (page) => {
    await irA(page, url(`/mod/forum/discuss.php?d=${d}`));
    return page.evaluate((d) => {
      const post = document.querySelector('[data-post-id]');
      if (!post) throw new Error('No encontré el mensaje inicial de esa discusión');
      const asunto = post.querySelector('[data-region-content="forum-post-core-subject"], h3, h4')?.innerText.trim() || '';
      const foro = document.querySelector('.page-header-headings h1, #page-header h1')?.innerText.trim() || '';
      return { d, postid: Number(post.dataset.postId), asunto, foro };
    }, d);
  });
}

const aHtml = (texto) =>
  texto.split(/\n{2,}/).map((p) =>
    '<p>' + p.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]).replace(/\n/g, '<br>') + '</p>',
  ).join('');

// Responde al mensaje inicial con el servicio que usa el botón "Responder" de Moodle.
export async function responderForo(direccion, texto) {
  const d = idDiscusion(direccion);
  return conPestana(async (page) => {
    await irA(page, url(`/mod/forum/discuss.php?d=${d}`));
    const postid = Number(await page.locator('[data-post-id]').first().getAttribute('data-post-id'));
    const asunto = await page.locator('[data-post-id] [data-region-content="forum-post-core-subject"], [data-post-id] h3')
      .first().innerText().catch(() => '');
    const r = await ajax(page, 'mod_forum_add_discussion_post', {
      postid, subject: 'Re: ' + asunto.trim(), message: aHtml(texto), messageformat: 1,
    });
    return { d, publicado: r.postid ?? r.post?.id ?? true, url: url(`/mod/forum/discuss.php?d=${d}`) };
  });
}

// Foto de lo que se ve ahora mismo en la ventana del bot (para /captura en Telegram).
export async function capturaActual() {
  return conContexto(async (ctx) => {
    // la última pestaña del Moodle (no una pestaña nueva vacía); si no hay, la última que exista
    const paginas = ctx.pages();
    const page = paginas.filter((p) => p.url().startsWith(config.moodleUrl)).at(-1) || paginas.at(-1);
    if (!page) throw new Error('La ventana del bot no tiene pestañas abiertas');
    const captura = await capturar(page, path.join(carpeta('capturas'), 'ahora.png'));
    return { captura, url: page.url() };
  });
}
