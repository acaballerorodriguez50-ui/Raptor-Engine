import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../app.js',import.meta.url),'utf8');
test('un borrador escrito en el chat cuenta como no guardado y evita iniciar el autodiagnóstico encima del envío',()=>{assert.match(source,/if\(control\.id==='chatInput'\)return Boolean\(control\.value\.trim\(\)\)/);assert.doesNotMatch(source,/control\.id==='assistantCode'\|\|control\.id==='chatInput'/)});
