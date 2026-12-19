// Motor del chat de Raptor Engine. Sin DOM, sin red y sin almacenamiento.
// NO es un modelo de lenguaje: interpreta el mensaje con reglas deterministas en español y llama a las herramientas
// reales de Raptor que recibe de app.js (análisis, archivos, versiones, restauración, Forja). Lo que no reconoce, lo dice.
export const MAX_INPUT = 1000, MAX_FORM_FILES = 300, MAX_FILES_LISTED = 200;
const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const FILE_TOKEN = /[\w\-./]+\.[a-z0-9]{1,6}\b/i;
const OPEN_VERB = /\b(abre|abrir|abreme|usa|usar|selecciona|seleccionar|trabaja|trabajar|entra|entrar|cambia a|cambiar a|ir a|ve a)\b/;
// Verbos que ordenan crear sin ambigüedad. «quiero / necesito / dame» solo introducen la petición: manda el verbo que sigue.
const CREATE_STRONG = /\b(crea|crear|creame|genera|generar|hazme|haz|construye|construir|fabrica|forja)\b/;
const CREATE_WEAK = /\b(quiero|necesito|dame)\b/;
const CREATE_NOUN = /\b(juego|programa|aplicacion|app|carrera\w*|inventario|clientes?|ventas?|gastos?|agenda|registro|stock|factura\w*|pagina|web|campos|columnas)\b/;
const CHANGE_VERB = /\b(cambia|cambiar|modifica|modificar|edita|editar|reemplaza|reemplazar|sustituye|corrige|corregir|arregla|arreglar|repara|reparar|actualiza|propuesta|propuestas)\b/;
// «quiero cambiar…», «necesito modificar…», «quiero hacer un cambio en…»: la petición de modificar va justo tras el verbo introductor.
const CHANGE_REQUEST = /\b(?:quiero|necesito|quisiera|me gustaria)\s+(?:poder\s+|que\s+me\s+)?(?:(?:hacer|hacerle)\s+)?(?:(?:un|unos)\s+)?(?:cambios?|cambiar|modificar|editar|reemplazar|sustituir|corregir|arreglar|reparar|actualizar)\b|\b(?:haz|hazme|hacer)\s+(?:un|unos)\s+cambios?\b/;
const LEVEL_NAME = { error: 'error', review: 'a revisar', note: 'nota' };

export function classify(input) {
  const raw = String(input ?? '').trim(), t = norm(raw);
  if (!t) return { intent: 'empty' };
  if (t.length <= 25 && /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)\b/.test(t)) return { intent: 'greeting' };
  if (/\b(ayuda|ayudame|que puedes|que sabes|que haces|capacidades|comandos|opciones|como funciona)\b/.test(t)) return { intent: 'help' };
  if (/\b(restaur\w*|recuper\w*|deshaz\w*|deshacer|revert\w*|volver a la version)\b/.test(t)) {
    const m = t.match(/#\s*(\d+)|\b(?:version|v)\s*#?\s*(\d+)|\b(\d+)\b/);
    return { intent: 'restore', n: m ? Number(m[1] || m[2] || m[3]) : null };
  }
  // «cambiar de proyecto» es moverse entre proyectos, no modificar un archivo.
  if (/\b(?:cambia|cambiar|cambiame)\s+de\s+proyectos?\b/.test(t)) return { intent: 'projects' };
  const hasNoun = CREATE_NOUN.test(t), notOpening = !OPEN_VERB.test(t);
  if (CREATE_STRONG.test(t) && hasNoun && !/\b(cambio|cambios|propuesta)\b/.test(t)) return { intent: 'create', text: raw };
  if (notOpening && CHANGE_REQUEST.test(t)) return { intent: 'change', text: raw };
  if (CREATE_WEAK.test(t) && hasNoun) return { intent: 'create', text: raw };
  if (notOpening && CHANGE_VERB.test(t)) return { intent: 'change', text: raw };
  if (/\b(analiz\w*|analisis|diagnostic\w*)\b/.test(t)) return { intent: 'analyze' };
  if (/\b(versiones|version|historial|historia|puntos de restauracion)\b/.test(t) && !FILE_TOKEN.test(raw)) return { intent: 'versions' };
  if (/\b(problemas?|errores?|revis\w*|que le pasa|esta bien)\b/.test(t)) return { intent: 'analyze' };
  // La ruta se resuelve después contra los archivos reales del proyecto (resolveFileRequest); aquí solo se detecta la intención.
  if (FILE_TOKEN.test(raw)) return { intent: 'read-file', text: raw };
  if (OPEN_VERB.test(t)) {
    const query = t.replace(OPEN_VERB, ' ').replace(/\b(el|la|los|las|mi|mis|un|una|proyecto|proyectos|por favor)\b/g, ' ').replace(/\s+/g, ' ').trim();
    return query ? { intent: 'open-project', query } : { intent: 'projects' };
  }
  if (/\b(archivos|ficheros|estructura|contenido)\b/.test(t)) return { intent: 'files' };
  if (/\bproyectos?\b/.test(t)) return { intent: 'projects' };
  if (/\b(programa|juego|aplicacion|app)\s+(de|para)\b/.test(t)) return { intent: 'create', text: raw };
  return { intent: 'unknown' };
}


