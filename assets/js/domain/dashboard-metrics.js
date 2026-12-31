
/* SpecFlow • read-only local dashboard metrics. No networking, storage or document ACL claims. */
(function(root,factory){
  "use strict";
  const api=factory(root);
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.SpecDashboardMetrics=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(root){
  "use strict";
  const STAGES=Object.freeze({draft:"Черновик",sent:"КП отправлено",won:"Заказ получен",lost:"Не состоялся"});
  const STAGE_KEYS=Object.keys(STAGES),ORDER_STATUSES=new Set(["draft","ordered","partial","received","cancelled"]);
  const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
  const arr=v=>Array.isArray(v)?v:[];
  const text=(v,max=4000)=>typeof v==="string"?v.slice(0,max):"";
  const ident=v=>typeof v==="string"&&v.length>0&&v.length<=256&&v.trim()===v&&!/[\x00-\x1f\x7f]/u.test(v);
  const stage=p=>own(STAGES,p?.stage)?p.stage:"draft";
  const activeStage=s=>s==="draft"||s==="sent";
  const dateOK=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+"T00:00:00Z"))&&new Date(s+"T00:00:00Z").toISOString().slice(0,10)===s;
  function localDate(now=new Date()){
    const pad=n=>String(n).padStart(2,"0");return now.getFullYear()+"-"+pad(now.getMonth()+1)+"-"+pad(now.getDate());
  }
  const timestamp=v=>typeof v==="string"&&Number.isFinite(Date.parse(v))?Date.parse(v):0;
  const deadlineState=(s,asOf)=>!s?"none":s<asOf?"overdue":s===asOf?"today":"future";
  // SpecCalc and SpecProcurement return already rounded money (per line /
  // stage), within 10^15 kopecks per record. Convert once, aggregate as BigInt.
  function cents(n){
    if(typeof n!=="number"||!Number.isFinite(n)||n<0)return null;
    const c=Math.round(n*100);return Number.isSafeInteger(c)?BigInt(c):null;
  }
  const amount=v=>v===null||v===undefined?null:v.toString();
  const validNumber=(v,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max;

  function projectSummary(p,asOf,calculate){
    const s=stage(p),deadline=dateOK(p.deadline)?p.deadline:"";
    let estimateValid=false,priced=false,net=null,cost=null,markup=null,gross=null;
    try{
      if(typeof calculate==="function"&&Array.isArray(p.rows)&&Array.isArray(p.labor)){
        const t=calculate(p);
        if(t?.valid===true){
          cost=cents(t.cost);net=cents(t.net);gross=cents(t.total);
          const givenMarkup=own(t,"markup")?cents(t.markup):undefined;
          if(cost===null||net===null||gross===null||net<cost||gross<net||
            (givenMarkup!==undefined&&(givenMarkup===null||givenMarkup!==net-cost)))throw Error("Invalid monetary estimate");
          markup=net-cost;
          // Actual quantities/hours for assemblies come from the calculation
          // engine. Never multiply a second time in dashboard aggregation.
          const rowQty=Array.isArray(t.rowQuantities)?t.rowQuantities:(arr(p.assemblies).length?[]:p.rows.map(r=>Number(r?.qty)));
          const hours=Array.isArray(t.laborHours)?t.laborHours:(arr(p.assemblies).length?[]:p.labor.map(r=>Number(r?.hours)));
          if(rowQty.length!==p.rows.length||hours.length!==p.labor.length||
            !rowQty.every(q=>validNumber(q,1e9))||!hours.every(q=>validNumber(q,1e9)))throw Error("Invalid effective quantities");
          const hasItems=rowQty.some(q=>q>0)||hours.some(q=>q>0);
          // A zero estimate price/rate is not asserted to be genuinely free:
          // the estimate screen warns about unpriced positive quantities.
          const unknown=p.rows.some((r,i)=>rowQty[i]>0&&!(Number(r?.price)>0))||
            p.labor.some((r,i)=>hours[i]>0&&!(Number(r?.rate)>0));
          estimateValid=true;priced=hasItems&&!unknown;
        }
      }
    }catch{estimateValid=false;priced=false;}
    return {id:p.id,name:text(p.name)||"Новый проект",code:text(p.code,128),client:text(p.client),stage:s,
      deadline,deadlineState:deadlineState(deadline,asOf),updatedAt:timestamp(p.updated||p.updatedAt||p.createdAt),
      estimateValid,priced,netCents:priced?amount(net):null,costCents:priced?amount(cost):null,
      markupCents:priced?amount(markup):null,grossCents:priced?amount(gross):null,
      // UI compatibility aliases, both deliberately EXCLUDING VAT.
      totalCents:priced?amount(net):null,profitCents:priced?amount(markup):null};
  }
  function financial(projects){
    let net=0n,cost=0n,markup=0n,pricedProjects=0,invalidEstimate=0;
    for(const p of projects){
      if(!p.estimateValid)invalidEstimate++;
      if(!p.priced)continue;
      net+=BigInt(p.netCents);cost+=BigInt(p.costCents);markup+=BigInt(p.markupCents);pricedProjects++;
    }
    return {projectCount:projects.length,pricedProjects,unknownEstimate:projects.length-pricedProjects,invalidEstimate,
      netCents:pricedProjects?amount(net):null,costCents:pricedProjects?amount(cost):null,markupCents:pricedProjects?amount(markup):null};
  }
  function sortedProjects(items){
    const priority={overdue:0,today:1,future:2,none:3};
    return items.slice().sort((a,b)=>priority[a.deadlineState]-priority[b.deadlineState]||
      (a.deadline||"9999-12-31").localeCompare(b.deadline||"9999-12-31")||
      b.updatedAt-a.updatedAt||a.name.localeCompare(b.name,"ru")||a.id.localeCompare(b.id));
  }
  // Match procurement's 12-place fixed-point half-up policy exactly when
  // calculating received/remaining extent. Never multiply rounded unit totals
  // or recalculate the same line twice through cabinet groups.
  const SCALE=1000000000000n,HUNDRED=100n,MAX_CENTS=1000000000000000n;
  const halfUp=(n,d)=>(n+d/2n)/d;
  function fixed(v,max){
    if(!validNumber(v,max))throw Error("Invalid numeric value");
    const m=/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(v));
    if(!m)throw Error("Invalid decimal");
    const f=m[2]||"",n=BigInt(m[1]+f),shift=Number(m[3]||0)-f.length+12;
    if(!n||shift< -110)return 0n;
    if(shift>110)throw Error("Numeric overflow");
    return shift>=0?n*10n**BigInt(shift):halfUp(n,10n**BigInt(-shift));
  }
  function extended(q,price,discount){
    const v=halfUp(q*fixed(price,1e9)*(HUNDRED*SCALE-fixed(discount,100))*HUNDRED,SCALE*SCALE*HUNDRED*SCALE);
    if(v>MAX_CENTS)throw Error("Amount overflow");return v;
  }
  const norm=s=>typeof s==="string"?s.normalize("NFKC").trim().replace(/\s+/gu," ").toLocaleLowerCase("ru-RU"):"";
  function procurementKey(order,line){
    const sku=norm(line.sku);
    return JSON.stringify([order.projectId,line.rowId,sku?"sku":"name",sku||norm(line.name),norm(line.brand),norm(line.unit)]);
  }
  function inspectOrder(order,calculate){
    if(!object(order)||order.kind!=="order"||!ident(order.id)||!ident(order.requestId)||!ident(order.projectId)||
      !ORDER_STATUSES.has(order.status)||typeof order.duplicateApproved!=="boolean"||!Array.isArray(order.lines)||!order.lines.length)throw Error("Invalid order");
    const t=calculate(order);
    if(t?.valid!==true||t.complete!==true||!Array.isArray(t.lineTotals)||t.lineTotals.length!==order.lines.length)throw Error("Invalid order totals");
    const commitments=[],seenLines=new Set(),seenRows=new Set();let checkNet=0n,checkPlan=0n;
    for(let i=0;i<order.lines.length;i++){
      const l=order.lines[i],lineTotal=t.lineTotals[i];
      if(!object(l)||!ident(l.id)||!ident(l.rowId)||seenLines.has(l.id)||seenRows.has(l.rowId))throw Error("Duplicate order line");
      seenLines.add(l.id);seenRows.add(l.rowId);
      const fullQty=fixed(l.qty,1e9),receivedQty=fixed(l.receivedQty,1e9);
      if(fullQty<=0n||receivedQty>fullQty)throw Error("Invalid received quantity");
      const fullNet=extended(fullQty,l.unitPrice,l.discount),fullPlan=extended(fullQty,l.estimatePrice,l.estimateDiscount);
      if(cents(lineTotal?.net)!==fullNet||cents(lineTotal?.plannedNet)!==fullPlan)throw Error("Mismatched order amount");
      checkNet+=fullNet;checkPlan+=fullPlan;
      // Drafts aren't commitments. Cancelled orders contribute ONLY the actual
      // received quantity priced at the agreed terms; their remainder is not due.
      const committedQty=order.status==="draft"?0n:order.status==="cancelled"?receivedQty:fullQty;
      if(!committedQty)continue;
      const committedNet=committedQty===fullQty?fullNet:extended(committedQty,l.unitPrice,l.discount);
      const receivedNet=receivedQty?extended(receivedQty,l.unitPrice,l.discount):0n;
      // One rounded received extent, then balance, so cents always reconcile.
      const pendingNet=committedNet-receivedNet;
      if(pendingNet<0n)throw Error("Invalid outstanding amount");
      const comparable=fixed(l.estimatePrice,1e9)>0n;
      commitments.push({key:procurementKey(order,l),committedNet,receivedNet,pendingNet,comparable,
        plannedNet:comparable?(committedQty===fullQty?fullPlan:extended(committedQty,l.estimatePrice,l.estimateDiscount)):null});
    }
    if(cents(t.net)!==checkNet||cents(t.plannedNet)!==checkPlan)throw Error("Mismatched procurement amount");
    return commitments;
  }
  function unknownProcurement(){
    return {state:"unknown",orderCount:null,draftOrders:null,pendingOrders:null,receivedOrders:null,cancelledOrders:null,invalidOrders:0,
      committedNetCents:null,receivedNetCents:null,pendingNetCents:null,comparableCommittedNetCents:null,comparablePlannedNetCents:null,
      varianceCents:null,comparableLines:null,unknownPlanLines:null,committedLines:null,reorderOrders:null};
  }
  const unknownDelivery=()=>({state:"unknown",overdueOrders:null,overdueLines:null,unknownDateLines:null,invalidOrders:0,items:[]});
  function procurementStats(state,asOf,calculate,delivery,projects){
    if(!Array.isArray(state?.procurement?.orders)||typeof calculate!=="function")return {procurement:unknownProcurement(),delivery:unknownDelivery()};
    const pnames=new Map(projects.map(p=>[p.id,p.name]));
    const seenOrders=new Set(),seenRequests=new Set(),normalCommitments=new Set();
    let orderCount=0,draftOrders=0,pendingOrders=0,receivedOrders=0,cancelledOrders=0,invalidOrders=0,reorderOrders=0;
    let committed=0n,received=0n,pending=0n,compActual=0n,compPlan=0n,comparableLines=0,unknownPlanLines=0,committedLines=0;
    let overdueOrders=0,overdueLines=0,unknownDateLines=0,invalidDelivery=0;const items=[];
    for(const order of state.procurement.orders){
      const placed=object(order)&&["ordered","partial"].includes(order.status);
      let lines;
      try{
        if(!object(order)||!ident(order.id)||!ident(order.requestId)||seenOrders.has(order.id)||seenRequests.has(order.requestId))throw Error("Duplicate or unknown order");
        seenOrders.add(order.id);seenRequests.add(order.requestId);
        lines=inspectOrder(order,calculate);
        // Keep intentional reorder obligations; corrupted unapproved overlaps
        // are not counted twice. The whole ambiguous later order is omitted
        // and coverage marked partial rather than silently presenting a total.
        if(!order.duplicateApproved&&lines.some(l=>normalCommitments.has(l.key)))throw Error("Unapproved duplicate commitment");
        if(!order.duplicateApproved)for(const l of lines)normalCommitments.add(l.key);
      }catch{invalidOrders++;if(placed||!object(order)||!ORDER_STATUSES.has(order.status))invalidDelivery++;continue;}
      orderCount++;
      if(order.status==="draft")draftOrders++;
      else if(placed)pendingOrders++;
      else if(order.status==="received")receivedOrders++;
      else if(order.status==="cancelled")cancelledOrders++;
      if(order.duplicateApproved&&lines.length)reorderOrders++;
      for(const line of lines){
        committed+=line.committedNet;received+=line.receivedNet;pending+=line.pendingNet;committedLines++;
        if(line.comparable){compActual+=line.committedNet;compPlan+=line.plannedNet;comparableLines++;}
        else unknownPlanLines++;
      }
      if(placed&&typeof delivery==="function"){
        try{
          const d=delivery(order,asOf);
          if(!d||!Array.isArray(d.lines)||!Number.isSafeInteger(d.overdueLines)||d.overdueLines<0||
            !Number.isSafeInteger(d.unknownDateLines)||d.unknownDateLines<0)throw Error("Invalid due dates");
          overdueLines+=d.overdueLines;unknownDateLines+=d.unknownDateLines;
          if(d.overdueLines>0){
            overdueOrders++;
            const dates=d.lines.filter(l=>l?.overdue===true&&dateOK(l.expectedDate)).map(l=>l.expectedDate).sort();
            items.push({id:order.id,projectId:order.projectId,projectName:pnames.get(order.projectId)||text(order.projectName)||"Архив проекта",
              number:text(order.number,128)||"Заказ без номера",supplier:text(order.supplier)||"Поставщик не указан",
              deadline:dates[0]||"",overdueLines:d.overdueLines});
          }
        }catch{invalidDelivery++;}
      }
    }
    items.sort((a,b)=>(a.deadline||"9999-12-31").localeCompare(b.deadline||"9999-12-31")||
      b.overdueLines-a.overdueLines||a.number.localeCompare(b.number,"ru")||a.id.localeCompare(b.id));
    const procurement={state:invalidOrders?"partial":"loaded",orderCount,draftOrders,pendingOrders,receivedOrders,cancelledOrders,invalidOrders,
      committedNetCents:amount(committed),receivedNetCents:amount(received),pendingNetCents:amount(pending),
      comparableCommittedNetCents:comparableLines?amount(compActual):null,comparablePlannedNetCents:comparableLines?amount(compPlan):null,
      varianceCents:comparableLines?amount(compActual-compPlan):null,comparableLines,unknownPlanLines,committedLines,reorderOrders};
    return {procurement,delivery:typeof delivery!=="function"?unknownDelivery():{
      state:invalidDelivery?"partial":"loaded",overdueOrders,overdueLines,unknownDateLines,invalidOrders:invalidDelivery,items:items.slice(0,4)}};
  }
  function executionStats(state,projects,asOf,model){
    const unknown={state:"unknown",open:null,overdue:null,dueToday:null,withoutDeadline:null,archived:null,items:[]};
    if(state?.execution===undefined||!model||typeof model.normalize!=="function"||typeof model.dueSummary!=="function")return unknown;
    try{
      const normalized=model.normalize(state.execution),byId=new Map(projects.map(p=>[p.id,p]));
      const active=normalized.tasks.filter(t=>byId.has(t.projectId));
      const due=model.dueSummary({tasks:active},asOf);
      const items=[...due.overdueTasks,...due.dueTodayTasks,...due.upcomingTasks].slice(0,5).map(t=>({
        id:t.id,title:text(t.title,250),projectId:t.projectId,projectName:text(byId.get(t.projectId)?.name||t.projectName),
        dueDate:t.dueDate,priority:t.priority,status:t.status
      }));
      return {state:"loaded",open:due.open,overdue:due.overdue,dueToday:due.dueToday,withoutDeadline:due.withoutDeadline,archived:normalized.tasks.length-active.length,items};
    }catch(_){return unknown;}
  }
  function computeStats(state,{asOf,calculate=root.SpecCalc?.calculate,procurementCalculate=root.SpecProcurement?.calculate,delivery=root.SpecProcurement?.delivery,executionModel=root.SpecExecution}={}){
    if(!dateOK(asOf))throw TypeError("SpecDashboardMetrics: asOf must be a real YYYY-MM-DD date.");
    const seen=new Set(),projects=[];let invalidProjects=0;
    for(const p of arr(state?.projects)){
      if(!object(p)||!ident(p.id)||seen.has(p.id)){invalidProjects++;continue;}
      seen.add(p.id);projects.push(projectSummary(p,asOf,calculate));
    }
    const stages=Object.fromEntries(STAGE_KEYS.map(k=>[k,0]));
    for(const p of projects)stages[p.stage]++;
    const active=projects.filter(p=>activeStage(p.stage)),prioritized=sortedProjects(active);
    const activeFinancial=financial(active),stageFinancial=Object.fromEntries(STAGE_KEYS.map(k=>[k,financial(projects.filter(p=>p.stage===k))]));
    const wonFinancial=stageFinancial.won;
    const {procurement,delivery:deliverySummary}=procurementStats(state,asOf,procurementCalculate,delivery,projects);
    // No document data belongs to this snapshot-level model. A server ACL
    // endpoint would need its own verified DTO/context before showing counts.
    // In particular, do not accept state.documents or caller counts/flags.
    return {asOf,projectCount:projects.length,invalidProjects,activeCount:active.length,draftCount:stages.draft,sentCount:stages.sent,
      wonCount:stages.won,lostCount:stages.lost,stages,stageFinancial,activeFinancial,wonFinancial,
      overdueProjects:active.filter(p=>p.deadlineState==="overdue").length,dueToday:active.filter(p=>p.deadlineState==="today").length,
      withoutDeadline:active.filter(p=>p.deadlineState==="none").length,
      profitCents:activeFinancial.markupCents,plannedTotalCents:activeFinancial.netCents,
      plannedNetCents:activeFinancial.netCents,plannedCostCents:activeFinancial.costCents,plannedMarkupCents:activeFinancial.markupCents,
      pricedProjects:activeFinancial.pricedProjects,unknownEstimate:activeFinancial.unknownEstimate,
      activeProjects:prioritized.slice(0,5),currentProject:projects.find(p=>p.id===state?.active)||null,procurement,
      delivery:deliverySummary,execution:executionStats(state,projects,asOf,executionModel),documents:{state:"unknown",count:null,items:[]}};
  }
  return Object.freeze({computeStats,localDate,STAGES});
});
