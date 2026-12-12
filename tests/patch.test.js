import test from 'node:test';
import assert from 'node:assert/strict';
import { preparePatch, createPatchReview } from '../patch.js';
import { sha } from '../vcs.js';

const enc = new TextEncoder();
const file = text => enc.encode(text);
const snapshot = {id:'project:2',n:2};
async function proposal(path, original, find, replace) {
  return {baseVersionId:snapshot.id,changes:[{
    path,expectedHash:await sha(original),operations:[{find,replace}]
  }]};
}

test('prepara un cambio de texto sin modificar el archivo original', async () => {
  const original=file('const title = "Old";\n');
  const prepared=await preparePatch(snapshot,{'src/app.js':original},await proposal('src/app.js',original,'Old','New'));
  assert.equal(new TextDecoder().decode(prepared.files['src/app.js']),'const title = "New";\n');
  assert.equal(new TextDecoder().decode(original),'const title = "Old";\n');
  assert.equal(prepared.requiresApproval,true);
  assert.equal(prepared.changedFiles,1);
});

test('rechaza propuestas preparadas para otra versión', async () => {
  const original=file('hello');
  const p=await proposal('a.txt',original,'hello','hi');
  p.baseVersionId='project:1';
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':original},p),/no corresponde/);
});

test('rechaza archivos modificados desde que se creó la propuesta', async () => {
  const original=file('hello');
  const p=await proposal('a.txt',original,'hello','hi');
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':file('changed')},p),/cambió/);
});

test('rechaza fragmentos inexistentes o ambiguos', async () => {
  const original=file('same same');
  const missing=await proposal('a.txt',original,'missing','x');
  const ambiguous=await proposal('a.txt',original,'same','x');
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':original},missing),/No se encontró/);
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':original},ambiguous),/más de una vez/);
});

test('rechaza rutas peligrosas y archivos binarios', async () => {
  const original=file('hello');
  const bad=await proposal('../secret.txt',original,'hello','hi');
  await assert.rejects(()=>preparePatch(snapshot,{'../secret.txt':original},bad));
  const binary=Uint8Array.from([0,255,0]);
  const binaryProposal=await proposal('image.png',binary,'x','y');
  await assert.rejects(()=>preparePatch(snapshot,{'image.png':binary},binaryProposal),/binario/);
});

test('rechaza propuestas duplicadas y operaciones vacías', async () => {
  const original=file('hello');
  const p=await proposal('a.txt',original,'hello','hi');
  p.changes.push(p.changes[0]);
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':original},p),/repite el archivo/);
  const empty={baseVersionId:snapshot.id,changes:[{path:'a.txt',expectedHash:await sha(original),operations:[]}]};
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':original},empty),/Operaciones/);
});


test('rechaza coincidencias solapadas como ambiguas', async () => {
  const original=file('aaa');
  const p=await proposal('a.txt',original,'aa','b');
  await assert.rejects(()=>preparePatch(snapshot,{'a.txt':original},p),/más de una vez/);
});

test('permite operaciones secuenciales exactas y conserva intactos los demás archivos', async () => {
  const original=file('alpha beta');
  const untouched=file('sin cambios');
  const p={baseVersionId:snapshot.id,changes:[{
    path:'a.txt',expectedHash:await sha(original),operations:[
      {find:'alpha',replace:'gamma'},
      {find:'gamma',replace:'delta'}
    ]
  }]};
  const base={'a.txt':original,'b.txt':untouched};
  const prepared=await preparePatch(snapshot,base,p);
  assert.equal(new TextDecoder().decode(prepared.files['a.txt']),'delta beta');
  assert.equal(new TextDecoder().decode(prepared.files['b.txt']),'sin cambios');
  assert.equal(new TextDecoder().decode(base['a.txt']),'alpha beta');
  assert.equal(new TextDecoder().decode(base['b.txt']),'sin cambios');
  assert.notEqual(prepared.files['b.txt'],base['b.txt']);
});


test('bloquea la aprobación cuando no se pudo calcular el diff completo',()=>{
  const review=createPatchReview(null);
  assert.equal(review.complete,false);
  assert.equal(review.lineCount,0);
  assert.match(review.text,/No se pudo calcular el diff completo/);
});

test('conserva y muestra todas las líneas de un diff superior a 240 líneas',()=>{
  const lines=Array.from({length:300},(_,index)=>'+ línea '+(index+1));
  const review=createPatchReview(lines);
  assert.equal(review.complete,true);
  assert.equal(review.lineCount,300);
  assert.equal(review.text.split(String.fromCharCode(10)).length,300);
  assert.match(review.text,/línea 300$/);
});
