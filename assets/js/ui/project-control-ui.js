
/* SpecFlow project control — manual milestones and internal exact-version
 * estimate approval. Not a safety/quality certification or e-signature. */
(function(root){
  'use strict';
  const MILESTONES=Object.freeze({
    requirements:'Исходные требования',design:'Проектирование',rd:'Рабочая документация',
    procurement:'Комплектация',assembly:'Сборка шкафа',fat:'Проверка / FAT',
    shipping:'Отгрузка',handover:'Сдача проекта'
  });
  const STATUS=Object.freeze({todo:'Не начато',in_progress:'В работе',done:'Отмечено выполненным',blocked:'Заблокировано'});
  const APPROVAL=Object.freeze({none:'Не отправлена',pending:'На согласовании',approved:'Согласована',rejected:'На доработку',stale:'Смета изменилась'});
  const ROLES=new Set(['owner','editor','viewer']),instances=new Set();
  const str=v=>typeof v==='string'?v:'';
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const idOK=v=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\x00-\x1f\x7f]/u.test(v);
  const revOK=v=>Number.isSafeInteger(v)&&v>=0;
  const hashOK=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
  const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
  const tsOK=s=>typeof s==='string'&&s.length<=64&&Number.isFinite(Date.parse(s));
  const localDate=(now=new Date())=>[String(now.getFullYear()).padStart(4,'0'),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
  const fmt=s=>dateOK(s)?new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(s+'T00:00:00Z')):'Без срока';
  const timestamp=s=>tsOK(s)?new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(new Date(s)):'—';
  const num=v=>Number.isSafeInteger(v)&&v>=0?new Intl.NumberFormat('ru-RU').format(v):'—';
  const shortHash=v=>hashOK(v)?v.slice(0,12)+'…':'—';
  const own=(o,k)=>Object.hasOwn(o,k);
  function signals(projectId,{project,procurement,execution,asOf,models={}}={}){
    const unknown={state:'unknown',total:null,open:null,overdue:null,done:null,unknownDate:null};
    const out={estimate:{state:'unknown',rows:null,unpriced:null},procurement:{...unknown,requests:null,overdueLines:null},execution:{...unknown,dueToday:null}};
    if(!idOK(projectId)||!dateOK(asOf))return out;
    // Existing pure engines are the sole source of computed counts. No
    // document records/ACL aggregates or financial ledger are accessed.
    try{
      const calc=models.calculate||root.SpecCalc?.calculate;if(project?.id===projectId&&typeof calc==='function'){
        const t=calc(project);if(t?.valid&&Array.isArray(project.rows)&&Array.isArray(project.labor)&&Array.isArray(t.rowQuantities)&&Array.isArray(t.laborHours)&&t.rowQuantities.length===project.rows.length&&t.laborHours.length===project.labor.length){
          const unpriced=project.rows.filter((r,i)=>t.rowQuantities[i]>0&&!(r.price>0)).length+project.labor.filter((l,i)=>t.laborHours[i]>0&&!(l.rate>0)).length;
          out.estimate={state:'loaded',rows:project.rows.length,unpriced};
        }
      }
    }catch(_){}
    try{
      const model=models.procurement||root.SpecProcurement;if(procurement!==undefined&&model?.normalize&&model?.delivery){
        const p=model.normalize(procurement),orders=p.orders.filter(o=>o.projectId===projectId),requests=p.requests.filter(r=>r.projectId===projectId);
        const open=orders.filter(o=>['ordered','partial'].includes(o.status));let overdue=0,overdueLines=0,unknownDate=0,valid=true;
        for(const o of open){const d=model.delivery(o,asOf);if(!d||!Number.isSafeInteger(d.overdueLines)||!Number.isSafeInteger(d.unknownDateLines)){valid=false;break;}if(d.overdueLines>0)overdue++;overdueLines+=d.overdueLines;unknownDate+=d.unknownDateLines;}
        if(valid)out.procurement={state:'loaded',total:orders.length,open:open.length,done:orders.filter(o=>o.status==='received').length,requests:requests.length,overdue,overdueLines,unknownDate};
      }
    }catch(_){}
    try{
      const model=models.execution||root.SpecExecution;if(execution!==undefined&&model?.normalize&&model?.dueSummary){
        const tasks=model.normalize(execution).tasks.filter(t=>t.projectId===projectId),d=model.dueSummary({tasks},asOf);
        out.execution={state:'loaded',total:d.total,open:d.open,overdue:d.overdue,dueToday:d.dueToday,done:d.done,unknownDate:d.withoutDeadline};
      }
    }catch(_){}
    return out;
  }
  function message(status){
    return ({401:'Сеанс доступа истёк.',403:'Нет права на это действие.',404:'Сохранённый проект или карточка контроля не найдены.',409:'Версия проекта или карточки изменилась. Обновите данные и проверьте смету.',413:'Превышен размер данных.',429:'Слишком много запросов. Попробуйте позже.',503:'Карточка контроля пока недоступна.'}[status]||'Операция не подтверждена сервером.');
  }
  function apiFor(){throw Error('Облачный журнал контроля недоступен в автономном демо.');}
  function projectDto(p){
    if(!object(p)||!idOK(p.id)||typeof p.name!=='string'||p.name.length>4000||typeof p.code!=='string'||p.code.length>128||typeof p.archived!=='boolean')throw Error('Некорректная карточка проекта.');
    const originalName=p.originalName===undefined?null:p.originalName,originalCode=p.originalCode===undefined?null:p.originalCode,contextChanged=p.contextChanged===undefined?false:p.contextChanged;
    if(originalName!==null&&(typeof originalName!=='string'||originalName.length>4000)||originalCode!==null&&(typeof originalCode!=='string'||originalCode.length>128)||typeof contextChanged!=='boolean')throw Error('Некорректная история проекта.');
    return {id:p.id,name:p.name,code:p.code,archived:p.archived,originalName,originalCode,contextChanged};
  }
  function actorDto(a){
    if(a===null)return null;if(!object(a)||!idOK(a.id)||typeof a.name!=='string'||a.name.length>512)throw Error('Некорректный автор записи.');
    return {id:a.id,name:a.name};
  }
  function eventDto(ev){
    if(ev===null)return null;
    if(!object(ev)||!idOK(ev.id)||!['submit','approve','reject'].includes(ev.kind)||!(ev.submissionId===null||idOK(ev.submissionId))||!hashOK(ev.estimateHash)||!revOK(ev.companyRevision)||!revOK(ev.controlRevision)||!tsOK(ev.createdAt)||typeof ev.comment!=='string'||ev.comment.length>500||typeof ev.selfReview!=='boolean')throw Error('Некорректная история согласования.');
    return {id:ev.id,kind:ev.kind,submissionId:ev.submissionId,estimateHash:ev.estimateHash,companyRevision:ev.companyRevision,controlRevision:ev.controlRevision,actor:actorDto(ev.actor),createdAt:ev.createdAt,comment:ev.comment,selfReview:ev.selfReview};
  }
  function parseControl(value,id){
    if(!object(value)||!revOK(value.companyRevision)||!revOK(value.revision)||!ROLES.has(value.role)||!object(value.permissions)||!['canEditMilestones','canSubmit','canDecide'].every(k=>typeof value.permissions[k]==='boolean')||!Array.isArray(value.milestones)||value.milestones.length!==Object.keys(MILESTONES).length||!object(value.approval)||!own(APPROVAL,value.approval.status)||!(value.approval.currentHash===null||hashOK(value.approval.currentHash))||!Array.isArray(value.history)||value.history.length>200)throw Error('Некорректный ответ карточки контроля.');
    const project=projectDto(value.project);if(project.id!==id)throw Error('Карточка относится к другому проекту.');
    const seen=new Set(),milestones=value.milestones.map(m=>{
      if(!object(m)||!own(MILESTONES,m.id)||seen.has(m.id)||!own(STATUS,m.status)||!(m.date===''||dateOK(m.date))||typeof m.comment!=='string'||m.comment.length>500||!(m.updatedAt===null||m.updatedAt===''||tsOK(m.updatedAt)))throw Error('Некорректный этап проекта.');
      seen.add(m.id);return {id:m.id,status:m.status,date:m.date,comment:m.comment,updatedAt:m.updatedAt,updatedBy:actorDto(m.updatedBy)};
    });
    const approval={status:value.approval.status,currentHash:value.approval.currentHash,submission:eventDto(value.approval.submission),decision:eventDto(value.approval.decision)};
    const history=value.history.map(eventDto);if(history.some(ev=>!ev))throw Error('Некорректная история согласования.');
    const ids=new Set(),lastSubmission=history.filter(ev=>ev.kind==='submit').at(-1)||null,lastDecision=lastSubmission?history.find(ev=>ev.submissionId===lastSubmission.id)||null:null;
    for(const ev of history){if(ids.has(ev.id)||ev.controlRevision>value.revision||!ev.actor)throw Error('Некорректная история согласования.');ids.add(ev.id);}
    const expected=!lastSubmission?'none':lastSubmission.estimateHash!==approval.currentHash?'stale':!lastDecision?'pending':lastDecision.kind==='approve'?'approved':'rejected';
    if(project.archived!==(!approval.currentHash)||approval.status!==expected||JSON.stringify(lastSubmission)!==JSON.stringify(approval.submission)||JSON.stringify(lastDecision)!==JSON.stringify(approval.decision))throw Error('Состояние согласования не подтверждено историей.');
    return {project,companyRevision:value.companyRevision,revision:value.revision,role:value.role,permissions:{canEditMilestones:value.permissions.canEditMilestones,canSubmit:value.permissions.canSubmit,canDecide:value.permissions.canDecide},milestones,approval,history};
  }
  function demoControl(){
    const sampleHash='a'.repeat(64),actor={id:'synthetic-demo',name:'Демо-инженер'};
    const submission={id:'synthetic-demo-submit',kind:'submit',submissionId:null,estimateHash:sampleHash,companyRevision:1,controlRevision:1,actor,createdAt:'2026-01-15T12:00:00.000Z',comment:'Вымышленный пример заявки на согласование.',selfReview:false};
    return {project:{id:'control-demo',name:'Демонстрационный шкаф',code:'DEMO-01',archived:false,originalName:null,originalCode:null,contextChanged:false},companyRevision:1,revision:1,role:'viewer',permissions:{canEditMilestones:false,canSubmit:false,canDecide:false},milestones:Object.keys(MILESTONES).map((id,i)=>({id,status:i<2?'done':i===2?'in_progress':'todo',date:'',comment:i===2?'Пример ручного комментария.':'',updatedAt:null,updatedBy:null})),approval:{status:'pending',currentHash:sampleHash,submission,decision:null},history:[submission]};
  }
  function mountWorkspace(container,adapter={}){
    if(!container||typeof container.replaceChildren!=='function')throw Error('Карточка контроля недоступна.');
    const doc=container.ownerDocument||root.document,context=()=>typeof adapter.getContext==='function'?adapter.getContext()||{}:adapter.context||{};
    const initialMode=context().mode,demo=['local','demo'].includes(initialMode),companyId=demo?'':context().companyId,initialRole=context().role,expectedUser=context().memberId,downloadUrls=new Set();
    let disposed=false,blocked=false,busy=false,ready=false,listReady=false,projects=[],selected='',loaded=null,notice='',sequence=0,controller=null,dialogState=null,page=0;
    const live=()=>!disposed&&container.isConnected!==false&&(typeof adapter.isCurrent!=='function'||adapter.isCurrent()===true);
    const readable=()=>live()&&!blocked&&context().mode===initialMode&&(demo||context().mode==='cloud'&&context().companyId===companyId&&context().role===initialRole&&ROLES.has(initialRole)&&idOK(expectedUser)&&context().memberId===expectedUser);
    const currentRevision=()=>loaded&&context().companyRevision===loaded.companyRevision;
    const canEdit=()=>readable()&&!demo&&ready&&!busy&&loaded&&!loaded.project.archived&&currentRevision()&&['owner','editor'].includes(context().role)&&loaded.role===context().role&&loaded.permissions.canEditMilestones===true;
    const saved=()=>typeof adapter.isSavedWorkspace==='function'&&adapter.isSavedWorkspace()===true;
    const canSubmit=()=>readable()&&!demo&&ready&&!busy&&loaded&&!loaded.project.archived&&currentRevision()&&['owner','editor'].includes(context().role)&&loaded.role===context().role&&loaded.permissions.canSubmit===true&&hashOK(loaded.approval.currentHash)&&saved();
    const canDecide=()=>readable()&&!demo&&ready&&!busy&&loaded&&!loaded.project.archived&&currentRevision()&&context().role==='owner'&&loaded.role==='owner'&&loaded.permissions.canDecide===true&&loaded.approval.status==='pending'&&loaded.approval.submission?.estimateHash===loaded.approval.currentHash&&hashOK(loaded.approval.currentHash)&&saved();
    const today=()=>{const v=adapter.getAsOf?.();return dateOK(v)?v:localDate();};
    const e=(tag,cls='',value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
    const append=(el,...nodes)=>{el.append(...nodes.filter(Boolean));return el;};
    const btn=(label,action,fn,kind='',data={})=>{const b=e('button','btn '+kind,label);b.type='button';b.dataset.controlAction=action;for(const [k,v] of Object.entries(data))b.dataset[k]=String(v);b.addEventListener('click',()=>guard(fn));return b;};
    const field=(label,node)=>append(e('label','field'),e('span','',label),node);
    const input=(name,value='',type='text')=>{const n=e('input');n.name=name;n.type=type;n.value=str(value);return n;};
    const option=(value,label)=>{const n=e('option','',label);n.value=value;return n;};
    const select=(name,choices,value)=>{const n=e('select');n.name=name;for(const [v,l] of choices)n.append(option(v,l));n.value=value;return n;};
    const panel=(name,desc='',cls='')=>append(e('section','panel '+cls),append(e('div','panel-head'),e('h2','',name)),desc?e('p','muted',desc):null);
    const badge=(status,label)=>{const b=e('span','control-status',label);b.dataset.status=status;return b;};
    const metric=(label,value,description='')=>append(e('article','metric control-signal'),e('span','',label),e('strong','metric-value',num(value)),description?e('small','muted',description):null);
    const title=p=>[p.code,p.name].filter(Boolean).join(' · ');
    function guard(fn){
      if(!readable()){if(!live()||!demo)dispose();return;}
      try{const p=fn();if(p&&typeof p.catch==='function')p.catch(err=>{if(readable()){notice=err?.message||'Операция не подтверждена.';render();}});}catch(err){notice=err?.message||'Операция не подтверждена.';render();}
    }
    function closeDialog(force=false){const ds=dialogState;if(!ds)return;if(ds.submitting&&!force)return;dialogState=null;try{ds.node.returnValue='cancel';if(ds.node.open)ds.node.close('cancel');ds.node.remove();}catch(_){}}
    function releaseDownload(url){if(downloadUrls.delete(url)){try{root.URL.revokeObjectURL(url);}catch(_){}}}
    function releaseDownloads(){for(const url of [...downloadUrls])releaseDownload(url);}
    function dispose(){if(disposed)return;disposed=true;sequence++;controller?.abort();controller=null;closeDialog(true);releaseDownloads();loaded=null;projects=[];container.replaceChildren();instances.delete(dispose);}
    function revoke(){blocked=true;sequence++;controller?.abort();controller=null;closeDialog(true);releaseDownloads();loaded=null;projects=[];ready=false;listReady=false;container.replaceChildren(e('p','control-warning','Доступ к карточке не подтверждён. Откройте кабинет компании повторно.'));adapter.onAccessLost?.();}
    function signal(){controller?.abort();controller=typeof AbortController==='function'?new AbortController():null;return controller?.signal;}
    const valid=(seq,id)=>readable()&&sequence===seq&&selected===id;
    let api;
    function parseList(v){
      if(!object(v)||!revOK(v.companyRevision)||!ROLES.has(v.role)||!Array.isArray(v.projects)||v.projects.length>2200)throw Error('Некорректный список контролируемых проектов.');
      const seen=new Set();return v.projects.map(p=>{const dto=projectDto(p);if(seen.has(dto.id)||!revOK(p.revision))throw Error('Некорректный список проектов.');seen.add(dto.id);return {...dto,revision:p.revision};});
    }
    function errorLoad(err,project=false){
      if([401,403].includes(err?.status)||!project&&err?.status===404){revoke();return;}
      ready=false;loaded=null;notice=err?.status===404?'Проект не найден среди сохранённых. Сохраните его в облаке.':err?.message||'Карточка не загружена.';render();
    }
    function accept(value,id){
      const v=parseControl(value,id);if(v.role!==context().role){revoke();return false;}loaded=v;ready=true;
      if(!currentRevision())notice='Облачная смета изменилась. Откройте компанию заново; запись и согласование отключены.';
      return true;
    }
    async function loadProject(id,{keepNotice=false}={}){
      if(!readable()||demo||!listReady||!projects.some(p=>p.id===id)||dialogState?.submitting)return;
      closeDialog();selected=id;ready=false;loaded=null;busy=true;page=0;if(!keepNotice)notice='';render();const seq=++sequence,sig=signal();
      try{const value=await api.get(id,sig);if(!valid(seq,id)){if(!live())dispose();return;}accept(value,id);}
      catch(err){if(!valid(seq,id)||err?.name==='AbortError')return;errorLoad(err,true);}
      finally{if(valid(seq,id)){busy=false;render();}}
    }
    async function refreshList(){
      if(!readable()||demo||dialogState?.submitting)return;
      closeDialog();const preferred=selected||context().projectId;ready=false;listReady=false;loaded=null;projects=[];busy=true;notice='';render();const seq=++sequence,sig=signal();
      try{const v=await api.list(sig);if(!readable()||sequence!==seq){if(!live())dispose();return;}if(v?.role!==context().role){revoke();return;}projects=parseList(v);listReady=true;busy=false;if(preferred&&projects.some(p=>p.id===preferred)){await loadProject(preferred);return;}selected='';notice=preferred?'Текущая смета ещё не сохранена в облаке. Сохраните проект или выберите другой.':'Выберите сохранённый проект.';}
      catch(err){if(!readable()||sequence!==seq||err?.name==='AbortError')return;errorLoad(err);}
      finally{if(readable()&&sequence===seq){busy=false;render();}}
    }
    async function downloadHistory(){
      if(!readable()||demo||!ready||busy||dialogState||!loaded||!currentRevision())return;
      const id=selected,expectedCompanyRevision=loaded.companyRevision;
      if(typeof root.confirm!=='function'||!root.confirm('Скачать внутреннюю историю проекта «'+title(loaded.project)+'»? JSON включает ручные этапы, комментарии, авторов и согласования. Храните файл в защищённом месте. Это копия истории, обычная резервная копия сметы её не восстанавливает.'))return;
      if(!readable()||!ready||busy||dialogState||selected!==id||loaded.companyRevision!==expectedCompanyRevision||!currentRevision())return;
      busy=true;notice='Проверяем права и актуальность истории…';render();const seq=++sequence,sig=signal();let url=null,link=null;
      try{
        const response=await api.get(id,sig);
        if(!valid(seq,id)){if(!live()||!readable())dispose();return;}
        const fresh=parseControl(response,id);if(fresh.role!==context().role){revoke();return;}
        if(fresh.companyRevision!==expectedCompanyRevision||fresh.companyRevision!==context().companyRevision){ready=false;loaded=null;notice='Версия компании изменилась. Откройте её заново и скачайте историю повторно.';return;}
        const payload={format:'specflow-project-control-history',version:1,exportedAt:new Date().toISOString(),companyId,companyRevision:fresh.companyRevision,project:fresh.project,revision:fresh.revision,milestones:fresh.milestones,approval:fresh.approval,history:fresh.history};
        if(!valid(seq,id)||context().companyRevision!==fresh.companyRevision)return;
        if(typeof root.Blob!=='function'||typeof root.URL?.createObjectURL!=='function')throw Error('Скачивание файла недоступно.');
        url=root.URL.createObjectURL(new root.Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));downloadUrls.add(url);
        link=doc.createElement('a');link.href=url;const code=str(fresh.project.code).normalize('NFKC').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);link.download='specflow-project-control'+(code?'-'+code:'')+'.json';
        if(!valid(seq,id)||context().companyRevision!==fresh.companyRevision){releaseDownload(url);return;}
        doc.body.append(link);link.click();link.remove();link=null;if(typeof root.setTimeout==='function')root.setTimeout(()=>releaseDownload(url),1500);else releaseDownload(url);
        loaded=fresh;notice='JSON-копия внутренней истории сформирована. Проверьте скачивание и храните файл отдельно.';
      }catch(err){
        if(!valid(seq,id)||err?.name==='AbortError'){if(!live()||!readable())dispose();return;}
        if([401,403].includes(err?.status)){revoke();return;}if(err?.status===404){ready=false;loaded=null;}
        if(url)releaseDownload(url);notice=err?.message||'Не удалось скачать внутреннюю историю.';
      }finally{try{link?.remove();}catch(_){}if(valid(seq,id)){busy=false;render();}}
    }
    function computedPanel(){
      const projectId=demo?context().projectId:selected,available=demo||currentRevision();
      const p=available?adapter.getProject?.(projectId):undefined,procurement=available?adapter.getProcurement?.(projectId):undefined,execution=available?adapter.getExecution?.(projectId):undefined;
      const s=signals(projectId,{project:p,procurement,execution,asOf:today(),models:adapter.models});
      const box=panel('Сигналы из проекта','Данные текущей вкладки: расчёт, записанные заказы и задачи. Не изменяют ручные этапы, не подтверждают испытания или сдачу.','control-signals-panel');
      const grid=append(e('div','cards control-signals'),metric('Строки сметы',s.estimate.rows,'Позиций / без цены: '+num(s.estimate.unpriced)),metric('Заказы в работе',s.procurement.open,'Получено: '+num(s.procurement.done)),metric('Просроченные заказы',s.procurement.overdue,'Просроченных позиций: '+num(s.procurement.overdueLines)),metric('Открытые задачи',s.execution.open,'Просрочено: '+num(s.execution.overdue)+' · сегодня: '+num(s.execution.dueToday)));
      box.append(grid);if(s.procurement.unknownDate>0)box.append(e('p','muted','Позиции заказов без срока: '+num(s.procurement.unknownDate)+'.'));
      if(s.execution.unknownDate>0)box.append(e('p','muted','Открытые задачи без срока: '+num(s.execution.unknownDate)+'.'));
      if(loaded?.project.archived)box.append(e('p','muted','Проект в архиве. Сигналы по сохранившимся связанным записям исторические.'));
      return box;
    }
    function milestonePanel(){
      const p=panel('Контрольные этапы','Ручной чек-лист. Отметки не являются инженерно-техническим подтверждением готовности.','control-roadmap');
      const done=loaded.milestones.filter(m=>m.status==='done').length,blockedCount=loaded.milestones.filter(m=>m.status==='blocked').length,overdue=loaded.milestones.filter(m=>m.status!=='done'&&m.date&&m.date<today()).length;
      const progress=e('progress','control-progress');progress.max=loaded.milestones.length;progress.value=done;progress.setAttribute('aria-label','Вручную отмечено выполненными этапов');
      p.append(append(e('div','control-summary'),e('strong','',done+' из '+loaded.milestones.length+' этапов отмечено выполненными'),progress,e('small','muted','Заблокировано: '+blockedCount+' · просрочено: '+overdue)));
      const list=e('div','control-milestones control-checklist');for(const m of loaded.milestones.slice().sort((a,b)=>Object.keys(MILESTONES).indexOf(a.id)-Object.keys(MILESTONES).indexOf(b.id))){
        const row=e('article','control-milestone control-item');row.dataset.milestone=m.id;
        const late=m.status!=='done'&&m.date&&m.date<today(),due=e('span','control-deadline',(late?'Просрочено · ':'')+fmt(m.date));due.dataset.overdue=String(!!late);
        const source=e('span','control-source','Ручной статус');source.dataset.source='manual';
        row.append(append(e('div','control-stage-head'),e('h3','',MILESTONES[m.id]),badge(m.status,STATUS[m.status])),append(e('div','control-meta'),source,due));
        if(m.comment)row.append(e('p','control-comment',m.comment));
        if(m.updatedBy||m.updatedAt)row.append(e('small','muted',[m.updatedBy?.name||'',m.updatedAt?timestamp(m.updatedAt):''].filter(Boolean).join(' · ')));
        if(canEdit())row.append(append(e('div','control-actions actions'),btn('Изменить этап','edit-milestone',()=>openMilestone(m.id),'',{id:m.id})));
        list.append(row);
      }
      p.append(list);return p;
    }
    function eventRow(ev){
      const label=ev.kind==='submit'?'Отправлена смета':ev.kind==='approve'?'Согласована смета':'Возвращена на доработку';
      const row=append(e('article','control-approval-event control-item'),append(e('div'),e('strong','',label),e('small','muted','Версия компании '+ev.companyRevision+' · '+timestamp(ev.createdAt))),e('span','control-source',ev.actor?.name||'Участник'),e('small','muted','Отпечаток: '+shortHash(ev.estimateHash)));
      if(ev.selfReview)row.append(e('span','control-warning','Самопроверка владельца'));
      if(ev.comment)row.append(e('p','control-comment',ev.comment));return row;
    }
    function approvalPanel(){
      const a=loaded.approval,p=panel('Внутреннее согласование сметы','Согласуется точно сохранённая версия сметы по цифровому отпечатку. Это внутренняя отметка, не электронная подпись и не согласование заказчиком.','control-approval');p.dataset.status=a.status;
      p.append(append(e('div','control-stage-head'),badge(a.status,APPROVAL[a.status]),e('span','control-source','Версия карточки '+loaded.revision)));
      if(a.currentHash)p.append(e('p','control-meta','Отпечаток текущей сохранённой сметы: '+shortHash(a.currentHash)));
      if(a.submission){p.append(e('h3','','Заявка на согласование'),eventRow(a.submission));}
      if(a.decision){p.append(e('h3','','Решение'),eventRow(a.decision));}
      if(a.status==='stale')p.append(e('p','control-warning',loaded.project.archived?'Проект в архиве. Прежняя отметка остаётся в истории; актуальной сохранённой сметы нет.':'Сохранённая смета изменилась после заявки/решения. Прежняя отметка остаётся в истории и не относится к текущей смете. Отправьте актуальную версию повторно.'));
      if(!demo&&!saved()&&['owner','editor'].includes(context().role))p.append(e('p','control-warning','Вкладка содержит несохранённые изменения или облачное сохранение не подтверждено. Сначала сохраните в облаке и откройте карточку повторно.'));
      if(!demo&&loaded.project.archived)p.append(e('p','muted','Архив: согласование и изменения этапов закрыты.'));
      const actions=append(e('div','control-actions actions'),canSubmit()?btn(a.status==='stale'?'Отправить новую версию':'Отправить сохранённую смету','submit-approval',()=>openApproval('submit'),'primary'):null,canDecide()?btn('Согласовать','approve',()=>openApproval('approve'),'primary'):null,canDecide()?btn('Вернуть на доработку','reject',()=>openApproval('reject')):null);
      if(actions.childNodes.length)p.append(actions);
      if(loaded.history.length){const history=e('details','control-history');history.append(e('summary','','История согласования · '+loaded.history.length));const list=e('div','control-checklist');const rev=loaded.history.slice().reverse();page=Math.max(0,Math.min(page,Math.ceil(rev.length/20)-1));rev.slice(page*20,page*20+20).forEach(ev=>list.append(eventRow(ev)));history.append(list);if(rev.length>20){const prev=btn('Назад','history-prev',()=>{page--;render();}),next=btn('Далее','history-next',()=>{page++;render();});prev.disabled=page===0;next.disabled=(page+1)*20>=rev.length;history.append(append(e('div','control-actions actions'),prev,e('span','muted','Страница '+(page+1)),next));}p.append(history);}
      return p;
    }
    function formDialog(titleText,subtitle,submitText,action){
      closeDialog();const node=e('dialog','modal control-dialog'),form=e('form','control-form'),err=e('p','control-warning');err.hidden=true;err.setAttribute('role','alert');
      const submit=e('button','btn primary',submitText);submit.type='submit';submit.dataset.controlAction=action;
      const cancel=btn('Отмена','cancel-dialog',()=>closeDialog());
      node.append(e('h2','',titleText),e('p','muted',subtitle),form);const ds={node,form,err,submit,cancel,submitting:false};dialogState=ds;
      node.addEventListener('cancel',ev=>{if(ds.submitting)ev.preventDefault();});
      node.addEventListener('close',()=>{if(dialogState===ds){dialogState=null;if(ds.submitting){ready=false;notice='Результат операции не подтверждён. Обновите карточку.';render();}}node.remove();});
      return ds;
    }
    function showDialog(ds){ds.form.append(ds.err,append(e('div','control-actions actions'),ds.cancel,ds.submit));doc.body.append(ds.node);if(typeof ds.node.showModal==='function')ds.node.showModal();else ds.node.setAttribute('open','');}
    function fail(ds,msg){ds.err.hidden=false;ds.err.textContent=msg;ds.submitting=false;ds.submit.disabled=false;ds.cancel.disabled=false;}
    async function mutate(ds,operation,payload){
      if(dialogState!==ds||!readable()||ds.submitting||!ready||!loaded)return;
      const id=selected,seq=++sequence,sig=signal(),startRevision=loaded.revision;
      ds.submitting=true;ds.submit.disabled=true;ds.cancel.disabled=true;ds.err.hidden=true;
      try{
        const result=operation.kind==='milestone'?await api.milestone(id,operation.id,payload,sig):operation.kind==='submit'?await api.submit(id,payload,sig):await api.decision(id,payload,sig);
        if(!valid(seq,id)||dialogState!==ds){if(!live())dispose();return;}
        const dto=parseControl(result,id);if(dto.role!==context().role){revoke();return;}
        if(dto.revision<=startRevision||dto.companyRevision!==payload.companyRevision)throw Error('Сервер не подтвердил новую версию карточки.');
        // Verify the exact submitted mutation rather than accepting a generic
        // success response. The canonical server may trim comments.
        if(operation.kind==='milestone'){const m=dto.milestones.find(x=>x.id===operation.id);if(!m||m.status!==payload.status||m.date!==payload.date||m.comment!==payload.comment)throw Error('Сервер не подтвердил именно отправленное изменение.');}
        else {const ev=operation.kind==='submit'?dto.approval.submission:dto.approval.decision;if(!ev||ev.estimateHash!==payload.estimateHash||ev.kind!==(operation.kind==='submit'?'submit':payload.decision)||ev.comment!==payload.comment||operation.kind==='decision'&&ev.submissionId!==payload.submissionId)throw Error('Сервер не подтвердил именно отправленное решение.');}
        loaded=dto;ready=true;ds.submitting=false;closeDialog(true);notice=operation.kind==='milestone'?'Ручной этап обновлён.':'Внутренняя запись согласования сохранена.';render();
      }catch(err){
        if(!valid(seq,id)||dialogState!==ds||err?.name==='AbortError'){if(!live())dispose();return;}
        if(err?.status===401||err?.status===403){revoke();return;}
        // No automatic retry after uncertain network/409. The record CAS is
        // authoritative; force a fresh read before another mutation.
        if(!err?.status||err.status===409||err.status===404||err.status>=500||err.status===429){ready=false;loaded=null;ds.submitting=false;closeDialog(true);notice=(err?.status?message(err.status):'Результат операции не подтверждён.')+' Обновите карточку и проверьте историю. Повтор автоматически не выполняется.';render();}
        else fail(ds,err?.message||'Проверьте поля и попробуйте снова.');
      }
    }
    function openMilestone(id){
      if(!canEdit())return;const start=loaded,m=start.milestones.find(x=>x.id===id);if(!m)return;
      const ds=formDialog('Изменить этап: '+MILESTONES[id],'Это ручная внутренняя отметка. Она не подтверждает техническую готовность или успешные испытания.','Сохранить этап','save-milestone');
      const status=select('status',Object.entries(STATUS),m.status),date=input('date',m.date,'date'),comment=e('textarea');comment.name='comment';comment.value=m.comment;comment.maxLength=500;comment.rows=4;
      ds.form.append(field('Статус этапа',status),field('Контрольная дата',date),field('Комментарий',comment));
      ds.form.addEventListener('submit',ev=>{ev.preventDefault();if(dialogState!==ds||ds.submitting)return;if(!canEdit()||loaded!==start){closeDialog();return;}if(!own(STATUS,status.value)||date.value&&!dateOK(date.value)){fail(ds,'Проверьте статус и дату.');return;}const body={companyRevision:start.companyRevision,revision:start.revision,status:status.value,date:date.value,comment:comment.value.trim()};if(body.comment.length>500){fail(ds,'Комментарий слишком длинный.');return;}if(body.status===m.status&&body.date===m.date&&body.comment===m.comment){closeDialog();notice='Изменений нет.';render();return;}mutate(ds,{kind:'milestone',id},body);});showDialog(ds);
    }
    function openApproval(action){
      const submit=action==='submit';if(submit?!canSubmit():!canDecide())return;
      const start=loaded,a=start.approval,ds=formDialog(submit?'Отправить смету на согласование':action==='approve'?'Согласовать сохранённую смету':'Вернуть смету на доработку',
        'Компания, версия '+start.companyRevision+' · отпечаток '+shortHash(a.currentHash)+'. Это внутреннее решение по точно сохранённому содержанию, не подпись, не отправка клиенту и не техническое заключение.',
        submit?'Отправить на согласование':action==='approve'?'Подтвердить согласование':'Подтвердить возврат',submit?'confirm-submit':'confirm-'+action);
      const comment=e('textarea');comment.name='comment';comment.maxLength=500;comment.rows=4;comment.required=action==='reject';
      ds.form.append(field(action==='reject'?'Причина возврата (обязательно)':'Комментарий (необязательно)',comment));
      if(!submit)ds.form.append(e('p','control-warning','Если вы сами отправляли заявку, решение будет отмечено как самопроверка владельца.'));
      ds.form.addEventListener('submit',ev=>{ev.preventDefault();if(dialogState!==ds||ds.submitting)return;if((submit?!canSubmit():!canDecide())||loaded!==start){closeDialog();notice='Версия сметы или права изменились. Откройте карточку заново.';render();return;}
        const note=comment.value.trim();if(note.length>500||action==='reject'&&!note){fail(ds,'Укажите комментарий до 500 символов.');return;}
        if(typeof root.confirm!=='function'||!root.confirm((submit?'Отправить сохранённую смету':action==='approve'?'Согласовать сохранённую смету':'Вернуть смету на доработку')+' с отпечатком '+shortHash(a.currentHash)+'? Это только внутренняя запись.'))return;
        if((submit?!canSubmit():!canDecide())||loaded!==start){closeDialog();return;}
        const body={companyRevision:start.companyRevision,revision:start.revision,estimateHash:a.currentHash,comment:note};
        if(!submit){body.submissionId=a.submission.id;body.decision=action;}
        mutate(ds,{kind:submit?'submit':'decision'},body);
      });showDialog(ds);
    }
    function render(){
      if(!readable()){if(!live()||!demo&&!blocked)dispose();return;}
      const outer=e('div','project-control control-dashboard');outer.append(e('p',demo?'control-warning':'control-source',demo?'ДЕМОНСТРАЦИЯ · ручные этапы и согласование ниже вымышлены и недоступны для записи.':'Внутренний контроль проекта. Отметки не подтверждают безопасность, испытания, соответствие нормам или согласование заказчиком.'));
      if(notice){const n=e('p','control-warning',notice);n.setAttribute('role','status');outer.append(n);}
      if(!demo){
        const picker=select('project',[['','Выберите проект'],...projects.map(p=>[p.id,title(p)+(p.archived?' · архив':'')])],selected);picker.id='control-project';picker.disabled=busy||!listReady||!!dialogState;
        picker.addEventListener('change',()=>guard(()=>{if(picker.value)loadProject(picker.value);else{selected='';ready=false;loaded=null;render();}}));
        const refresh=btn('Обновить','refresh',refreshList);refresh.disabled=busy||!!dialogState;
        outer.append(append(e('div','panel control-toolbar'),field('Сохранённый проект',picker),refresh));
      }
      if(!loaded||!ready){outer.append(e('div','panel control-empty',busy?'Проверяем права и загружаем карточку…':'Карточка проекта не открыта.'));container.replaceChildren(outer);return;}
      const header=append(e('div','panel control-project'),e('h2','',title(loaded.project)),e('small','muted',(loaded.project.archived?'Архив · ':'')+'Версия карточки '+loaded.revision));
      if(loaded.project.contextChanged)header.append(e('p','control-warning','Контекст проекта изменён; сохраняется история того же ID. Исходный проект: '+[loaded.project.originalCode,loaded.project.originalName].filter(Boolean).join(' · ')+'.'));
      if(loaded.project.archived)header.append(e('p','control-warning','Архив: изменения этапов и согласование не выполняются.'));
      if(!demo&&!currentRevision())header.append(e('p','control-warning','Версия облачной сметы изменилась. Повторно откройте компанию перед изменениями.'));
      if(!demo){const actions=append(e('div','control-actions actions'),!loaded.project.archived&&typeof adapter.openProject==='function'?btn('Открыть смету','open-estimate',()=>adapter.openProject(selected)):null,!busy&&currentRevision()?btn('Скачать историю проекта JSON','download-history',downloadHistory):null);if(actions.childNodes.length)header.append(actions);header.append(e('p','muted','Контроль и согласования хранятся отдельно. Обычная JSON-копия сметы их не восстанавливает.'));}
      outer.append(header,computedPanel(),milestonePanel(),approvalPanel());container.replaceChildren(outer);
    }
    if(!live()){dispose();return Object.freeze({dispose,refresh:()=>{}});}
    if(!demo&&!readable()){container.replaceChildren(e('p','control-warning','Доступ к карточке проекта не подтверждён.'));return Object.freeze({dispose,refresh:()=>{}});}
    instances.add(dispose);
    if(demo){loaded=demoControl();ready=true;render();}
    else{try{api=apiFor();refreshList();}catch(_){notice='Карточка контроля недоступна.';render();}}
    return Object.freeze({dispose,refresh:()=>demo?render():refreshList(),isReady:()=>ready&&readable()});
  }
  function closeAll(){for(const f of [...instances])f();}
  const api=Object.freeze({mountWorkspace,closeAll,apiFor,signals,localDate,MILESTONES,STATUS,APPROVAL});
  root.SpecProjectControlUI=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
