
/* SpecFlow in-app notification center. The server owns the per-member inbox.
 * No external delivery, contact details, secrets, notes or financial data. */
(function(root){
  'use strict';
  const TYPES=Object.freeze({
    task_assigned:'Вам назначена активная задача',task_due_today:'Срок вашей задачи сегодня',task_overdue:'Срок вашей задачи истёк',
    procurement_overdue:'Просрочена поставка по заказу',approval_pending:'Смета ожидает внутреннего согласования',approval_decision:'Получено решение по согласованию сметы'
  });
  const KIND=Object.freeze({task:'Открыть задачу',order:'Открыть заказ',approval:'Открыть контроль проекта'});
  const ROLES=new Set(['owner','editor','viewer']),badges=new Set(),centers=new Set();
  const idOK=v=>typeof v==='string'&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\x00-\x1f\x7f]/u.test(v);
  const dayOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
  const localDate=()=>{const d=new Date();return [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
  const getAsOf=a=>{const v=a.getAsOf?.();return dayOK(v)?v:localDate();};
  const tsOK=v=>typeof v==='string'&&v.length<=64&&Number.isFinite(Date.parse(v));
  const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const countOK=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
  const countText=n=>countOK(n)?new Intl.NumberFormat('ru-RU').format(n):'—';
  const badgeText=n=>countOK(n)?n>99?'99+':String(n):'—';
  const dayText=v=>dayOK(v)?new Intl.DateTimeFormat('ru-RU',{year:'numeric',month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(v+'T00:00:00Z')):'—';
  const dateText=v=>tsOK(v)?new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'}).format(new Date(v)):'Дата неизвестна';
  const key=c=>JSON.stringify([c.mode,c.companyId||'',c.role||'',c.scopeKey??'',c.memberId||'']);
  const cloud=c=>c?.mode==='cloud'&&idOK(c.companyId)&&idOK(c.memberId)&&ROLES.has(c.role);
  const local=c=>['local','demo'].includes(c?.mode);
  const message=status=>({401:'Сеанс доступа истёк.',403:'Нет доступа к уведомлениям.',404:'Уведомление или рабочее пространство не найдено.',409:'Список изменился. Обновите уведомления.',429:'Слишком много запросов. Попробуйте позже.',503:'Центр уведомлений пока недоступен.'}[status]||'Не удалось проверить уведомления.');
  function apiFor(){throw Error('Облачные уведомления недоступны в автономном демо.');}
  function parseCount(value,ctx,asOf){
    if(!object(value)||!countOK(value.unreadCount)||!Number.isSafeInteger(value.companyRevision)||value.companyRevision<0||!dayOK(value.asOf)||value.asOf!==asOf||typeof value.truncated!=='boolean')throw Error('Не удалось подтвердить число непрочитанных уведомлений.');
    if(!idOK(value.recipientId)||value.recipientId!==ctx.memberId||!ROLES.has(value.role)||value.role!==ctx.role){const err=Error('Уведомления относятся к другой учётной записи.');err.status=403;throw err;}
    return {unreadCount:value.unreadCount,truncated:value.truncated,companyRevision:value.companyRevision,asOf:value.asOf};
  }
  function targetDto(t,type){
    if(!object(t)||!Object.hasOwn(KIND,t.kind)||!idOK(t.projectId)||!idOK(t.id))return null;
    const expected=type.startsWith('task_')?'task':type==='procurement_overdue'?'order':'approval';
    return t.kind===expected?{kind:t.kind,projectId:t.projectId,id:t.id}:null;
  }
  function parseItem(v){
    if(!object(v)||!idOK(v.id)||typeof v.type!=='string'||!Object.hasOwn(TYPES,v.type)||!(v.createdAt===null||tsOK(v.createdAt))||!(v.date===null||dayOK(v.date))||!(v.readAt===null||tsOK(v.readAt)))return null;
    return {id:v.id,type:v.type,date:v.date,createdAt:v.createdAt,readAt:v.readAt,target:targetDto(v.target,v.type)};
  }
  function parsePage(value,ctx,asOf){
    const summary=parseCount(value,ctx,asOf);
    if(!Array.isArray(value.notifications)||value.notifications.length>100)throw Error('Некорректный список уведомлений.');
    const seen=new Set(),items=value.notifications.map(parseItem).filter(v=>v&&!seen.has(v.id)&&seen.add(v.id));
    return {...summary,items,partial:items.length!==value.notifications.length};
  }
  function demoItems(){return [
    {id:'demo-task',type:'task_assigned',date:null,createdAt:'2026-01-15T12:00:00.000Z',readAt:null,target:null},
    {id:'demo-order',type:'procurement_overdue',date:'2026-01-14',createdAt:null,readAt:null,target:null},
    {id:'demo-control',type:'approval_decision',date:null,createdAt:'2026-01-14T10:00:00.000Z',readAt:'2026-01-14T12:00:00.000Z',target:null}
  ];}
  function notifyBadge(scopeKey,count,truncated=false){for(const b of [...badges]){if(b.scopeKey===scopeKey&&b.isCurrent())b.setCount(count,truncated);}}
  function common(container,adapter){
    if(!container||typeof container.replaceChildren!=='function'||typeof adapter.getContext!=='function'||typeof adapter.isCurrent!=='function')throw Error('Нет контекста уведомлений.');
    const doc=container.ownerDocument||root.document,context=()=>adapter.getContext()||{},first=context(),initial=key(first);
    const valid=()=>container.isConnected!==false&&adapter.isCurrent()===true&&key(context())===initial&&(cloud(context())||local(context()));
    const e=(tag,cls='',value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
    const append=(el,...nodes)=>{el.append(...nodes.filter(Boolean));return el;};
    return {doc,context,first,initial,valid,e,append};
  }
  function mountBadge(container,adapter={}){
    const {doc,context,first,initial,valid,e,append}=common(container,adapter);
    let disposed=false,blocked=false,count=null,truncated=false,loading=false,timer=null,seq=0,controller=null,api;
    const live=()=>!disposed&&!blocked&&valid(),remote=cloud(first),demo=first.mode==='demo';
    const b=e('button','btn notification-bell');b.type='button';b.dataset.notificationAction='open-center';
    const label=e('span','notification-label','Уведомления'),number=e('span','notification-count');number.setAttribute('aria-hidden','true');
    const ns='http://www.w3.org/2000/svg';
    let icon;
    if(typeof doc.createElementNS==='function'){icon=doc.createElementNS(ns,'svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('width','18');icon.setAttribute('height','18');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');const p=doc.createElementNS(ns,'path');p.setAttribute('d','M5 18h14l-2-3V9a5 5 0 0 0-10 0v6zM10 21h4');p.setAttribute('fill','none');p.setAttribute('stroke','currentColor');p.setAttribute('stroke-width','1.7');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');icon.append(p);}
    b.append(...[icon,label,number].filter(Boolean));container.replaceChildren(b);
    const applyCount=(n,more=false)=>{if(!live())return;count=countOK(n)?n:null;truncated=!!more;draw();};
    const setCount=(n,more=false)=>{if(!live())return;seq++;controller?.abort();loading=false;applyCount(n,more);};
    function draw(){
      if(disposed)return;
      const state=demo?'demo':remote&&countOK(count)?'loaded':'unknown';b.dataset.state=state;
      number.hidden=!demo&&!remote||remote&&countOK(count)&&count===0&&!truncated;number.textContent=demo?'ДЕМО':remote?badgeText(count)+(truncated&&countOK(count)&&count<=99?'+':''):'';
      b.setAttribute('aria-label',demo?'Уведомления: демонстрационные примеры':remote?countOK(count)?'Уведомления, непрочитано: '+(truncated?'не менее ':'')+count:'Уведомления, число непрочитанных неизвестно':'Уведомления (локальный режим)');
      b.disabled=blocked;
    }
    function dispose(){
      if(disposed)return;disposed=true;seq++;controller?.abort();controller=null;if(timer!==null)root.clearTimeout?.(timer);timer=null;
      root.removeEventListener?.('focus',focus);doc.removeEventListener?.('visibilitychange',focus);badges.delete(handle);container.replaceChildren();
    }
    function lose(){blocked=true;seq++;controller?.abort();count=null;number.hidden=true;b.disabled=true;b.dataset.state='unknown';b.setAttribute('aria-label','Уведомления: доступ не подтверждён');if(timer!==null)root.clearTimeout?.(timer);timer=null;adapter.onAccessLost?.();}
    async function refresh(force=false){
      if(!live()){if(!valid())dispose();return;}
      if(!remote||loading&&!force||doc.hidden)return;
      loading=true;const n=++seq;controller?.abort();controller=typeof AbortController==='function'?new AbortController():null;
      try{const asOf=getAsOf(adapter),value=await api.list(asOf,controller?.signal);if(!live()||n!==seq){if(!valid())dispose();return;}const parsed=parseCount(value,context(),asOf);applyCount(parsed.unreadCount,parsed.truncated);}
      catch(err){if(!live()||n!==seq||err?.name==='AbortError')return;if([401,403,404].includes(err?.status)){lose();return;}applyCount(null);}
      finally{if(n===seq)loading=false;}
    }
    function schedule(){
      if(!live()||!remote||typeof root.setTimeout!=='function')return;
      if(timer!==null)return;timer=root.setTimeout(()=>{timer=null;refresh().finally(schedule);},180000);
    }
    function focus(){if(live())void refresh();else if(!valid())dispose();}
    b.addEventListener('click',()=>{if(!live()){if(!valid())dispose();return;}adapter.navigate?.('notifications');});
    const handle={scopeKey:initial,isCurrent:live,setCount,dispose};badges.add(handle);draw();
    if(remote){try{api=apiFor();root.addEventListener?.('focus',focus);doc.addEventListener?.('visibilitychange',focus);void refresh().finally(schedule);}catch(_){draw();}}
    return Object.freeze({dispose,refresh:()=>refresh(true),getUnread:()=>live()?count:null});
  }
  function mountCenter(container,adapter={}){
    const {context,first,initial,valid,e,append}=common(container,adapter);
    const remote=cloud(first);
    let disposed=false,blocked=false,busy=false,loaded=false,count=null,items=[],companyRevision=null,asOf='',truncated=false,unreadOnly=false,partial=false,notice='',sequence=0,controller=null,api;
    const live=()=>!disposed&&!blocked&&valid();
    const btn=(label,action,fn,kind='',data={})=>{const b=e('button','btn '+kind,label);b.type='button';b.dataset.notificationAction=action;for(const [k,v] of Object.entries(data))b.dataset[k]=String(v);b.addEventListener('click',()=>guard(fn));return b;};
    function guard(fn){if(!live()){if(!valid())dispose();return;}try{const p=fn();if(p&&typeof p.catch==='function')p.catch(err=>{if(live()){notice=err?.message||'Действие не подтверждено.';render();}});}catch(err){notice=err?.message||'Действие не подтверждено.';render();}}
    function dispose(){if(disposed)return;disposed=true;sequence++;controller?.abort();items=[];companyRevision=null;asOf='';count=null;container.replaceChildren();centers.delete(dispose);}
    function revoke(){blocked=true;sequence++;controller?.abort();items=[];companyRevision=null;asOf='';count=null;loaded=false;container.replaceChildren(e('p','notification-warning','Доступ к уведомлениям не подтверждён. Проверьте права в кабинете компании.'));notifyBadge(initial,null);adapter.onAccessLost?.();}
    function signal(){controller?.abort();controller=typeof AbortController==='function'?new AbortController():null;return controller?.signal;}
    function setCount(n,more=false){count=countOK(n)?n:null;truncated=!!more;notifyBadge(initial,count,truncated);}
    function visibleItems(){return unreadOnly?items.filter(x=>!x.readAt):items;}
    function acceptPage(value,requestedDate){
      const p=parsePage(value,context(),requestedDate);items=p.items;partial=p.partial;loaded=true;companyRevision=p.companyRevision;asOf=p.asOf;setCount(p.unreadCount,p.truncated);
      return p;
    }
    function canNavigate(target){return remote&&loaded&&(!Number.isSafeInteger(context().companyRevision)||companyRevision===context().companyRevision)&&target&&typeof adapter.canOpenTarget==='function'&&typeof adapter.openTarget==='function'&&adapter.canOpenTarget(target)===true;}
    async function load({keepNotice=false}={}){
      if(!live()||!remote||busy)return;
      items=[];partial=false;loaded=false;companyRevision=null;asOf='';busy=true;if(!keepNotice)notice='';render();const n=++sequence,sig=signal(),requestedDate=getAsOf(adapter);
      try{
        const data=await api.list(requestedDate,sig);
        if(!live()||n!==sequence){if(!valid())dispose();return;}
        acceptPage(data,requestedDate);
      }catch(err){
        if(!live()||n!==sequence||err?.name==='AbortError')return;
        if([401,403,404].includes(err?.status)){revoke();return;}
        items=[];loaded=false;setCount(null);notice=err?.message||'Не удалось загрузить уведомления.';
      }finally{if(live()&&n===sequence){busy=false;render();}}
    }
    async function mark(id=null){
      if(!live()||!remote||!loaded||busy||!Number.isSafeInteger(companyRevision)||!dayOK(asOf))return;
      const ids=id===null?visibleItems().filter(x=>!x.readAt).map(x=>x.id):items.some(x=>x.id===id&&!x.readAt)?[id]:[];
      if(!ids.length||ids.length>100)return;
      const requestedDate=asOf,payload={companyRevision,asOf:requestedDate,ids:[...new Set(ids)]};busy=true;notice='';render();const n=++sequence,sig=signal();
      try{
        const response=await api.read(payload,sig);
        if(!live()||n!==sequence){if(!valid())dispose();return;}
        acceptPage(response,requestedDate);
        const unconfirmed=items.some(x=>payload.ids.includes(x.id)&&!x.readAt);
        notice=unconfirmed?'Сервер не подтвердил все отметки. Обновите список.':id?'Уведомление отмечено прочитанным.':'Показанные уведомления отмечены прочитанными.';
      }catch(err){
        if(!live()||n!==sequence||err?.name==='AbortError')return;
        if([401,403].includes(err?.status)){revoke();return;}
        if([404,409].includes(err?.status)){busy=false;notice='Список изменился. Обновляем уведомления; отметки не повторяются автоматически.';await load({keepNotice:true});return;}
        notice=err?.message||'Отметка не подтверждена сервером. Обновите список.';
      }finally{if(live()&&n===sequence){busy=false;render();}}
    }
    function itemCard(item){
      const unread=!item.readAt,card=e('article','panel notification-card notification-item'+(unread?' notification-unread':''));card.dataset.read=String(!unread);card.dataset.type=item.type;
      const title=e('h3','notification-title',TYPES[item.type]),status=e('span','notification-status',unread?'Не прочитано':'Прочитано');status.dataset.status=unread?'unread':'read';
      card.append(append(e('div','panel-head'),title,status),append(e('div','notification-meta'),item.date?e('span','notification-date','Контрольная дата: '+dayText(item.date)):null,item.createdAt?e('span','notification-date',dateText(item.createdAt)):null,!item.date&&!item.createdAt?e('span','notification-date','Дата события не указана'):null));
      // Never render text or a URL supplied by the event. Navigation takes
      // only an allowlisted internal entity address, revalidated by app.
      const actions=e('div','notification-actions actions');
      if(canNavigate(item.target))actions.append(btn(KIND[item.target.kind],'open-target',()=>{if(canNavigate(item.target))adapter.openTarget(item.target);else{notice='Связанная запись больше недоступна.';render();}},'',{id:item.id}));
      if(remote&&unread){const markButton=btn('Прочитано','read-one',()=>mark(item.id),'',{id:item.id});markButton.disabled=busy;actions.append(markButton);}
      if(actions.childNodes.length)card.append(actions);return card;
    }
    function settings(){
      const box=append(e('section','panel notification-settings'),e('h2','','Каналы доставки'),e('p','muted','Сейчас доступны только уведомления внутри SpecFlow. Внешние сообщения не отправляются.'));
      for(const name of ['Telegram','Электронная почта','MAX']){
        const row=e('div','notification-channel');row.dataset.status='not_connected';row.append(e('strong','',name),e('span','notification-status','Не подключено'));box.append(row);
      }
      box.append(e('p','notification-note','Подключение внешнего канала потребует отдельной проверки получателя и явного согласия. Сейчас настройки, токены и адреса не запрашиваются.'));return box;
    }
    function render(){
      if(!live()){if(!valid())dispose();return;}
      const outer=e('div','notification-center notifications-center');outer.append(e('p',remote?'notification-note':'notification-warning',remote?'Личный центр уведомлений текущей компании. Только события, адресованные вашей учётной записи.':'ДЕМОНСТРАЦИЯ · вымышленные примеры уведомлений. Реальные уведомления доступны после входа в компанию.'));
      if(notice){const n=e('p','notification-note',notice);n.setAttribute('role','status');outer.append(n);}
      const h=append(e('div','panel notification-toolbar'),e('strong','',remote?'Непрочитано: '+(truncated&&countOK(count)?'не менее ':'')+countText(count):'Учебные примеры'),e('small','muted',remote?'События в приложении, не внешние сообщения.':'Отметки и переходы не записываются.'));
      if(remote){
        const all=btn('Все','filter-all',()=>{unreadOnly=false;render();}),unread=btn('Непрочитанные','filter-unread',()=>{unreadOnly=true;render();});
        all.setAttribute('aria-pressed',String(!unreadOnly));unread.setAttribute('aria-pressed',String(unreadOnly));all.disabled=unread.disabled=busy;
        const refresh=btn('Обновить','refresh',()=>load()),readAll=btn('Отметить все показанные прочитанными','read-all',()=>mark());refresh.disabled=busy;readAll.disabled=busy||!loaded||!visibleItems().some(x=>!x.readAt);
        h.append(append(e('div','notification-filters actions'),all,unread,refresh,readAll));
      }
      outer.append(h);const list=e('div','notification-list');
      if(partial)list.append(e('p','notification-warning','Часть событий недоступна в этой версии приложения.'));
      if(truncated)list.append(e('p','notification-note','Показана ограниченная часть событий. Отметка «все показанные» не затрагивает остальные уведомления.'));
      if(remote&&loaded&&Number.isSafeInteger(context().companyRevision)&&companyRevision!==context().companyRevision)list.append(e('p','notification-warning','Компания обновилась. Чтобы перейти к связанным записям, откройте компанию заново.'));
      const visible=visibleItems();if(!visible.length)list.append(e('p','notification-empty empty',busy?'Загружаем уведомления…':loaded?(unreadOnly?(truncated?'Нет непрочитанных среди показанных уведомлений. Полный список ограничен.':count>0?'Нет непрочитанных среди показанных уведомлений.':'Нет непрочитанных уведомлений.'):'Нет уведомлений.'):'Данные пока недоступны.'));
      for(const item of visible)list.append(itemCard(item));
      outer.append(list,settings());container.replaceChildren(outer);
    }
    if(!live()){container.replaceChildren(e('p','notification-warning','Вход в текущую компанию не подтверждён. Уведомления недоступны.'));return Object.freeze({dispose,refresh:()=>{}});}
    centers.add(dispose);
    if(!remote){items=demoItems();loaded=true;render();}
    else{try{api=apiFor();void load();}catch(_){notice='Центр уведомлений недоступен.';render();}}
    return Object.freeze({dispose,refresh:()=>remote?load():render(),getUnread:()=>live()?count:null});
  }
  function closeCenters(){for(const f of [...centers])f();}
  function closeBadges(){for(const b of [...badges])b.dispose();}
  function closeAll(){closeCenters();closeBadges();}
  const api=Object.freeze({mountBadge,mountCenter,closeCenters,closeBadges,closeAll,apiFor,TYPES,KIND});
  root.SpecNotificationsUI=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
