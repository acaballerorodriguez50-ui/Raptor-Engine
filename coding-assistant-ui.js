import * as V from './vcs.js';
import { formatBytes } from './analyzer.js';
import { createCodingAssistantAdapter } from './coding-assistant-adapter.js';
import { prepareLegacyAssistantImport,importLegacyAssistantData } from './legacy-assistant-import.js';

const $=id=>document.getElementById(id);
const make=(tag,cls='',value='')=>Object.assign(document.createElement(tag),{className:cls,textContent:value});
const MAX_FILES=4,MAX_CHARS=12000;

export function bindQuestionInput(question,listener){
 if(!question||typeof question.addEventListener!=='function'||typeof question.removeEventListener!=='function'||typeof listener!=='function')
  throw new TypeError('Se necesita un campo de pregunta y un listener válidos.');
 question.addEventListener('input',listener);
 return()=>question.removeEventListener('input',listener);
}

export function initCodingAssistantPanel({projectId,core,analysis,onOpenFile,onPrepareInstruction,getLearningPanel=()=>null}={}){
 const root=$('codingAssistantPanel');
 if(!root)return{destroy(){}};
 let alive=true,workspace=null,selected=new Set(),report=null,selectedIssue=null,analysisInput=null;
 const adapter=createCodingAssistantAdapter({projectId,core});
 const status=make('p','hint coding-assistant-status','Cargando proyecto…');
 const filesBox=$('codingAssistantFiles'),context=$('codingAssistantContext'),output=$('codingAssistantOutput');
 const analyzeButton=$('codingAssistantAnalyze'),explainButton=$('codingAssistantExplain'),proposeButton=$('codingAssistantPropose'),openButton=$('codingAssistantOpenFile'),questionInput=$('codingAssistantQuestion');
 const updateStatus=(message,kind='')=>{if(!alive)return;status.textContent=message;status.className='hint'+(kind?' '+kind:'')};
 const showOutput=value=>{output.textContent=value;output.hidden=false};
 const refreshActions=()=>{
  const count=selected.size;
  $('codingAssistantSelection').textContent=count+' de '+MAX_FILES+' archivos seleccionados';
  $('codingAssistantPrepare').disabled=!count||count>MAX_FILES;
  explainButton.disabled=!selectedIssue;
  proposeButton.disabled=!analysisInput&&!questionInput.value.trim();
  openButton.disabled=!selectedIssue?.path;
 };
 const renderFiles=()=>{
  filesBox.replaceChildren();
  for(const file of workspace.files){
   const label=make('label','coding-assistant-file'),check=document.createElement('input');
   check.type='checkbox';check.value=file.path;check.checked=selected.has(file.path);check.disabled=!file.editable||(!check.checked&&selected.size>=MAX_FILES);
   check.addEventListener('change',()=>{
    if(check.checked)selected.add(file.path);else selected.delete(file.path);
    renderFiles();refreshActions();context.hidden=true;
   });
   const detail=make('span','',file.path+' · '+formatBytes(file.size)+(file.editable?'':' · solo lectura'));
   label.append(check,detail);filesBox.append(label);
  }
  refreshActions();
 };
 const load=async()=>{
  workspace=await adapter.getWorkspace();
  if(!alive)return;
  selected=new Set(workspace.files.filter(f=>f.editable).slice(0,1).map(f=>f.path));
  renderFiles();
  updateStatus('Proyecto '+workspace.project.name+' · versión #'+workspace.version.number+'. El asistente trabaja sobre archivos guardados; los cambios sin guardar del editor no se incluyen.','');
 };
 $('codingAssistantPrepare').onclick=async()=>{
  try{
   if(!workspace)throw Error('El proyecto todavía no está cargado.');
   const prepared=await adapter.readSelectedContext([...selected],{versionId:workspace.version.id});
   context.replaceChildren();
   context.append(make('p','hint','Vista previa local · '+prepared.files.length+' archivo(s) · '+prepared.totalChars+' caracteres.'));
   for(const file of prepared.files){
    const title=make('strong','',file.path+(file.truncated?' · fragmento limitado':'')),pre=make('pre','coding-assistant-preview',file.content);
    context.append(title,pre);
   }
   context.hidden=false;
   updateStatus('Vista previa preparada en este dispositivo. Todavía no se ha enviado ningún dato.','');
  }catch(error){updateStatus(error.message||'No se pudo preparar el contexto.','warn')}
 };
 analyzeButton.onclick=async()=>{
  analyzeButton.disabled=true;explainButton.disabled=true;proposeButton.disabled=true;selectedIssue=null;report=null;analysisInput=null;
  updateStatus('Consultando el análisis compartido de la última versión guardada…');
  try{
   if(!analysis||typeof analysis.request!=='function')throw Error('El sistema de análisis compartido no está disponible.');
   const result=await analysis.request({projectId,expectedVersionId:workspace.version.id});
   if(!alive)return;
   if(result.latest.id!==workspace.version.id)throw Error('El proyecto cambió. Actualiza el asistente antes de consultar los hallazgos.');
   report=result.report;
   analysisInput={report,latest:result.latest,isCurrent:()=>analysis.isCurrent(projectId,result.latest.id)};
   const issues=report.issues.slice(0,80);
   output.replaceChildren();
   output.append(make('p','hint',report.fileCount+' archivos · '+report.textCount+' textos revisados · '+report.issues.length+' señales. Análisis de la versión #'+result.latest.n+'.'));
   if(!issues.length)output.append(make('p','', 'No se encontraron señales reconocidas por el analizador inicial.'));
   for(const issue of issues){
    const b=make('button','coding-assistant-issue',issue.code+' · '+issue.path+(issue.line?' · línea '+issue.line:'')+'\\n'+issue.detail);
    b.type='button';b.onclick=()=>{selectedIssue=issue;refreshActions();for(const x of filesBox.querySelectorAll('input'))if(x.value===issue.path&&!x.checked&&selected.size<MAX_FILES){x.checked=true;selected.add(issue.path);renderFiles();break}updateStatus('Hallazgo seleccionado. Puedes pedir una explicación local.');};
    output.append(b);
   }
   output.append(make('p','hint',report.limitations.join(' ')));
   output.hidden=false;
   updateStatus('Hallazgos disponibles. Se reutilizó el análisis vigente; no se ejecutó un análisis independiente.','');
  }catch(error){if(alive)updateStatus(error.message||'No se pudieron consultar los hallazgos.','warn')}
  finally{if(alive){analyzeButton.disabled=false;refreshActions()}}
 };
 const unbindQuestionInput=bindQuestionInput(questionInput,refreshActions);
 proposeButton.onclick=async()=>{
  const instruction=questionInput.value.trim();
  if(instruction){
   if(typeof onPrepareInstruction!=='function'){updateStatus('La preparación directa no está disponible. No se modificó ningún archivo.','warn');return}
   proposeButton.disabled=true;updateStatus('Comprobando la instrucción y preparando una propuesta exacta…');
   try{await onPrepareInstruction({instruction,selectedPaths:[...selected]});if(alive)updateStatus('Propuesta preparada. Revisa el diff completo; todavía no se ha guardado ningún cambio.')}
   catch(error){if(alive)updateStatus(error.message||'No se pudo preparar la propuesta.','warn')}
   finally{if(alive)refreshActions()}
   return;
  }
  if(!analysisInput){updateStatus('Escribe una instrucción concreta o consulta primero los hallazgos.','warn');return}
  const panel=getLearningPanel?.();
  if(typeof panel?.generateProposals!=='function'){updateStatus('El módulo de propuestas de Raptor todavía no está listo. No se modificó ningún archivo.','warn');return}
  proposeButton.disabled=true;updateStatus('Raptor está preparando propuestas locales. No aplicará cambios automáticamente…');
  try{
   const input=analysisInput;
   const files=await analysis.readFiles(projectId,input.latest.id);
   const created=await core.executeTask({type:'assistant-repair-proposals',run:({signal})=>panel.generateProposals({...input,files,signal,isCurrent:input.isCurrent})});
   if(alive)updateStatus(created?'Propuestas preparadas en Aprendizaje. Revisa cada una; los archivos siguen intactos.':'No hay señales suficientes para preparar propuestas. No se modificó ningún archivo.');
  }catch(error){if(alive)updateStatus(error.message||'No se pudieron preparar propuestas.','warn')}
  finally{if(alive)refreshActions()}
 };
 explainButton.onclick=async()=>{
  if(!selectedIssue)return;
  explainButton.disabled=true;updateStatus('Raptor está comparando la señal con sus reglas y memoria local…');
  try{
   const userQuestion=questionInput.value.trim();
   const detail=[selectedIssue.detail,userQuestion?'Pregunta del usuario: '+userQuestion:''].filter(Boolean).join(' · ');
   const result=await adapter.reasonAboutIssue({code:selectedIssue.code,path:selectedIssue.path,line:selectedIssue.line,detail},{versionId:workspace.version.id});
   if(!alive)return;
   showOutput([result.title,'', 'Qué se observó: '+result.problem,'', 'Causa posible: '+result.cause,'', 'Recomendación: '+result.recommendation,'', 'Pruebas sugeridas: '+result.tests,'', 'Riesgos y límites: '+result.risks,'', 'Confianza: '+result.confidence].join('\n'));
   updateStatus('Explicación local terminada. No se modificó ningún archivo.');
  }catch(error){if(alive)updateStatus(error.message||'No se pudo explicar el hallazgo.','warn')}
  finally{if(alive)refreshActions()}
 };
 openButton.onclick=()=>{
  if(!selectedIssue?.path)return;
  onOpenFile?.(selectedIssue.path);
  updateStatus('Archivo abierto en el editor de Raptor. Los cambios se guardan desde el editor habitual.');
 };
 $('codingAssistantRefresh').onclick=async()=>{
  try{selectedIssue=null;report=null;analysisInput=null;context.hidden=true;output.hidden=true;await load();updateStatus('Proyecto actualizado desde la versión guardada.')}
  catch(error){updateStatus(error.message||'No se pudo actualizar.','warn')}
 };
 const legacyFile=$('codingAssistantLegacyFile'),legacyPreview=$('codingAssistantLegacyPreview'),legacySummary=$('codingAssistantLegacySummary'),legacyDetails=$('codingAssistantLegacyDetails'),legacyConfirm=$('codingAssistantLegacyConfirm');
 let legacyPrepared=null;
 $('codingAssistantLegacyOpen').onclick=()=>legacyFile.click();
 legacyFile.onchange=async()=>{
  const file=legacyFile.files?.[0];legacyFile.value='';legacyPrepared=null;legacyPreview.hidden=true;legacyConfirm.disabled=true;
  if(!file)return;
  try{
   if(file.size>8*1024*1024)throw Error('La copia supera el límite de 8 MiB.');
   updateStatus('Comprobando la copia antigua. Todavía no se ha escrito ningún dato…');
   const jsonText=await file.text();
   legacyPrepared=await prepareLegacyAssistantImport({projectId,jsonText});
   const n=legacyPrepared.counts;
   legacySummary.textContent='Vista previa · '+n.sourceFiles+' archivo(s) en la copia · '+n.addedFiles+' se añadirán · '+n.identicalFiles+' ya coinciden · '+n.renamedFiles+' se renombrarán · '+n.historyEntries+' registro(s) de historial legado · '+n.lessons+' lección(es) experimentales.';
   legacyDetails.replaceChildren();
   for(const item of legacyPrepared.renamed)legacyDetails.append(make('p','hint','Colisión: '+item.from+' → '+item.to));
   legacyDetails.append(make('p','hint','El historial antiguo se conservará como archivo JSON dentro del proyecto. No se convertirá en versiones completas. Las lecciones se importarán como experimentales. La copia original del teléfono no se eliminará.'));
   legacyPreview.hidden=false;legacyConfirm.disabled=false;
   updateStatus('Vista previa lista. No se ha modificado el proyecto.');
  }catch(error){legacyPrepared=null;updateStatus(error.message||'No se pudo leer la copia antigua.','warn')}
 };
 legacyConfirm.onclick=async()=>{
  if(!legacyPrepared)return;
  legacyConfirm.disabled=true;updateStatus('Importando archivos e historial en una única operación protegida…');
  try{
   const result=await importLegacyAssistantData(legacyPrepared);
   legacyPrepared=null;legacyPreview.hidden=true;
   updateStatus(result.duplicateImport?'Esta copia ya se había migrado anteriormente. No se crearon archivos ni lecciones duplicados.':'Migración completada: nueva versión #'+result.snapshot.n+' · '+result.counts.addedFiles+' archivo(s) añadidos · '+result.addedLessons+' lección(es) experimentales. No se ejecutó código ni se sobrescribieron archivos.');
   document.dispatchEvent(new CustomEvent('raptor-legacy-imported',{detail:{projectId,versionId:result.snapshot.id,duplicateImport:result.duplicateImport,filesAdded:result.duplicateImport?0:result.counts.addedFiles,lessonsAdded:result.addedLessons}}));
  }catch(error){updateStatus(error.message||'No se pudo completar la migración.','warn');legacyConfirm.disabled=false}
 };
 $('codingAssistantLegacyCancel').onclick=()=>{legacyPrepared=null;legacyPreview.hidden=true;legacyConfirm.disabled=true;updateStatus('Vista previa cancelada. No se modificó el proyecto.')};
 proposeButton.parentElement.after(status);
 const onSaved=event=>{if(event.detail?.projectId===projectId){context.hidden=true;output.hidden=true;selectedIssue=null;report=null;analysisInput=null;load().then(()=>updateStatus('Se guardó una versión nueva. El asistente se actualizó con los archivos guardados.')).catch(error=>updateStatus(error.message||'No se pudo actualizar.','warn'))}};
 document.addEventListener('raptor-editor-saved',onSaved);
 load().catch(error=>updateStatus(error.message||'No se pudo cargar el proyecto.','warn'));
 return{destroy(){alive=false;unbindQuestionInput();document.removeEventListener('raptor-editor-saved',onSaved);status.remove()}};
}
