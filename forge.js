// Forja de Raptor: crea archivos nuevos a partir de una instrucción en lenguaje natural y plantillas OFFLINE.
// Este módulo es puro: no escribe en IndexedDB, no usa red, no usa almacenamiento del navegador, no ejecuta ni previsualiza
// nada. Devuelve una propuesta que debe pasar por revisión y aprobación del usuario antes de guardarse con V.commit()
// (vía repair-workflow.commitApprovedPatch). Las plantillas proceden de forja.html; su modo online, su clave de API
// guardada en localStorage y su vista previa en iframe NO se han incorporado.
import { sha } from './vcs.js';
import { checkPath, checkCollisions, LIM } from './zip.js';

export const MAX_INSTRUCTION = 2000;
export const MAX_TITLE = 60;
export const MAX_LAPS = 50;
export const MAX_FIELDS = 8;
export const MAX_FIELD_LENGTH = 40;
const encoder = new TextEncoder();
const nul = () => Object.create(null);
const norm = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

function rawTitle(p, fallback) {
  // Primero el texto entre comillas; si no hay, lo que sigue a «llamado/llamada» hasta una coma, un punto o «campos».
  const m = p.match(/"([^"]+)"/) || p.match(/llamad[oa]\s+(.+?)(?=\s*(?:,|\.|\bcon\s+(?:campos|columnas)\b|\b(?:campos|columnas)\b|$))/i);
  const value = m ? m[1].trim() : '';
  return (value || fallback).slice(0, MAX_TITLE);
}
function slugOf(title) {
  const base = norm(title).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return base || 'programa';
}

