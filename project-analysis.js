// Coordinador único de análisis por proyecto y versión.
export function createProjectAnalysis({
  getProjectId,
  getHead,
  readFiles,
  analyze,
  core,
  onStateChange=()=>{}
}={}) {
  if(typeof getProjectId!=='function'||typeof getHead!=='function'||typeof readFiles!=='function'||typeof analyze!=='function') {
    throw Error('El coordinador necesita funciones válidas para proyecto, versión, archivos y análisis.');
  }
  if(!core||typeof core.executeTask!=='function') throw Error('El núcleo de tareas de Raptor no está disponible.');

  let active=null,cached=null,sequence=0;
  const notify=()=>{try{onStateChange(inspect())}catch{}};

  const keyOf=(projectId,versionId)=>projectId+'\\0'+versionId;
  const abortEntry=(entry,reason='Análisis cancelado',notifyChange=true)=>{
    if(!entry||entry.controller.signal.aborted)return false;
    entry.reason=reason;
    entry.controller.abort();
    if(entry.taskId)core.cancelTask?.(entry.taskId);
    if(active===entry)active=null;
    if(cached?.key===entry.key)cached=null;
    if(notifyChange)notify();
    return true;
  };
  const currentHead=async projectId=>{
    if(typeof projectId!=='string'||!projectId)throw Error('No hay un proyecto activo para analizar.');
    if(getProjectId()!==projectId)throw Error('El proyecto cambió. Actualiza el análisis.');
    const head=await getHead(projectId);
    if(!head?.id)throw Error('El proyecto todavía no tiene una versión guardada.');
    if(getProjectId()!==projectId)throw Error('El proyecto cambió. Actualiza el análisis.');
    return head;
  };
  const isCurrent=async(projectId,versionId)=>{
    try{
      if(getProjectId()!==projectId)return false;
      const head=await getHead(projectId);
      return getProjectId()===projectId&&head?.id===versionId;
    }catch{return false}
  };
  const readCurrentFiles=async(projectId,versionId)=>{
    const before=await currentHead(projectId);
    if(versionId&&before.id!==versionId)throw Error('El proyecto cambió desde el análisis. Actualiza la versión antes de continuar.');
    const files=await readFiles(before.id);
    if(!(await isCurrent(projectId,before.id))||getProjectId()!==projectId)throw Error('El proyecto cambió mientras se leían los archivos. No se utilizaron datos obsoletos.');
    return files;
  };

  const request=async({projectId=getProjectId(),expectedVersionId,files:providedFiles}={})=>{
    const latest=await currentHead(projectId);
    if(expectedVersionId&&latest.id!==expectedVersionId)throw Error('La versión del proyecto cambió. No se inició un análisis sobre una versión distinta.');
    const key=keyOf(projectId,latest.id);
    if(cached?.key===key)return cached.value;
    if(active?.key===key)return active.promise;
    if(active)abortEntry(active,'El proyecto o la versión cambió; el análisis anterior quedó invalidado.');
    cached=null;

    const entry={key,projectId,latest,controller:new AbortController(),taskId:null,reason:'',promise:null,id:++sequence};
    active=entry;
    notify();
    let rejectAbort;
    const aborted=new Promise((_,reject)=>{rejectAbort=()=>reject(Error(entry.reason||'Análisis cancelado'))});
    const onAbort=()=>rejectAbort();
    entry.controller.signal.addEventListener('abort',onAbort,{once:true});

    const work=(async()=>{
      const files=providedFiles??await readFiles(latest.id);
      if(entry.controller.signal.aborted||active!==entry)throw Error(entry.reason||'Análisis cancelado');
      if(!(await isCurrent(projectId,latest.id)))throw Error('El proyecto o la versión cambió mientras se preparaba el análisis. No se analizaron datos obsoletos.');
      const report=await core.executeTask({
        type:'project-analysis',
        signal:entry.controller.signal,
        onTaskCreated:task=>{entry.taskId=task.id;if(entry.controller.signal.aborted)core.cancelTask?.(task.id)},
        run:({signal})=>analyze(latest,files,{signal})
      });
      if(entry.controller.signal.aborted||active!==entry)throw Error(entry.reason||'Análisis cancelado');
      if(!(await isCurrent(projectId,latest.id)))throw Error('El proyecto o la versión cambió durante el análisis. El resultado obsoleto fue descartado.');
      const value=Object.freeze({projectId,latest,report});
      cached={key,value};
      if(active===entry)active=null;
      notify();
      return value;
    })();
    // La promesa de trabajo conserva su manejador aunque la cancelación la libere antes.
    work.catch(()=>{});
    entry.promise=Promise.race([work,aborted]).finally(()=>{
      entry.controller.signal.removeEventListener('abort',onAbort);
      if(active===entry){active=null;notify()}
    });
    return entry.promise;
  };

  const cancel=()=>{
    if(!active)return false;
    return abortEntry(active,'Análisis cancelado por el usuario.');
  };
  const clear=({projectId}={})=>{
    const hadActive=Boolean(active&&(!projectId||active.projectId===projectId));
    const hadCached=Boolean(cached&&(!projectId||cached.value.projectId===projectId));
    if(hadActive)abortEntry(active,'El análisis se invalidó al cambiar de proyecto o de contexto.',false);
    if(hadCached)cached=null;
    if(hadActive||hadCached)notify();
  };
  const inspect=()=>Object.freeze({
    active:active?Object.freeze({projectId:active.projectId,versionId:active.latest.id,taskId:active.taskId,status:'running'}):null,
    cached:cached?Object.freeze({projectId:cached.value.projectId,versionId:cached.value.latest.id,status:'completed'}):null
  });

  return Object.freeze({request,cancel,clear,readFiles:readCurrentFiles,isCurrent,inspect});
}
