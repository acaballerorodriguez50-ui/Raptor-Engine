// El intérprete es puro: no lee ni escribe el almacenamiento del proyecto.
export function parseDirectTextInstruction(instruction, selectedPaths = []) {
  const text = String(instruction ?? '').trim();
  const match = text.match(/^(?:cambia\s+el\s+texto|reemplaza)\s+[“"]([\s\S]{1,500}?)[”"]\s+por\s+[“"]([\s\S]{0,500}?)[”"]\s+en\s+(.+?)\s*$/i);
  if (!match) throw Error('Solo puedo preparar sustituciones exactas. Escribe: Cambia el texto "original" por "nuevo" en archivo.js. No se modificó ningún archivo.');
  const find = match[1], replace = match[2];
  const path = match[3].trim().replace(/[.!?。！？]+$/u, '').trim().replace(/^[“"]|[”"]$/g, '');
  if (!find || !path || path.includes('\\') || path.startsWith('/') || path.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('El texto o la ruta no son válidos. No se modificó ningún archivo.');
  }
  checkPath(path);
  if (!Array.isArray(selectedPaths) || !selectedPaths.includes(path)) {
    throw Error('Selecciona primero el archivo «' + path + '» en la lista del Asistente. No se modificó ningún archivo.');
  }
  return { find, replace, path };
}

// Preparación segura de cambios de texto.
// Este módulo NO escribe en IndexedDB. Devuelve una propuesta preparada;
// la interfaz debe mostrar el diff y pedir aprobación antes de llamar a V.commit().
import { sha } from './vcs.js';
import { checkPath, LIM } from './zip.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const nul = () => Object.create(null);

export async function preparePatch(snapshot, baseFiles, proposal) {
  if (!snapshot || typeof snapshot.id !== 'string') throw Error('Versión base no válida');
  if (!baseFiles || typeof baseFiles !== 'object') throw Error('No se recibieron los archivos de la versión base');
  if (!proposal || proposal.baseVersionId !== snapshot.id || !Array.isArray(proposal.changes)) {
    throw Error('La propuesta no corresponde a la versión abierta');
  }
  if (proposal.changes.length < 1 || proposal.changes.length > 100) throw Error('La propuesta debe contener entre 1 y 100 archivos');
  const output = nul();
  for (const [path, bytes] of Object.entries(baseFiles)) {
    if (!(bytes instanceof Uint8Array)) throw Error('Contenido base no válido: ' + path);
    output[path] = bytes.slice();
  }

  const seen = new Set();
  const summary = [];
  for (const change of proposal.changes) {
    if (!change || typeof change.path !== 'string') throw Error('Cambio sin ruta válida');
    const path = change.path;
    checkPath(path);
    if (seen.has(path)) throw Error('La propuesta repite el archivo: ' + path);
    seen.add(path);
    const original = baseFiles[path];
    if (!(original instanceof Uint8Array)) throw Error('El archivo no existe en la versión base: ' + path);
    if (original.length > LIM.one) throw Error('El archivo supera el tamaño permitido: ' + path);
    if (typeof change.expectedHash !== 'string' || !/^[0-9a-f]{64}$/.test(change.expectedHash)) {
      throw Error('Falta la huella de seguridad del archivo: ' + path);
    }
    if (await sha(original) !== change.expectedHash) throw Error('El archivo cambió desde que se preparó la propuesta: ' + path);
    if (!Array.isArray(change.operations) || !change.operations.length || change.operations.length > 100) {
      throw Error('Operaciones de edición no válidas: ' + path);
    }
    let text;
    try { text = decoder.decode(original); }
    catch { throw Error('No se modifica un archivo binario o texto que no sea UTF-8: ' + path); }
    const before = text;
    for (const operation of change.operations) {
      if (!operation || typeof operation.find !== 'string' || !operation.find.length || typeof operation.replace !== 'string') {
        throw Error('Cada operación debe indicar texto a buscar y texto nuevo: ' + path);
      }
      const first = text.indexOf(operation.find);
      if (first < 0) throw Error('No se encontró el fragmento que se quería cambiar en: ' + path);
      let occurrences = 0;
      for (let at = first; at >= 0; at = text.indexOf(operation.find, at + 1)) occurrences++;
      if (occurrences > 1) {
        throw Error('El fragmento aparece más de una vez; el cambio es ambiguo en: ' + path);
      }
      text = text.slice(0, first) + operation.replace + text.slice(first + operation.find.length);
    }
    if (text === before) throw Error('La propuesta no produce cambios en: ' + path);
    const next = encoder.encode(text);
    if (next.length > LIM.one) throw Error('El archivo resultante supera el tamaño permitido: ' + path);
    output[path] = next;
    summary.push({
      path,
      oldHash: change.expectedHash,
      newHash: await sha(next),
      oldBytes: original.length,
      newBytes: next.length,
      operations: change.operations.length
    });
  }
  return {
    baseVersionId: snapshot.id,
    baseVersionNumber: snapshot.n ?? null,
    files: output,
    summary,
    changedFiles: summary.length,
    preparedAt: Date.now(),
    requiresApproval: true
  };
}

// Solo una lista de diff calculada por completo permite autorizar el guardado.
export function createPatchReview(lines){
  if(!Array.isArray(lines))return{complete:false,lineCount:0,text:'No se pudo calcular el diff completo. No es posible revisar ni guardar este cambio.'};
  return{complete:true,lineCount:lines.length,text:lines.join(String.fromCharCode(10))};
}
