// Interfaz del chat de Raptor Engine. Solo construye DOM con textContent (sin innerHTML, sin iframes, sin almacenamiento).
// La conversación vive en memoria: se pierde al recargar. Toda operación real pasa por el motor (chat-engine.js).
import { MAX_FRAGMENT } from './change-flow.js';
import { classify } from './chat-engine.js';
const MAX_MESSAGES = 60, MAX_ISSUES_SHOWN = 100, MAX_FILE_CHARS = 20000;
// Estados visuales de Raptor. Solo existen mientras se espera una operación real del motor; el CSS los dibuja con data-raptor.
const RAPTOR_LABELS = { replying: 'Raptor está escribiendo una respuesta…', analyzing: 'Raptor está analizando el proyecto…', processing: 'Raptor está ejecutando una tarea…', creating: 'Raptor está preparando una propuesta…', preparing: 'Raptor está preparando un cambio…', reading: 'Raptor está consultando los datos…', switching: 'Raptor está cambiando de proyecto…', error: 'Raptor no pudo completar la operación.' };
const RAPTOR_ICONS = { replying: '✎', analyzing: '⌕', processing: '⚙', creating: '✧', preparing: '✧', reading: '▤', switching: '⇄', error: '!' };
const PROCESSING_ACTIONS = new Set(['prepare-change', 'accept-change', 'accept-creation', 'confirm-restore']);
const READING_ACTIONS = new Set(['read-file']);
// Cada indicador corresponde a una operación real reconocida por el motor, no a una animación decorativa.
export function raptorState(kind, id) {
  if (kind === 'action') {
    if (PROCESSING_ACTIONS.has(id)) return id === 'prepare-change' ? 'preparing' : 'processing';
    if (READING_ACTIONS.has(id)) return 'reading';
    if (id === 'open-project') return 'switching';
    if (id === 'prepare-restore') return 'preparing';
    return 'replying';
  }
  if (id === 'analyze') return 'analyzing';
  if (id === 'create') return 'creating';
  if (id === 'change') return 'preparing';
  if (['read-file', 'files', 'versions', 'projects'].includes(id)) return 'reading';
  if (id === 'open-project') return 'switching';
  return 'replying';
}

