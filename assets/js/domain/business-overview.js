
/* SpecFlow: scoped in-memory search and internal planned business report. */
(function(root,factory){
 'use strict';const api=factory(root);if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.SpecBusinessOverview=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
 'use strict';
 const STAGES=Object.freeze({draft:'Черновик',sent:'КП отправлено',won:'Заказ получен',lost:'Не состоялся'});
 const KINDS=Object.freeze({all:'Все',project:'Проекты',catalog:'Каталог',task:'Задачи',request:'Заявки',order:'Заказы'});
 const STATUSES=Object.freeze({todo:'К выполнению',in_progress:'В работе',done:'Выполнена',cancelled:'Отменён',draft:'Черновик',requested:'Запрошено',quoted:'Предложение получено',ordered:'Заказан',partial:'Частично получен',received:'Получен'});
 const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k),arr=v=>Array.isArray(v)?v:[],obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const ident=v=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\p{Cc}\p{Cf}\p{Cs}]/u.test(v);
 const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const localDate=()=>{const d=new Date();return [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 // Only allowlisted display fields are consulted. Redaction of recognizable
 // emails/phone patterns is additional protection, not general PII detection.
 const text=(v,max=250)=>typeof v==='string'?v.slice(0,max*2).normalize('NFKC').replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ').replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu,'[скрыто]').replace(/(?:\+\d[\d ()-]{8,}\d|\(\d{3,5}\)[\d -]{6,}\d)/g,'[скрыто]').trim().slice(0,max):'';
 const norm=v=>v.normalize('NFKC').toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/\s+/gu,' ').trim();
 const join=(...v)=>v.map(x=>text(x,160)).filter(Boolean).join(' · ').slice(0,350);
 const stage=p=>own(STAGES,p?.stage)?p.stage:'draft';
 const status=v=>own(STATUSES,v)?STATUSES[v]:'Статус неизвестен';
 const projectIndex=state=>{const m=new Map();for(const p of arr(state?.projects).slice(0,2000))if(obj(p)&&ident(p.id)&&!m.has(p.id))m.set(p.id,p);return m;};
 const kindList=['project','catalog','task','request','order'];
 const LIMIT={project:2000,catalog:20000,task:2000,request:1000,order:1000};
 function records(state,kind,projects){
  if(kind==='project')return [...projects.values()];
  if(kind==='catalog')return arr(state?.catalog);
  if(kind==='task')return arr(state?.execution?.tasks);
  return arr(state?.procurement?.[kind==='request'?'requests':'orders']);
 }
 function itemFor(kind,r,projects){
  if(!obj(r)||!ident(r.id))return null;
  let title='',subtitle='',projectId;
  if(kind==='project'){title=text(r.name)||'Новый проект';subtitle=join(r.code,STAGES[stage(r)]);projectId=r.id;}
  else if(kind==='catalog'){title=text(r.name)||'Компонент';subtitle=join(r.sku,r.brand,r.category);}
  else{
   if(!ident(r.projectId)||!projects.has(r.projectId))return null;projectId=r.projectId;
   const p=projects.get(projectId);
   if(kind==='task'){title=text(r.title)||'Задача';subtitle=join(p.code,p.name,status(r.status));}
   else{if(r.kind!==kind)return null;title=(kind==='request'?'Заявка ':'Заказ ')+(text(r.number,128)||'без номера');subtitle=join(r.supplier,p.code,p.name,status(r.status));}
  }
  return {kind,id:r.id,...(projectId?{projectId}:{}),title,subtitle};
 }
 function searchOptions(query,opts={}){
  const kind=own(KINDS,opts.kind)?opts.kind:'all',pageSize=Number.isSafeInteger(opts.pageSize)?Math.max(1,Math.min(50,opts.pageSize)):25;
  const requested=Number.isSafeInteger(opts.page)?Math.max(0,Math.min(30000,opts.page)):0;
  const q=typeof query==='string'?norm(text(query,128)):'',tokens=q.split(' ').filter(Boolean).slice(0,8);
  return {kind,pageSize,requested,tokens,valid:q.length>=2&&tokens.length>0&&q!=='[скрыто]'};
 }
 function visitKind(state,k,projects,visit){
  const raw=records(state,k,projects),seen=new Set();
  for(const r of raw.slice(0,LIMIT[k])){
   const item=itemFor(k,r,projects);if(!item||seen.has(item.id))continue;seen.add(item.id);
   visit(item,norm(item.title+' '+item.subtitle));
  }
  return raw.length>LIMIT[k];
 }
 function searchResult(matches,opts,partial){
  const {pageSize,requested}=opts,total=matches.length,pages=Math.ceil(total/pageSize),page=pages?Math.min(requested,pages-1):0;
  return {items:matches.slice(page*pageSize,(page+1)*pageSize),total,page,pageSize,pages,partial};
 }
 function search(state,query,opts={}){
  const o=searchOptions(query,opts),matches=[];let partial=arr(state?.projects).length>LIMIT.project;
  if(o.valid){const projects=projectIndex(state);for(const k of o.kind==='all'?kindList:[o.kind]){
   const clipped=visitKind(state,k,projects,(item,hay)=>{if(o.tokens.every(t=>hay.includes(t)))matches.push(item);});
   if(clipped)partial=true;
  }}
  return searchResult(matches,o,partial);
 }
 // A generation token is an optimization hint from the same authorized
 // application mount. Never reuse results without a valid explicit token.
 const tokenOK=v=>Number.isSafeInteger(v)&&v>=0||typeof v==='string'&&v.length>0&&v.length<=256;
 function cacheKind(state,k,projects){
  const entries=[];const partial=visitKind(state,k,projects,(item,hay)=>entries.push({item,hay}));
  return {entries,partial};
 }
 function filters(opts={}){
  const asOf=opts.asOf===undefined?localDate():opts.asOf,from=opts.from??'',to=opts.to??'',selected=opts.stage??'all';
  if(!day(asOf)||(from!==''&&!day(from))||(to!==''&&!day(to))||(from&&to&&from>to)||(selected!=='all'&&!own(STAGES,selected)))throw Error('Проверьте даты и стадию отчёта.');
  return {asOf,from,to,stage:selected,dateBasis:'project_created_utc',snapshot:'current'};
 }
 function report(state,opts={}){
  const f=filters(opts),metrics=opts.metrics||root.SpecDashboardMetrics||
    (typeof module==='object'&&module.exports?require('./dashboard-metrics.js'):null);
  if(typeof metrics?.computeStats!=='function')throw Error('Модуль расчёта отчёта недоступен.');
  const projectMap=projectIndex(state),selected=[],ids=new Set();let missingDate=0;
  for(const p of projectMap.values()){
   if(f.stage!=='all'&&stage(p)!==f.stage)continue;
   const created=typeof p.createdAt==='string'&&Number.isFinite(Date.parse(p.createdAt))?new Date(p.createdAt).toISOString().slice(0,10):'';
   if((f.from||f.to)&&!day(created)){missingDate++;continue;}
   if(f.from&&created<f.from||f.to&&created>f.to)continue;selected.push(p);ids.add(p.id);
  }
  const onlyCurrent=(rows,cap)=>arr(rows).slice(0,cap).filter(x=>obj(x)&&ids.has(x.projectId));
  const snapshot={projects:selected,active:ids.has(state?.active)?state.active:'',
    ...(Array.isArray(state?.procurement?.orders)?{procurement:{orders:onlyCurrent(state.procurement.orders,1000)}}:{}),
    ...(Array.isArray(state?.execution?.tasks)?{execution:{tasks:onlyCurrent(state.execution.tasks,2000)}}:{})};
  const calculate=opts.calculate||root.SpecCalc?.calculate||(typeof module==='object'&&module.exports?require('./calc.js').calculate:undefined);
  const procurement=opts.procurementModel||root.SpecProcurement||(typeof module==='object'&&module.exports?require('./procurement.js'):undefined);
  const execution=opts.executionModel||root.SpecExecution||(typeof module==='object'&&module.exports?require('./execution.js'):undefined);
  const s=metrics.computeStats(snapshot,{asOf:f.asOf,calculate,procurementCalculate:procurement?.calculate,delivery:procurement?.delivery,executionModel:execution});
  const financial=v=>({projectCount:v.projectCount,pricedProjects:v.pricedProjects,unknownEstimate:v.unknownEstimate,invalidEstimate:v.invalidEstimate,netCents:v.netCents,costCents:v.costCents,markupCents:v.markupCents});
  const p=s.procurement,t=s.execution,d=s.delivery;
  return {filters:f,projectCount:s.projectCount,missingDate,partial:projectMap.size!==arr(state?.projects).length||arr(state?.procurement?.orders).length>1000||arr(state?.execution?.tasks).length>2000,
   stages:Object.keys(STAGES).filter(k=>f.stage==='all'||f.stage===k).map(k=>({stage:k,label:STAGES[k],...financial(s.stageFinancial[k])})),
   procurement:{state:p.state,orderCount:p.orderCount,invalidOrders:p.invalidOrders,committedNetCents:p.committedNetCents,receivedNetCents:p.receivedNetCents,pendingNetCents:p.pendingNetCents,overdueOrders:d.overdueOrders,overdueLines:d.overdueLines,unknownDateLines:d.unknownDateLines,deliveryState:d.state},
   execution:{state:t.state,open:t.open,overdue:t.overdue,dueToday:t.dueToday,withoutDeadline:t.withoutDeadline}};
 }
 function rub(cents){if(typeof cents!=='string'||! /^-?\d{1,32}$/.test(cents))return '—';const v=BigInt(cents),a=v<0n?-v:v;return (v<0n?'−':'')+String(a/100n).replace(/\B(?=(\d{3})+(?!\d))/g,' ')+','+String(a%100n).padStart(2,'0')+' ₽';}
 function csvCell(v){
  let s=String(v??'');const n=s.normalize('NFKC').replace(/^[\s\p{Cc}\p{Cf}]+/u,'');if(/^[=+\-@\u2212]/u.test(n)||/^0\d+$/.test(n))s="'"+s;
  return '"'+s.replace(/"/g,'""')+'"';
 }
 function csvMoney(v){if(typeof v!=='string'||! /^-?\d{1,32}$/.test(v))return '';const n=BigInt(v),a=n<0n?-n:n;return (n<0n?'-':'')+String(a/100n)+','+String(a%100n).padStart(2,'0');}
 const stateName=v=>({loaded:'Данные доступны',partial:'Частичные данные',unknown:'Нет данных'}[v]||'Нет данных');
 function reportCsv(r,{demo=false}={}){
  const f=r.filters,rows=[['SpecFlow — внутренний отчёт'+(demo?' · ДЕМО (вымышленные данные)':'')],['Текущее состояние, не бухгалтерский отчёт и не фактическая прибыль'],['Дата создания проектов (UTC), с',f.from||'Без ограничения','по',f.to||'Без ограничения'],['Стадия',f.stage==='all'?'Все':STAGES[f.stage]],['Просрочка на дату',f.asOf],['Проектов без даты, исключено',r.missingDate],['Ограничение объёма данных',r.partial?'Да':'Нет'],[],['Стадия','Проектов','Оценено','Не оценено','Оценка без НДС, ₽','Плановая себестоимость, ₽','Плановая наценка, ₽']];
  for(const s of r.stages)rows.push([s.label,s.projectCount,s.pricedProjects,s.unknownEstimate,csvMoney(s.netCents),csvMoney(s.costCents),csvMoney(s.markupCents)]);
  rows.push([],['Закупки (по выбранным проектам; не оплаченные суммы)'],['Покрытие',stateName(r.procurement.state)],['Заказано без НДС, ₽',csvMoney(r.procurement.committedNetCents)],['Получено без НДС, ₽',csvMoney(r.procurement.receivedNetCents)],['Осталось получить без НДС, ₽',csvMoney(r.procurement.pendingNetCents)],['Просрочено заказов',r.procurement.overdueOrders],['Просрочено позиций',r.procurement.overdueLines],['Ошибочных заказов',r.procurement.invalidOrders],[],['Задачи (по выбранным проектам)'],['Покрытие',stateName(r.execution.state)],['Открыто',r.execution.open],['Просрочено',r.execution.overdue],['Срок сегодня',r.execution.dueToday],['Без срока',r.execution.withoutDeadline]);
  return '\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
 }
 const instances=new Set();
 function mount(container,a={}){
  if(!container||typeof a.getState!=='function'||typeof a.getContext!=='function'||typeof a.isCurrent!=='function')throw Error('Нет контекста рабочего пространства.');
  const doc=container.ownerDocument||root.document,mode=a.mode==='report'?'report':'search',first=a.getContext()||{};
  const scope=c=>JSON.stringify([c.mode,c.companyId||'',c.role||'']),initial=scope(first);
  let disposed=false,q='',kind='all',page=0,stageFilter='all',from='',to='',asOf=day(a.getAsOf?.())?a.getAsOf():localDate(),notice='',urls=new Set();
  const authorized=c=>['local','demo'].includes(c.mode)||c.mode==='cloud'&&ident(c.companyId)&&['owner','editor','viewer'].includes(c.role);
  const live=()=>!disposed&&container.isConnected!==false&&a.isCurrent()===true&&authorized(a.getContext()||{})&&scope(a.getContext()||{})===initial;
  const el=(tag,cls='',value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
  const add=(n,...children)=>{n.append(...children.filter(Boolean));return n;};
  const button=(label,action,fn)=>{const b=el('button','btn',label);b.type='button';b.dataset.businessAction=action;b.addEventListener('click',()=>guard(fn));return b;};
  const field=(label,n)=>add(el('label','field'),el('span','',label),n);
  const inp=(type,value,name)=>{const n=el('input');n.type=type;n.value=value;n.name=name;return n;};
  const select=(choices,value,name)=>{const n=el('select');n.name=name;for(const [v,label]of Object.entries(choices)){const o=el('option','',label);o.value=v;n.append(o);}n.value=value;return n;};
  const panel=(title)=>add(el('section','panel'),el('h2','',title));
  const pair=(label,value)=>add(el('div','sum-line'),el('span','',label),el('strong','',value??'—'));
  const readyState=()=>a.getState()||{};
  // This cache belongs to this mount alone. It contains only sanitized result
  // DTOs and normalized display strings, never raw project or private fields.
  // Lazy per-kind indexing avoids scanning 20k catalog rows for a task query.
  let indexToken,projectClipped=false;const indexes=new Map();
  function clearIndex(){indexToken=undefined;projectClipped=false;indexes.clear();}
  function stateToken(){try{const v=a.getStateToken?.();return tokenOK(v)?v:undefined;}catch{return undefined;}}
  function cachedSearch(query,opts={}){
   const o=searchOptions(query,opts),token=stateToken();
   if(token===undefined){clearIndex();return search(readyState(),query,opts);}
   if(token!==indexToken){clearIndex();indexToken=token;}
   if(!o.valid)return search(readyState(),query,opts);
   const kinds=o.kind==='all'?kindList:[o.kind],missing=kinds.filter(k=>!indexes.has(k));
   if(missing.length){
    const state=readyState(),projects=projectIndex(state);
    projectClipped=arr(state?.projects).length>LIMIT.project;
    for(const k of missing)indexes.set(k,cacheKind(state,k,projects));
    if(!live()||stateToken()!==token){clearIndex();return live()?search(readyState(),query,opts):searchResult([],o,false);}
   }
   const matches=[];let partial=projectClipped;
   for(const k of kinds){const index=indexes.get(k);if(index.partial)partial=true;for(const {item,hay} of index.entries)if(o.tokens.every(t=>hay.includes(t)))matches.push(item);}
   return searchResult(matches,o,partial);
  }

  function dispose(){if(disposed)return;disposed=true;clearIndex();for(const u of urls)try{root.URL.revokeObjectURL(u);}catch{}urls.clear();container.replaceChildren();instances.delete(dispose);}
  function guard(fn){if(!live()){dispose();return;}try{fn();}catch(e){notice=e?.message||'Не удалось выполнить действие.';render();}}
  const callbacks={project:'openProject',catalog:'openCatalog',task:'openTask',request:'openRequest',order:'openOrder'};
  function open(item){
   const state=readyState(),idx=projectIndex(state),record=records(state,item.kind,idx).slice(0,LIMIT[item.kind]).find(x=>x?.id===item.id);
   const current=itemFor(item.kind,record,idx);if(!current||current.projectId!==item.projectId){notice='Запись больше недоступна.';render();return;}
   if(typeof a[callbacks[item.kind]]==='function')a[callbacks[item.kind]](item.id,item.projectId);
  }
  function searchPanel(){
   const p=panel('Поиск по рабочему пространству'),input=inp('search',q,'business-query');input.placeholder='Название, код, артикул, номер';input.maxLength=128;
   const category=select(KINDS,kind,'business-kind');
   const submit=button('Найти','search',()=>{q=input.value.slice(0,128);kind=category.value;page=0;notice='';render();});
   input.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();guard(()=>{q=input.value.slice(0,128);kind=category.value;page=0;notice='';render();});}});
   category.addEventListener('change',()=>guard(()=>{q=input.value.slice(0,128);kind=category.value;page=0;render();}));
   p.append(add(el('div','form-grid'),field('Поисковый запрос (от 2 символов)',input),field('Раздел',category)),add(el('div','actions'),submit),el('p','muted','Только текущие проекты и связанные задачи/закупки, а также каталог. Досье, финансы, контакты, описания и архивные проекты не участвуют.'));
   const r=cachedSearch(q,{kind,page,pageSize:25});page=r.page;
   if(q.trim().length<2){p.append(el('p','muted','Введите минимум 2 символа.'));return p;}
   p.append(el('p','muted','Найдено: '+r.total+(r.partial?' · достигнут предел поиска':'')));
   for(const item of r.items){const row=add(el('article','panel project-card'),el('small','muted',KINDS[item.kind]),el('h3','',item.title),el('p','muted',item.subtitle));if(typeof a[callbacks[item.kind]]==='function')row.append(button('Открыть','open-'+item.kind,()=>open(item)));p.append(row);}
   if(!r.items.length)p.append(el('p','empty','Ничего не найдено.'));
   if(r.pages>1){const prev=button('Назад','previous',()=>{page--;render();}),next=button('Далее','next',()=>{page++;render();});prev.disabled=page===0;next.disabled=page+1>=r.pages;p.append(add(el('div','actions'),prev,el('span','muted','Стр. '+(page+1)+' из '+r.pages),next));}
   return p;
  }
  const buildReport=()=>report(readyState(),{stage:stageFilter,asOf,from,to});
  function download(){
   if(!live())return;const r=buildReport();if(!live())return;
   const url=root.URL.createObjectURL(new Blob([reportCsv(r,{demo:first.mode==='demo'})],{type:'text/csv;charset=utf-8'}));urls.add(url);
   const link=el('a');link.href=url;link.download=(first.mode==='demo'?'DEMO-':'')+'SpecFlow-внутренний-отчёт-'+r.filters.asOf+'.csv';doc.body.append(link);
   try{if(live())link.click();}finally{link.remove();root.setTimeout(()=>{if(urls.delete(url))root.URL.revokeObjectURL(url);},1000);}
  }
  function reportPanel(){
   const r=buildReport(),p=panel('Внутренний отчёт по проектам'),stage=select({all:'Все стадии',...STAGES},stageFilter,'business-stage'),aFrom=inp('date',from,'business-from'),aTo=inp('date',to,'business-to'),today=inp('date',asOf,'business-asof');
   p.append(el('p','muted','Текущее состояние выбранных проектов. Даты фильтруют дату создания проекта (UTC), не платежи или историю. Просрочка оценивается на указанную дату.'),add(el('div','form-grid'),field('Стадия',stage),field('Создан с',aFrom),field('Создан по',aTo),field('Просрочка на дату',today)),add(el('div','actions'),button('Применить','apply-report',()=>{const f=filters({stage:stage.value,from:aFrom.value,to:aTo.value,asOf:today.value});stageFilter=f.stage;from=f.from;to=f.to;asOf=f.asOf;notice='';render();}),button('Скачать внутренний CSV','download-report',download)));
   p.append(el('p','muted','Проектов: '+r.projectCount+(r.missingDate?' · исключено без даты: '+r.missingDate:'')+(r.partial?' · данные ограничены по объёму':'')+'. Оценки без НДС; плановая наценка не является фактической прибылью.'));
   for(const s of r.stages)p.append(add(el('article','panel'),el('h3','',s.label),pair('Проектов / оценено',s.projectCount+' / '+s.pricedProjects),pair('Без полной оценки',s.unknownEstimate),pair('Цена без НДС',rub(s.netCents)),pair('Плановая себестоимость',rub(s.costCents)),pair('Плановая наценка',rub(s.markupCents))));
   const pr=r.procurement;const qp=panel('Закупочные обязательства · без НДС');
   qp.append(el('p','muted',pr.state==='unknown'?'Нет подтверждённых данных.':pr.state==='partial'?'Часть заказов исключена из-за ошибок.':'Заказано, получено и ожидается — не денежные платежи.'),pair('Заказано',rub(pr.committedNetCents)),pair('Получено',rub(pr.receivedNetCents)),pair('Осталось получить',rub(pr.pendingNetCents)),pair('Просрочено заказов',pr.overdueOrders),pair('Просрочено позиций',pr.overdueLines),pair('Без срока поставки',pr.unknownDateLines));
   const t=r.execution,task=panel('Исполнение');task.append(pair('Открыто задач',t.open),pair('Просрочено',t.overdue),pair('Срок сегодня',t.dueToday),pair('Без срока',t.withoutDeadline));p.append(qp,task);return p;
  }
  function render(){if(!live()){dispose();return;}const shell=el('div','business-overview');if(first.mode==='demo')shell.append(el('p','note warn','ДЕМО · вымышленные данные.'));shell.append(el('p','muted','Внутренний обзор текущего рабочего пространства.'));if(notice)shell.append(el('p','note warn',notice));try{shell.append(mode==='report'?reportPanel():searchPanel());}catch(e){shell.append(el('p','note warn',e?.message||'Данные недоступны.'));}if(!live()){dispose();return;}container.replaceChildren(shell);}
  function refresh(){clearIndex();render();}
  instances.add(dispose);render();return Object.freeze({dispose,refresh});
 }
 function closeAll(){for(const f of [...instances])f();}
 return Object.freeze({search,report,reportCsv,csvCell,mount,closeAll,STAGES,KINDS,localDate});
});