// ---- Resolución segura del archivo pedido ----
// Se compara el mensaje con las rutas REALES de la versión (sin leer ningún contenido). Si el nombre no puede determinarse con
// seguridad (varios candidatos, o palabras pegadas al nombre que podrían formar parte de él), NO se abre nada: se pide aclaración.
const FILE_TOKEN_G = /[\w\-./]+\.[a-z0-9]{1,6}\b/g;
const FILLER = new Set(['el', 'la', 'los', 'las', 'mi', 'mis', 'un', 'una', 'archivo', 'fichero', 'de', 'del', 'en', 'ver', 've', 'abre', 'abrir', 'abreme', 'lee', 'leer', 'muestra', 'mostrar', 'muestrame', 'ensena', 'ensename', 'dime', 'quiero', 'necesito', 'por', 'favor', 'modificar', 'modifica', 'cambiar', 'cambia', 'editar', 'edita', 'corregir', 'corrige', 'arreglar', 'arregla', 'reparar', 'repara', 'actualizar', 'actualiza', 'reemplazar', 'reemplaza', 'sustituir', 'sustituye', 'contenido', 'codigo', 'que', 'hay', 'dentro', 'y']);
const QUOTES = /["“”«»'‘’]([^"“”«»'‘’]{1,300})["“”«»'‘’]/g;
const boundBefore = (t, i) => i === 0 || /[\s"“«'‘(¿¡]/.test(t[i - 1]);
const boundAfter = (t, i) => i >= t.length || /[\s,;:!?)»”"'’]/.test(t[i]) || (t[i] === '.' && (i + 1 >= t.length || /\s/.test(t[i + 1])));

export function resolveFileRequest(input, projectPaths) {
  const list = [...projectPaths].filter(p => typeof p === 'string');
  const byNorm = new Map();
  for (const path of list) { const key = norm(path); (byNorm.get(key) ?? byNorm.set(key, []).get(key)).push(path); }
  const exactOrSuffix = typed => {
    const key = norm(typed);
    const exact = list.filter(p => p === typed.trim());
    if (exact.length === 1) return exact;
    const same = byNorm.get(key) ?? [];
    if (same.length) return same;
    return list.filter(p => norm(p).endsWith('/' + key));
  };
  const raw = String(input ?? '');
  const quoted = [...raw.matchAll(QUOTES)].map(m => m[1].trim()).filter(Boolean);
  if (quoted.length) {
    const found = new Set();
    for (const q of quoted) { const hits = exactOrSuffix(q); if (!hits.length) return { status: 'none', typed: quoted }; hits.forEach(h => found.add(h)); }
    return found.size === 1 ? { status: 'found', path: [...found][0] } : { status: 'ambiguous', reason: 'multiple', candidates: [...found] };
  }
  const t = norm(raw), spans = [];
  for (const [key, group] of byNorm) {
    for (let at = t.indexOf(key); key && at >= 0; at = t.indexOf(key, at + 1)) {
      if (boundBefore(t, at) && boundAfter(t, at + key.length)) for (const path of group) spans.push({ path, start: at, end: at + key.length });
    }
  }
  // También el nombre final de cada ruta («mi archivo.js» de «src/mi archivo.js»): sirve para nombres con espacios escritos sin carpeta.
  // Es una coincidencia PARCIAL: no puede descartar a otro archivo, porque no se sabe si el usuario quiso la ruta o solo el nombre.
  for (const path of list) {
    const base = norm(path.slice(path.lastIndexOf('/') + 1));
    if (!base || base === norm(path)) continue;
    for (let at = t.indexOf(base); at >= 0; at = t.indexOf(base, at + 1)) {
      if (boundBefore(t, at) && boundAfter(t, at + base.length)) spans.push({ path, start: at, end: at + base.length, partial: true });
    }
  }
  const typed = [];
  for (const m of t.matchAll(FILE_TOKEN_G)) {
    const start = m.index, end = start + m[0].length;
    typed.push(m[0]);
    if (spans.some(sp => start >= sp.start && end <= sp.end)) continue;
    for (const path of list) if (norm(path).endsWith('/' + m[0]) && boundBefore(t, start)) spans.push({ path, start, end });
  }
  const maximal = spans.filter(a => !spans.some(b => b !== a && !b.partial && b.path !== a.path && a.start >= b.start && a.end <= b.end && (b.end - b.start) > (a.end - a.start)));
  const paths = [...new Set(maximal.map(sp => sp.path))];
  if (!paths.length) return { status: 'none', typed };
  if (paths.length > 1) return { status: 'ambiguous', reason: 'multiple', candidates: paths };
  // Una sola coincidencia: comprobar que lo escrito justo antes no sea parte del nombre (p. ej. «src/mi archivo.js» cuando solo existe «archivo.js»).
  const first = maximal.filter(sp => sp.path === paths[0]).reduce((a, b) => a.start <= b.start ? a : b);
  const prev = t.slice(0, first.start).trimEnd().split(' ').pop();
  if (prev && (prev.includes('/') || !FILLER.has(prev))) return { status: 'ambiguous', reason: 'prefix', candidates: paths, prefix: prev };
  return { status: 'found', path: paths[0] };
}

export function describeCapabilities({ externalReady = false } = {}) {
  return Object.freeze({
    local: Object.freeze([
      { label: 'Analizar el proyecto y explicar sus avisos', example: 'analiza el proyecto' },
      { label: 'Consultar proyectos y archivos', example: 'muestra los archivos' },
      { label: 'Ver versiones e historial', example: 'muestra las versiones' },
      { label: 'Recuperar una versión anterior (con tu confirmación)', example: 'restaura la versión 2' },
      { label: 'Crear archivos con la Forja (plantillas sin conexión)', example: 'crea un juego de carreras llamado "Turbo"' },
      { label: 'Cambiar un archivo existente con revisión y aprobación (tú indicas el fragmento exacto)', example: 'quiero modificar index.html' }
    ]),
    external: Object.freeze([{
      label: 'IA externa (ChatGPT, DeepSeek, Claude)',
      state: externalReady ? 'connected' : 'unavailable',
      note: externalReady ? 'Conectada.' : 'No disponible: los proveedores todavía no están conectados. Por eso Raptor no genera código libre ni explica código en lenguaje natural.'
    }])
  });
}

const HELP_TEXT = '¡Claro! Te explico qué puedes hacer conmigo.\n\n' +
  'Puedo ayudarte a revisar un proyecto, consultar sus archivos, comprobar su estado y ver el historial de versiones. También puedo recuperar una versión anterior si confirmas la operación.\n\n' +
  'Si quieres crear algo, puedo preparar archivos mediante las plantillas disponibles. Si necesitas modificar un archivo existente, primero te mostraré la propuesta para que revises los cambios y decidas si los apruebas.\n\n' +
  'Por ejemplo, puedes decirme:\n' +
  '• «Analiza el proyecto» para revisar su estado.\n' +
  '• «Muestra los archivos» para consultar el contenido de los archivos y revisar su estructura.\n' +
  '• «Muestra las versiones» para ver el historial.\n' +
  '• «Crea un juego de carreras llamado Turbo» para iniciar una creación con las plantillas disponibles.\n' +
  '• «Quiero modificar index.html» para preparar un cambio revisable.\n\n' +
  'Una limitación importante: todavía no tengo conectada una IA externa. Por eso no puedo responder cualquier pregunta ni generar código libre como lo haría ChatGPT o Claude. Sí puedo ejecutar las funciones concretas que te acabo de explicar.\n\n' +
  'No guardo cambios sin tu aprobación. ¿Qué te gustaría hacer primero?';

export function createChatEngine(tools = {}) {
  let pendingRestore = null, working = false;
  const need = name => { if (typeof tools[name] !== 'function') throw Error('Esta función no está disponible en esta versión de Raptor.'); return tools[name]; };
  const reply = (text, extra = {}) => ({ text, ...extra });
  const needProject = async () => {
    const project = await need('activeProject')();
    if (!project) return null;
    return project;
  };
  const noProject = () => reply('Primero necesito un proyecto. Dime «abre el proyecto Nombre» o elige uno en Proyectos. Para crear un proyecto nuevo usa Proyectos → Crear proyecto.', {
    actions: [{ id: 'open-projects', label: 'Ir a Proyectos' }], view: { kind: 'projects-hint' } });

  const handlers = {
    empty: async () => reply('Escribe qué quieres hacer. Si dudas, pregunta «ayuda».'),
    greeting: async () => reply('Hola. Soy Raptor. Pregunta «ayuda» para ver lo que sé hacer ahora mismo.'),
    help: async () => reply(HELP_TEXT),
    unknown: async () => reply('Todavía no entiendo esa petición. Mi razonamiento local es determinista y la IA externa no está conectada, así que solo reconozco órdenes concretas. Pregunta «ayuda» para ver ejemplos.'),
    projects: async () => {
      const projects = await need('listProjects')();
      if (!projects.length) return reply('Todavía no hay proyectos. Créalos en Proyectos → Crear proyecto.', { actions: [{ id: 'open-projects', label: 'Ir a Proyectos' }] });
      const active = await need('activeProject')();
      return reply('Tienes ' + projects.length + ' proyecto(s)' + (active ? '. Proyecto activo: ' + active.name : '. Ninguno activo todavía') + '. Dime «abre el proyecto Nombre» para trabajar con uno.',
        { view: { kind: 'projects', title: 'Proyectos', projects, activeId: active?.id ?? null } });
    },
    'open-project': async ({ query }) => {
      const project = await need('openProject')(query);
      return reply('Proyecto activo: ' + project.name + '. Ya puedes pedirme que lo analice, muestre sus archivos o versiones.');
    },
    analyze: async () => {
      if (!await needProject()) return noProject();
      const result = await need('analyze')();
      const counts = {};
      for (const issue of result.issues) counts[issue.level] = (counts[issue.level] || 0) + 1;
      const parts = Object.entries(counts).map(([level, n]) => n + ' ' + (LEVEL_NAME[level] || level));
      const delivery = result.delivery || { label: 'No verificado', reason: 'No se recibió una evaluación completa del estado de entrega.' };
      const text = 'Análisis estático de «' + result.projectName + '» (versión #' + result.versionNumber + '): ' + result.fileCount + ' archivo(s). ' +
        (result.issues.length ? 'Resultados: ' + parts.join(', ') + '. Los detalles están en el espacio de trabajo.' : 'No se encontraron avisos en los archivos examinados.') +
        ' Estado operativo: ' + delivery.label + '. ' + delivery.reason +
        ' Es una revisión estática: no ejecuta el proyecto ni demuestra que funcione.';
      return reply(text, { view: { kind: 'analysis', title: 'Análisis de ' + result.projectName, ...result, counts } });
    },
    files: async () => {
      if (!await needProject()) return noProject();
      const result = await need('listFilePaths')();
      return reply('«' + result.projectName + '» tiene ' + result.paths.length + ' archivo(s) en la versión #' + result.versionNumber + '. Dime «abre» seguido del nombre para ver uno; el contenido solo se lee cuando lo pides.',
        { view: { kind: 'files', title: 'Archivos de ' + result.projectName, projectName: result.projectName, versionNumber: result.versionNumber, total: result.paths.length, files: result.paths.slice(0, MAX_FILES_LISTED).map(path => ({ path })) } });
    },
    'read-file': async ({ path, text }) => {
      if (!await needProject()) return noProject();
      let target = path;
      if (typeof target !== 'string') {
        const listing = await need('listFilePaths')();
        const found = resolveFileRequest(text, listing.paths);
        if (found.status === 'none') return reply('No encuentro el archivo' + (found.typed?.length ? ' «' + found.typed.join('», «') + '»' : '') + ' en la última versión. Si el nombre tiene espacios, escríbelo entre comillas, por ejemplo: abre \"mi archivo.js\". También puedes decir «muestra los archivos».');
        if (found.status === 'ambiguous') {
          const why = found.reason === 'prefix' ? 'No puedo saber con seguridad el nombre completo: parece que «' + found.prefix + '» forma parte de él.' : 'Hay varios archivos que podrían ser el que pides.';
          return reply(why + ' No he abierto ninguno. Elige uno o escribe el nombre completo entre comillas.', { actions: found.candidates.slice(0, 5).map(c => ({ id: 'read-file', path: c, label: c })) });
        }
        target = found.path;
      }
      const result = await need('readFile')(target);
      return reply('Mostrando ' + result.path + ' (solo lectura).' + (result.truncated ? ' Se muestra solo el principio del archivo.' : ''), { view: { kind: 'file', title: result.path, ...result } });
    },
    versions: async () => {
      if (!await needProject()) return noProject();
      const result = await need('listVersions')();
      return reply('«' + result.projectName + '» tiene ' + result.versions.length + ' versión(es). Para volver a una, di «restaura la versión N».',
        { view: { kind: 'versions', title: 'Versiones de ' + result.projectName, ...result } });
    },
    restore: async ({ n }) => {
      if (!await needProject()) return noProject();
      if (!Number.isSafeInteger(n)) return reply('Dime qué versión quieres recuperar, por ejemplo «restaura la versión 2».');
      const target = await need('prepareRestore')(n);
      pendingRestore = target;
      return reply('Vas a volver a la versión #' + target.n + ' («' + target.msg + '»). Antes de hacerlo, Raptor guarda el estado actual como punto de restauración, así que no se pierde nada. No se hace nada hasta que confirmes.',
        { view: { kind: 'restore', title: 'Restaurar versión #' + target.n, ...target }, actions: [{ id: 'confirm-restore', label: 'Sí, restaurar la versión #' + target.n }, { id: 'cancel-restore', label: 'Cancelar' }] });
    },
    create: async ({ text }) => {
      if (!await needProject()) return noProject();
      const proposal = await need('prepareCreation')(text);
      if (!proposal) return reply('El proyecto cambió mientras preparaba la propuesta. Inténtalo de nuevo.');
      return reply('He preparado una propuesta con la Forja: crear «' + proposal.path + '» con la plantilla «' + proposal.templateName + '». Revísala en el espacio de trabajo. No se guarda nada hasta que la aceptes y el programa no se ejecuta.',
        { view: { kind: 'proposal', title: 'Propuesta: ' + proposal.path, ...proposal }, actions: [{ id: 'accept-creation', label: 'Aceptar y guardar como nueva versión' }, { id: 'reject-creation', label: 'Rechazar' }] });
    },
    change: async ({ text }) => {
      if (!await needProject()) return noProject();
      const listing = await need('listFilePaths')();
      if (!listing.paths.length) return reply('Este proyecto todavía no tiene archivos que modificar.');
      const found = resolveFileRequest(text, listing.paths);
      const shown = listing.paths.slice(0, MAX_FORM_FILES);
      return reply('Para modificar un archivo existente: elige el archivo, escribe el fragmento exacto que quieres cambiar y el texto nuevo. Raptor te enseñará la diferencia y solo guarda si tú aceptas. No redacto cambios por mi cuenta porque la IA externa no está conectada.',
        { view: { kind: 'change-form', title: 'Cambiar un archivo', projectName: listing.projectName, versionNumber: listing.versionNumber, files: shown, filesTotal: listing.paths.length, selected: found.status === 'found' && shown.includes(found.path) ? found.path : '' } });
    }
  };

  const run = async fn => {
    if (working) return reply('Espera: todavía estoy terminando la tarea anterior.');
    working = true;
    try { return await fn(); } catch (error) { return reply('No se pudo completar: ' + (error?.message || 'error inesperado'), { error: true }); } finally { working = false; }
  };

  async function handle(input) {
    const text = String(input ?? '');
    if (text.length > MAX_INPUT) return reply('El mensaje es demasiado largo (máximo ' + MAX_INPUT + ' caracteres).', { error: true });
    const parsed = classify(text);
    if (parsed.intent !== 'restore') pendingRestore = null;
    return run(() => handlers[parsed.intent](parsed));
  }

  async function perform(action) {
    const id = action?.id;
    return run(async () => {
      switch (id) {
        case 'accept-creation': {
          const result = await need('acceptCreation')();
          return reply(result.message, { status: result.status, refresh: result.status === 'saved' || result.status === 'saved-unverified' });
        }
        case 'reject-creation': need('rejectCreation')(); return reply('Propuesta descartada. No se guardó ningún cambio.', { status: 'rejected' });
        case 'confirm-restore': {
          const target = pendingRestore; pendingRestore = null;
          if (!target) return reply('No hay ninguna restauración pendiente. Dime «restaura la versión N» para empezar.');
          const result = await need('confirmRestore')(target);
          return reply(result.message, { status: 'restored', refresh: true });
        }
        case 'prepare-change': {
          const proposal = await need('prepareChange')({ path: action.path, find: action.find, replace: action.replace });
          if (!proposal) return reply('El proyecto cambió mientras preparaba el cambio. Inténtalo de nuevo.');
          return reply('He preparado el cambio en «' + proposal.path + '». No se ha guardado nada. Revisa la diferencia en el espacio de trabajo: solo se guarda si aceptas.',
            { view: { kind: 'change', title: 'Cambio propuesto: ' + proposal.path, ...proposal }, actions: [{ id: 'accept-change', label: 'Aceptar y guardar como nueva versión' }, { id: 'reject-change', label: 'Rechazar' }] });
        }
        case 'accept-change': {
          const result = await need('acceptChange')();
          return reply(result.message, { status: result.status, refresh: ['saved', 'saved-unverified', 'saved-reanalysis-failed'].includes(result.status) });
        }
        case 'reject-change': need('rejectChange')(); return reply('Cambio descartado. No se guardó nada.', { status: 'rejected' });
        case 'read-file': return handlers['read-file']({ path: action.path });
        case 'prepare-restore': return handlers.restore({ n: action.n });
        case 'open-project': return handlers['open-project']({ query: action.query });
        case 'cancel-restore': pendingRestore = null; return reply('Restauración cancelada. No se cambió nada.', { status: 'cancelled' });
        case 'open-projects': await need('openClassic')('projects'); return reply('Abriendo Proyectos.', { status: 'navigated' });
        default: return reply('Acción no reconocida.', { error: true });
      }
    });
  }
  return Object.freeze({ handle, perform, capabilities: () => describeCapabilities({ externalReady: tools.externalReady === true }), isBusy: () => working, hasPendingRestore: () => pendingRestore !== null });
}
