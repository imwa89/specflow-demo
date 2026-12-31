
/* SpecFlow tasks and calendar: current workspace only. No emails, external
 * calendars, contact creation or automatic assignments. */
(function(root){
  'use strict';
  const STATUS=Object.freeze({todo:'К выполнению',in_progress:'В работе',done:'Готово',cancelled:'Отменена'});
  const PRIORITY=Object.freeze({low:'Низкий',normal:'Обычный',high:'Высокий'});
  const ACTIVE=new Set(['todo','in_progress']), activeInstances=new Set();
  const str=v=>typeof v==='string'?v:'';
  const dateOK=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
  function localDate(now=new Date()){
    const pad=n=>String(n).padStart(2,'0');return String(now.getFullYear()).padStart(4,'0')+'-'+pad(now.getMonth()+1)+'-'+pad(now.getDate());
  }
  function fmt(s,long=false){return dateOK(s)?new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:long?'long':'short',...(long?{year:'numeric'}:{}),timeZone:'UTC'}).format(new Date(s+'T00:00:00Z')):'Без срока';}
  const monthOf=s=>dateOK(s)?s.slice(0,7):localDate().slice(0,7);
  function monthCells(month){
    if(!/^\d{4}-\d{2}$/.test(month)||!dateOK(month+'-01'))throw Error('Некорректный месяц');
    const first=new Date(month+'-01T00:00:00Z');
    first.setUTCDate(first.getUTCDate()-(first.getUTCDay()+6)%7);
    return Array.from({length:42},(_,i)=>{const d=new Date(first.getTime());d.setUTCDate(d.getUTCDate()+i);const iso=d.toISOString().slice(0,10);return {date:iso,day:d.getUTCDate(),outside:!iso.startsWith(month+'-')};});
  }
  function moveMonth(month,step){const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+step);const next=d.toISOString().slice(0,7);return dateOK(next+'-01')?next:month;}
  const formatMonth=s=>new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(s+'-01T00:00:00Z'));
  const sortTasks=(a,b)=>{const active=Number(ACTIVE.has(b.status))-Number(ACTIVE.has(a.status));if(active)return active;const date=(a.dueDate||'9999-99-99').localeCompare(b.dueDate||'9999-99-99');if(date)return date;const ranks={high:0,normal:1,low:2};return ranks[a.priority]-ranks[b.priority]||str(b.updatedAt).localeCompare(str(a.updatedAt))||a.id.localeCompare(b.id);};
  function mount(container,adapter={}){
    const model=root.SpecExecution;if(!model||!container||typeof container.replaceChildren!=='function')throw Error('Модуль задач недоступен.');
    if(!['getExecution','getProjects','getContext','isCurrent','canEdit','commitExecution'].every(k=>typeof adapter[k]==='function'))throw Error('Некорректный адаптер задач.');
    const doc=container.ownerDocument||root.document, mode=adapter.mode==='calendar'?'calendar':'tasks';
    let disposed=false,blocked=false,notice='',memberState='idle',members=[],abort=null,sequence=0,dialogState=null,page=0,agendaPage=0;
    const context=()=>adapter.getContext()||{}, initialContext={...context()},expectedUser=initialContext.memberId,cloud=()=>initialContext.mode==='cloud', verifiedUser=typeof expectedUser==='string'&&expectedUser.length>0&&expectedUser.length<=256&&expectedUser.trim()===expectedUser&&!/[\x00-\x1f\x7f]/u.test(expectedUser), live=()=>!disposed&&container.isConnected!==false&&adapter.isCurrent()===true&&context().mode===initialContext.mode&&(!cloud()||context().companyId===initialContext.companyId&&context().memberId===expectedUser), readable=()=>live()&&!blocked, editable=()=>readable()&&adapter.canEdit()===true;
    const getToday=()=>{const v=adapter.getAsOf?.();return dateOK(v)?v:localDate();};
    let selectedDay=getToday(),month=monthOf(selectedDay);
    const filters={project:str(adapter.initialProjectId)?'p:'+adapter.initialProjectId:'active',status:['all','open','overdue','today','todo','in_progress','done','cancelled'].includes(adapter.initialFilter)?adapter.initialFilter:'all',assignee:'all',priority:'all'};
    let selectedTask=str(adapter.initialTaskId);
    const e=(tag,cls='',value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
    const append=(el,...nodes)=>{el.append(...nodes.filter(Boolean));return el;};
    const btn=(label,action,fn,kind='',data={})=>{const b=e('button','btn '+kind,label);b.type='button';b.dataset.executionAction=action;for(const [k,v] of Object.entries(data))b.dataset[k]=String(v);b.addEventListener('click',()=>guard(fn));return b;};
    const field=(label,input)=>append(e('label','field'),e('span','',label),input);
    const input=(name,value,type='text')=>{const n=e('input');n.name=name;n.type=type;n.value=str(value);return n;};
    const option=(value,label)=>{const n=e('option','',label);n.value=value;return n;};
    const select=(name,choices,value)=>{const n=e('select');n.name=name;for(const [v,label] of choices)n.append(option(v,label));n.value=value;return n;};
    const badge=(cls,value,label)=>{const n=e('span',cls,label);n.dataset[cls==='task-status'?'status':'priority']=value;return n;};
    const load=()=>model.normalize(adapter.getExecution());
    const projects=()=>adapter.getProjects().filter(p=>p&&typeof p.id==='string'&&p.id);
    const projectMap=(tasks=[])=>{const map=new Map(projects().map(p=>[p.id,{...p,archived:false}]));for(const t of tasks){if(!map.has(t.projectId))map.set(t.projectId,{id:t.projectId,name:t.projectName||'Проект',code:t.projectCode,archived:true});}return map;};
    const assignmentKey=t=>t.assigneeId?'id:'+t.assigneeId:t.assigneeName?'name:'+t.assigneeName:'none';
    function assigneeLabel(t){
      if(t.assigneeId){if(!cloud())return 'Участник из облачного проекта';const m=members.find(x=>x.id===t.assigneeId);return m?.name||(memberState==='ready'?'Бывший участник':'Участник · список недоступен');}
      if(t.assigneeName)return cloud()?'Вне компании (не подтверждено): '+t.assigneeName:t.assigneeName;
      return 'Не назначен';
    }
    function guard(fn){
      if(!readable()){if(!live())dispose();return;}
      try{fn();}catch(err){notice=str(err?.message)||'Не удалось выполнить действие.';render();}
    }
    function closeDialog(){const d=dialogState;dialogState=null;if(!d)return;try{d.node.returnValue='cancel';if(d.node.open)d.node.close('cancel');d.node.remove();}catch(_){}}
    function dispose(){if(disposed)return;disposed=true;sequence++;abort?.abort();abort=null;members=[];closeDialog();container.replaceChildren();activeInstances.delete(dispose);}
    function invalidate(){blocked=true;members=[];closeDialog();abort?.abort();container.replaceChildren(e('p','task-note','Доступ к участникам и задачам не подтверждён. Откройте кабинет компании повторно.'));adapter.onAccessLost?.();}
    async function refreshMembers(){return false;}
    function inProjectFilter(t,map){
      if(filters.project==='all')return true;
      if(filters.project==='active')return !map.get(t.projectId)?.archived;
      if(filters.project==='archive')return !!map.get(t.projectId)?.archived;
      return filters.project==='p:'+t.projectId;
    }
    function filterMatch(t,today,map){
      if(!inProjectFilter(t,map))return false;
      if(filters.priority!=='all'&&filters.priority!==t.priority)return false;
      if(filters.assignee!=='all'&&filters.assignee!==assignmentKey(t))return false;
      if(filters.status==='open')return ACTIVE.has(t.status);
      if(filters.status==='overdue')return ACTIVE.has(t.status)&&!!t.dueDate&&t.dueDate<today;
      if(filters.status==='today')return ACTIVE.has(t.status)&&t.dueDate===today;
      return filters.status==='all'||filters.status===t.status;
    }
    function mutate(fn,message){
      if(!editable())throw Error('Права или рабочее пространство изменились. Изменения не сохранены.');
      const current=load();fn(current);const next=model.normalize(current);
      if(!editable()||adapter.commitExecution(next)===false)throw Error('Рабочее пространство изменилось. Изменения не сохранены.');
      notice=message;render();return true;
    }
    function updateTask(s,id,next){const i=s.tasks.findIndex(t=>t.id===id);if(i<0)throw Error('Задача больше не найдена.');s.tasks[i]=next;}
    function setStatus(id,status){
      if(!editable())return;
      if(status==='cancelled'&&typeof root.confirm==='function'&&!root.confirm('Отменить задачу? Запись останется в истории.')){render();return;}
      mutate(s=>{const t=s.tasks.find(t=>t.id===id);if(!t)throw Error('Задача больше не найдена.');updateTask(s,id,model.transition(t,status));},'Статус задачи обновлён.');
    }
    function openTask(id=''){
      if(!editable())return;closeDialog();const before=id?load().tasks.find(t=>t.id===id):null;if(id&&!before)return;
      const ps=projects();if(!before&&!ps.length){notice='Сначала создайте проект.';render();return;}
      const d=e('dialog','modal task-dialog execution-dialog'),form=e('form','task-form'),h=e('h2','',before?'Редактировать задачу':'Новая задача');d.append(h,form);
      const project=select('projectId',ps.map(p=>[p.id,p.name]),filters.project.startsWith('p:')&&ps.some(p=>p.id===filters.project.slice(2))?filters.project.slice(2):(adapter.activeProjectId&&ps.some(p=>p.id===adapter.activeProjectId)?adapter.activeProjectId:ps[0]?.id));
      const title=input('title',before?.title||'');title.required=true;title.maxLength=250;
      const description=e('textarea');description.name='description';description.value=before?.description||'';description.maxLength=4000;description.rows=4;
      const due=input('dueDate',before?before.dueDate:(mode==='calendar'?selectedDay:''),'date');
      const priority=select('priority',Object.entries(PRIORITY),before?.priority||'normal');
      const assignmentBox=e('div','task-assignment-field'),assignmentMessage=e('p','muted');
      let assignmentControl,clearImported,initialKey='keep',first=true;
      const submit=e('button','btn primary','Сохранить');submit.type='submit';submit.dataset.executionAction='save-task';
      const error=e('p','task-note');error.setAttribute('role','alert');error.hidden=true;
      function drawAssignee(){
        if(!dialogState||dialogState.node!==d)return;
        if(!cloud()){assignmentControl=input('assignee',before?.assigneeName||'');assignmentControl.maxLength=200;assignmentControl.placeholder='Имя ответственного';assignmentBox.replaceChildren(field('Ответственный (необязательно)',assignmentControl));if(before?.assigneeId){clearImported=input('clearImported','','checkbox');assignmentBox.append(e('p','muted','В копии сохранена ссылка на участника облачной компании. Она не подтверждена в личном пространстве.'),field('Снять прежнее назначение',clearImported));}return;}
        const previous=first?initialKey:assignmentControl?.value||'keep';first=false;
        const old=before&&(before.assigneeId||before.assigneeName);
        const choices=[...(old?[['keep','Оставить: '+assigneeLabel(before)]]:[]),['none','Не назначен'],...members.map(m=>['id:'+m.id,m.name])];
        const safe=choices.some(([v])=>v===previous)?previous:(old?'keep':'none');
        assignmentControl=select('assignee',choices,safe);
        assignmentMessage.textContent=memberState==='ready'?'Назначить можно только текущего участника компании. Внешние сообщения не отправляются; внутренние уведомления появляются после облачного сохранения.':memberState==='loading'?'Загрузка текущих участников…':'Список участников недоступен. Можно оставить назначение или снять его, не выбирая нового участника.';
        assignmentBox.replaceChildren(field('Ответственный',assignmentControl),assignmentMessage);
      }
      form.append(before?e('p','muted','Проект: '+(projectMap([before]).get(before.projectId)?.name||before.projectName)+(projectMap([before]).get(before.projectId)?.archived?' · архив':'')):field('Проект',project),field('Название задачи',title),field('Описание',description),append(e('div','form-grid'),field('Срок',due),field('Приоритет',priority)),assignmentBox,error,append(e('div','task-actions actions'),btn('Отмена','cancel-task',closeDialog),submit));
      dialogState={node:d,refreshAssignee:drawAssignee};drawAssignee();doc.body.append(d);
      d.addEventListener('close',()=>{if(dialogState?.node===d)dialogState=null;d.remove();});
      form.addEventListener('submit',ev=>{
        ev.preventDefault();if(!dialogState||dialogState.node!==d||!editable()){closeDialog();return;}
        try{
          const patch={title:title.value.trim(),description:description.value,priority:priority.value,dueDate:due.value,assigneeId:'',assigneeName:''};
          if(!patch.title)throw Error('Введите название задачи.');
          if(cloud()){
            const value=assignmentControl.value;
            if(value==='keep'&&before){patch.assigneeId=before.assigneeId;patch.assigneeName=before.assigneeName;}
            else if(value.startsWith('id:')){const memberId=value.slice(3);if(memberState!=='ready'||!members.some(m=>m.id===memberId))throw Error('Выберите текущего участника компании.');patch.assigneeId=memberId;}
          }else{patch.assigneeName=assignmentControl.value.trim();if(before?.assigneeId&&!patch.assigneeName&&!clearImported?.checked)patch.assigneeId=before.assigneeId;}
          mutate(s=>{if(before){const t=s.tasks.find(t=>t.id===before.id);if(!t||JSON.stringify(t)!==JSON.stringify(before))throw Error('Задача изменилась. Откройте её снова.');updateTask(s,before.id,model.update(t,patch));selectedTask=before.id;}else{const p=projects().find(x=>x.id===project.value);if(!p)throw Error('Проект больше недоступен.');const t=model.create(p,patch);s.tasks.push(t);selectedTask=t.id;filters.project='p:'+t.projectId;filters.status='all';filters.assignee='all';filters.priority='all';page=0;if(mode==='calendar'&&t.dueDate){selectedDay=t.dueDate;month=monthOf(selectedDay);}}},before?'Задача обновлена.':'Задача создана.');
          closeDialog();
        }catch(err){error.textContent=str(err?.message)||'Проверьте поля задачи.';error.hidden=false;}
      });
      if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');
      if(cloud())refreshMembers();
    }
    function taskCard(t,map,today){
      const p=map.get(t.projectId),late=ACTIVE.has(t.status)&&t.dueDate&&t.dueDate<today;
      const card=e('article','task-card execution-task-card panel');card.dataset.taskId=t.id;if(t.id===selectedTask)card.dataset.selected='true';
      const header=append(e('div','panel-head'),e('h3','',t.title),badge('task-status',t.status,STATUS[t.status]||'—'));
      const meta=append(e('div','task-meta'),e('span','task-project',(p?.code?p.code+' · ':'')+(p?.name||t.projectName)+(p?.archived?' · архив':'')),badge('task-priority',t.priority,PRIORITY[t.priority]||'—'),e('span','task-assignee',assigneeLabel(t)),e('span',late?'task-due overdue execution-overdue':'task-due',late?'Просрочено · '+fmt(t.dueDate,true):t.dueDate?'Срок · '+fmt(t.dueDate,true):'Без срока'));
      card.append(header,meta);
      if(t.description){const details=e('details','task-description');details.append(e('summary','','Описание'),e('p','',t.description));card.append(details);}
      const actions=e('div','task-actions actions');
      if(p&&!p.archived&&typeof adapter.openProject==='function')actions.append(btn('Открыть проект','open-project',()=>adapter.openProject(t.projectId),'',{id:t.id}));
      if(editable()){
        actions.append(btn('Изменить','edit-task',()=>openTask(t.id),'',{id:t.id}));
        const choices=Object.entries(STATUS).filter(([v])=>v!==t.status);
        const change=select('status:'+t.id,[['','Изменить статус…'],...choices], '');change.setAttribute('aria-label','Статус задачи «'+t.title+'»');change.dataset.executionAction='status';change.dataset.id=t.id;
        change.addEventListener('change',()=>guard(()=>{if(Object.hasOwn(STATUS,change.value))setStatus(t.id,change.value);}));
        actions.append(change);
      }
      if(actions.childNodes.length)card.append(actions);return card;
    }
    function pagination(total,index,setIndex,action){
      const pages=Math.max(1,Math.ceil(total/24));if(pages===1)return null;
      const prev=btn('Назад',action+'-prev',()=>{selectedTask='';setIndex(index-1);render();}),next=btn('Далее',action+'-next',()=>{selectedTask='';setIndex(index+1);render();});prev.disabled=index===0;next.disabled=index>=pages-1;return append(e('div','task-actions actions'),prev,e('span','muted','Страница '+(index+1)+' из '+pages),next);
    }
    function list(tasks,map,today,isAgenda=false){
      const wrap=e('div','task-list execution-task-list');if(!tasks.length){wrap.append(e('p','empty',isAgenda?'На этот день задач по фильтру нет.':'Задач по выбранным условиям нет.'));return wrap;}
      let index=isAgenda?agendaPage:page;index=Math.max(0,Math.min(index,Math.ceil(tasks.length/24)-1));if(isAgenda)agendaPage=index;else page=index;
      tasks.slice(index*24,index*24+24).forEach(t=>wrap.append(taskCard(t,map,today)));
      const pager=pagination(tasks.length,index,i=>{if(isAgenda)agendaPage=i;else page=i;},isAgenda?'agenda':'list');if(pager)wrap.append(pager);return wrap;
    }
    function calendar(tasks,map,today){
      const section=e('section','panel execution-calendar');
      const toolbar=append(e('div','calendar-toolbar execution-calendar-nav'),btn('‹','prev-month',()=>{selectedTask='';month=moveMonth(month,-1);selectedDay=month+'-01';agendaPage=0;render();}),e('h2','',formatMonth(month)),btn('›','next-month',()=>{selectedTask='';month=moveMonth(month,1);selectedDay=month+'-01';agendaPage=0;render();}),btn('Сегодня','today',()=>{selectedTask='';selectedDay=today;month=monthOf(today);agendaPage=0;render();}));
      toolbar.childNodes[0].setAttribute('aria-label','Предыдущий месяц');toolbar.childNodes[2].setAttribute('aria-label','Следующий месяц');
      const weekdays=e('div','calendar-weekdays');['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].forEach(w=>weekdays.append(e('span','execution-weekday',w)));
      const grid=e('div','calendar-grid');const byDay=new Map();for(const t of tasks){if(!t.dueDate)continue;if(!byDay.has(t.dueDate))byDay.set(t.dueDate,[]);byDay.get(t.dueDate).push(t);}
      for(const cell of monthCells(month)){
        const items=byDay.get(cell.date)||[],b=e('button','calendar-day execution-day'+(cell.outside?' outside-month':''));b.type='button';b.dataset.executionAction='day';b.dataset.date=cell.date;b.dataset.outside=String(cell.outside);b.dataset.today=String(cell.date===today);
        b.setAttribute('aria-pressed',String(cell.date===selectedDay));if(cell.date===today)b.setAttribute('aria-current','date');
        b.setAttribute('aria-label',fmt(cell.date,true)+' · задач: '+items.length);b.append(e('span','execution-day-number',cell.day));if(items.length){b.append(e('span','execution-day-count',items.length));if(cell.date<today&&items.some(t=>ACTIVE.has(t.status)))b.append(e('small','execution-overdue','Проср.'));}
        b.addEventListener('click',()=>guard(()=>{selectedTask='';selectedDay=cell.date;month=monthOf(cell.date);agendaPage=0;render();}));grid.append(b);
      }
      const selected=byDay.get(selectedDay)||[],agenda=append(e('div','calendar-agenda execution-day-tasks'),e('h3','',fmt(selectedDay,true)+' · '+selected.length+' задач'),list(selected,map,today,true));
      const undated=tasks.filter(t=>!t.dueDate);section.append(toolbar,weekdays,grid,agenda);
      if(undated.length){const pending=e('details','calendar-agenda');pending.append(e('summary','','Без срока · '+undated.length),list(undated,map,today));section.append(pending);}
      return section;
    }
    function render(){
      if(!readable()){if(!live())dispose();return;}
      const state=load(),today=getToday(),map=projectMap(state.tasks);
      if(filters.project.startsWith('p:')&&!map.has(filters.project.slice(2)))filters.project='active';
      const summary=model.dueSummary({tasks:state.tasks.filter(t=>inProjectFilter(t,map))},today);
      if(selectedTask){const task=state.tasks.find(t=>t.id===selectedTask);if(task&&mode==='calendar'&&task.dueDate){selectedDay=task.dueDate;month=monthOf(selectedDay);}}
      const outer=e('div','execution-dashboard');
      if(notice){const n=e('p','task-note',notice);n.setAttribute('role','status');outer.append(n);}
      outer.append(e('p','muted','Сроки и ответственные — внутренние записи. Задачи не изменяют сметы, заказы и документы. Внешние сообщения не отправляются; внутренние уведомления появляются после облачного сохранения.'));
      if(cloud()&&memberState!=='ready')outer.append(append(e('div','task-note actions'),e('span','',memberState==='loading'?'Проверяем список участников…':'Имена участников пока не подтверждены.'),btn('Обновить участников','refresh-members',refreshMembers)));
      const metrics=e('div','cards execution-summary');
      for(const [label,value] of [['В работе',summary.open],['Просрочено',summary.overdue],['Срок сегодня',summary.dueToday],['Без срока',summary.withoutDeadline]])metrics.append(append(e('div','metric'),e('span','',label),e('strong','metric-value',value)));
      outer.append(metrics,e('p','muted',filters.project==='active'?'Показатели действующих проектов. Архив доступен в фильтре «Проект».':'Показатели по выбранному фильтру проектов.'));
      const proj=select('project',[['active','Действующие проекты'],['archive','Архив проектов'],['all','Включая архив'],...[...map.values()].map(p=>['p:'+p.id,(p.name||'Проект')+(p.archived?' · архив':'')])],filters.project);proj.id='execution-project';
      const status=select('statusFilter',[['all','Все статусы'],['open','Открытые'],['overdue','Просроченные'],['today','Срок сегодня'],...Object.entries(STATUS)],filters.status);status.id='execution-status';
      const priority=select('priorityFilter',[['all','Все приоритеты'],...Object.entries(PRIORITY)],filters.priority);priority.id='execution-priority';
      const keys=new Map([['none','Не назначен']]);if(cloud())for(const m of members)keys.set('id:'+m.id,m.name);
      for(const t of state.tasks){const key=assignmentKey(t);if(!keys.has(key))keys.set(key,assigneeLabel(t));}
      if(filters.assignee!=='all'&&!keys.has(filters.assignee))filters.assignee='all';
      const assignee=select('assigneeFilter',[['all','Все ответственные'],...keys],filters.assignee);assignee.id='execution-assignee';
      for(const [el,key] of [[proj,'project'],[status,'status'],[priority,'priority'],[assignee,'assignee']])el.addEventListener('change',()=>guard(()=>{filters[key]=el.value;selectedTask='';page=agendaPage=0;render();}));
      const toolbar=append(e('div','panel execution-filters execution-toolbar'),field('Проект',proj),field('Статус / срок',status),field('Приоритет',priority),field('Ответственный',assignee),editable()?btn('+ Новая задача','create-task',()=>openTask(),'primary'):null);
      outer.append(toolbar);
      const tasks=state.tasks.filter(t=>filterMatch(t,today,map)).sort(sortTasks);
      if(selectedTask){const i=tasks.findIndex(t=>t.id===selectedTask);if(i>=0&&mode==='tasks')page=Math.floor(i/24);}
      if(mode==='calendar')outer.append(calendar(tasks,map,today));else outer.append(e('p','muted','Задач по фильтру: '+tasks.length),list(tasks,map,today));
      container.replaceChildren(outer);
    }
    if(selectedTask){const target=load().tasks.find(t=>t.id===selectedTask);if(target){filters.project='p:'+target.projectId;filters.status='all';}}
    activeInstances.add(dispose);render();if(cloud()){refreshMembers();render();}
    return Object.freeze({refresh:render,dispose});
  }
  function closeAll(){for(const f of [...activeInstances])f();}
  const api=Object.freeze({mount,closeAll,monthCells,moveMonth,localDate,STATUS,PRIORITY});
  root.SpecExecutionUI=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
