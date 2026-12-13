import 'fake-indexeddb/auto';
import {beforeEach,afterEach,test} from 'node:test';
import assert from 'node:assert/strict';
import * as db from '../db.js';
import {newProject,commit,workspaceHead,inspectFiles,readMany,mergeFiles} from '../vcs.js';

let activeDb;
beforeEach(async()=>{await db.close();activeDb=db.TEMP+crypto.randomUUID().replaceAll('-','');db.use(activeDb)});
afterEach(async()=>{await db.close();await db.dropTemp(activeDb);db.use('oc-assistant')});
const enc=new TextEncoder();

test('workspaceHead obtiene el proyecto y su versión actual sin recorrer todos los proyectos',async()=>{
 const project=await newProject('Lectura ligera');
 const files={'src/app.js':enc.encode('export const ready=true;'),'assets/raw.bin':new Uint8Array([0,1,2])};
 const saved=await commit(project.id,files,'base','dev',project.id+':0');
 const head=await workspaceHead(project.id);
 assert.equal(head.project.id,project.id);
 assert.equal(head.snapshot.id,saved.id);
 assert.equal(head.snapshot.n,1);
 await assert.rejects(workspaceHead('missing-project'),/no existe/i);
});

test('inspectFiles verifica blobs uno a uno y devuelve metadatos sin retener el contenido completo',async()=>{
 const project=await newProject('Inventario ligero');
 const files={'src/app.js':enc.encode('export const ready=true;'),'assets/raw.bin':new Uint8Array([0,1,2]),'data/invalid.txt':new Uint8Array([0xc3,0x28])};
 const saved=await commit(project.id,files,'base','dev',project.id+':0');
 const inventory=await inspectFiles(saved.id);
 assert.equal(inventory.length,3);
 assert.deepEqual(inventory.map(x=>x.path).sort(),Object.keys(files).sort());
 assert.equal(inventory.find(x=>x.path==='src/app.js').validUtf8,true);
 assert.equal(inventory.find(x=>x.path==='assets/raw.bin').binary,true);
 assert.equal(inventory.find(x=>x.path==='data/invalid.txt').validUtf8,false);
 const large=await commit(project.id,{'large.txt':enc.encode('L'.repeat(1024*1024+1))},'large','dev',saved.id);
 const skipped=await inspectFiles(large.id);
 assert.equal(skipped[0].validUtf8,null);
 assert.equal(skipped[0].integrity,'not-verified-large');
 await assert.rejects(readMany(large.id,['large.txt'],{maxBytesPerFile:1024*1024,maxTotalBytes:4*1024*1024}),/superan el límite/i);
});

test('readMany consulta y verifica únicamente los archivos seleccionados',async()=>{
 const project=await newProject('Contexto acotado');
 const files={'src/a.js':enc.encode('A'),'src/b.js':enc.encode('B'),'src/copy.js':enc.encode('A'),'private/large.js':enc.encode('C'.repeat(20000))};
 const saved=await commit(project.id,files,'base','dev',project.id+':0');
 const selected=await readMany(saved.id,['src/b.js','src/a.js','src/b.js']);
 assert.deepEqual(Object.keys(selected),['src/b.js','src/a.js']);
 assert.equal(new TextDecoder().decode(selected['src/a.js']),'A');
 assert.equal(new TextDecoder().decode(selected['src/b.js']),'B');
 await assert.rejects(readMany(saved.id,['private/missing.js']),/no existe/i);
 await assert.rejects(readMany(saved.id,['src/a.js','src/copy.js'],{maxBytesPerFile:1,maxTotalBytes:1}),/superan el límite/i,'los blobs compartidos cuentan por cada copia de salida');
});

test('mergeFiles compara bytes directamente y conserva los cambios exactos',async()=>{
 const base={'src/same.js':enc.encode('same'),'src/change.js':enc.encode('old')};
 const result=await mergeFiles(base,[['src/same.js',enc.encode('same')],['src/change.js',enc.encode('new')],['src/new.js',enc.encode('new file')]]);
 assert.deepEqual(result.unchanged,['src/same.js']);
 assert.deepEqual(result.replaced,['src/change.js']);
 assert.deepEqual(result.added,['src/new.js']);
 assert.equal(new TextDecoder().decode(result.files['src/change.js']),'new');
});
