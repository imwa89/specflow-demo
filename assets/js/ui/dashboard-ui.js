
/* SpecFlow dashboard concept — no networking or storage; read-only statistics. */
(function(root,factory){
  "use strict";
  const api=factory(root);
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.SpecDashboard=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(root){
  "use strict";
  const STAGES=Object.freeze({
    draft:"Черновик",sent:"КП отправлено",won:"Заказ получен",lost:"Не состоялся"
  });
  const STAGE_KEYS=Object.keys(STAGES);
  const str=(v,max=4000)=>typeof v==="string"?v.slice(0,max):"";
  const dateOK=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&
    Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
  function localDate(now=new Date()){
    const pad=n=>String(n).padStart(2,"0");
    return now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
  }
  function money(c){
    if(c===null||c===undefined)return "—";
    try{
      const value=typeof c==="bigint"?c:BigInt(c),negative=value<0n,abs=negative?-value:value;
      return (negative?"−":"")+new Intl.NumberFormat("ru-RU").format(abs/100n)+(abs%100n?","+String(abs%100n).padStart(2,"0"):"")+" ₽";
    }catch(_){return "—";}
  }
  function count(n){return Number.isSafeInteger(n)&&n>=0?new Intl.NumberFormat("ru-RU").format(n):"—";}
  function formatDate(s,{long=false}={}){
    if(!dateOK(s))return "Без даты";
    return new Intl.DateTimeFormat("ru-RU",long?{day:"numeric",month:"long",year:"numeric",timeZone:"UTC"}:{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(s+"T00:00:00Z"));
  }
  function computeStats(state,options={}){
    // Finance, procurement and deadline semantics live in the single tested
    // metrics module. Do not recalculate with UI-only approximations.
    const metrics=root.SpecDashboardMetrics||(typeof module==="object"&&module.exports?
      require("./dashboard-metrics.js"):null);
    if(!metrics||typeof metrics.computeStats!=="function")throw TypeError("SpecDashboard: load dashboard-metrics.js first.");
    return metrics.computeStats(state,options);
  }

  /* DOM renderer with no innerHTML interpolation or direct network actions. */
  const iconPaths={
    plus:"M12 5v14M5 12h14",
    list:"M4 6h16M4 12h16M4 18h16M2 6h.01M2 12h.01M2 18h.01",
    folder:"M3 7h6l2 2h10v10H3z",
    box:"M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 5 9-5M12 12v9",
    flow:"M4 5h16M4 12h11M4 19h6",
    clock:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l4 2",
    lock:"M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3",
    money:"M5 5h9a4 4 0 0 1 0 8H5m3-8v15m-4-3h10",
    book:"M6 3h10l4 4v14H6zM16 3v5h4M9 12h8M9 16h8",
    calendar:"M4 6h16v15H4zM4 11h16M8 3v5M16 3v5",
    check:"M5 12l5 5 9-10",
    arrow:"M8 5l7 7-7 7"
  };
  function renderIcon(doc,name){
    const ns="http://www.w3.org/2000/svg";
    const svg=doc.createElementNS(ns,"svg");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("width","24");svg.setAttribute("height","24");svg.setAttribute("aria-hidden","true");svg.setAttribute("focusable","false");
    const path=doc.createElementNS(ns,"path");path.setAttribute("d",iconPaths[name]||iconPaths.list);path.setAttribute("fill","none");path.setAttribute("stroke","currentColor");path.setAttribute("stroke-width","1.7");path.setAttribute("stroke-linecap","round");path.setAttribute("stroke-linejoin","round");svg.append(path);return svg;
  }
  function mount(container,adapter={}){
    if(!container||typeof container.replaceChildren!=="function")throw TypeError("SpecDashboard: missing container");
    const doc=container.ownerDocument||root.document;
    if(!doc)throw TypeError("SpecDashboard: missing ownerDocument");
    const e=(tag,cls="",value)=>{const n=doc.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=String(value);return n;};
    const append=(el,...nodes)=>{el.append(...nodes.filter(Boolean));return el;};
    let disposed=false,last=null;
    const valid=()=>!disposed&&container.isConnected!==false&&(typeof adapter.isCurrent!=="function"||adapter.isCurrent()===true);
    const call=(fn,...args)=>typeof fn==="function"?()=>{if(!valid()){dispose();return;}fn(...args);}:null;
    const create=()=>typeof adapter.newProject!=="function"?null:call(()=>{const ctx=typeof adapter.getContext==="function"?adapter.getContext():adapter.context||{};if(ctx.editable!==false)adapter.newProject?.();});
    const nav=page=>call(adapter.navigate,page);
    const openProject=p=>call(adapter.openProject,p.id)||nav("projects");
    const openOrder=o=>call(adapter.openOrder,o.id,o.projectId)||nav("procurement");
    function button(label,fn,kind="",icon=""){
      if(!fn)return null;
      const b=e("button","btn"+(kind?" "+kind:""));b.type="button";if(icon)b.append(renderIcon(doc,icon));b.append(e("span","",label));b.addEventListener("click",fn);return b;
    }
    function badge(label,tone="neutral"){const b=e("span","dashboard-badge",label);b.dataset.tone=tone;return b;}
    function metric(icon,label,value,note,tone="neutral"){
      const card=e("article","dashboard-metric");card.dataset.tone=tone;
      card.append(append(e("div","dashboard-metric-head"),e("span","dashboard-label",label),append(e("span","dashboard-icon"),renderIcon(doc,icon))), e("strong","dashboard-metric-value",value), e("p","dashboard-metric-note",note));
      return card;
    }
    function panel(title,description,action){
      const p=e("section","dashboard-panel"),h=append(e("div"),e("h2","",title));if(description)h.append(e("p","dashboard-subtext",description));
      p.append(append(e("div","dashboard-panel-head"),h,action));return p;
    }
    function row(name,sub,trail,fn){
      const row=e(fn?"button":"div","dashboard-row");if(fn){row.type="button";row.addEventListener("click",fn);}
      row.append(append(e("div","dashboard-row-title"),e("strong","",name),sub?e("small","",sub):null),append(e("div","dashboard-row-trail"),...trail,fn?renderIcon(doc,"arrow"):null));return row;
    }
    function empty(icon,title,description,fn,label){
      return append(e("div","dashboard-empty"),append(e("span","dashboard-empty-icon"),renderIcon(doc,icon)),e("strong","",title),e("p","",description),button(label,fn));
    }
    function createHero(s,ctx){
      const h=e("header","dashboard-hero");
      const identity=ctx?.mode==="demo"?"Демонстрационные данные":ctx?.mode==="cloud"?(str(ctx.companyName)||"Рабочее пространство компании"):"Личные данные · в браузере";
      const eyebrow=append(e("div","dashboard-eyebrow"),badge(identity,ctx?.mode==="demo"?"warning":"neutral"),e("span","dashboard-date",formatDate(s.asOf,{long:true})));
      const copy=append(e("div","dashboard-hero-copy"),eyebrow,e("h1","","Главная"),e("p","",s.projectCount?"Проекты, сметы и поставки под контролем. Начните с того, что требует внимания.":"Создайте первый проект, чтобы собрать смету, подготовить КП и вести закупки в одном рабочем пространстве."));
      const actions=append(e("div","dashboard-actions"),ctx?.editable!==false?button("+ Новый проект",create(),"primary"):null,s.currentProject?button("Открыть текущую смету",openProject(s.currentProject)) : button("Все проекты",nav("projects")));
      copy.append(actions);
      const signal=append(e("aside","dashboard-focus"),append(e("div","dashboard-focus-head"),renderIcon(doc,"calendar"),e("h2","","На контроле")),e("p","dashboard-focus-label","По срокам на выбранную дату"),append(e("div","dashboard-focus-line"),e("span","","Просрочено проектов"),e("strong","",count(s.overdueProjects))),append(e("div","dashboard-focus-line"),e("span","","Контрольная дата сегодня"),e("strong","",count(s.dueToday))));
      if(ctx?.mode==="demo"||ctx?.hasDemoProject)copy.append(e("p","dashboard-subtext","В стартовом демо-проекте использованы вымышленные исходные данные. Проверьте и замените их перед реальным КП."));
      if(s.withoutDeadline)signal.append(e("small","",count(s.withoutDeadline)+" проект(ов) без контрольной даты."));
      h.append(copy,signal);return h;
    }
    function createMetrics(s){
      const d=s.delivery;
      const dValue=d.state==="unknown"?"—":(d.state==="partial"?"≥ ":"")+count(d.overdueOrders);
      const dNote=d.state==="unknown"?"Данные закупок недоступны":count(d.overdueLines)+" позиций с просрочкой"+(d.state==="partial"?" • часть заказов не проверена":"");
      const financeNote=s.activeCount===0?"Нет проектов в коммерческой работе":
        "Наценка, до налогов • оценено "+count(s.pricedProjects)+" из "+count(s.activeCount);
      return append(e("div","dashboard-kpis"),metric("folder","Активные сделки",count(s.activeCount),"Черновики и отправленные КП"),
        metric("money","Плановая прибыль",money(s.profitCents),financeNote,"green"),
        metric("clock","Просроченные заказы",dValue,dNote,d.overdueOrders>0?"warning":"neutral"),
        metric("lock","Документы","Досье","Права проверяются при открытии проекта","blue"));
    }
    function pipeline(s,ctx){
      const p=panel("Воронка проектов","Распределение по текущим статусам, не прогноз продаж.",button("Все проекты",nav("projects")));
      if(!s.projectCount){p.append(empty("flow","Пока нет проектов","Воронка заполнится по мере создания смет.",ctx?.editable!==false?create():null,"Создать проект"));return p;}
      const track=e("div","dashboard-pipeline-track");track.setAttribute("aria-hidden","true");
      for(const key of STAGE_KEYS){if(s.stages[key]===0)continue;const seg=e("span","dashboard-pipeline-segment");seg.dataset.stage=key;seg.style.flexGrow=String(s.stages[key]);track.append(seg);}
      const stages=e("div","dashboard-pipeline-legend");
      for(const key of STAGE_KEYS){
        const b=e(typeof adapter.showStage==="function"?"button":"div","dashboard-pipeline-stage");if(b.tagName.toLowerCase()==="button"){b.type="button";b.addEventListener("click",call(adapter.showStage,key));}
        b.dataset.stage=key;b.append(append(e("div","dashboard-stage-name"),e("span","dashboard-stage-mark"),e("span","",STAGES[key])),e("strong","",count(s.stages[key])));stages.append(b);
      }
      p.append(track,stages);return p;
    }
    function projectsPanel(s){
      const p=panel("Проекты в работе","Сначала просроченные и ближайшие контрольные даты.",button("Перейти в проекты",nav("projects")));
      if(!s.activeProjects.length){p.append(empty("folder","Нет активных сделок","Черновики и отправленные КП появятся здесь.",nav("projects"),"Все проекты"));return p;}
      const list=e("div","dashboard-rows");
      for(const x of s.activeProjects){
        const dateLabel=x.deadlineState==="overdue"?"Просрочено · "+formatDate(x.deadline):x.deadlineState==="today"?"Сегодня":x.deadline?formatDate(x.deadline):"Без даты";
        const status=badge(STAGES[x.stage],x.stage==="sent"?"blue":"neutral");
        const label=badge(dateLabel,["overdue","today"].includes(x.deadlineState)?"warning":"neutral");
        list.append(row(x.name,[x.code,x.client].filter(Boolean).join(" · ")||"Заказчик не указан",[status,label],openProject(x)));
      }
      p.append(list);return p;
    }
    function deliveryPanel(s){
      const p=panel("Требуют внимания","Фактические остатки по оформленным заказам.",button("Закупки",nav("procurement")));
      const d=s.delivery;
      if(d.state==="unknown"){p.append(empty("box","Нет данных о поставках","Откройте раздел закупок, чтобы проверить заказы.",nav("procurement"),"Перейти в закупки"));return p;}
      if(d.items.length){
        const list=e("div","dashboard-rows");for(const x of d.items){
          list.append(row(x.number,x.supplier+" · "+x.projectName,
            [badge(count(x.overdueLines)+" поз. просрочено","warning"),x.deadline?e("small","dashboard-row-date",formatDate(x.deadline)):null].filter(Boolean),openOrder(x)));
        }p.append(list);
      }else p.append(empty("check",d.state==="partial"?"Нет подтверждённых просрочек":"По указанным срокам просрочек нет","Проверяются только оформленные и частично полученные заказы.",nav("procurement"),"Все заказы"));
      if(d.unknownDateLines>0)p.append(e("p","dashboard-note",count(d.unknownDateLines)+" активных позиций без установленной даты поставки."));
      if(d.state==="partial")p.append(e("p","dashboard-note","Не все заказы удалось проверить. Показаны подтверждённые данные."));
      return p;
    }
    function tasksPanel(s){
      const x=s.execution||{},p=panel("Задачи и сроки","Плановые сроки открытых задач действующих проектов.",button("Все задачи",nav("tasks")));
      if(x.state!=="loaded"){p.append(empty("calendar","Данные задач недоступны","Откройте раздел задач для проверки.",nav("tasks"),"Перейти в задачи"));return p;}
      const filters=e("div","dashboard-actions");
      filters.append(button(count(x.overdue)+" просрочено",call(adapter.showTasks,"overdue")||nav("tasks"),x.overdue?"primary":""),button(count(x.dueToday)+" сегодня",call(adapter.showTasks,"today")||nav("tasks")),button(count(x.open)+" открыто",call(adapter.showTasks,"open")||nav("tasks")));
      p.append(filters);
      if(x.items.length){
        const list=e("div","dashboard-rows");
        for(const t of x.items){const late=t.dueDate<s.asOf,day=late?"Просрочено · "+formatDate(t.dueDate):t.dueDate===s.asOf?"Сегодня":formatDate(t.dueDate);
          list.append(row(t.title,t.projectName,[badge(day,late||t.dueDate===s.asOf?"warning":"neutral")],call(adapter.openTask,t.id)||nav("tasks")));}
        p.append(list);
      }else p.append(empty("check",x.open?"Нет открытых задач с датой":"Нет открытых задач","Задачи без срока и архив доступны в отдельном разделе.",nav("tasks"),"Все задачи"));
      if(x.withoutDeadline)p.append(e("p","dashboard-note",count(x.withoutDeadline)+" открытых задач без срока."));
      if(x.archived)p.append(e("p","dashboard-note","Архив проектов: "+count(x.archived)+" задач (не включены в показатели)."));
      return p;
    }
    function documentsPanel(s){
      const p=panel("Закрытое досье","Схемы, РД, версии, договоры и акты в рабочем пространстве.",button("Досье проекта",nav("documents")));
      // Deliberately omit all review totals/records: this release has no
      // global, server-side ACL-filtered aggregation endpoint. Never fetch
      // all companies' documents or infer counts from local state.
      p.append(empty("lock","Документы доступны внутри проекта","Откройте досье. Там будут показаны только документы, к которым у вас есть доступ.",nav("documents"),"Открыть досье"));
      p.append(e("p","dashboard-subtext","Сводка согласований появится после отдельной проверки серверных прав доступа."));
      return p;
    }
    function financePanel(s){
      const p=panel("Финансы и закупочные обязательства","План смет сопоставляется с оформленными заказами. Это не учёт фактических платежей.",button("Закупки",nav("procurement")));
      const groups=e("div","dashboard-finance-groups");
      const planned=append(e("section","dashboard-finance-card"),e("h3","","План · активные сделки"),e("p","dashboard-subtext","Черновики и отправленные КП. Цена и себестоимость без НДС."));
      const moneyLine=(label,value)=>append(e("div","dashboard-finance-line"),e("span","",label),e("strong","",money(value)));
      planned.append(moneyLine("Оценочная цена",s.plannedNetCents),moneyLine("Плановая себестоимость",s.plannedCostCents),moneyLine("Плановая прибыль",s.plannedMarkupCents??s.profitCents));
      planned.append(e("small","dashboard-subtext","Оценено "+count(s.pricedProjects)+" из "+count(s.activeCount)+". Нулевые/неизвестные цены требуют проверки."));
      if(s.wonCount>0)planned.append(e("small","dashboard-subtext","Заказ получен: "+count(s.wonCount)+" · оценочная цена без НДС "+money(s.wonFinancial?.netCents)+". Не фактическая выручка."));
      groups.append(planned);
      const q=s.procurement||{},purchases=append(e("section","dashboard-finance-card"),e("h3","","Закупка · без НДС"),e("p","dashboard-subtext","По согласованным ценам оформленных заказов; не суммы оплаты."));
      purchases.append(moneyLine("Обязательства по заказам",q.committedNetCents),moneyLine("Получено по ценам заказа",q.receivedNetCents),moneyLine("Остаток к поставке",q.pendingNetCents));
      if(q.state==="partial")purchases.append(e("small","dashboard-subtext","Часть заказов не удалось проверить; показаны подтверждённые позиции."));
      if(q.state==="unknown")purchases.append(e("small","dashboard-subtext","Данные заказов пока недоступны."));
      if(q.reorderOrders>0)purchases.append(e("small","dashboard-subtext","Включены явные повторные заказы: "+count(q.reorderOrders)+"."));
      groups.append(purchases);p.append(groups);
      const variance=e("div","dashboard-variance");
      variance.append(append(e("div"),e("strong","","Отклонение закупки от сметы"),e("p","","Только сопоставимые позиции по тому же заказанному объёму, без НДС.")),e("strong","dashboard-variance-value",money(q.varianceCents)));
      if(Number.isSafeInteger(q.comparableLines)&&q.comparableLines>=0){variance.firstChild.append(e("small","dashboard-subtext",count(q.comparableLines)+" сопоставимых позиций"+(q.unknownPlanLines>0?" · "+count(q.unknownPlanLines)+" без оценки сметы":"")));}
      p.append(variance);
      if(q.comparableLines>0){
        p.append(append(e("div","dashboard-variance-compare"),
          append(e("div"),e("span","","Оценка тех же объёмов из снимка заявки"),e("strong","",money(q.comparablePlannedNetCents))),
          append(e("div"),e("span","","Согласованная закупка по сопоставимым строкам"),e("strong","",money(q.comparableCommittedNetCents)))));
      }
      return p;
    }
    function quick(ctx){
      const p=panel("Быстрые действия","");
      const grid=e("div","dashboard-shortcuts");
      const choices=[
        ["plus","Новая смета","Создать проект",ctx?.editable!==false?create():null],
        ["check","Контроль проекта","Этапы и согласование",nav("control")],
        ["list","Поиск","Проекты, заявки, задачи",nav("search")],
        ["flow","Отчёты","Внутренняя сводка",nav("report")],
        ["box","Закупки","Заявки и заказы",nav("procurement")],
        ["calendar","Календарь","Плановые сроки задач",nav("calendar")],
        ["list","Каталог","Оборудование и прайсы",nav("catalog")],
        ["book","Документы","Досье активного проекта",nav("documents")],
        ["folder","Шаблоны","Готовые комплектации",nav("templates")],
        ["flow","Проекты","Сделки и сроки",nav("projects")]
      ];
      for(const [icon,title,sub,fn] of choices){if(!fn)continue;const b=e("button","dashboard-shortcut");b.type="button";b.append(append(e("span","dashboard-icon"),renderIcon(doc,icon)),append(e("span","dashboard-shortcut-text"),e("strong","",title),e("small","",sub)),renderIcon(doc,"arrow"));b.addEventListener("click",fn);grid.append(b);}
      if(grid.childNodes.length)p.append(grid);return p;
    }
    function refresh(){
      if(disposed)return null;
      if(!valid()){dispose();return null;}
      const state=typeof adapter.getState==="function"?adapter.getState():adapter.state||{};
      const ctx=typeof adapter.getContext==="function"?adapter.getContext():adapter.context||{};
      // This component reads only the current working estimate/procurement
      // state. Document metadata and totals are not requested or rendered.
      const asOf=typeof adapter.getAsOf==="function"?adapter.getAsOf():localDate();
      last=computeStats(state,{asOf,calculate:adapter.calculate||root.SpecCalc?.calculate,
        procurementCalculate:adapter.procurementCalculate||root.SpecProcurement?.calculate,
        delivery:adapter.delivery||root.SpecProcurement?.delivery});
      const dashboard=e("div","sf-dashboard");dashboard.append(createHero(last,ctx),createMetrics(last));
      if(last.invalidProjects>0)dashboard.append(e("p","dashboard-note","Часть некорректных записей проектов исключена из обзора. Проверьте данные."));
      dashboard.append(pipeline(last,ctx),
        append(e("div","dashboard-columns"),projectsPanel(last),deliveryPanel(last)),
        financePanel(last),append(e("div","dashboard-columns"),tasksPanel(last),documentsPanel(last)),quick(ctx));
      container.replaceChildren(dashboard);return last;
    }
    function dispose(){if(disposed)return;disposed=true;last=null;container.replaceChildren();}
    refresh();return Object.freeze({refresh,dispose,getStats:()=>last});
  }
  return Object.freeze({computeStats,mount,money,formatDate,localDate,STAGES});
});
