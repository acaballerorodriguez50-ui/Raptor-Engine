import {cp,mkdir,rm,writeFile} from 'node:fs/promises';

// Copia recursos estáticos a dist; Pages Functions permanecen en /functions en la raíz.
const assets=['index.html','app.js','assistant-editor.js','coding-assistant-adapter.js','coding-assistant-ui.js','legacy-assistant-import.js','db.js','vcs.js','zip.js','selftest.js','analyzer.js','analyzer-plugins.js','plugins/javascript-acorn.js','vendor/acorn-8.15.0.mjs','vendor/ACORN-LICENSE.txt','vendor/ACORN-NOTICE.txt','project-analysis.js','repair-workflow.js','patch.js','forge.js','forge-flow.js','chat-engine.js','chat-ui.js','change-flow.js','learning.js','learning-ui.js','raptor-core.js','github-import.js','security.js','welcome.js','workspace-ui.js','sw.js','manifest.json','raptor.css','raptor-predator-core.css','raptor-mark.svg','raptor-predator-core.svg','raptor-maskable.svg','raptor-predator-core-192.png','raptor-predator-core-512.png','safyr-identity.css','safyr-emblem-192.webp','safyr-avatar-128.webp','safyr-wings.svg'];
await rm('dist',{recursive:true,force:true});
await mkdir('dist',{recursive:true});
for(const asset of assets){const parent=asset.includes('/')?asset.slice(0,asset.lastIndexOf('/')):'';if(parent)await mkdir('dist/'+parent,{recursive:true});await cp(asset,'dist/'+asset)}
await writeFile('dist/.nojekyll','');
console.log('Cloudflare Pages: '+assets.length+' recursos estáticos preparados; Functions permanecen en /functions.');
