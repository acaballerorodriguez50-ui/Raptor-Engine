// Flujo de creación revisable de la Forja, sin DOM. Lo comparten el panel Asistente y el chat de Raptor.
// No guarda nada hasta accept(); guardar usa commitApprovedPatch (versiones, verificación y reanálisis existentes).
import { forge, prepareCreation } from './forge.js';

const decoder = new TextDecoder('utf-8', { fatal: true });
const newest = snaps => snaps.length ? snaps.reduce((a, b) => a.n > b.n ? a : b) : null;

export function createForgeFlow({ vcs, getProjectId, commit, analysis, sequenceNote = () => '' } = {}) {
  if (!vcs || typeof getProjectId !== 'function' || typeof commit !== 'function' || !analysis) throw Error('El flujo de la Forja necesita versiones, proyecto activo, guardado aprobado y análisis.');
  let pending = null;
  const view = () => pending && Object.freeze({
    path: pending.path, templateName: pending.templateName, bytes: pending.bytes, text: pending.text,
    baseVersionNumber: pending.baseVersionNumber, projectId: pending.pid
  });
  const clear = () => { pending = null; };
  const headId = async id => { const head = newest(await vcs.snaps(id)); return head ? head.id : id + ':0'; };

  async function prepare(instruction) {
    clear();
    const id = getProjectId();
    if (!id) throw Error('Abre primero un proyecto.');
    const creation = forge(instruction);
    const base = newest(await vcs.snaps(id));
    const files = base ? await vcs.read(base.id) : Object.create(null), baseVersionId = base ? base.id : id + ':0';
    const prepared = await prepareCreation({ baseVersionId, baseFiles: files, creation });
    if (getProjectId() !== id) return null;
    const path = prepared.summary[0].path;
    pending = { pid: id, baseVersionId, prepared, path, templateName: creation.templateName, bytes: prepared.summary[0].newBytes, text: decoder.decode(prepared.files[path]), baseVersionNumber: base ? base.n : null };
    return view();
  }

  // getMessage(defaultText) puede devolver null para cancelar sin guardar nada.
  async function accept({ getMessage } = {}) {
    const p = pending;
    if (!p) return { status: 'no-pending', message: 'No hay ninguna propuesta de la Forja pendiente.' };
    if (p.pid !== getProjectId()) return { status: 'other-project', message: 'El proyecto cambió. Prepara de nuevo la propuesta.' };
    if (await headId(p.pid) !== p.baseVersionId) { clear(); return { status: 'stale', message: 'La versión del proyecto cambió desde la revisión. No se guardó nada; prepara de nuevo la propuesta.' }; }
    const description = typeof getMessage === 'function' ? await getMessage('Creado con la Forja: ' + p.path) : 'Creado con la Forja: ' + p.path;
    if (description === null) return { status: 'cancelled', message: 'No se guardó nada. La propuesta sigue pendiente.' };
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
      const detail = result.verificationError?.message || 'error';
      return { status: 'saved-unverified', saved, path: p.path, message: 'La versión #' + saved.n + ' SÍ quedó guardada, pero Raptor no pudo completar la verificación posterior. No repitas la operación. Revisa el historial. Detalle: ' + detail, verificationError: result.verificationError };
    }
    return {
      status: 'saved', saved, path: p.path, report: result.report || null,
      message: 'Creación aceptada. Versión #' + saved.n + ' guardada y verificada: ' + p.path + '. La versión anterior permanece intacta. El programa generado no se ha ejecutado.' + sequenceNote(saved) +
        (result.report ? '\nReanálisis estático compartido completado: ' + result.report.issues.length + ' resultados para revisar.' : '\nReanálisis local no completado.')
    };
  }
  return Object.freeze({ prepare, accept, reject: clear, clear, view, hasPending: () => pending !== null });
}