export function initChat({ engine, getActiveProject, onNavigate, doc = document } = {}) {
  if (!engine || typeof engine.handle !== 'function' || typeof engine.perform !== 'function') throw Error('El chat necesita el motor de Raptor.');
  const $ = id => doc.getElementById(id);
  const el = (tag, cls = '', text = '') => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; return node; };
  const log = $('chatLog'), input = $('chatInput'), sendButton = $('chatSend'), drawer = $('chatDrawer'),
    backdrop = $('chatBackdrop'), drawerOpen = $('chatDrawerOpen'), projectLabel = $('chatProject');
  let wsBody = $('chatWorkspaceBody'), wsActions = $('chatWorkspaceActions');
  let sending = false, currentWorkspace = null, lastFocus = null;

  const scrollDown = () => { log.lastElementChild?.scrollIntoView({ block: 'end' }); };
  function addMessage(role, text, extra = {}) {
    const box = el('div', 'chat-msg chat-' + role + (extra.error ? ' chat-error' : '') + (extra.state ? ' chat-wait' : ''));
    if (extra.state) {
      box.dataset.raptor = extra.state;
      box.setAttribute('role', 'status');
      box.append(el('span', 'chat-state-icon', RAPTOR_ICONS[extra.state] || '…'));
    }
    box.append(el('p', extra.state ? 'chat-state-label' : '', text));
    if (extra.actions?.length) box.append(actionRow(extra.actions));
    log.append(box);
    while (log.children.length > MAX_MESSAGES) log.firstElementChild.remove();
    scrollDown();
    return box;
  }
  function actionRow(actions) {
    const row = el('div', 'chat-actions');
    for (const action of actions) {
      const button = el('button', 'sm' + (/^(confirm|accept)/.test(action.id) ? ' primary' : ''), action.label);
      button.type = 'button';
      button.onclick = () => { for (const b of row.querySelectorAll('button')) b.disabled = true; void runAction(action); };
      row.append(button);
    }
    return row;
  }

  function line(parent, cls, text) { parent.append(el('div', cls, text)); }
  const fmtDate = ts => { try { return new Date(ts).toLocaleString('es'); } catch { return ''; } };
  const renderers = {
    analysis(v) {
      line(wsBody, 'chat-ws-meta', 'Versión #' + v.versionNumber + ' · ' + v.fileCount + ' archivo(s) · ' + v.totalBytes + ' bytes');
      if (!v.issues.length) line(wsBody, 'chat-ws-note', 'No se encontraron avisos.');
      for (const issue of v.issues.slice(0, MAX_ISSUES_SHOWN)) line(wsBody, 'chat-issue chat-level-' + issue.level, '[' + String(issue.level).toUpperCase() + '] ' + issue.path + (issue.line ? ':' + issue.line : '') + ' — ' + issue.code + ': ' + issue.detail);
      if ((v.issueTotal ?? v.issues.length) > Math.min(v.issues.length, MAX_ISSUES_SHOWN)) line(wsBody, 'chat-ws-note', 'Se muestran los primeros ' + Math.min(v.issues.length, MAX_ISSUES_SHOWN) + ' de ' + (v.issueTotal ?? v.issues.length) + ' resultados.');
      for (const limit of v.limitations || []) line(wsBody, 'chat-ws-note', '• ' + limit);
    },
    files(v) {
      for (const file of v.files) {
        const row = el('div', 'chat-file');
        const b = el('button', 'sm', file.path); b.type = 'button'; b.onclick = () => void runAction({ id: 'read-file', path: file.path, label: file.path }, true); row.append(b);
        wsBody.append(row);
      }
      if ((v.total ?? v.files.length) > v.files.length) line(wsBody, 'chat-ws-note', 'Se muestran los primeros ' + v.files.length + ' de ' + v.total + ' archivos. Para otro, escribe «abre» y su nombre entre comillas.');
    },
    file(v) { wsBody.append(el('pre', 'chat-code', v.text.length > MAX_FILE_CHARS ? v.text.slice(0, MAX_FILE_CHARS) + '\n… (recortado)' : v.text)); },
    versions(v) {
      for (const version of v.versions) {
        const row = el('div', 'chat-file');
        row.append(el('span', '', '#' + version.n + ' · ' + version.msg + ' · ' + fmtDate(version.ts) + (version.kind ? ' · ' + version.kind : '')));
        if (!version.isCurrent) { const b = el('button', 'sm', 'Restaurar'); b.type = 'button'; b.onclick = () => void runAction({ id: 'prepare-restore', n: version.n, label: 'Restaurar #' + version.n }, true); row.append(b); }
        else row.append(el('small', '', 'actual'));
        wsBody.append(row);
      }
    },
    restore(v) { line(wsBody, 'chat-ws-note', 'Versión #' + v.n + ': ' + v.msg + ' (' + fmtDate(v.ts) + '). La versión actual es la #' + v.headN + '.'); },
    'change-form'(v) {
      line(wsBody, 'chat-ws-meta', 'Proyecto: ' + v.projectName + ' · versión #' + v.versionNumber + '. Todavía no se ha cambiado nada.');
      const fileLabel = el('label', '', 'Archivo'); fileLabel.htmlFor = 'chatChangeFile';
      const select = el('select'); select.id = 'chatChangeFile';
      const none = el('option', '', 'Elige un archivo'); none.value = ''; select.append(none);
      for (const path of v.files) { const o = el('option', '', path); o.value = path; select.append(o); }
      select.value = v.selected || '';
      if (v.filesTotal > v.files.length) line(wsBody, 'chat-ws-note', 'La lista muestra los primeros ' + v.files.length + ' de ' + v.filesTotal + ' archivos.');
      const field = (id, text, hint) => {
        const label = el('label', '', text); label.htmlFor = id;
        const area = el('textarea'); area.id = id; area.rows = 4; area.maxLength = MAX_FRAGMENT; area.placeholder = hint; area.autocomplete = 'off';
        return { label, area };
      };
      const find = field('chatChangeFind', 'Fragmento exacto que quieres cambiar', 'Cópialo tal como está en el archivo (con «abre archivo» puedes verlo)');
      const replace = field('chatChangeReplace', 'Texto nuevo', 'Cómo debe quedar ese fragmento');
      const go = el('button', 'big primary', 'Preparar cambio'); go.type = 'button';
      go.onclick = () => void runAction({ id: 'prepare-change', path: select.value, find: find.area.value, replace: replace.area.value, label: 'Preparar cambio' + (select.value ? ' en ' + select.value : '') }, true);
      wsBody.append(fileLabel, select, find.label, find.area, replace.label, replace.area, go);
    },
    change(v) {
      line(wsBody, 'chat-ws-meta', 'Archivo: ' + v.path + ' · Versión base #' + v.baseVersionNumber + ' · ' + v.oldBytes + ' → ' + v.newBytes + ' bytes. Aún no se ha guardado. Solo cambia este archivo.');
      if (!v.diff) line(wsBody, 'chat-ws-note', 'El cambio está preparado, pero la diferencia supera el límite de comparación. Revisa con cuidado antes de aceptar.');
      for (const entry of v.diff || []) line(wsBody, 'chat-diff chat-diff-' + (entry.startsWith('+') ? 'add' : 'del'), entry);
      if (v.diff && !v.diffComplete) line(wsBody, 'chat-ws-note', 'Se muestran las primeras ' + v.diff.length + ' de ' + v.diffTotal + ' líneas cambiadas.');
    },
    proposal(v) {
      line(wsBody, 'chat-ws-meta', 'Plantilla: ' + v.templateName + ' · Archivo nuevo: ' + v.path + ' · ' + v.bytes + ' bytes · ' + (v.baseVersionNumber ? 'Versión base #' + v.baseVersionNumber : 'Proyecto sin versiones') + '. Aún no se ha guardado y el programa no se ha ejecutado.');
      wsBody.append(el('pre', 'chat-code', v.text.length > 6000 ? v.text.slice(0, 6000) + '\n… (se muestran los primeros 6000 de ' + v.text.length + ' caracteres)' : v.text));
    },
    projects(v) {
      for (const p of v.projects) {
        const row = el('div', 'chat-file');
        row.append(el('span', '', p.name + ' · ' + (p.versions || 0) + ' versión(es) · ' + (p.files || 0) + ' archivo(s)' + (p.id === v.activeId ? ' · activo' : '')));
        if (p.id !== v.activeId) { const b = el('button', 'sm', 'Usar'); b.type = 'button'; b.onclick = () => void runAction({ id: 'open-project', query: p.id, label: 'Usar ' + p.name }, true); row.append(b); }
        wsBody.append(row);
      }
    },
    capabilities(v) {
      line(wsBody, 'chat-ws-meta', 'Disponible ahora, sin conexión');
      for (const item of v.capabilities.local) line(wsBody, 'chat-cap', '✔ ' + item.label + ' — ejemplo: «' + item.example + '»');
      line(wsBody, 'chat-ws-meta', 'Todavía no disponible');
      for (const item of v.capabilities.external) line(wsBody, 'chat-cap chat-cap-off', '✖ ' + item.label + '. ' + item.note);
    },
    result(v) { wsBody.append(el('pre', 'chat-code', v.text)); }
  };

  function showWorkspace(view, actions = [], message) {
    const render = renderers[view?.kind];
    if (!render || !message) return false;
    // Cada respuesta conserva sus propios detalles. No se recicla un panel único ni se pierde el historial.
    if (currentWorkspace) {
      for (const node of Object.values(currentWorkspace)) if (node?.id) node.id = '';
    }
    const panel = el('section', 'chat-workspace'); panel.id = 'chatWorkspace';
    const head = el('div', 'chat-ws-head');
    const title = el('h2', '', view.title || 'Detalles'); title.id = 'chatWorkspaceTitle';
    const close = el('button', 'sm', 'Ocultar'); close.id = 'chatWorkspaceClose'; close.type = 'button';
    const body = el('div', 'chat-ws-body'); body.id = 'chatWorkspaceBody';
    const actionArea = el('div', 'chat-ws-actions'); actionArea.id = 'chatWorkspaceActions';
    const toggle = el('button', 'sm chat-workspace-toggle', 'Ocultar detalles'); toggle.id = 'chatWorkspaceToggle'; toggle.type = 'button';
    head.append(title, close); panel.append(head, body, actionArea);
    wsBody = body; wsActions = actionArea;
    render(view);
    if (actions.length) wsActions.append(actionRow(actions));
    const setExpanded = expanded => {
      panel.hidden = !expanded;
      toggle.textContent = expanded ? 'Ocultar detalles' : 'Ver detalles';
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    };
    toggle.onclick = () => setExpanded(panel.hidden);
    close.onclick = () => setExpanded(false);
    message.append(panel, toggle);
    currentWorkspace = { panel, title, body, actionArea, toggle, close };
    setExpanded(true);
    panel.scrollIntoView({ block: 'nearest' });
    return true;
  }
  function hideWorkspace() {
    if (!currentWorkspace) return;
    currentWorkspace.panel.hidden = true;
    currentWorkspace.toggle.textContent = 'Ver detalles';
    currentWorkspace.toggle.setAttribute('aria-expanded', 'false');
  }

  const WORKSPACE_ACTIONS = new Set(['proposal', 'restore', 'change']);
  function present(result) {
    const inWorkspace = result.view && WORKSPACE_ACTIONS.has(result.view.kind);
    const box = addMessage('assistant', result.text, { error: result.error, actions: inWorkspace ? [] : result.actions });
    // Completado: un destello único (la animación se reproduce una sola vez al crearse el mensaje); los errores no lo reciben.
    if (!result.error) { box.className += ' chat-done'; box.dataset.raptor = 'completed'; box.append(el('span', 'chat-state-icon chat-state-complete', '✓')); }
    else { box.dataset.raptor = 'error'; box.append(el('span', 'chat-state-icon chat-state-error', RAPTOR_ICONS.error)); }
    if (result.view?.kind === 'capabilities') {
      // La ayuda forma parte de la conversación central, no de un panel separado al pie del chat.
      const caps = result.view.capabilities;
      const details = el('div', 'chat-capabilities');
      details.append(el('p', 'chat-ws-meta', 'Disponible ahora, sin conexión'));
      for (const item of caps.local) details.append(el('p', 'chat-cap', '✔ ' + item.label + ' — ejemplo: «' + item.example + '»'));
      details.append(el('p', 'chat-ws-meta', 'Todavía no disponible'));
      for (const item of caps.external) details.append(el('p', 'chat-cap chat-cap-off', '✖ ' + item.label + '. ' + item.note));
      box.append(details);
      scrollDown();
    } else if (result.view) {
      showWorkspace(result.view, inWorkspace ? (result.actions || []) : [], box);
    } else if (result.status && ['saved', 'saved-unverified', 'saved-reanalysis-failed', 'failed', 'stale', 'restored', 'rejected', 'cancelled', 'other-project', 'no-pending'].includes(result.status)) {
      showWorkspace({ kind: 'result', title: 'Resultado', text: result.text }, [], box);
    }
  }
  function setBusy(value) {
    sending = value; sendButton.disabled = value; input.disabled = value;
    log.setAttribute('aria-busy', value ? 'true' : 'false');
  }
  async function withBusy(work, state = 'replying') {
    if (sending) return;
    setBusy(true);
    const wait = addMessage('assistant', RAPTOR_LABELS[state] || RAPTOR_LABELS.replying, { state });
    try { const result = await work(); wait.remove(); present(result); await refreshProject(); }
    catch (error) { wait.remove(); const failed = addMessage('assistant', 'No se pudo completar: ' + (error?.message || 'error inesperado'), { error: true }); failed.dataset.raptor = 'error'; failed.setAttribute('role', 'alert'); failed.append(el('span', 'chat-state-icon chat-state-error', RAPTOR_ICONS.error)); }
    finally { setBusy(false); input.focus?.(); }
  }
  async function runAction(action, echo = false) {
    if (echo) addMessage('user', action.label || action.id);
    await withBusy(() => engine.perform(action), raptorState('action', action.id));
  }
  async function submit() {
    const text = input.value.trim();
    if (!text || sending) return;
    input.value = '';
    addMessage('user', text);
    await withBusy(() => engine.handle(text), raptorState('intent', classify(text).intent));
  }
  sendButton.onclick = () => void submit();
  input.onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(); } };

  async function refreshProject() {
    let project = null;
    try { project = await getActiveProject(); } catch { project = null; }
    projectLabel.textContent = project ? 'Proyecto: ' + project.name : 'Sin proyecto activo';
    const goWork = $('chatGoWork'); if (goWork) goWork.hidden = !project;
    const drawerProject = $('chatDrawerProject'); if (drawerProject) drawerProject.textContent = project ? project.name : 'Ninguno. Elígelo en Proyectos o escribe «abre el proyecto Nombre».';
    return project;
  }

  function openDrawer() { lastFocus = doc.activeElement; drawer.hidden = false; backdrop.hidden = false; drawerOpen.setAttribute('aria-expanded', 'true'); $('chatDrawerClose').focus(); void refreshProject(); }
  function closeDrawer() { if (drawer.hidden) return; drawer.hidden = true; backdrop.hidden = true; drawerOpen.setAttribute('aria-expanded', 'false'); lastFocus?.focus?.(); }
  $('chatGoWork')?.addEventListener('click', () => onNavigate('work'));
  drawerOpen.onclick = openDrawer; $('chatDrawerClose').onclick = closeDrawer; backdrop.onclick = closeDrawer;
  doc.addEventListener('keydown', event => { if (event.key === 'Escape') closeDrawer(); });
  for (const button of drawer.querySelectorAll('[data-chat-nav]')) button.onclick = () => { closeDrawer(); onNavigate(button.dataset.chatNav); };
  $('chatNew').onclick = () => { if (sending) return; log.replaceChildren(); currentWorkspace = null; closeDrawer(); greet(); };

  const cap = engine.capabilities?.();
  function renderCapabilities() {
    const box = $('chatDrawerCaps'); if (!box || !cap) return;
    box.replaceChildren();
    box.append(el('h4', '', 'Disponible ahora, sin conexión'));
    for (const item of cap.local) box.append(el('p', 'chat-cap', '✔ ' + item.label));
    box.append(el('h4', '', 'Todavía no disponible'));
    for (const item of cap.external) box.append(el('p', 'chat-cap chat-cap-off', '✖ ' + item.label + '. ' + item.note));
  }
  function greet() { addMessage('assistant', 'Hola. Soy Raptor. Puedo ayudarte a trabajar con tus proyectos: abrirlos, consultar archivos y versiones, analizarlos y preparar cambios para que los revises. Empieza en «Mis proyectos» o escribe «ayuda» para ver ejemplos. Trabajo localmente, sin IA externa, y no guardo cambios sin tu aprobación.'); }
  renderCapabilities(); greet(); void refreshProject();
  return Object.freeze({ refreshProject, closeDrawer, hideWorkspace, submit });
}
