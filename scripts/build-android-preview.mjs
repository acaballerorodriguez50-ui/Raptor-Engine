// Genera una versión de prueba de CABALLERO para Android (sin publicar nada).
// Requiere esbuild 0.24.2 instalado temporalmente; no modifica package.json.
// Produce Raptor_CABALLERO_PRUEBA.html y CABALLERO_estados_PREVIEW.html.
// Genera VERSIONES DE PRUEBA de un solo archivo HTML para abrirlas en un móvil sin servidor, sin publicar y sin tocar el código de la app.
//   Uso:  npm install --no-save esbuild@0.24.2   (una vez; no modifica package.json)
//         node scripts/build-android-preview.mjs <carpeta-de-salida>
// Produce:  Raptor_CABALLERO_PRUEBA.html   la app real (mismos módulos, empaquetados), con los recursos incrustados
//           CABALLERO_estados_PREVIEW.html maqueta de los estados visuales con el CSS real (NO es la app)
// No es un artefacto de producción: no incluye service worker ni manifest. No se usa en CI ni en el despliegue.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { extname, join } from 'node:path';

let esbuild;
try { esbuild = await import('esbuild'); } catch { console.error('Falta esbuild. Ejecuta: npm install --no-save esbuild@0.24.2'); process.exit(1); }

const root = new URL('../', import.meta.url).pathname, out = process.argv[2];
if (!out) { console.error('Indica la carpeta de salida.'); process.exit(1); }
mkdirSync(out, { recursive: true });
const read = f => readFileSync(join(root, f), 'utf8');
const commit = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD']).toString().trim();
const MIME = { '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png' };
const dataUri = f => 'data:' + MIME[extname(f)] + ';base64,' + readFileSync(join(root, f)).toString('base64');
// Todo recurso local referenciado se incrusta; una referencia remota o desconocida es un error (la prueba debe funcionar sin conexión).
const inlineCssUrls = css => css.replace(/url\((['"]?)([^)'"]+)\1\)/g, (m, q, f) => {
  if (f.startsWith('data:')) return m;
  if (!MIME[extname(f)]) throw Error('Recurso no soportado en CSS: ' + f);
  return 'url("' + dataUri(f) + '")';
});
const safeScript = js => js.replaceAll('</script', '<\\/script');
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CSS_FILES = ['raptor.css', 'raptor-predator-core.css', 'safyr-identity.css', 'caballero-identity.css'];
const BANNER = 'PRUEBA · identidad CABALLERO · versión ' + commit + ' · los datos de esta prueba son independientes de la app instalada';
const BANNER_STYLE = 'margin:0 0 8px;padding:5px 10px;font:12px/1.35 system-ui,sans-serif;color:#a8b3c4;background:#161e2e;border:1px solid #3b4659;border-radius:8px';

// ---------- 1. La app real ----------
async function bundle(entry) {
  const r = await esbuild.build({ entryPoints: [join(root, entry)], bundle: true, format: 'iife', target: 'chrome90', write: false, minify: false, legalComments: 'none', banner: { js: '"use strict";' }, logLevel: 'silent' });
  return r.outputFiles[0].text;
}
let html = read('index.html');
const scripts = [...html.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map(m => m[1]);
if (scripts.length !== 3) throw Error('Se esperaban 3 scripts de módulo en index.html, hay ' + scripts.length);
for (const s of scripts) html = html.replace(new RegExp('<script type="module" src="' + s.replace('.', '\\.') + '"></script>'), '<!--SCRIPT:' + s + '-->');
for (const s of scripts) html = html.replace('<!--SCRIPT:' + s + '-->', '<script>' + safeScript(await bundle(s)) + '</script>');
html = html.replace(/<link rel="manifest"[^>]*>/, '');                                         // sin manifest: no es una app instalable
html = html.replace(/<link rel="icon"[^>]*href="([^"]+)"[^>]*>/, (m, f) => '<link rel="icon" type="image/svg+xml" href="' + dataUri(f) + '">');
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/g, (m, f) => '<style>' + inlineCssUrls(read(f)) + '</style>');
html = html.replace(/(<img[^>]*\ssrc=")([^"]+)(")/g, (m, a, f, b) => a + dataUri(f) + b);
html = html.replace(/<title>[^<]*<\/title>/, '<title>Raptor Engine · PRUEBA CABALLERO</title>');
html = html.replace(/<body([^>]*)>/, (m, attrs) => '<body' + attrs + '><div id="pruebaCaballero" role="note" style="' + BANNER_STYLE + '">' + esc(BANNER) + '</div>');
// Solo se vigilan ATRIBUTOS de la página (no el código empaquetado, que legítimamente nombra a GitHub para la importación).
for (const bad of [/type="module"/, /\s(?:src|href)="(?!data:|#)[^"]*"/]) {
  const hit = html.match(bad); if (hit) throw Error('Referencia externa o módulo sin empaquetar en la prueba: ' + hit[0].slice(0, 80));
}
writeFileSync(join(out, 'Raptor_CABALLERO_PRUEBA.html'), html);

// ---------- 2. Maqueta de estados (usa el CSS real; no ejecuta la app) ----------
const css = CSS_FILES.map(f => inlineCssUrls(read(f))).join('\n');
const msg = (cls, text, attrs = '') => '<div class="chat-msg chat-assistant ' + cls + '" ' + attrs + '><p>' + text + '</p></div>';
const preview = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><title>CABALLERO · estados (maqueta)</title><style>${css}</style></head><body>
<div role="note" style="${BANNER_STYLE}">MAQUETA de los estados visuales de Safyr · versión ${commit} · NO es la app: no ejecuta nada y no guarda nada</div>
<main class="chat-screen"><h2>Estados de CABALLERO</h2><p class="hint">En la app, cada estado solo aparece mientras Raptor realiza esa operación real. Aquí se muestran fijos para comparar.</p>
<div class="chat-log">
<div class="chat-msg chat-user"><p>¿Puedes analizar este script?</p></div>
${msg('', '<strong>Reposo.</strong> Raptor está listo. Brillo azul tenue, sin movimiento.')}
${msg('chat-wait', 'Escribiendo: tres puntos. Raptor está preparando su respuesta…', 'data-raptor="replying"')}
${msg('chat-wait', 'Analizando: anillo azul de giro lento. Raptor está analizando el proyecto…', 'data-raptor="analyzing"')}
${msg('chat-wait', 'Procesando: anillo punteado. Raptor está realizando la tarea…', 'data-raptor="processing"')}
<div id="done">${msg('chat-done', '<strong>Completado.</strong> Un destello breve y vuelve al reposo.')}</div>
${msg('chat-error', 'Error: así se ve un mensaje de error (rojo, con texto).')}
<div class="chat-actions"><button type="button" class="primary" id="replay">Repetir destello</button><button type="button">Acción secundaria</button></div>
</div></main>
<script>document.getElementById('replay').onclick=function(){var d=document.getElementById('done'),m=d.firstChild,c=m.cloneNode(true);d.replaceChild(c,m)}</script></body></html>`;
writeFileSync(join(out, 'CABALLERO_estados_PREVIEW.html'), preview);
console.log('OK', commit, 'app:', (html.length / 1024).toFixed(0) + ' KB', '· maqueta:', (preview.length / 1024).toFixed(0) + ' KB');
