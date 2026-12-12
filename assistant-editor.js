// Editor de proyecto integrado con el almacenamiento y las versiones de Raptor Engine.
// No mantiene una copia persistente paralela: carga snapshots y guarda mediante V.commit().
import * as V from './vcs.js';
import { checkPath, checkCollisions } from './zip.js';

const $=id=>document.getElementById(id);
const encoder=new TextEncoder();
const decoder=new TextDecoder('utf-8',{fatal:true});
const cloneBytes=value=>new Uint8Array(value);
const equalBytes=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
export function editorText(bytes){
 if(!(bytes instanceof Uint8Array)||bytes.length>1048576||bytes.subarray(0,Math.min(bytes.length,4096)).some(x=>x===0))return null;
 try{return decoder.decode(bytes)}catch{return null}
}
export function validateEditorPath(path,existing=[]){
 const value=String(path||'').trim();
 checkPath(value);
 checkCollisions([...existing,value]);
 if(existing.some(x=>x.normalize('NFC').toLowerCase()===value.normalize('NFC').toLowerCase()))throw Error('Ya existe un archivo con ese nombre.');
 return value;
}
export function initAssistantEditor(){
 const root=$('assistantEditor');if(!root)return{open:async()=>{}};
 const tabs=$('assistantTabs'),code=$('assistantCode'),name=$('assistantFileName'),status=$('assistantEditorStatus');
 let projectId=null,baseVersionId=null,files=Object.create(null),original=Object.create(null),current='',stale=false;
 const paths=()=>Object.keys(files).sort((a,b)=>a.localeCompare(b,'es'));
 const setStatus=(message,kind='')=>{status.textContent=message;status.className='hint'+(kind?' '+kind:'')};
 const capture=()=>{if(!current||!Object.hasOwn(files,current))return;const old=editorText(files[current]);if(old===null)return;files[current]=encoder.encode(code.value)};
 const dirty=()=>paths().some(path=>!original[path]||!equalBytes(files[path],original[path]))||Object.keys(original).some(path=>!Object.hasOwn(files,path));
 const render=()=>{
  tabs.replaceChildren();
  for(const path of paths()){const b=document.createElement('button');b.type='button';b.className='sm'+(path===current?' active':'');b.textContent=path;b.setAttribute('aria-pressed',String(path===current));b.onclick=()=>select(path);tabs.append(b)}
  const bytes=current?files[current]:null,text=bytes?editorText(bytes):null;
  if(!current){code.value='';code.disabled=true;name.textContent='Sin archivos';}
  else if(text===null){code.value='Este archivo es binario, demasiado grande o no es texto UTF-8 válido. Se conserva intacto y no puede editarse desde este editor.';code.disabled=true;name.textContent=current}
  else{code.value=text;code.disabled=false;name.textContent=current}
  $('assistantSave').disabled=!dirty()||stale;
  $('assistantDiscard').disabled=!dirty();
  $('assistantRemove').disabled=!current||paths().length<2;
  $('assistantRename').disabled=!current;
  $('assistantAdd').disabled=!projectId;
  if(stale)setStatus('La versión del proyecto cambió en otra operación. Descarta y vuelve a cargar antes de editar o guardar.','warn');
  else if(dirty())setStatus('Hay cambios sin guardar. Todavía no se ha creado una versión nueva.','warn');
  else setStatus(baseVersionId?'Editor sincronizado con la versión guardada.':'Proyecto nuevo: añade archivos y guarda la primera versión.');
 };
 function select(path){capture();current=path;render()}
 async function selectFile(path){if(!projectId)throw Error('No hay un proyecto abierto.');if(!Object.hasOwn(files,path))throw Error('El archivo ya no está disponible en el editor. Actualiza el proyecto.');select(path);root.open=true;return true}
 async function load(id){
  const snapshots=(await V.snaps(id)).sort((a,b)=>b.n-a.n),latest=snapshots[0]||null;
  const next=latest?await V.read(latest.id):Object.create(null);
  projectId=id;baseVersionId=latest?.id||null;files=Object.create(null);original=Object.create(null);
  for(const [path,bytes] of Object.entries(next)){files[path]=cloneBytes(bytes);original[path]=cloneBytes(bytes)}
  current=paths()[0]||'';stale=false;render();
  setStatus(latest?'Editor sincronizado con la versión #'+latest.n+'.':'Proyecto sin archivos guardados. Añade archivos para crear la primera versión.');
 }
 async function open(id){
  const sameProject=projectId===id,selected=sameProject?current:'';
  if(sameProject&&dirty()){
   const latest=(await V.snaps(id)).sort((a,b)=>b.n-a.n)[0]||null;
   stale=(latest?.id||null)!==baseVersionId;render();return;
  }
  if(!sameProject||!projectId||!dirty()){
   await load(id);
   if(sameProject&&selected&&Object.hasOwn(files,selected))select(selected);
  }
 }
 code.addEventListener('input',()=>{if(!current||code.disabled)return;files[current]=encoder.encode(code.value);renderDirtyOnly()});
 function renderDirtyOnly(){ $('assistantSave').disabled=!dirty()||stale;$('assistantDiscard').disabled=!dirty();setStatus(stale?'La versión cambió. Descarta y vuelve a cargar.':dirty()?'Hay cambios sin guardar.':'Sin cambios pendientes.',stale||dirty()?'warn':'');}
 $('assistantAdd').onclick=()=>{
  const path=prompt('Ruta del nuevo archivo (por ejemplo, src/app.js):','nuevo.js');if(path===null)return;
  try{const valid=validateEditorPath(path,paths());files[valid]=encoder.encode('');current=valid;render()}
  catch(error){setStatus(error.message,'warn')}
 };
 $('assistantRename').onclick=()=>{
  if(!current)return;const path=prompt('Nuevo nombre o ruta del archivo:',current);if(path===null||path===current)return;
  try{const valid=validateEditorPath(path,paths().filter(x=>x!==current)),next=Object.create(null);for(const key of paths())next[key===current?valid:key]=files[key];files=next;current=valid;render()}
  catch(error){setStatus(error.message,'warn')}
 };
 $('assistantRemove').onclick=()=>{
  if(!current||paths().length<2)return;
  if(!confirm('Quitar «'+current+'» de la próxima versión? La versión anterior seguirá conservada en el historial.'))return;
  delete files[current];current=paths()[0]||'';render()
 };
 $('assistantDiscard').onclick=async()=>{
  if(dirty()&&!confirm('Descartar todos los cambios que todavía no se han guardado?'))return;
  await load(projectId);
 };
 $('assistantSave').onclick=async()=>{
  if(!projectId||!dirty()||stale)return;
  capture();const names=paths();if(!names.length)return setStatus('El proyecto debe conservar al menos un archivo.','warn');
  try{for(const path of names)checkPath(path);checkCollisions(names)}catch(error){return setStatus(error.message,'warn')}
  const message=prompt('Describe brevemente los cambios para el historial:','Edición desde el editor integrado');if(message===null)return;
  $('assistantSave').disabled=true;setStatus('Guardando y verificando una nueva versión…');
  try{
   const saved=await V.commit(projectId,files,message,'dev',baseVersionId||projectId+':0');
   const verified=await V.read(saved.id),expected=Object.create(null);
   for(const [path,bytes] of Object.entries(files))expected[path]=await V.sha(bytes);
   if(saved.th!==await V.th(expected)||saved.th!==await V.th(saved.tree)||Object.keys(verified).length!==Object.keys(expected).length)throw Error('La versión se guardó, pero su contenido no coincide con los archivos preparados. No repitas el guardado.');
   await V.log('info','editor integrado: versión #'+saved.n+' guardada y verificada · '+names.length+' archivos');
   await load(projectId);setStatus('Versión #'+saved.n+' guardada y verificada. La versión anterior permanece en el historial.');
   document.dispatchEvent(new CustomEvent('raptor-editor-saved',{detail:{projectId,versionId:saved.id,number:saved.n}}));
  }catch(error){setStatus('No se pudo completar el guardado: '+(error.message||'error desconocido'),'warn');$('assistantSave').disabled=!dirty()||stale;await V.log('error','falló guardado desde editor integrado: '+(error.message||'error'))}
 };
 return{open,refresh:load,hasUnsaved:dirty,selectFile};
}
