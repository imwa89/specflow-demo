
/* SpecFlow rich synthetic workspace. Pure factory: no storage, network,
 * credentials, actual customers/suppliers, file uploads, or external actions.
 * The application must keep demo scope separate from real local/cloud work. */
(function(root,factory){
  "use strict";
  const api=factory(root);
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.SpecDemo=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(root){
  "use strict";
  const VERSION="specflow-demo-v2";
  const LABEL="ДЕМО · Вымышленные данные";
  const DISCLAIMER="Демонстрационные данные: условные объекты, комплектующие, цены и сроки. Не использовать как инженерный проект, рабочий прайс или реальное предложение поставщика.";
  const SELLER="Учебная проектная мастерская «Контур Демо»";
  const SUPPLIERS=["Демо-поставщик А","Демо-поставщик Б","Демо-поставщик В"];
  const clone=v=>JSON.parse(JSON.stringify(v));
  function dateOK(value){
    return typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
      Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
  }
  function localToday(now=new Date()){
    const pad=n=>String(n).padStart(2,"0");
    return String(now.getFullYear()).padStart(4,"0")+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
  }
  function dayOffset(asOf,delta){
    if(!dateOK(asOf)||!Number.isInteger(delta)||Math.abs(delta)>3650)throw Error("Некорректная дата демо.");
    const d=new Date(asOf+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+delta);
    const value=d.toISOString().slice(0,10);if(!dateOK(value))throw Error("Дата демо за пределом диапазона.");return value;
  }
  const timestamp=(asOf,delta,hour=10)=>dayOffset(asOf,delta)+"T"+String(hour).padStart(2,"0")+":00:00.000Z";
  // A genuine empty local key only; a blank string or corrupt JSON must be
  // handled by recovery, never replaced with the demo. This does not read or
  // write localStorage. The caller supplies its already-read raw value.
  function shouldSeedBlankLocal({mode,raw}={}){return mode==="local"&&raw===null;}
  function isSyntheticProject(project){return typeof project?.id==="string"&&project.id.startsWith(VERSION+"-project-");}
  function requireDependencies(opts){
    const d={seed:opts.seed||root.SpecSeed,calc:opts.calc||root.SpecCalc,procurement:opts.procurement||root.SpecProcurement,
      execution:opts.execution||root.SpecExecution,config:opts.config||root.SpecConfig,revisions:opts.revisions||root.SpecRevisions};
    if(!Array.isArray(d.seed?.catalog)||!Array.isArray(d.seed?.templates)||
      typeof d.calc?.calculate!=="function"||typeof d.procurement?.createRequest!=="function"||
      typeof d.procurement?.normalize!=="function"||typeof d.execution?.create!=="function"||
      typeof d.execution?.normalize!=="function")throw Error("Для демонстрации нужны SpecSeed, SpecCalc, SpecProcurement и SpecExecution.");
    return d;
  }
  const SERIES=[
    {name:"Насосная станция · два шкафа управления",client:"Учебный объект «Север-7»",stage:"won",deadline:5,created:-30,updated:-1,groups:[["pump","ШУ насосной линии",2]],markup:24,overhead:8},
    {name:"Автоматика приточно-вытяжной системы",client:"Учебный объект «Воздух-3»",stage:"sent",deadline:-3,created:-22,updated:-2,groups:[["air","ШУ приточной установки",1],["io","Шкаф сигналов",1]],markup:22,overhead:10},
    {name:"Шкаф автоматизации теплового пункта",client:"Учебный объект «Тепло-5»",stage:"draft",deadline:4,created:-10,updated:0,groups:[["pump","Шкаф насосов",1],["io","Шкаф ПЛК и связи",1]],markup:20,overhead:9},
    {name:"Удалённый ввод-вывод · комплект шкафов",client:"Учебный объект «Контур-4»",stage:"won",deadline:12,created:-28,updated:-4,groups:[["io","Типовой шкаф I/O",3]],markup:18,overhead:7},
    {name:"Реконструкция системы вентиляции",client:"Учебный объект «Поток-9»",stage:"sent",deadline:9,created:-16,updated:-3,groups:[["air","Шкаф вентиляции",2]],markup:21,overhead:8},
    {name:"Резервная насосная линия",client:"Учебный объект «Резерв-2»",stage:"lost",deadline:-12,created:-35,updated:-12,groups:[["pump","Шкаф резервной линии",1]],markup:19,overhead:8},
    {name:"Диспетчеризация · предварительный расчёт",client:"Учебный объект «Сигнал-1»",stage:"draft",deadline:null,created:-3,updated:0,groups:[["io","Шкаф диспетчеризации",1]],markup:20,overhead:10,unpriced:true}
  ];
  function buildProject(spec,index,asOf,templates,catalog){
    const id=VERSION+"-project-"+String(index+1).padStart(2,"0"),groups=[],rows=[],labor=[];
    for(const [g,[templateId,name,qty]] of spec.groups.entries()){
      const t=templates.get(templateId);if(!t)throw Error("Учебный шаблон "+templateId+" отсутствует.");
      const assemblyId=id+"-group-"+(g+1);groups.push({id:assemblyId,name,qty});
      for(const [i,r] of t.rows.entries()){
        const base=catalog.get(r.catalogId||r._id);if(!base)throw Error("Неизвестная позиция учебного каталога.");
        rows.push({id:assemblyId+"-row-"+(i+1),catalogId:base.id,name:base.name,sku:base.sku,brand:base.brand,category:base.category,
          unit:base.unit,price:base.price,qty:r.qty,discount:i===0&&index%2===0?2:0,assemblyId});
      }
      for(const [i,r] of t.labor.entries()){
        labor.push({id:assemblyId+"-labor-"+(i+1),name:r.name,hours:r.hours,rate:r.rate,assemblyId});
      }
    }
    // Shared project preparation is independent of the number of cabinets.
    const wire=Array.from(catalog.values()).find(c=>c.sku==="SF-WIRE");
    if(wire&&index%2===0)rows.push({id:id+"-shared-wire",catalogId:wire.id,name:"Монтажный провод · общий резерв",sku:wire.sku,brand:wire.brand,category:wire.category,unit:wire.unit,price:wire.price,qty:12,discount:0,assemblyId:""});
    const engineering=templates.get("pump")?.labor?.[0];
    if(engineering)labor.push({id:id+"-shared-engineering",name:"Итоговая проверка комплектации проекта",hours:2,rate:engineering.rate,assemblyId:""});
    if(spec.unpriced)rows[0].price=0;
    return {
      id,name:spec.name+" · ДЕМО",client:spec.client,contact:"",seller:SELLER,sellerDetails:"",
      stage:spec.stage,code:"DEMO-"+asOf.slice(0,4)+"-"+String(index+1).padStart(3,"0"),
      createdAt:timestamp(asOf,spec.created),updated:timestamp(asOf,spec.updated,13),
      deadline:spec.deadline===null?"":dayOffset(asOf,spec.deadline),validity:"Учебный пример · 15 дней",
      rows,labor,assemblies:groups,overheadPct:spec.overhead,markupPct:spec.markup,vatPct:20,
      notes:DISCLAIMER+(spec.unpriced?" Одна демонстрационная цена не задана — её нужно уточнить.":"")
    };
  }
  const quotePrice=(estimate,multiplier,index)=>Math.max(.01,Math.round(estimate*multiplier*(1+(index%3-1)*.008)*100)/100);
  function quote(P,request,multiplier,asOf,due,days){
    const patch={expectedDate:dayOffset(asOf,due),lines:request.lines.map((l,i)=>({id:l.id,unitPrice:quotePrice(l.estimatePrice,multiplier,i),
        discount:i%4===0?2:0,vatPct:20,leadDays:days+(i%2),expectedDate:dayOffset(asOf,due+(i%3===0?0:1))}))};
    return P.transitionRequest(P.editRequest(request,patch),"quoted");
  }
  function createProcurement(d,projects,asOf){
    const P=d.procurement,requests=[],orders=[];
    // All RFQs/orders are rebuilt using the real model's snapshot constructors.
    const draft=(p,n,supplier,due,created=-18)=>P.createRequest(p,{
      number:"ЗП-DEMO-"+n,supplier,expectedDate:dayOffset(asOf,due),createdAt:timestamp(asOf,created),
      vatPct:20,notes:"Вымышленная заявка. Ничего поставщику не отправлялось."
    });
    function comparison(p,n,due){
      const base=draft(p,n+"-A",SUPPLIERS[0],due);
      const b=P.copyRequest(base,{number:"ЗП-DEMO-"+n+"-B",supplier:SUPPLIERS[1],createdAt:timestamp(asOf,-17),
        expectedDate:dayOffset(asOf,due+2),vatPct:20,notes:"Условное альтернативное предложение."});
      const c=P.copyRequest(base,{number:"ЗП-DEMO-"+n+"-C",supplier:SUPPLIERS[2],createdAt:timestamp(asOf,-16),
        expectedDate:dayOffset(asOf,due+5),vatPct:20,notes:"Цены ещё не заполнены (учебный пример)."});
      return [quote(P,base,.98,asOf,due,5),quote(P,b,1.04,asOf,due+2,7),P.transitionRequest(c,"requested")];
    }
    const selected=comparison(projects[0],"001",-3),winner=selected[0];
    let order=P.createOrderFromRequest(winner,{number:"ЗК-DEMO-001",expectedDate:dayOffset(asOf,-3),createdAt:timestamp(asOf,-14),
      existingOrders:orders,notes:"Вымышленный оформленный заказ. Частичная приёмка показана только в демо."});
    order=P.transitionOrder(order,"ordered");
    // First line only partly fulfilled; another line completely received.
    order=P.addReceipt(order,order.lines[0].id,1,dayOffset(asOf,-2),"Учебное поступление части корпусов.");
    if(order.lines.length>1)order=P.addReceipt(order,order.lines[1].id,order.lines[1].qty,dayOffset(asOf,-1),"Учебная приёмка второй позиции.");
    orders.push(order);
    requests.push(P.transitionRequest(winner,"ordered"),...selected.slice(1));
    // Another comparable set remains open for choosing a supplier.
    requests.push(...comparison(projects[1],"002",6));
    // Already received sample order for the project where procurement is complete.
    const delivered=quote(P,draft(projects[3],"003",SUPPLIERS[1],-6,-20),1.01,asOf,-6,5);
    let complete=P.transitionOrder(P.createOrderFromRequest(delivered,{number:"ЗК-DEMO-003",createdAt:timestamp(asOf,-15),
      expectedDate:dayOffset(asOf,-6),notes:"Учебный полностью полученный заказ.",existingOrders:orders}),"ordered");
    for(const l of complete.lines)complete=P.addReceipt(complete,l.id,l.qty,dayOffset(asOf,-5),"Учебная полная приёмка.");
    orders.push(complete);requests.push(P.transitionRequest(delivered,"ordered"));
    // Upcoming order and a draft request from unrelated projects.
    const incoming=quote(P,draft(projects[4],"004",SUPPLIERS[2],8,-8),.995,asOf,8,7);
    let next=P.createOrderFromRequest(incoming,{number:"ЗК-DEMO-004",createdAt:timestamp(asOf,-5),expectedDate:dayOffset(asOf,8),
      notes:"Учебный заказ с будущей поставкой.",existingOrders:orders});
    next=P.transitionOrder(next,"ordered");orders.push(next);requests.push(P.transitionRequest(incoming,"ordered"));
    requests.push(draft(projects[2],"005",SUPPLIERS[0],11,-2));
    return P.normalize({requests,orders});
  }
  function createTasks(d,projects,asOf){
    const E=d.execution,tasks=[];
    const plan=[
      [0,"Проверить неполное поступление корпусов","high","in_progress",-2,"Снабжение (демо)","Сверка количества с условным заказом."],
      [0,"Уточнить остаток комплектующих","high","todo",0,"Снабжение (демо)","Отследить учебную поставку, без связи с поставщиком."],
      [0,"Подготовить монтажную документацию","normal","done",-4,"Инженер (демо)","Учебная отметка выполнения."],
      [1,"Сравнить предложения поставщиков","high","in_progress",-1,"Снабжение (демо)","Сравнить одинаковый учебный BOM."],
      [1,"Уточнить состав КП","high","todo",0,"Руководитель проекта (демо)","Проверить условную комплектацию."],
      [1,"Зафиксировать версию сметы для согласования","normal","todo",2,"Инженер (демо)","Версия демо."],
      [2,"Подготовить проектную спецификацию","normal","in_progress",3,"Инженер (демо)","Проверить группы шкафов."],
      [2,"Оценить трудозатраты","low","todo",5,"Сметчик (демо)","Учебная задача."],
      [2,"Подготовить перечень сигналов","normal","done",-1,"Инженер (демо)","Учебная отметка выполнения."],
      [3,"Отметить приёмку оборудования","normal","done",-5,"Снабжение (демо)","Демонстрационная задача."],
      [3,"Проверить комплектность по ведомости","normal","in_progress",2,"Инженер (демо)","Сопоставить учебные позиции."],
      [4,"Контрольная точка поставки","high","todo",8,"Снабжение (демо)","Будущая условная поставка."],
      [4,"Подготовить черновик схемы","normal","todo",6,"Инженер (демо)","Учебный пример."],
      [5,"Подготовить КП по резервной насосной линии","low","cancelled",-15,"Сметчик (демо)","Учебная сделка отменена."],
      [6,"Уточнить недостающую цену","high","todo",null,"","Цена условно не задана."],
      [6,"Согласовать контрольную дату","normal","todo",null,"","Срок пока не установлен."]
    ];
    for(const [i,title,priority,status,due,assigneeName,description] of plan){
      let t=E.create(projects[i],{title,description:description+" Только демо.",priority,dueDate:due===null?"":dayOffset(asOf,due),assigneeId:"",assigneeName});
      if(status!=="todo")t=E.transition(t,status);
      tasks.push(t);
    }
    return E.normalize({tasks});
  }
  function createState(options={}){
    const d=requireDependencies(options),asOf=options.asOf===undefined?localToday():options.asOf;
    if(!dateOK(asOf))throw Error("Некорректная дата демонстрации.");
    const catalog=clone(d.seed.catalog),byId=new Map(catalog.map(x=>[x.id,x])),templates=new Map(d.seed.templates.map(t=>[t.id,t]));
    const projects=SERIES.map((spec,i)=>buildProject(spec,i,asOf,templates,byId));
    for(const p of projects)if(!d.calc.calculate(p).valid)throw Error("Демонстрационная смета не рассчитана.");
    if(typeof d.revisions?.create==="function"){
      projects[0]=d.revisions.create(projects[0],"Учебная версия комплектации");
      projects[1]=d.revisions.create(projects[1],"ДЕМО · исходная версия перед КП");
    }
    const procurement=createProcurement(d,projects,asOf),execution=createTasks(d,projects,asOf);
    if(typeof d.procurement.validate==="function"&&!d.procurement.validate(procurement))throw Error("Демо-закупки не прошли проверку.");
    if(typeof d.execution.validate==="function"&&!d.execution.validate(execution))throw Error("Демо-задачи не прошли проверку.");
    const initialSettings={seller:SELLER,sellerDetails:"",validity:"Учебный пример · 15 дней",notes:DISCLAIMER,prefix:"DEMO",overheadPct:8,markupPct:20,vatPct:20};
    return {projects,catalog,settings:typeof d.config?.normalizeSettings==="function"?d.config.normalizeSettings(initialSettings):initialSettings,
      templates:[],procurement,execution,active:projects[0].id};
  }
  return Object.freeze({VERSION,LABEL,DISCLAIMER,createState,shouldSeedBlankLocal,isSyntheticProject,localToday,dayOffset});
});
