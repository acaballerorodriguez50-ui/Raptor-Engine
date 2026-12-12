import 'fake-indexeddb/auto';
import {beforeEach,afterEach,test} from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../db.js';
import * as V from '../vcs.js';
import {prepareLegacyAssistantImport,importLegacyAssistantData} from '../legacy-assistant-import.js';

let activeDb,project;
beforeEach(async()=>{
 await db.close();
 activeDb=db.TEMP+crypto.randomUUID().replaceAll('-','');
 db.use(activeDb);
 project=await V.newProject('Migración de prueba');
});
afterEach(async()=>{
 await db.close();
 await db.dropTemp(activeDb);
 db.use('oc-assistant');
});
const backup=(extra={})=>JSON.stringify({
 app:'asistente-codigo',v:1,cur:0,
 files:[{n:'index.html',c:'<h1>Archivo antiguo</h1>'},{n:'src/app.js',c:'export const oldApp = true;'}],
 hist:[{n:'src/app.js',c:'const old = true;',d:1700000000000}],
 lessons:[{t:'Comprobar la entrada antes de procesarla',lang:'JavaScript'}],
 ...extra
});
const text=bytes=>new TextDecoder().decode(bytes);

test('la vista previa no escribe y la aceptación conserva archivos, historial y lecciones',async()=>{
 const before={projects:await db.all('projects'),snaps:await db.all('snaps'),blobs:await db.all('blobs'),lessons:await db.all('lessons'),meta:await db.all('meta')};
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 assert.equal(preview.previewOnly,true);
 assert.equal(preview.counts.addedFiles,2);
 assert.equal((await db.all('snaps')).length,before.snaps.length);
 assert.equal((await db.all('blobs')).length,before.blobs.length);
 assert.equal((await db.all('lessons')).length,before.lessons.length);
 const result=await importLegacyAssistantData(preview);
 const files=await V.read(result.snapshot.id);
 assert.equal(text(files['index.html']),'<h1>Archivo antiguo</h1>');
 assert.equal(text(files['src/app.js']),'export const oldApp = true;');
 const history=JSON.parse(text(files[result.historyPath]));
 assert.equal(history.hist[0].c,'const old = true;');
 assert.equal(history.hist[0].n,'src/app.js');
 assert.equal(result.snapshot.n,1);
 const lessons=await db.all('lessons');
 assert.equal(lessons.length,1);
 assert.equal(lessons[0].status,'experimental');
 assert.equal(lessons[0].author,'imported');
 assert.equal(lessons[0].testRun.executed,false);
 assert.equal((await db.all('meta')).filter(x=>x.op==='legacy-assistant-import').length,1);
});

test('los conflictos de nombres se renombran y el contenido previo permanece intacto',async()=>{
 const original={'index.html':new TextEncoder().encode('PROYECTO ACTUAL')};
 const base=await V.commit(project.id,original,'Base');
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 assert.equal(preview.counts.renamedFiles,1);
 assert.ok(preview.renamed.some(x=>x.from==='index.html'&&x.to==='index-2.html'));
 const result=await importLegacyAssistantData(preview);
 const files=await V.read(result.snapshot.id);
 assert.equal(text(files['index.html']),'PROYECTO ACTUAL');
 assert.equal(text(files['index-2.html']),'<h1>Archivo antiguo</h1>');
 assert.equal(text((await V.read(base.id))['index.html']),'PROYECTO ACTUAL');
});

test('la misma copia no genera una segunda versión ni duplica lecciones',async()=>{
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 const first=await importLegacyAssistantData(preview);
 const again=await importLegacyAssistantData(preview);
 assert.equal(again.duplicateImport,true);
 assert.equal(again.snapshot.id,first.snapshot.id);
 assert.equal((await V.snaps(project.id)).length,1);
 assert.equal((await db.all('lessons')).length,1);
 assert.equal((await db.all('meta')).filter(x=>x.op==='legacy-assistant-import').length,1);
});

test('una vista previa obsoleta se rechaza sin alterar el proyecto',async()=>{
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 await V.commit(project.id,{'current.txt':new TextEncoder().encode('nuevo')},'Cambio concurrente');
 await assert.rejects(importLegacyAssistantData(preview),/El proyecto cambió desde la vista previa/);
 const snaps=await V.snaps(project.id);
 assert.equal(snaps.length,1);
 assert.deepEqual(Object.keys(await V.read(snaps[0].id)),['current.txt']);
 assert.equal((await db.all('lessons')).length,0);
});

test('un fallo durante la escritura revierte blobs, snapshot, contador, lecciones y marca',async()=>{
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 db.inject(1);
 await assert.rejects(importLegacyAssistantData(preview),/Fallo de almacenamiento simulado/);
 const current=(await V.projects()).find(x=>x.id===project.id);
 assert.equal(current.seq,0);
 assert.equal((await V.snaps(project.id)).length,0);
 assert.equal((await db.all('blobs')).length,0);
 assert.equal((await db.all('lessons')).length,0);
 assert.equal((await db.all('meta')).filter(x=>x.op==='legacy-assistant-import').length,0);
});

test('rechaza rutas peligrosas, JSON incorrecto y formato ajeno antes de escribir',async()=>{
 for(const name of ['../escape.js','/absolute.js','C:/drive.js','src\\escape.js','CON.txt','a/../b.js']){
  await assert.rejects(prepareLegacyAssistantImport({projectId:project.id,jsonText:backup({files:[{n:name,c:'x'}]})}));
 }
 await assert.rejects(prepareLegacyAssistantImport({projectId:project.id,jsonText:'{' }),/JSON válido/);
 await assert.rejects(prepareLegacyAssistantImport({projectId:project.id,jsonText:JSON.stringify({app:'otro',v:1,files:[]})}),/no es una copia compatible/);
 assert.equal((await V.snaps(project.id)).length,0);
 assert.equal((await db.all('blobs')).length,0);
});

test('rechaza contadores de versión inválidos durante la vista previa sin modificar datos',async()=>{
 for(const invalidSeq of ['0',-1,1.5,Number.MAX_SAFE_INTEGER+1]){
  const current=await db.get('projects',project.id);
  await db.tx(['projects'],o=>o.projects.put({...current,seq:invalidSeq}));
  await assert.rejects(prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()}),/contador o el historial de versiones.*dañado/);
  assert.equal((await V.snaps(project.id)).length,0);
  assert.equal((await db.all('blobs')).length,0);
  assert.equal((await db.all('lessons')).length,0);
 }
});
test('la aceptación vuelve a validar el contador y rechaza metadatos cambiados desde la vista previa',async()=>{
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:'0'}));
 await assert.rejects(importLegacyAssistantData(preview),/contador o el historial de versiones cambió o está dañado/);
 const after=await db.get('projects',project.id);
 assert.equal(after.seq,'0');
 assert.equal((await V.snaps(project.id)).length,0);
 assert.equal((await db.all('blobs')).length,0);
 assert.equal((await db.all('lessons')).length,0);
 assert.equal((await db.all('meta')).filter(x=>x.op==='legacy-assistant-import').length,0);
});
test('acepta proyectos heredados sin campo seq solo cuando el historial permite reconstruirlo sin ambigüedad',async()=>{
 const current=await db.get('projects',project.id);
 await db.tx(['projects'],o=>o.projects.put({...current,seq:undefined}));
 const preview=await prepareLegacyAssistantImport({projectId:project.id,jsonText:backup()});
 assert.equal(preview.baseSeq,0);
 const result=await importLegacyAssistantData(preview);
 assert.equal(result.snapshot.n,1);
 assert.equal((await db.get('projects',project.id)).seq,1);
});
