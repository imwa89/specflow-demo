
/* SpecFlow owner-only financial ledger UI. Separate from ordinary shared
 * workspace and backup. No banking integration, storage, print or external
 * communication. Local mode uses exclusively synthetic, immutable examples. */
(function(root){
  'use strict';
  const TYPES=Object.freeze({expense:'Фактические затраты',client_payment:'Оплата от заказчика',supplier_payment:'Оплата поставщику',other_payment:'Прочий исходящий платёж'});
  const CATEGORIES=Object.freeze({materials:'Материалы',labor:'Труд',services:'Услуги',logistics:'Логистика',overhead:'Накладные',other:'Прочее'});
  const BASES=Object.freeze({unknown:'НДС неизвестен',none:'Без НДС',gross:'Сумма включает НДС',net:'Сумма без НДС'});
  const instances=new Set();
  const text=v=>typeof v==='string'?v:'';
  const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const ident=v=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\x00-\x1f\x7f]/u.test(v);
  const revision=v=>Number.isSafeInteger(v)&&v>=0;
  const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number(s.slice(0,4))>=1900&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
  function localDate(now=new Date()){const pad=n=>String(n).padStart(2,'0');return String(now.getFullYear()).padStart(4,'0')+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());}
  const humanDay=s=>validDay(s)?new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(s+'T00:00:00Z')):'—';
  function money(cents){
    if(cents===null||cents===undefined||!Number.isSafeInteger(cents))return '—';
    const value=BigInt(cents),abs=value<0n?-value:value;
    return (value<0n?'−':'')+new Intl.NumberFormat('ru-RU').format(abs/100n)+','+String(abs%100n).padStart(2,'0')+' ₽';
  }
  const msg=code=>({401:'Сеанс доступа истёк.',403:'Финансовый журнал доступен только владельцу компании.',404:'Сохранённый проект или журнал не найден.',409:'Журнал или версия компании изменились. Обновите данные перед новой записью.',413:'Превышен допустимый размер данных.',429:'Слишком много запросов. Попробуйте позже.',503:'Финансовый модуль пока недоступен.'}[code]||'Операция не подтверждена сервером.');
  const uuid=()=>{if(typeof root.crypto?.randomUUID==='function')return root.crypto.randomUUID();throw Error('Безопасный идентификатор операции недоступен.');};
  function apiFor(){throw Error('Облачный журнал недоступен в автономном демо.');}
  function synthetic(model){
    const p={id:'finance-demo',name:'Демо · шкаф вентиляции',code:'DEMO-01',rows:[{id:'sample1',name:'Комплектующие (пример)',qty:3,price:16000,discount:0}],labor:[{id:'sample2',name:'Монтаж (пример)',hours:8,rate:1500}],assemblies:[],overheadPct:10,markupPct:20,vatPct:0};
    let l=model.createLedger(p.id),seq=0;
    const add=(type,amount,date,vatBasis='none',vatRateBps=null,category='')=>{l=model.appendEntry(l,{type,category,date,currency:'RUB',amountCents:amount,vatBasis,vatRateBps,reference:'ДЕМО',note:'Вымышленная запись',orderId:'',orderLineId:''},{id:'sample-'+(++seq),actorId:'synthetic-owner',createdAt:'2026-01-15T12:00:0'+seq+'.000Z'},l.revision);};
    add('expense',2400000,'2026-01-10','none',null,'materials');add('expense',800000,'2026-01-12','unknown',null,'labor');add('client_payment',3500000,'2026-01-11');add('supplier_payment',1200000,'2026-01-13');
    return {project:p,ledger:l};
  }
  function mountWorkspace(container,adapter={}){
    const model=root.SpecFinance;if(!model||!container||typeof container.replaceChildren!=='function')throw Error('Финансовый модуль недоступен.');
    const doc=container.ownerDocument||root.document,ctx0=adapter.context||{};
    const context=()=>typeof adapter.getContext==='function'?adapter.getContext()||{}:ctx0;
    const demo=context().mode==='local'||context().mode==='demo';
    const cloud=!demo&&context().mode==='cloud', companyId=cloud?context().companyId:'',expectedUser=cloud?context().memberId:'';
    const owner=()=>cloud&&ident(expectedUser)&&context().memberId===expectedUser&&context().role==='owner'&&context().companyId===companyId;
    const downloadUrls=new Set();
    let disposed=false,blocked=false,busy=false,ready=false,listReady=false,listRevision=null,loaded=null,projects=[],selected='',notice='',range={from:'',to:''},page=0,controller=null,seq=0,dialogState=null,pendingUnknown=false;
    const live=()=>!disposed&&container.isConnected!==false&&(typeof adapter.isCurrent!=='function'||adapter.isCurrent()===true);
    const readable=()=>live()&&!blocked&&(demo||owner());
    const canWrite=()=>readable()&&!demo&&owner()&&ready&&!busy&&!pendingUnknown&&loaded&&revision(loaded.companyRevision)&&loaded.companyRevision===context().companyRevision;
    const canDownload=()=>readable()&&!demo&&owner()&&ready&&!busy&&!dialogState&&!pendingUnknown&&!!loaded&&revision(loaded.companyRevision)&&loaded.companyRevision===context().companyRevision;
    const e=(tag,cls='',value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
    const append=(el,...nodes)=>{el.append(...nodes.filter(Boolean));return el;};
    const btn=(label,action,fn,kind='',data={})=>{const b=e('button','btn '+kind,label);b.type='button';b.dataset.financeAction=action;for(const [k,v] of Object.entries(data))b.dataset[k]=String(v);b.addEventListener('click',()=>guard(fn));return b;};
    const field=(label,node)=>append(e('label','field'),e('span','',label),node);
    const input=(name,value='',type='text')=>{const n=e('input');n.name=name;n.type=type;n.value=text(value);return n;};
    const option=(value,label)=>{const n=e('option','',label);n.value=value;return n;};
    const select=(name,choices,value)=>{const n=e('select');n.name=name;for(const [v,l] of choices)n.append(option(v,l));n.value=value;return n;};
    const metric=(label,value,note='')=>append(e('article','metric finance-card'),e('span','',label),e('strong','metric-value finance-amount',money(value)),note?e('small','muted',note):null);
    const panel=(title,desc='')=>append(e('section','panel finance-section'),append(e('div','panel-head'),e('h2','',title)),desc?e('p','muted',desc):null);
    const amountLine=(label,value)=>append(e('div','finance-value-line'),e('span','',label),e('strong','finance-amount',money(value)));
    const refTitle=x=>[x.code,x.name].filter(Boolean).join(' · ');
    const today=()=>{const v=adapter.getAsOf?.();return validDay(v)?v:localDate();};
    function guard(fn){
      if(!readable()){if(!live()||cloud&&!owner())dispose();return;}
      try{const p=fn();if(p&&typeof p.catch==='function')p.catch(err=>{if(readable()){notice=err?.message||'Операция не подтверждена.';render();}});}catch(err){notice=err?.message||'Операция не подтверждена.';render();}
    }
    function closeDialog(force=false){
      const d=dialogState;if(!d)return;
      if(d.submitting&&!force)return;
      dialogState=null;if(d.uncertain&&!force){pendingUnknown=true;notice='Результат операции не подтверждён. Перед новой записью обновите журнал и проверьте историю.';}
      try{d.node.returnValue='cancel';if(d.node.open)d.node.close('cancel');d.node.remove();}catch(_){}
    }
    function releaseDownload(url){if(downloadUrls.delete(url)){try{root.URL.revokeObjectURL(url);}catch(_){}}}
    function releaseDownloads(){for(const url of [...downloadUrls])releaseDownload(url);}
    function dispose(){
      if(disposed)return;disposed=true;seq++;controller?.abort();controller=null;closeDialog(true);releaseDownloads();loaded=null;projects=[];container.replaceChildren();instances.delete(dispose);
    }
    function revoke(){
      blocked=true;seq++;controller?.abort();controller=null;closeDialog(true);releaseDownloads();loaded=null;projects=[];ready=false;listReady=false;container.replaceChildren(e('p','finance-warning','Доступ к финансовому журналу не подтверждён. Откройте кабинет компании повторно.'));adapter.onAccessLost?.();
    }
    function signal(){
      controller?.abort();controller=typeof AbortController==='function'?new AbortController():null;return controller?.signal;
    }
    function valid(seqNo,id){return readable()&&seq===seqNo&&selected===id;}
    function setupError(err,{project=false}={}){
      if([401,403].includes(err?.status)||!project&&err?.status===404){revoke();return;}
      notice=err?.status===404?'Этот проект ещё не сохранён в облаке или недоступен.':err?.message||'Не удалось открыть журнал.';
      ready=false;loaded=null;render();
    }
    let api;
    function projectMetadata(p){
      const name=p.originalName===undefined?null:p.originalName,code=p.originalCode===undefined?null:p.originalCode,changed=p.contextChanged===undefined?false:p.contextChanged;
      if(name!==null&&(typeof name!=='string'||name.length>4000)||code!==null&&(typeof code!=='string'||code.length>128)||typeof changed!=='boolean'||changed&&(p.archived||name===null||code===null))throw Error('Некорректная история связи финансового проекта.');
      return {id:p.id,name:p.name,code:p.code,archived:p.archived,originalName:name,originalCode:code,contextChanged:changed};
    }
    function parseProjects(value){
      if(!record(value)||!revision(value.companyRevision)||!Array.isArray(value.projects)||value.projects.length>7000)throw Error('Некорректный список финансовых проектов.');
      const seen=new Set(),rows=value.projects.map(p=>{
        if(!record(p)||!ident(p.id)||seen.has(p.id)||typeof p.name!=='string'||p.name.length>4000||typeof p.code!=='string'||p.code.length>128||typeof p.archived!=='boolean'||!revision(p.revision))throw Error('Некорректный список финансовых проектов.');
        seen.add(p.id);return {...projectMetadata(p),revision:p.revision};
      });return {revision:value.companyRevision,rows};
    }
    function parseLedger(value,id){
      if(!record(value)||!record(value.project)||value.project.id!==id||typeof value.project.name!=='string'||value.project.name.length>4000||typeof value.project.code!=='string'||value.project.code.length>128||typeof value.project.archived!=='boolean'||!revision(value.companyRevision))throw Error('Сервер вернул неполные данные проекта.');
      const ledger=model.normalizeLedger(value.ledger);if(ledger.projectId!==id)throw Error('Журнал относится к другому проекту.');
      return {project:projectMetadata(value.project),ledger,companyRevision:value.companyRevision};
    }
    async function loadProject(id,{keepNotice=false}={}){
      if(!readable()||demo||!listReady||!projects.some(p=>p.id===id)||dialogState?.submitting)return;
      closeDialog();selected=id;ready=false;loaded=null;busy=true;page=0;if(!keepNotice)notice='';render();
      const seqNo=++seq,sig=signal();
      try{
        const data=await api.get(id,sig);
        if(!valid(seqNo,id)){if(!live())dispose();return;}
        loaded=parseLedger(data,id);ready=true;pendingUnknown=false;
        if(loaded.companyRevision!==context().companyRevision)notice='Облачная смета изменилась. План и закупки из текущей вкладки не используются; для новых финансовых записей заново откройте компанию.';
      }catch(err){
        if(!valid(seqNo,id)||err?.name==='AbortError')return;
        setupError(err,{project:true});
      }finally{if(valid(seqNo,id)){busy=false;render();}}
    }
    async function loadList(){
      if(!readable()||demo||dialogState?.submitting)return;
      closeDialog();const preferred=selected||context().projectId;ready=false;listReady=false;loaded=null;projects=[];busy=true;notice='';render();
      const seqNo=++seq,sig=signal();
      try{
        const response=await api.list(sig);if(!readable()||seqNo!==seq){if(!live())dispose();return;}
        const parsed=parseProjects(response);projects=parsed.rows;listRevision=parsed.revision;listReady=true;busy=false;
        if(preferred&&projects.some(p=>p.id===preferred)){await loadProject(preferred);return;}
        selected='';notice=preferred?'Текущий проект пока не найден среди сохранённых финансовых проектов. Сохраните его в облаке или выберите другой проект.':'Выберите сохранённый проект.';
      }catch(err){if(!readable()||seqNo!==seq||err?.name==='AbortError')return;setupError(err);}
      finally{if(readable()&&seqNo===seq){busy=false;render();}}
    }
    async function downloadLedger(){
      if(!canDownload())return;
      const projectId=selected,expectedCompanyRevision=loaded.companyRevision;
      if(typeof root.confirm!=='function'||!root.confirm('Скачать конфиденциальный финансовый журнал проекта «'+refTitle(loaded.project)+'»? JSON содержит все записи и исправления, суммы и идентификаторы авторов. Храните файл в защищённом месте. Это копия истории, не полный бэкап компании и не средство автоматического восстановления.'))return;
      if(!canDownload()||selected!==projectId||loaded.companyRevision!==expectedCompanyRevision)return;
      const seqNo=++seq,sig=signal();busy=true;notice='Проверяем права и актуальность журнала перед скачиванием…';render();
      let url=null,link=null;
      try{
        const data=await api.get(projectId,sig);
        if(!valid(seqNo,projectId)){if(!live()||!owner())dispose();return;}
        const fresh=parseLedger(data,projectId);
        if(fresh.companyRevision!==expectedCompanyRevision||fresh.companyRevision!==context().companyRevision){ready=false;loaded=null;notice='Версия компании изменилась. Откройте её заново и скачайте журнал ещё раз.';return;}
        // Export only the current individually authorized ledger. No shared
        // workspace data, credentials, capability tokens or public URL.
        const payload={format:'specflow-finance-ledger',version:1,exportedAt:new Date().toISOString(),companyId,companyRevision:fresh.companyRevision,project:fresh.project,ledger:fresh.ledger};
        if(!valid(seqNo,projectId)||context().companyRevision!==fresh.companyRevision)return;
        if(typeof root.Blob!=='function'||typeof root.URL?.createObjectURL!=='function')throw Error('Скачивание файла недоступно в этом браузере.');
        url=root.URL.createObjectURL(new root.Blob([JSON.stringify(payload,null,2)],{type:'application/json;charset=utf-8'}));downloadUrls.add(url);
        link=doc.createElement('a');link.href=url;
        const safeCode=text(fresh.project.code).normalize('NFKC').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);
        link.download='specflow-finance'+(safeCode?'-'+safeCode:'')+'.json';
        if(!valid(seqNo,projectId)||context().companyRevision!==fresh.companyRevision){releaseDownload(url);return;}
        doc.body.append(link);link.click();link.remove();link=null;
        if(typeof root.setTimeout==='function')root.setTimeout(()=>releaseDownload(url),1500);else releaseDownload(url);
        loaded=fresh;notice='JSON-копия журнала сформирована в браузере. Проверьте скачивание и храните файл отдельно в защищённом месте.';
      }catch(err){
        if(!valid(seqNo,projectId)||err?.name==='AbortError'){if(!live()||!owner())dispose();return;}
        if([401,403].includes(err?.status)){revoke();return;}
        if(err?.status===404){ready=false;loaded=null;}
        notice=err?.message||'Не удалось скачать журнал.';
        if(url)releaseDownload(url);
      }finally{
        try{link?.remove();}catch(_){}
        if(valid(seqNo,projectId)){busy=false;render();}
      }
    }
    function estimateAndOrders(p){
      if(demo)return {project:p,orders:undefined,estimateAvailable:true};
      const current=loaded&&loaded.companyRevision===context().companyRevision;
      let plan=null,orders;
      if(current){
        if(!p.archived&&typeof adapter.getProject==='function'){const q=adapter.getProject(p.id);if(q?.id===p.id)plan=q;}
        if(typeof adapter.getOrders==='function'){const all=adapter.getOrders(p.id);if(Array.isArray(all))orders=all.filter(o=>o?.projectId===p.id);}
      }
      return {project:plan||{id:p.id},orders,estimateAvailable:!!plan};
    }
    function summary(){
      const p=loaded.project,l=loaded.ledger,{project,orders,estimateAvailable}=estimateAndOrders(p);
      const opts={from:range.from,to:range.to,orders,calculateEstimate:estimateAvailable?(adapter.calculateEstimate||root.SpecCalc?.calculate):()=>({valid:false}),calculateOrder:adapter.calculateOrder||root.SpecProcurement?.calculate};
      return model.summarize(project,l,opts);
    }
    function financialPanel(s){
      const p=panel('План и факт по проекту','Сопоставление всей текущей сметы и зафиксированных затрат за всё время; не прибыль или налоговый расчёт.');
      const plan=s.planned||{},exp=s.lifetime.expense,comparison=s.comparison;
      const cards=append(e('div','cards finance-plan-fact'),
        metric('Плановая цена без НДС',plan.netCents,'Текущая смета'),metric('Плановая себестоимость',plan.costCents,'Текущая смета'),
        metric('Фактические затраты без НДС',exp.count?exp.netCents:null,exp.unknownVatCount?'НДС не установлен у части записей':exp.count?'За всё время':'Нет записей о затратах'),
        metric('Отклонение: план минус факт',comparison.differenceCents,'Не включает оплаты и обязательства по заказам'));
      p.append(cards);
      if(!plan.valid||plan.complete===false)p.append(e('p','finance-warning',loaded.project.archived?'Проект в архиве. Смета и сопоставление недоступны.':plan.error||'Смета недоступна или содержит незаполненные цены.'));
      if(comparison.reason==='unknown_vat')p.append(e('p','finance-warning','Сопоставление без НДС недоступно: у части затрат неизвестен НДС.'));
      else if(comparison.reason==='no_expenses')p.append(e('p','muted','Сопоставление появится после внесения фактических затрат. Отсутствие записей не означает отсутствие расходов.'));
      if(plan.complete===false&&plan.indicative)p.append(e('p','muted','Неполная смета, только ориентир: оценочная цена без НДС '+money(plan.indicative.netCents)+'. Не используется для сопоставления.'));
      if(!demo&&plan.valid)p.append(e('p','muted','План взят из открытой в этой вкладке сметы (может содержать несохранённые изменения).'));
      return p;
    }
    function cashPanel(s){
      const p=panel('Движение денег за период','Только вручную записанные поступления и выплаты. Не банковский остаток и не прибыль.'),c=s.actual.cash;
      p.append(append(e('div','cards finance-cashflow'),metric('Получено от заказчика',c.clientReceivedCents,c.clientPaymentCount+' записей'),metric('Оплачено поставщикам',c.supplierPaidCents,c.supplierPaymentCount+' записей'),metric('Прочие исходящие',c.otherPaidCents,c.otherPaymentCount+' записей'),metric('Чистое движение',c.netMovementCents,'Поступления минус выплаты')));
      return p;
    }
    function expensePanel(s){
      const p=panel('Зафиксированные затраты за период','Суммы затрат не складываются с выплатами. Одна хозяйственная операция может иметь запись о затратах и отдельную запись об оплате.');
      const x=s.actual.expense;p.append(append(e('div','cards finance-summary'),metric('Затраты по указанным суммам',x.count?x.grossCents:null,x.count?'С НДС / неизвестный НДС включён':'Нет записей о затратах'),metric('Затраты без НДС',x.count?x.netCents:null),metric('НДС по затратам',x.count?x.vatCents:null,x.unknownVatCount?'Есть записи с неизвестным НДС':'')));
      if(x.unknownVatCount)p.append(e('p','finance-warning','НДС неизвестен у '+x.unknownVatCount+' записей. Суммы без НДС и НДС не показываются как полный итог.'));
      const list=e('div','finance-category-list');for(const [key,label] of Object.entries(CATEGORIES)){const c=s.actual.byCategory[key];if(c?.count)list.append(append(e('div','finance-card'),e('strong','',label),amountLine('По указанным суммам',c.grossCents),amountLine('Без НДС',c.netCents),amountLine('НДС',c.vatCents),e('small','muted',c.count+' записей')));}
      if(list.childNodes.length)p.append(list);return p;
    }
    function procurementPanel(s){
      const q=s.procurementReference,p=panel('Закупки · справочно','Согласованные цены заказов показываются отдельно. Ни заказ, ни поступление не считаются автоматически затратой или оплатой.');
      if(!q||!q.valid){p.append(e('p','muted',q?.error||'Реестр закупок для сравнения недоступен.'));return p;}
      p.append(append(e('div','cards finance-summary'),metric('Обязательства без НДС',q.committedNetCents??q.netCents,q.orderCount+' заказов'),metric('Получено по ценам заказа',q.receivedNetCents),metric('Остаток к поставке',q.pendingNetCents)));
      return p;
    }
    function eventTable(){
      const l=loaded.ledger,events=l.events,entryMap=new Map(events.filter(x=>x.kind==='entry').map(x=>[x.id,x])),reversed=new Set(events.filter(x=>x.kind==='reversal').map(x=>x.targetId));
      const rangeMatch=t=>(!range.from||t.date>=range.from)&&(!range.to||t.date<=range.to);
      const visible=events.filter(x=>rangeMatch(x.kind==='entry'?x:entryMap.get(x.targetId))).reverse();
      const p=panel('История записей','Журнал неизменяемый: исправление добавляет запись, исходная остаётся в истории. Фильтр периода использует первоначальную дату операции.');
      if(!visible.length){p.append(e('p','empty','Нет записей за выбранный период.'));return p;}
      const table=e('table','finance-table'),thead=e('thead'),head=e('tr');for(const h of ['Дата / №','Вид записи','Сумма','НДС','Описание','Состояние / действие'])head.append(e('th','',h));thead.append(head);table.append(thead);
      const tbody=e('tbody');page=Math.max(0,Math.min(page,Math.ceil(visible.length/25)-1));
      for(const x of visible.slice(page*25,page*25+25)){
        const original=x.kind==='entry'?x:entryMap.get(x.targetId),row=e('tr','finance-entry'+(x.kind==='reversal'?' reversal':''));row.dataset.kind=x.kind;
        const a=model.amounts(original.amountCents,original.vatBasis,original.vatRateBps),state=x.kind==='reversal'?'reversal':reversed.has(x.id)?'reversed':'active';
        row.dataset.status=state;const badge=e('span','finance-status',state==='reversal'?'Исправление':state==='reversed'?'Исправлено':'Действует');badge.dataset.status=state;
        const dateCell=append(e('td'),e('strong','',humanDay(original.date)),e('small','muted','№ '+x.seq+' · запись '+humanDay(x.createdAt.slice(0,10))));
        const type=e('span','finance-type',TYPES[original.type]+(original.category?' · '+CATEGORIES[original.category]:''));type.dataset.type=original.type;
        const vatBadge=e('span','finance-vat',BASES[original.vatBasis]+(original.vatRateBps!==null?' · '+(original.vatRateBps/100).toLocaleString('ru-RU')+'%':''));vatBadge.dataset.vat=original.vatBasis;const vat=append(e('td'),vatBadge,e('small','muted','НДС: '+money(a.vatCents)));
        const desc=append(e('td'),e('strong','',x.kind==='reversal'?'Исправление записи № '+original.seq:original.reference||'—'),e('small','muted',x.kind==='reversal'?x.reason:original.note||''));if(original.orderId&&x.kind==='entry')desc.append(e('small','muted','Привязка к заказу'+(original.orderLineId?' и позиции':'')));
        const controls=append(e('td'),badge);
        if(state==='active'&&canWrite())controls.append(btn('Исправить запись','reverse',()=>openReverse(x.id),'',{id:x.id}));
        row.append(dateCell,append(e('td'),type),append(e('td','finance-amount'),e('strong','',x.kind==='entry'?money(a.grossCents):'—'),x.kind==='entry'&&x.vatBasis==='net'?e('small','muted','Указано без НДС: '+money(x.amountCents)):null),vat,desc,controls);tbody.append(row);
      }
      table.append(tbody);const wrapper=append(e('div','table-wrap'),table);wrapper.setAttribute('tabindex','0');wrapper.setAttribute('aria-label','История финансовых записей');p.append(wrapper);
      const pages=Math.ceil(visible.length/25);if(pages>1){const prev=btn('Назад','prev',()=>{page--;render();}),next=btn('Далее','next',()=>{page++;render();});prev.disabled=page===0;next.disabled=page+1>=pages;p.append(append(e('div','finance-actions actions'),prev,e('span','muted','Страница '+(page+1)+' из '+pages),next));}
      return p;
    }
    function detailsForm(kind,title,sub){
      closeDialog();const d=e('dialog','modal finance-dialog'),form=e('form','finance-form'),err=e('p','finance-warning');err.setAttribute('role','alert');err.hidden=true;
      const submit=e('button','btn primary',kind==='reverse'?'Зафиксировать исправление':'Добавить запись');submit.type='submit';submit.dataset.financeAction='submit-'+kind;
      const cancel=btn('Отмена','cancel-dialog',()=>{closeDialog();render();});d.append(e('h2','',title),e('p','muted',sub),form);
      const ds={node:d,form,err,submit,cancel,submitting:false,uncertain:false,payload:null,path:null,kind,confirmed:false};
      dialogState=ds;
      const closeEvent=()=>{if(dialogState===ds){if(ds.submitting){ds.uncertain=true;}if(ds.uncertain){pendingUnknown=true;notice='Результат операции не подтверждён. Обновите журнал и проверьте историю.';}dialogState=null;}d.remove();if(readable())render();};
      d.addEventListener('cancel',ev=>{if(ds.submitting)ev.preventDefault();});d.addEventListener('close',closeEvent);
      return ds;
    }
    function showDialog(ds){ds.form.append(ds.err,append(e('div','finance-actions actions'),ds.cancel,ds.submit));doc.body.append(ds.node);if(typeof ds.node.showModal==='function')ds.node.showModal();else ds.node.setAttribute('open','');}
    function failDialog(ds,error){
      ds.err.hidden=false;ds.err.textContent=error;ds.submitting=false;ds.submit.disabled=false;ds.cancel.disabled=false;
    }
    async function sendMutation(ds,path,payload){
      if(dialogState!==ds||!readable()||!owner()||ds.submitting||!ready||!loaded)return;
      const id=selected,seqNo=++seq,sig=signal(),before=loaded.ledger.revision;
      ds.submitting=true;ds.submit.disabled=true;ds.cancel.disabled=true;ds.err.hidden=true;
      try{
        const result=path.kind==='entry'?await api.append(id,payload,sig):await api.reverse(id,path.targetId,payload,sig);
        if(!valid(seqNo,id)||dialogState!==ds){if(!live())dispose();return;}
        if(!record(result)||!revision(result.companyRevision)||typeof result.replayed!=='boolean')throw Error('Сервер не подтвердил сохранение записи.');
        const ledger=model.normalizeLedger(result.ledger),event=ledger.events[payload.revision];
        if(ledger.projectId!==id||ledger.revision<=payload.revision||!event)throw Error('Сервер не подтвердил новую версию журнала.');
        if(path.kind==='entry'?(event.kind!=='entry'||Object.keys(payload.entry).some(k=>event[k]!==payload.entry[k])):(event.kind!=='reversal'||event.targetId!==path.targetId||event.reason!==payload.reason))throw Error('Сервер не подтвердил именно отправленную операцию.');
        loaded={...loaded,ledger,companyRevision:result.companyRevision};pendingUnknown=false;ds.uncertain=false;ds.submitting=false;closeDialog(true);
        notice=path.kind==='entry'?'Финансовая запись добавлена в журнал.':'Исправление добавлено. Исходная запись сохранена в истории.';
        if(result.companyRevision!==context().companyRevision)notice+=' Версия компании изменилась: откройте её заново перед следующей записью.';
        render();
      }catch(err){
        if(!valid(seqNo,id)||dialogState!==ds||err?.name==='AbortError'){if(!live())dispose();return;}
        if([401,403].includes(err?.status)){revoke();return;}
        if(err?.status===409||err?.status===404){
          ready=false;ds.uncertain=false;ds.submitting=false;closeDialog(true);notice=msg(err.status)+' Проверьте историю; новая операция автоматически не повторяется.';render();return;
        }
        // A timeout, malformed success or 5xx may hide a committed append.
        // Keep the exact key and bytes. Never generate a new key on retry.
        if(!err?.status||err.status>=500||err.status===429||ds.uncertain){
          ds.uncertain=true;ds.submit.textContent='Повторить ту же операцию';ds.payload=payload;ds.path=path;for(const field of ds.form.querySelectorAll?.('input,select,textarea')||[])field.disabled=true;
          failDialog(ds,'Результат не подтверждён. Повтор с тем же идентификатором не создаст вторую запись; либо закройте и проверьте историю.');
        }else{ds.payload=null;ds.path=null;ds.confirmed=false;failDialog(ds,msg(err.status)+' Проверьте поля и попробуйте снова.');}
      }
    }
    function orderOptions(type,category){
      if(!loaded||loaded.project.archived||loaded.companyRevision!==context().companyRevision||typeof adapter.getOrders!=='function')return [];
      if(type!=='supplier_payment'&&!(type==='expense'&&category==='materials'))return [];
      const list=adapter.getOrders(selected);return Array.isArray(list)?list.filter(o=>o?.projectId===selected&&ident(o.id)&&o.status!=='draft'&&Array.isArray(o.lines)):[];
    }
    function openEntry(){
      if(!canWrite()||loaded.project.archived)return;
      const initial=loaded,ds=detailsForm('entry','Новая финансовая запись','Внесите уже совершённую операцию. Запись не выполняет платёж, не списывает деньги и не создаёт банковское поручение. Сервер проверяет дату по календарю UTC.');
      const type=select('type',Object.entries(TYPES),'expense'),category=select('category',Object.entries(CATEGORIES),'materials'),categoryBox=field('Категория затрат',category);
      const date=input('date',today(),'date');date.required=true;date.max=today();
      const amount=input('amount','');amount.required=true;amount.inputMode='decimal';amount.placeholder='Например, 12 500,00';
      const vatBasis=select('vatBasis',Object.entries(BASES),'unknown'),rate=input('vatRate','');rate.inputMode='decimal';rate.placeholder='Например, 20';const rateBox=field('Ставка НДС, %',rate);
      const ref=input('reference','');ref.maxLength=120;const note=e('textarea');note.name='note';note.maxLength=400;note.rows=3;
      const order=select('orderId',[['','Без привязки']],'');const line=select('orderLineId',[['','Весь заказ / не указано']],'');const orderBox=append(e('div','form-grid'),field('Связанный заказ (необязательно)',order),field('Позиция заказа',line));
      const preview=e('p','finance-vat');
      function drawLine(){const selectedOrder=orderOptions(type.value,category.value).find(o=>o.id===order.value),prev=line.value;line.replaceChildren(option('','Весь заказ / не указано'),...(selectedOrder?.lines||[]).filter(l=>ident(l.id)).map(l=>option(l.id,[l.sku,l.name].filter(Boolean).join(' · ')||'Позиция')));line.value=selectedOrder?.lines.some(l=>l.id===prev)?prev:'';line.disabled=!selectedOrder;}
      function drawForm(){
        const expense=type.value==='expense';categoryBox.hidden=!expense;
        const prior=vatBasis.value;vatBasis.replaceChildren(...Object.entries(BASES).filter(([v])=>expense||v!=='net').map(([v,l])=>option(v,l)));vatBasis.value=!expense&&prior==='net'?'unknown':prior;
        rateBox.hidden=!['gross','net'].includes(vatBasis.value);rate.required=!rateBox.hidden;
        const orders=orderOptions(type.value,category.value),prev=order.value;order.replaceChildren(option('','Без привязки'),...orders.map(o=>option(o.id,[o.number,o.supplier].filter(Boolean).join(' · ')||'Сохранённый заказ')));order.value=orders.some(o=>o.id===prev)?prev:'';orderBox.hidden=!orders.length;drawLine();
        try{const a=model.amounts(model.parseRubles(amount.value),vatBasis.value,rateBox.hidden?null:model.parseVatRate(rate.value));preview.textContent='Указанная сумма: '+money(model.parseRubles(amount.value))+' · С учётом НДС: '+money(a.grossCents)+' · Без НДС: '+money(a.netCents)+' · НДС: '+money(a.vatCents);}catch(_){preview.textContent='Введите сумму и способ учёта НДС.';}
      }
      for(const el of [type,category,vatBasis,rate,amount]){el.addEventListener('change',drawForm);el.addEventListener('input',drawForm);}order.addEventListener('change',drawLine);
      ds.form.append(field('Вид операции',type),categoryBox,append(e('div','form-grid'),field('Дата совершённой операции',date),field('Сумма, ₽',amount),field('Учёт НДС',vatBasis),rateBox),preview,orderBox,field('Документ / номер (необязательно)',ref),field('Комментарий (необязательно)',note),e('p','finance-warning','Не вводите номера банковских счетов, карт, пароли или реквизиты. Платёж и затрата — разные виды записи; связанные заказы не добавляются к фактическим затратам автоматически.'));
      drawForm();
      ds.form.addEventListener('submit',ev=>{
        ev.preventDefault();if(dialogState!==ds||!readable()||!owner()||ds.submitting)return;
        if(ds.uncertain&&ds.payload){sendMutation(ds,ds.path,ds.payload);return;}
        if(!canWrite()||loaded!==initial){failDialog(ds,'Версия журнала изменилась. Откройте форму заново.');return;}
        try{
          const entry={type:type.value,category:type.value==='expense'?category.value:'',date:date.value,currency:'RUB',amountCents:model.parseRubles(amount.value),vatBasis:vatBasis.value,vatRateBps:['gross','net'].includes(vatBasis.value)?model.parseVatRate(rate.value):null,reference:ref.value,note:note.value,orderId:order.value,orderLineId:line.value};
          if(!validDay(entry.date)||entry.date>today())throw Error('Укажите дату уже совершённой операции.');
          // The pure model returns canonical entry fields without author/time.
          const canonical=model.normalizeEntryInput(entry);
          const duplicates=model.possibleDuplicates(loaded.ledger,canonical);
          if(duplicates.length&&typeof root.confirm==='function'&&!root.confirm('В журнале уже есть похожая запись (№ '+duplicates.map(x=>x.seq).join(', ')+'). Добавить отдельную операцию?'))return;
          if(typeof root.confirm==='function'&&!root.confirm('Добавить запись «'+TYPES[canonical.type]+'» на '+money(canonical.amountCents)+' от '+humanDay(canonical.date)+'? Это только запись в финансовом журнале.'))return;
          const body={companyRevision:loaded.companyRevision,revision:loaded.ledger.revision,idempotencyKey:uuid(),entry:canonical};
          sendMutation(ds,{kind:'entry'},body);
        }catch(err){failDialog(ds,err?.message||'Проверьте поля финансовой записи.');}
      });
      showDialog(ds);
    }
    function openReverse(id){
      if(!canWrite())return;const initial=loaded,t=model.activeEntries(loaded.ledger).find(x=>x.id===id);if(!t)return;
      const ds=detailsForm('reverse','Исправление записи № '+t.seq,'Исправление исключит ошибочную запись из сводок. Оригинал сохранится в истории вместе с причиной. Это не возврат средств и не отмена банковского платежа.');
      const reason=e('textarea');reason.name='reason';reason.required=true;reason.maxLength=400;reason.rows=4;
      ds.form.append(e('p','',TYPES[t.type]+' · '+money(t.amountCents)+' · '+humanDay(t.date)),field('Причина исправления',reason));
      ds.form.addEventListener('submit',ev=>{
        ev.preventDefault();if(dialogState!==ds||!readable()||!owner()||ds.submitting)return;
        if(ds.uncertain&&ds.payload){sendMutation(ds,ds.path,ds.payload);return;}
        if(!canWrite()||loaded!==initial){failDialog(ds,'Версия журнала изменилась. Откройте форму заново.');return;}
        try{
          const normalized=model.normalizeReversalReason(reason.value);
          if(typeof root.confirm==='function'&&!root.confirm('Исключить запись № '+t.seq+' из расчётных итогов? Банковские операции не выполняются, исходная запись останется в истории.'))return;
          const body={companyRevision:loaded.companyRevision,revision:loaded.ledger.revision,idempotencyKey:uuid(),reason:normalized};
          sendMutation(ds,{kind:'reverse',targetId:t.id},body);
        }catch(err){failDialog(ds,err?.message||'Укажите причину исправления.');}
      });showDialog(ds);
    }
    function render(){
      if(!readable()){if(!live()||cloud&&!owner()&&!blocked)dispose();return;}
      const outer=e('div','finance-dashboard');outer.append(e('p',demo?'finance-demo':'finance-scope owner-only',demo?'ДЕМОНСТРАЦИЯ · вымышленные финансовые записи. Реальные суммы не сохраняются здесь.':'Закрытый финансовый журнал · доступ только владельцу. Не входит в обычные резервные копии смет и не является банковской выпиской.'));
      if(notice){const n=e('p','finance-warning',notice);n.setAttribute('role','status');outer.append(n);}
      if(!demo){
        const choices=[['','Выберите проект'],...projects.map(p=>[p.id,refTitle(p)+(p.archived?' · архив':'')+(p.contextChanged?' · изменён контекст':'')])],picker=select('project',choices,selected);picker.id='finance-project';picker.disabled=busy||!listReady||!!dialogState;
        picker.addEventListener('change',()=>guard(()=>{if(picker.value)loadProject(picker.value);else{selected='';ready=false;loaded=null;notice='Выберите проект.';render();}}));
        const refresh=btn('Обновить','refresh',loadList);refresh.disabled=busy||!!dialogState;
        outer.append(append(e('div','panel finance-toolbar'),field('Сохранённый проект',picker),refresh));
      }
      if(!loaded||!ready){outer.append(e('div','panel empty',busy?'Проверяем доступ и загружаем журнал…':'Журнал не открыт.'));container.replaceChildren(outer);return;}
      const dateFrom=input('from',range.from,'date'),dateTo=input('to',range.to,'date');dateFrom.id='finance-from';dateTo.id='finance-to';
      const apply=btn('Применить период','apply-period',()=>{if((dateFrom.value&&!validDay(dateFrom.value))||(dateTo.value&&!validDay(dateTo.value))||dateFrom.value&&dateTo.value&&dateFrom.value>dateTo.value){notice='Проверьте даты периода.';render();return;}range={from:dateFrom.value,to:dateTo.value};page=0;notice='';render();});
      const allDates=btn('Всё время','all-period',()=>{range={from:'',to:''};page=0;notice='';render();});
      const actions=append(e('div','finance-actions actions'),canWrite()&&!loaded.project.archived?btn('+ Добавить запись','add-entry',openEntry,'primary'):null,canDownload()?btn('Скачать журнал JSON','download-ledger',downloadLedger):null);
      const title=append(e('div','panel-head'),append(e('div'),e('h2','',refTitle(loaded.project)),e('small','muted',(loaded.project.archived?'Архив проекта · ':'')+'Версия журнала '+loaded.ledger.revision)),actions);
      outer.append(append(e('div','panel finance-filters'),title,append(e('div','form-grid'),field('Период с',dateFrom),field('по',dateTo),append(e('div','finance-actions actions'),apply,allDates)),e('p','muted','Период относится к дате фактических записей. Сравнение плана и затрат остаётся за всё время.')));
      if(loaded.project.contextChanged)outer.append(e('p','finance-warning','Название или номер проекта изменились. Журнал связан с тем же постоянным ID проекта, поэтому сохранил прежние записи. Исходный проект: '+[loaded.project.originalCode,loaded.project.originalName].filter(Boolean).join(' · ')+'. Сопоставление использует текущую смету; восстановление сметы не откатывает финансовую историю.'));
      if(loaded.project.archived)outer.append(e('p','finance-warning','Проект в архиве. Новые фактические записи недоступны; разрешено исправление существующих.'));
      try{const s=summary();outer.append(financialPanel(s),expensePanel(s),cashPanel(s),procurementPanel(s),eventTable());}
      catch(err){outer.append(e('p','finance-warning',err?.message||'Не удалось рассчитать финансовую сводку.'));}
      container.replaceChildren(outer);
    }
    if(!live()){dispose();return Object.freeze({dispose,refresh:()=>{}});}
    if(!demo&&!owner()){container.replaceChildren(e('p','finance-warning','Финансовый журнал доступен только владельцу компании.'));return Object.freeze({dispose,refresh:()=>{}});}
    instances.add(dispose);
    if(demo){const d=synthetic(model);loaded={project:d.project,ledger:d.ledger,companyRevision:0};ready=true;render();}
    else{
      try{api=apiFor();loadList();}
      catch(_){notice='Финансовый журнал недоступен.';render();}
    }
    return Object.freeze({dispose,refresh:()=>demo?render():loadList(),isReady:()=>ready&&readable()});
  }
  function closeAll(){for(const f of [...instances])f();}
  const api=Object.freeze({mountWorkspace,closeAll,apiFor,money,localDate,TYPES,CATEGORIES,BASES});
  root.SpecFinanceUI=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
