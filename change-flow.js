// Flujo de «Cambios seguros» dentro del chat, sin DOM. Es la contraparte de forge-flow.js para archivos EXISTENTES.
// No reconstruye nada: la preparación es preparePatch (patch.js) y el guardado es commitApprovedPatch (repair-workflow.js).
// No escribe hasta accept(), que solo se ejecuta por una acción explícita del usuario sobre un cambio ya mostrado.
export const MAX_FRAGMENT = 20000, MAX_DIFF_LINES = 240;

const decoder = new TextDecoder('utf-8', { fatal: true });
const newest = snaps => snaps.length ? snaps.reduce((a, b) => a.n > b.n ? a : b) : null;

export function createChangeFlow({ vcs, getProjectId, prepare, commit, analysis, sequenceNote = () => '' } = {}) {
  if (!vcs || typeof getProjectId !== 'function' || typeof prepare !== 'function' || typeof commit !== 'function' || !analysis) {
    throw Error('El flujo de cambios necesita versiones, proyecto activo, preparación, guardado aprobado y análisis.');
  }
  let pending = null;
  const clear = () => { pending = null; };
  const headId = async id => { const head = newest(await vcs.snaps(id)); return head ? head.id : id + ':0'; };
  const view = () => pending && Object.freeze({
    path: pending.path, projectId: pending.pid, baseVersionNumber: pending.baseVersionNumber,
    oldBytes: pending.oldBytes, newBytes: pending.newBytes, diff: pending.diff, diffTotal: pending.diffTotal, diffComplete: pending.diffComplete
  });

  // Prepara (sin guardar) el reemplazo de UN fragmento exacto en UN archivo. Cualquier propuesta anterior se descarta.
  async function prepareChange({ path, find, replace } = {}) {
    clear();
    const id = getProjectId();
    if (!id) throw Error('Abre primero un proyecto.');
    if (typeof path !== 'string' || !path) throw Error('Elige el archivo que quieres cambiar.');
    if (typeof find !== 'string' || !find.length) throw Error('Escribe el fragmento exacto que quieres cambiar.');
    if (typeof replace !== 'string') throw Error('Escribe el texto nuevo (puede quedar vacío solo si quieres borrar el fragmento).');
    if (find.length > MAX_FRAGMENT || replace.length > MAX_FRAGMENT) throw Error('Los fragmentos son demasiado largos (máximo ' + MAX_FRAGMENT + ' caracteres cada uno).');
    const base = newest(await vcs.snaps(id));
    if (!base) throw Error('Este proyecto todavía no tiene una versión.');
    // preparePatch necesita la versión completa para construir el árbol resultante; la lectura es puntual y solo al preparar.
    const files = await vcs.read(base.id), original = files[path];
    if (!(original instanceof Uint8Array)) throw Error('El archivo «' + path + '» no existe en la última versión.');
    const prepared = await prepare(base, files, { baseVersionId: base.id, changes: [{ path, expectedHash: await vcs.sha(original), operations: [{ find, replace }] }] });
    if (getProjectId() !== id) return null;
    if (prepared.changedFiles !== 1 || prepared.summary[0].path !== path) throw Error('La preparación no produjo exactamente el cambio de un archivo.');
    const oldText = decoder.decode(original), newText = decoder.decode(prepared.files[path]), lines = vcs.lineDiff(oldText, newText);
    pending = {
      pid: id, baseVersionId: base.id, baseVersionNumber: base.n, prepared, path,
      oldBytes: prepared.summary[0].oldBytes, newBytes: prepared.summary[0].newBytes,
      diff: lines ? lines.slice(0, MAX_DIFF_LINES) : null, diffTotal: lines ? lines.length : null, diffComplete: lines ? lines.length <= MAX_DIFF_LINES : false
    };
    return view();
  }

  async function accept({ getMessage } = {}) {
    const p = pending;
    if (!p) return { status: 'no-pending', message: 'No hay ningún cambio pendiente de aprobación.' };
    if (p.pid !== getProjectId()) return { status: 'other-project', message: 'El proyecto cambió. Prepara de nuevo el cambio.' };
    if (await headId(p.pid) !== p.baseVersionId) { clear(); return { status: 'stale', message: 'La versión del proyecto cambió desde la revisión. No se guardó nada; prepara de nuevo el cambio.' }; }
    const description = typeof getMessage === 'function' ? await getMessage('Cambio revisado con Raptor: ' + p.path) : 'Cambio revisado con Raptor: ' + p.path;
    if (description === null) return { status: 'cancelled', message: 'No se guardó nada. El cambio sigue pendiente.' };
    let result;
    try {
      result = await commit({ approved: true, projectId: p.pid, baseVersionId: p.baseVersionId, files: p.prepared.files, message: description, vcs, analysis });
    } catch (error) {
      clear();
      return { status: 'failed', message: 'No se guardó nada: la operación de guardado falló. No se creó una versión nueva. Detalle: ' + (error?.message || 'error') };
    }
    const saved = result.saved;
    clear();
    if (!result.verified) {
      return { status: 'saved-unverified', saved, path: p.path, verificationError: result.verificationError,
        message: 'La versión #' + saved.n + ' SÍ quedó guardada, pero Raptor no pudo completar la verificación posterior. No repitas el cambio. Revisa el historial y comprueba esa versión. Detalle: ' + (result.verificationError?.message || 'error') };
    }
    const head = 'Cambio aceptado. Versión #' + saved.n + ' guardada y verificada: ' + p.path + '. La versión anterior permanece intacta. No se han ejecutado pruebas funcionales.' + sequenceNote(saved);
    if (!result.report) {
      return { status: 'saved-reanalysis-failed', saved, path: p.path, reanalysisError: result.reanalysisError,
        message: head + '\nEl reanálisis estático no se completó' + (result.reanalysisError?.message ? ' (' + result.reanalysisError.message + ')' : '') + '. El cambio está guardado y verificado; puedes pedir «analiza el proyecto» para repetirlo.' };
    }
    return { status: 'saved', saved, path: p.path, report: result.report, message: head + '\nReanálisis estático completado: ' + result.report.issues.length + ' resultados para revisar.' };
  }

  return Object.freeze({ prepareChange, accept, reject: clear, clear, view, hasPending: () => pending !== null });
}
