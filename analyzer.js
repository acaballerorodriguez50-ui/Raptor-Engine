import { redactSecrets } from './security.js';
import { loadAnalyzerPlugin } from "./analyzer-plugins.js";
// Analizador local inicial de Raptor Engine.
// Es deliberadamente determinista: reconoce archivos y señala patrones revisables.
// No ejecuta código ni afirma sustituir a un compilador o auditor de seguridad.
const EXT={
 js:"JavaScript",mjs:"JavaScript",cjs:"JavaScript",jsx:"JavaScript/React",ts:"TypeScript",tsx:"TypeScript/React",
 html:"HTML",htm:"HTML",css:"CSS",scss:"SCSS",json:"JSON",md:"Markdown",txt:"Texto",
 py:"Python",gd:"GDScript",cs:"C#",java:"Java",kt:"Kotlin",cpp:"C++",c:"C",h:"C/C++",hpp:"C++",
 php:"PHP",rb:"Ruby",go:"Go",rs:"Rust",sh:"Shell",yml:"YAML",yaml:"YAML",xml:"XML",svg:"SVG",
 glb:"Modelo 3D",gltf:"Modelo 3D",obj:"Modelo 3D",fbx:"Modelo 3D",blend:"Blender",stl:"Modelo 3D",
 png:"Imagen",jpg:"Imagen",jpeg:"Imagen",webp:"Imagen",gif:"Imagen",bmp:"Imagen",
 mp3:"Audio",wav:"Audio",ogg:"Audio",mp4:"Vídeo",webm:"Vídeo",
 tscn:"Escena Godot",tres:"Recurso Godot",godot:"Proyecto Godot",unity:"Escena Unity",prefab:"Prefab Unity",asset:"Recurso Unity"
};
const CATS={
 "JavaScript":"Código","JavaScript/React":"Código","TypeScript":"Código","TypeScript/React":"Código",
 "HTML":"Interfaz","CSS":"Interfaz","SCSS":"Interfaz","JSON":"Configuración","Markdown":"Documentación",
 "Texto":"Documentación","Modelo 3D":"3D","Blender":"3D","Imagen":"Multimedia","Audio":"Multimedia","Vídeo":"Multimedia",
 "Escena Godot":"Motor/juego","Recurso Godot":"Motor/juego","Proyecto Godot":"Motor/juego","Escena Unity":"Motor/juego",
 "Prefab Unity":"Motor/juego","Recurso Unity":"Motor/juego"
};
const decoder=new TextDecoder("utf-8",{fatal:true});
const MAX_TEXT_BYTES=1024*1024;
const extOf=p=>{const n=p.split("/").pop()||"",i=n.lastIndexOf(".");return i>0?n.slice(i+1).toLowerCase():""};
const count=(s,re)=>[...s.matchAll(re)].length;
// Reglas explícitas y conservadoras para comentarios por familia de archivo.
const COMMENT_STYLES={
 lineC:new Set(["js","mjs","cjs","jsx","ts","tsx","java","kt","cs","c","cpp","h","hpp","go","rs","scss","php"]),
 hash:new Set(["py","rb","sh","yml","yaml","gd","php"]),
 blockC:new Set(["js","mjs","cjs","jsx","ts","tsx","java","kt","cs","c","cpp","h","hpp","go","rs","scss","css","sql","php"]),
 html:new Set(["html","htm","xml","svg"])
};
// Solo mayúsculas; se exige puntuación o marcador aislado para evitar prosa común.
const MARKER=/^(TODO|FIXME|HACK|XXX)(?:[ \t]*[:(].*|[ \t]*)$/;
function markerInComment(value){return MARKER.test(value.replace(/^\s*\*?\s*/,"").trim());}
function lineCommentMarker(line,delimiter){
 let at=line.indexOf(delimiter);
 while(at>=0){
  if(at===0||line[at-1]===" "||line[at-1]==="\t")return markerInComment(line.slice(at+delimiter.length));
  at=line.indexOf(delimiter,at+delimiter.length);
 }
 return false;
}
function explicitTextMarker(line,markdown){
 const prefix=markdown?/[ \t]{0,3}(?:(?:[-*+]\s+)|(?:\d+[.)]\s+)|(?:>\s*)|(?:\[\s\]\s+))*/:/^\s*/;
 return markerInComment(line.replace(prefix,""));
}
function pendingMarkerLines(lines,ext){
 const found=new Set();
 if(ext==="json")return found;
 if(ext==="md"||ext==="txt"){
  const markdown=ext==="md";let fence=null,inHtml=false;
  lines.forEach((line,index)=>{
   const match=line.trimStart().match(/^(\x60{3,}|~{3,})/);
   if(markdown&&match){const token=match[1][0];if(!fence)fence=token;else if(fence===token)fence=null;return;}
   if(fence)return;
   if(markdown){
    if(inHtml){if(markerInComment(line))found.add(index+1);if(line.includes("-->"))inHtml=false;return;}
    const open=line.indexOf("<!--");
    if(open>=0){const close=line.indexOf("-->",open+4),body=line.slice(open+4,close<0?undefined:close);
     if(body.split(/\r?\n/).some(markerInComment))found.add(index+1);
     if(close<0)inHtml=true;
     return;
    }
   }
   if(explicitTextMarker(line,markdown))found.add(index+1);
  });
  return found;
 }
 const lineDelimiters=[];
 if(COMMENT_STYLES.lineC.has(ext))lineDelimiters.push("//");
 if(ext==="sql")lineDelimiters.push("--");
 if(COMMENT_STYLES.hash.has(ext))lineDelimiters.push("#");
 const blockDelim=COMMENT_STYLES.blockC.has(ext)?["/*","*/"]:COMMENT_STYLES.html.has(ext)?["<!--","-->"]:null;
 let inBlock=false,open=blockDelim?.[0],close=blockDelim?.[1];
 lines.forEach((line,index)=>{
  if(lineDelimiters.some(delimiter=>lineCommentMarker(line,delimiter)))found.add(index+1);
  if(!blockDelim)return;
  let rest=line,from=0;
  if(inBlock){
   const end=rest.indexOf(close);const body=end<0?rest:rest.slice(0,end);
   if(markerInComment(body))found.add(index+1);
   if(end<0)return;
   rest=rest.slice(end+close.length);inBlock=false;
  }
  while(true){
   const begin=rest.indexOf(open,from);if(begin<0)break;
   const end=rest.indexOf(close,begin+open.length),body=rest.slice(begin+open.length,end<0?undefined:end);
   if(body.split(/\r?\n/).some(markerInComment))found.add(index+1);
   if(end<0){inBlock=true;break;}
   from=end+close.length;
  }
 });
 return found;
}
function inspectText(path,text,ext){
 const issues=[],notes=[],lines=text.split(/\r?\n/),pendingLines=pendingMarkerLines(lines,ext);
 const add=(level,code,detail,line)=>issues.push({level,code,detail,line:line||null});
 lines.forEach((line,i)=>{
  if(pendingLines.has(i+1))add("note","Pendiente","Hay una anotación pendiente en el código",i+1);
  if(ext==="js"||ext==="mjs"||ext==="cjs"||ext==="jsx"||ext==="ts"||ext==="tsx"){
   if(/\bdebugger\b\s*;?/.test(line))add("review","Depuración","Se encontró una instrucción debugger",i+1);
   if(/\beval\s*\(/.test(line))add("review","Eval","eval() ejecuta texto como código; conviene revisar si es imprescindible",i+1);
   if(/\bconsole\.(log|debug)\s*\(/.test(line))add("note","Consola","Mensaje de consola que quizá convenga retirar en una versión final",i+1);
   if(/https?:\/\//.test(line)&&/fetch\s*\(|XMLHttpRequest|WebSocket/.test(line))add("review","Conexión externa","El código parece contactar un servicio externo; comprueba que sea intencional",i+1);
  }
  if((ext==="html"||ext==="htm")&&/\son[a-z]+\s*=\s*["']?/i.test(line))add("review","Evento HTML","Atributo de evento en línea; revisa su origen y validación",i+1);
 });
 if(ext==="json"){try{JSON.parse(text)}catch(e){add("error","JSON inválido","No se pudo interpretar el archivo: "+e.message)}}
 if(ext==="css"||ext==="scss"){
  const opens=count(text,/{/g),closes=count(text,/}/g);
  if(opens!==closes)add("review","Llaves CSS","El número de llaves de apertura y cierre no coincide");
 }
 return{lines:lines.length,issues,notes};
}
export function classifyFile(path){
 const ext=extOf(path),type=EXT[ext]||"Archivo no clasificado";
 return{extension:ext||"(sin extensión)",type,category:CATS[type]||"Otros",known:type!=="Archivo no clasificado"};
}
export function normalizeFinding(issue,path,sourceText){
 const safeIssue=Object.fromEntries(Object.entries(issue).map(([key,value])=>[
  key,typeof value==='string'?redactSecrets(value).value:value
 ]));
 const safePath=redactSecrets(String(path)).value;
 const code=String(safeIssue.code||'Hallazgo');
 const ruleSlug=code.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'general';
 const category=['JSON inválido','Llaves CSS','JavaScript inválido'].includes(code)?'syntax':
  code==='Codificación inválida'?'input-integrity':
  ['Eval','Conexión externa','Evento HTML'].includes(code)?'security-review':
  code==='Pendiente'||code==='Depuración'||code==='Consola'?'maintainability':'review';
 const severity=safeIssue.level==='error'?'error':safeIssue.level==='review'?'warning':'info';
 const line=Number.isSafeInteger(issue.line)&&issue.line>0?issue.line:null;
 const sourceLine=line&&typeof sourceText==='string'?sourceText.split(/\r?\n/)[line-1]??null:null;
 const evidence=typeof sourceLine==='string'?redactSecrets(sourceLine).value.slice(0,240):null;
 return{
  ...safeIssue,
  path:safePath,
  ruleId:'raptor.'+ruleSlug,
  category,
  severity,
  location:{startLine:line,endLine:line,...(Number.isSafeInteger(issue.column)&&issue.column>=0?{startColumn:issue.column+1,endColumn:issue.column+1}:{})},
  evidence,
  evidenceTruncated:typeof sourceLine==='string'&&sourceLine.length>240,
  explanation:String(safeIssue.detail||code),
  confidence:['JSON inválido','JavaScript inválido'].includes(code)?'high':'medium',
  method:['JSON inválido','JavaScript inválido'].includes(code)?'parser':'static-heuristic'
 };
}
export async function analyzeSnapshot(snapshot,files,{signal}={}){
 if(signal?.aborted)throw Error('Análisis cancelado');
 if(!snapshot||!files||typeof files!=="object")throw new Error("No se recibió una versión válida para analizar");
 const names=Object.keys(files).sort(),byType={},byCategory={},items=[],issues=[];
 let total=0,textCount=0,binaryCount=0,skippedLargeCount=0,invalidEncodingCount=0,unknownCount=0;
 const largest=[];
 for(let index=0;index<names.length;index++){
  if(signal?.aborted)throw Error('Análisis cancelado');
  if(index>0&&index%16===0){await new Promise(resolve=>setTimeout(resolve,0));if(signal?.aborted)throw Error('Análisis cancelado');}
  const path=names[index],displayPath=redactSecrets(path).value;
  const bytes=files[path];if(!(bytes instanceof Uint8Array))continue;
  total+=bytes.length;
  const info=classifyFile(path);byType[info.type]=(byType[info.type]||0)+1;byCategory[info.category]=(byCategory[info.category]||0)+1;
  const binary=bytes.subarray(0,Math.min(bytes.length,4096)).some(x=>x===0);
  let report={lines:null,issues:[],notes:[]},isText=!binary&&bytes.length<=MAX_TEXT_BYTES;
  let analysisStatus='analyzed',sourceText=null;
  if(binary){binaryCount++;analysisStatus='binary-skipped'}
  else if(bytes.length>MAX_TEXT_BYTES){skippedLargeCount++;analysisStatus='size-limit'}
  else {
   let decoded;
   try{decoded=decoder.decode(bytes)}
   catch{
    invalidEncodingCount++;
    analysisStatus='encoding-invalid';
    report.issues.push({level:'review',code:'Codificación inválida',detail:'El archivo contiene bytes que no forman texto UTF-8 válido; se omitió su análisis para evitar interpretar contenido alterado.',line:null});
   }
   if(analysisStatus==='analyzed'){
    sourceText=decoded;report=inspectText(path,decoded,info.extension);
    if(["js","mjs","cjs"].includes(info.extension)){
     try{
      const plugin=await loadAnalyzerPlugin("javascript-acorn");
      const parsed=plugin.analyze(decoded,{path,signal});
      report.issues.push(...parsed.issues);
     }catch(error){
      if(signal?.aborted)throw Error('Análisis cancelado');
      report.issues.push({level:"review",code:"Complemento JavaScript no disponible",detail:"No se pudo cargar el analizador sintáctico local: "+String(error?.message||error),line:null});
     }
    }
    textCount++;
   }
  }
  const normalizedIssues=report.issues.map(issue=>normalizeFinding({...issue,path},path,sourceText));
  issues.push(...normalizedIssues);
  const item={path:displayPath,size:bytes.length,...info,isText:isText&&analysisStatus==='analyzed',isBinary:binary,analysisStatus,lines:report.lines,issues:normalizedIssues};
  items.push(item);
  if(!info.known)unknownCount++;
  let position=largest.findIndex(current=>current.size<item.size);
  if(position<0)position=largest.length;
  largest.splice(position,0,item);
  if(largest.length>5)largest.pop();
 }
 
 return{
  version:snapshot.n??null,message:redactSecrets(snapshot.msg||"").value,fileCount:items.length,totalBytes:total,textCount,binaryCount,skippedLargeCount,invalidEncodingCount,
  byType,byCategory,largest,issues,items,unknownCount,createdAt:Date.now(),
  limitations:["Análisis estático: no ejecuta el proyecto.","JavaScript .js/.mjs/.cjs usa el complemento local Acorn 8.15.0; JSX y TypeScript todavía no tienen parser especializado.","No resuelve dependencias ni imports entre archivos.","Los formatos sin complemento especializado reciben comprobaciones parciales o genéricas.","Los archivos binarios, textos mayores de 1 MiB y archivos con UTF-8 inválido no se inspeccionan.","Los avisos heurísticos son pistas para revisión, no pruebas de que exista un error."]
 };
}
export function assessAnalysisDelivery(report){
 if(!report||!Array.isArray(report.items)||!Array.isArray(report.issues)){
  return{status:'not-verified',label:'No verificado',reason:'El informe está incompleto o no contiene la estructura necesaria para comprobar su cobertura.'};
 }
 const fileCount=Number.isSafeInteger(report.fileCount)?report.fileCount:report.items.length;
 const unknownCount=Number.isSafeInteger(report.unknownCount)?report.unknownCount:0;
 if(fileCount<0||report.items.length!==fileCount||unknownCount<0||unknownCount>fileCount){
  return{status:'not-verified',label:'No verificado',reason:'Los recuentos del informe no coinciden con los archivos registrados; no se puede validar su integridad.'};
 }
 if(fileCount===0||unknownCount===fileCount){
  return{status:'out-of-scope',label:'Fuera de alcance',reason:'No hay archivos dentro de los formatos que este análisis puede evaluar con reglas identificables.'};
 }
 if(report.issues.some(issue=>issue?.severity==='error'||issue?.severity==='warning')){
  return{status:'quarantine',label:'En cuarentena',reason:'Hay hallazgos que requieren revisión humana. No se puede entregar este informe como satisfactorio.'};
 }
 if(unknownCount>0||report.items.some(item=>item?.analysisStatus!=='analyzed')){
  return{status:'not-verified',label:'No verificado',reason:'Hay archivos omitidos, formatos sin reglas específicas o cobertura incompleta. No se puede afirmar que el proyecto esté libre de problemas.'};
 }
 return{status:'ready',label:'Listo para entregar',reason:'Todos los archivos están dentro del alcance del análisis y no quedan hallazgos que requieran revisión.'};
}
export function assertAnalysisDeliverable(report){
 const state=assessAnalysisDelivery(report);
 if(state.status!=='ready')throw Error('Entrega satisfactoria bloqueada — '+state.label+': '+state.reason);
 return state;
}
export function analysisStatusLabel(status){
 switch(status){
  case 'analyzed':return 'analizado';
  case 'binary-skipped':return 'contenido binario';
  case 'size-limit':return 'supera el límite de 1 MiB';
  case 'encoding-invalid':return 'codificación UTF-8 inválida';
  default:return 'estado de análisis no reconocido';
 }
}
export const formatBytes=n=>n<1024?n+" B":n<1048576?(n/1024).toFixed(1)+" KB":(n/1048576).toFixed(2)+" MB";