const RACE=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>__T__</title><style>
html,body{margin:0;height:100%;background:#244a2a;overflow:hidden;touch-action:none;font-family:sans-serif}
canvas{display:block}#b{position:fixed;bottom:0;left:0;right:0;height:90px;display:flex;gap:10px;padding:10px}
#b button{flex:1;font-size:30px;border:0;border-radius:12px;background:#ffffff33;color:#fff}
</style></head><body><canvas id="c"></canvas><div id="b"><button id="l">◀</button><button id="t">⚡</button><button id="r">▶</button></div><script>
const c=document.getElementById('c'),x=c.getContext('2d'),LAPS=__L__,COL='__C__',R=220,W=60,TP=2*Math.PI;
function rs(){c.width=innerWidth;c.height=innerHeight}rs();onresize=rs;
const k={l:0,r:0,t:0};
function bind(id){const e=document.getElementById(id);['touchstart','mousedown'].forEach(v=>e.addEventListener(v,ev=>{ev.preventDefault();k[id]=1}));['touchend','touchcancel','mouseup','mouseleave'].forEach(v=>e.addEventListener(v,()=>k[id]=0))}
bind('l');bind('r');bind('t');
onkeydown=e=>{if(e.key=='ArrowLeft')k.l=1;if(e.key=='ArrowRight')k.r=1;if(e.key==' ')k.t=1};
onkeyup=e=>{if(e.key=='ArrowLeft')k.l=0;if(e.key=='ArrowRight')k.r=0;if(e.key==' ')k.t=0};
let P,A,prog,prev,tb,t0,fin;
function init(){P={x:0,y:-R,h:0,v:0};prev=-Math.PI/2;prog=0;tb=3;t0=performance.now();fin=0;
A=[['#4da3ff',-16,.84],['#ffd23f',0,.9],['#b36bff',16,.96]].map(a=>({c:a[0],o:a[1],w:a[2],th:-Math.PI/2}))}
init();c.onclick=()=>{if(fin)init()};
const nrm=a=>{while(a>Math.PI)a-=TP;while(a<-Math.PI)a+=TP;return a};
function car(px,py,h,col){x.save();x.translate(px,py);x.rotate(h);x.fillStyle=col;x.fillRect(-14,-8,28,16);x.fillStyle='#000a';x.fillRect(2,-6,8,12);x.restore()}
let last=performance.now();
function loop(n){const dt=Math.min(.05,(n-last)/1000);last=n;
if(!fin){const on=Math.abs(Math.hypot(P.x,P.y)-R)<W;let mx=on?230:80;
 if(k.t&&tb>0){mx*=1.45;tb-=dt}else if(tb<3)tb+=dt*.3;
 P.v+=(mx-P.v)*Math.min(1,dt*1.8);P.h+=(k.r-k.l)*2.4*dt*Math.min(1,P.v/90);
 P.x+=Math.cos(P.h)*P.v*dt;P.y+=Math.sin(P.h)*P.v*dt;
 const th=Math.atan2(P.y,P.x);prog+=nrm(th-prev);prev=th;
 A.forEach(a=>a.th+=a.w*dt);
 if(prog>=TP*LAPS)fin=(n-t0)/1000}
x.fillStyle='#244a2a';x.fillRect(0,0,c.width,c.height);
x.save();x.translate(c.width/2-P.x,(c.height-90)/2-P.y);
x.lineWidth=W*2;x.strokeStyle='#3a3f46';x.beginPath();x.arc(0,0,R,0,7);x.stroke();
x.lineWidth=4;x.strokeStyle='#fff';[R-W,R+W].forEach(r=>{x.beginPath();x.arc(0,0,r,0,7);x.stroke()});
x.fillStyle='#fff';x.fillRect(-2,-R-W,4,W*2);
A.forEach(a=>car((R+a.o)*Math.cos(a.th),(R+a.o)*Math.sin(a.th),a.th+Math.PI/2,a.c));
car(P.x,P.y,P.h,COL);x.restore();
const pos=A.filter(a=>a.th+Math.PI/2>prog).length+1;
x.fillStyle='#fff';x.font='bold 18px sans-serif';
x.fillText('Vuelta '+Math.min(LAPS,Math.floor(prog/TP)+1)+'/'+LAPS+'   Puesto '+pos+'/4',12,26);
x.fillStyle='#ffffff55';x.fillRect(12,36,120,8);x.fillStyle='#ffd23f';x.fillRect(12,36,120*tb/3,8);
if(fin){x.fillStyle='#000a';x.fillRect(0,c.height/2-80,c.width,120);x.fillStyle='#fff';x.textAlign='center';
 x.fillText('¡Meta! Puesto '+pos+' · '+fin.toFixed(1)+' s',c.width/2,c.height/2-30);x.fillText('Toca para reiniciar',c.width/2,c.height/2+5);x.textAlign='left'}
requestAnimationFrame(loop)}
requestAnimationFrame(loop);
<\/script></body></html>`;
const ADMIN=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>__T__</title><style>
*{box-sizing:border-box}body{font-family:system-ui,sans-serif;margin:0 auto;padding:12px;max-width:900px;background:#f4f2ee;color:#222}
h1{font-size:22px}input{width:100%;padding:9px;margin:3px 0;border:1px solid #bbb;border-radius:6px;font:inherit}
button{padding:9px 12px;border:0;border-radius:6px;background:#1f6f5c;color:#fff;font:inherit;margin:3px 2px}
.w{overflow-x:auto}table{border-collapse:collapse;width:100%;background:#fff}th,td{border-bottom:1px solid #ddd;padding:7px;text-align:left;white-space:nowrap}
#s{margin:8px 0;font-weight:bold}
</style></head><body><h1>__T__</h1><input id="q" placeholder="Buscar…" oninput="draw()"><div id="f"></div>
<button onclick="add()">Guardar registro</button><button onclick="csv()" style="background:#555">Exportar CSV</button>
<div id="s"></div><div class="w"><table id="t"></table></div><script>
const F=__F__,K='adm_'+document.title,$=id=>document.getElementById(id);let D=[],ed=-1;
try{D=JSON.parse(localStorage.getItem(K)||'[]')}catch(e){}
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
const num=f=>/cant|precio|monto|total|costo|stock|valor|pago/i.test(f);
$('f').innerHTML=F.map((f,i)=>'<input id="i'+i+'" placeholder="'+esc(f)+'"'+(num(f)?' type="number" step="any"':'')+'>').join('');
function save(){try{localStorage.setItem(K,JSON.stringify(D))}catch(e){}draw()}
function add(){const r=F.map((f,i)=>$('i'+i).value);if(!r.some(v=>v.trim()))return;
 if(ed>=0){D[ed]=r;ed=-1}else D.push(r);F.forEach((f,i)=>$('i'+i).value='');save()}
function edit(j){ed=j;D[j].forEach((v,i)=>$('i'+i).value=v);scrollTo(0,0)}
function del(j){if(confirm('¿Eliminar este registro?')){D.splice(j,1);save()}}
function draw(){const q=$('q').value.toLowerCase();
 let h='<tr>'+F.map(f=>'<th>'+esc(f)+'</th>').join('')+'<th></th></tr>';
 D.forEach((r,j)=>{if(q&&!r.join(' ').toLowerCase().includes(q))return;
  h+='<tr>'+r.map(v=>'<td>'+esc(v)+'</td>').join('')+'<td><button onclick="edit('+j+')">✎</button><button onclick="del('+j+')" style="background:#b3402f">✕</button></td></tr>'});
 const tot=F.map((f,i)=>num(f)?f+': '+D.reduce((s,r)=>s+(+r[i]||0),0).toFixed(2):'').filter(Boolean).join(' · ');
 $('t').innerHTML=h;$('s').textContent=D.length+' registros'+(tot?' — '+tot:'')}
function csv(){const nl=String.fromCharCode(10);
 const t=[F].concat(D).map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(',')).join(nl);
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\\ufeff'+t],{type:'text/csv'}));a.download=document.title+'.csv';a.click()}
draw();
<\/script></body></html>`;

function racing(p) {
  const n = norm(p), cm = { rojo: '#ff4d4d', azul: '#4da3ff', verde: '#3ddc97', amarillo: '#ffd23f', naranja: '#ff9f40', morado: '#b36bff' };
  const color = cm[Object.keys(cm).find(k => n.includes(k))] || '#ff4d4d';
  const requested = Number((p.match(/(\d+)\s*vuelt/i) || [])[1]);
  const laps = Number.isFinite(requested) && requested >= 1 ? Math.min(MAX_LAPS, Math.floor(requested)) : 3;
  const title = rawTitle(p, 'Carreras');
  return { title, html: RACE.replace(/__T__/g, () => esc(title)).replace('__L__', () => String(laps)).replace('__C__', () => color) };
}
function admin(p) {
  const m = p.match(/(?:campos|columnas)\s*:?\s*(.+)$/i);
  const parsed = m ? m[1].split(/,|\sy\s/).map(s => s.trim().slice(0, MAX_FIELD_LENGTH)).filter(Boolean).slice(0, MAX_FIELDS) : [];
  const fields = parsed.length ? parsed : ['Nombre', 'Cantidad', 'Precio'];
  const title = rawTitle(p, 'Mi programa');
  return { title, html: ADMIN.replace(/__T__/g, () => esc(title)).replace('__F__', () => JSON.stringify(fields).replace(/</g, '\\u003c')) };
}
const TEMPLATES = [
  { id: 'carreras', name: 'juego de carreras', test: /carrer|race|pista|coche/, build: racing },
  { id: 'administrativo', name: 'programa administrativo (inventario, clientes, ventas, gastos…)', test: /inventar|factur|client|venta|admin|gasto|agenda|registro|control|stock|lista|program/, build: admin }
];
export const listTemplates = () => TEMPLATES.map(t => ({ id: t.id, name: t.name }));

// Convierte una instrucción en archivos propuestos. No toca ningún proyecto.
export function forge(instruction) {
  const text = String(instruction ?? '').trim();
  if (!text) throw Error('Escribe qué programa o juego quieres crear.');
  if (text.length > MAX_INSTRUCTION) throw Error('La instrucción supera el máximo de ' + MAX_INSTRUCTION + ' caracteres.');
  const template = TEMPLATES.find(t => t.test.test(norm(text)));
  if (!template) throw Error('Sin conexión a una IA no hay plantilla para eso. Plantillas disponibles: ' + TEMPLATES.map(t => t.name).join('; ') + '.');
  const { title, html } = template.build(text);
  let path = slugOf(title) + '.html';
  try { checkPath(path); } catch { path = 'programa-' + path; checkPath(path); }
  return { templateId: template.id, templateName: template.name, title, files: { [path]: encoder.encode(html) } };
}

// Valida una creación contra los archivos de la versión base. Gemela de preparePatch: no escribe, no sobrescribe
// archivos existentes y devuelve el mismo tipo de propuesta (requiresApproval) que consume commitApprovedPatch.
export async function prepareCreation({ baseVersionId, baseFiles, creation } = {}) {
  if (typeof baseVersionId !== 'string' || !baseVersionId) throw Error('Versión base no válida');
  if (!baseFiles || typeof baseFiles !== 'object' || Array.isArray(baseFiles)) throw Error('No se recibieron los archivos de la versión base');
  const added = creation && creation.files;
  if (!added || typeof added !== 'object' || Array.isArray(added)) throw Error('La creación no contiene archivos');
  const paths = Object.keys(added);
  if (paths.length < 1 || paths.length > 20) throw Error('La creación debe contener entre 1 y 20 archivos');
  const output = nul();
  for (const [path, bytes] of Object.entries(baseFiles)) {
    if (!(bytes instanceof Uint8Array)) throw Error('Contenido base no válido: ' + path);
    output[path] = bytes.slice();
  }
  for (const path of paths) {
    checkPath(path);
    if (Object.hasOwn(output, path)) throw Error('Ya existe un archivo con ese nombre: ' + path + '. La Forja no sobrescribe archivos; cambia el nombre en la instrucción.');
  }
  checkCollisions([...Object.keys(output), ...paths]);
  const summary = [];
  for (const path of paths) {
    const bytes = added[path];
    if (!(bytes instanceof Uint8Array) || !bytes.length) throw Error('Contenido no válido: ' + path);
    if (bytes.length > LIM.one) throw Error('El archivo supera el tamaño permitido: ' + path);
    output[path] = bytes.slice();
    summary.push({ path, created: true, newHash: await sha(bytes), newBytes: bytes.length });
  }
  if (Object.keys(output).length > LIM.files) throw Error('El proyecto superaría el número máximo de archivos');
  return { baseVersionId, files: output, summary, createdFiles: summary.length, preparedAt: Date.now(), requiresApproval: true };
}
