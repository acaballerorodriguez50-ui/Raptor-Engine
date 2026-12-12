import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editorText, validateEditorPath } from '../assistant-editor.js';

test('el editor decodifica texto UTF-8 sin alterar sus bytes',()=>{
 const bytes=new TextEncoder().encode('línea uno\nsegunda línea');
 assert.equal(editorText(bytes),'línea uno\nsegunda línea');
});
test('el editor rechaza binarios, UTF-8 inválido y archivos mayores de 1 MiB',()=>{
 assert.equal(editorText(new Uint8Array([65,0,66])),null);
 assert.equal(editorText(new Uint8Array([0xc3,0x28])),null);
 assert.equal(editorText(new Uint8Array(1048577)),null);
});
test('valida rutas relativas y permite subcarpetas',()=>{
 assert.equal(validateEditorPath('src/juego/main.js',['index.html']),'src/juego/main.js');
 assert.throws(()=>validateEditorPath('../secreto.js',[]),/Ruta no permitida/);
 assert.throws(()=>validateEditorPath('/absoluto.js',[]),/Ruta no permitida/);
 assert.throws(()=>validateEditorPath('src\\main.js',[]),/Ruta no permitida/);
});
test('rechaza nombres duplicados incluso con diferencias de mayúsculas',()=>{
 assert.throws(()=>validateEditorPath('SRC/App.js',['src/app.js']));
});
