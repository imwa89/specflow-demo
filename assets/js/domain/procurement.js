
/* SpecFlow • local purchase requests and orders. No network or messaging. */
(function(root,factory){
  "use strict";
  const calc=typeof module==="object"&&module.exports?require("./calc.js"):root.SpecCalc;
  const api=factory(calc,root);
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.SpecProcurement=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(SpecCalc,root){
  "use strict";

/* BEGIN PROCUREMENT_SCHEMA — inlined unchanged in worker/api.js. */
function procurementValidation(){
  const SCALE=1000000000000n,HUNDRED=100n,MAX_CENTS=1000000000000000n;
  const MAX_DOCS=1000,MAX_LINES=5000,MAX_RECEIPTS=200;
  const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
  const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const exact=(v,ks)=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>own(v,k));
  const text=(v,max)=>typeof v==="string"&&v.length<=max;
  const ident=v=>text(v,256)&&v.length>0&&v.trim()===v&&!/[\x00-\x1f\x7f]/u.test(v);
  const optId=v=>v===""||ident(v);
  const numeric=(v,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=max;
  const price=v=>numeric(v,1e9);
  const percent=v=>numeric(v,100);
  const fail=(msg)=>{throw new Error(msg);};
  const halfUp=(n,d)=>(n+d/2n)/d;
  function fixed(v){
    if(typeof v!=="number"&&typeof v!=="string")fail("Некорректное число.");
    const s=String(v).normalize("NFKC").trim();
    if(!s||s.length>100)fail("Некорректное число.");
    if(s.includes(" ")&&!/^\+?\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/u.test(s))fail("Некорректное число.");
    const m=/^\+?(\d*)(?:[.,](\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(s.replace(/ /g,""));
    if(!m||(!m[1]&&!m[2]))fail("Некорректное число.");
    const f=m[2]||"",n=BigInt((m[1]||"0")+f),shift=Number(m[3]||0)-f.length+12;
    if(n===0n||shift< -110)return 0n;
    if(shift>110)fail("Число превышает допустимый предел.");
    return shift>=0?n*10n**BigInt(shift):halfUp(n,10n**BigInt(-shift));
  }
  function toNumber(v){
    const digits=v.toString().padStart(13,"0");
    const result=Number(digits.slice(0,-12)+"."+digits.slice(-12));
    if(!Number.isFinite(result)||fixed(result)!==v)fail("Количество содержит слишком много значащих цифр.");
    return result;
  }
  function asInput(v,max,positive=false){
    const n=fixed(v);
    if(n>BigInt(max)*SCALE||(positive&&n===0n))fail("Число вне допустимого диапазона.");
    // Refuse to silently change a value that does not roundtrip at fixed precision.
    return toNumber(n);
  }
  const qty=v=>numeric(v,1e9)&&fixed(v)>0n&&toNumber(fixed(v))===v;
  function isoDate(v){
    if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
    const d=new Date(v+"T00:00:00.000Z");
    return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
  }
  const optDate=v=>v===""||isoDate(v);
  function timestamp(v){
    return text(v,64)&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&
      isoDate(v.slice(0,10))&&Number.isFinite(Date.parse(v))&&Number(v.slice(11,13))<=23&&Number(v.slice(14,16))<=59&&Number(v.slice(17,19))<=59;
  }
  function unique(items,key="id"){
    const seen=new Set();
    for(const item of items){if(!ident(item[key])||seen.has(item[key]))return false;seen.add(item[key]);}
    return true;
  }
  const baseKeys="kind id projectId projectName projectCode number supplier createdAt updatedAt expectedDate notes status lines".split(" ");
  const lineKeys="id rowId name sku brand unit assemblyName catalogId qty estimatePrice estimateDiscount unitPrice discount vatPct leadDays expectedDate".split(" ");
  const orderKeys=[...baseKeys,"requestId","duplicateApproved"];
  const orderLineKeys=[...lineKeys,"requestLineId","receivedQty","receipts"];
  const receiptKeys=["id","qty","date","notes"];
  const requestStatuses=["draft","requested","quoted","ordered","cancelled"];
  const orderStatuses=["draft","ordered","partial","received","cancelled"];
  function centsOf(q,p,d){
    const pct=HUNDRED*SCALE;
    return halfUp(fixed(q)*fixed(p)*(pct-fixed(d))*HUNDRED,SCALE*SCALE*pct);
  }
  function rub(cents){if(cents>MAX_CENTS)fail("Сумма закупки превышает предел (10 трлн ₽).");return Number(cents)/100;}
  function totals(doc){
    let net=0n,vat=0n,planned=0n,unpricedCount=0,receivedLines=0,partialLines=0;
    const lineTotals=doc.lines.map(l=>{
      const ordered=fixed(l.qty),received=doc.kind==="order"?fixed(l.receivedQty):0n,remaining=ordered-received;
      const plannedLine=centsOf(l.qty,l.estimatePrice,l.estimateDiscount);
      planned+=plannedLine;
      const priced=l.unitPrice!==null;
      let n=0n,tax=0n;
      if(priced){n=centsOf(l.qty,l.unitPrice,l.discount);tax=halfUp(n*fixed(l.vatPct),HUNDRED*SCALE);net+=n;vat+=tax;}
      else unpricedCount++;
      if(remaining===0n)receivedLines++;else if(received>0n)partialLines++;
      return {priced,qty:l.qty,receivedQty:toNumber(received),remainingQty:toNumber(remaining),
        net:priced?rub(n):null,vat:priced?rub(tax):null,total:priced?rub(n+tax):null,plannedNet:rub(plannedLine)};
    });
    return {valid:true,error:"",complete:unpricedCount===0,unpricedCount,net:rub(net),vat:rub(vat),total:rub(net+vat),
      plannedNet:rub(planned),lineTotals,receivedLines,partialLines,remainingLines:doc.lines.length-receivedLines,totalLines:doc.lines.length};
  }
  function assertLine(l,order,receiptIds){
    if(!exact(l,order?orderLineKeys:lineKeys)||!ident(l.id)||!ident(l.rowId)||!text(l.name,4000)||
      !["sku","brand","unit"].every(k=>text(l[k],500))||!text(l.assemblyName,4000)||!optId(l.catalogId)||
      !qty(l.qty)||!price(l.estimatePrice)||!percent(l.estimateDiscount)||
      !(price(l.unitPrice)||(!order&&l.unitPrice===null))||!percent(l.discount)||!percent(l.vatPct)||
      !(l.leadDays===null||Number.isInteger(l.leadDays)&&l.leadDays>=0&&l.leadDays<=3650)||!optDate(l.expectedDate))
      fail("Некорректная закупочная позиция.");
    if(!order)return;
    if(!ident(l.requestLineId)||!numeric(l.receivedQty,1e9)||toNumber(fixed(l.receivedQty))!==l.receivedQty||!Array.isArray(l.receipts)||l.receipts.length>MAX_RECEIPTS)
      fail("Некорректная история поставки.");
    let sum=0n;
    for(const r of l.receipts){
      if(!exact(r,receiptKeys)||!ident(r.id)||receiptIds.has(r.id)||!qty(r.qty)||!isoDate(r.date)||!text(r.notes,4000))
        fail("Некорректная запись поставки.");
      receiptIds.add(r.id);sum+=fixed(r.qty);
    }
    const ordered=fixed(l.qty);
    if(sum>ordered||sum!==fixed(l.receivedQty))fail("Полученное количество не совпадает с поставками или превышает заказ.");
    // Outstanding quantities must roundtrip in the numeric schema, otherwise
    // accepting a later partial delivery could lose the last fraction.
    toNumber(ordered-sum);
  }
  function assertDoc(d,kind){
    const order=kind==="order";
    if(!exact(d,order?orderKeys:baseKeys)||d.kind!==kind||!ident(d.id)||!ident(d.projectId)||
      !text(d.projectName,4000)||!text(d.projectCode,128)||!text(d.number,128)||!d.number.trim()||
      !text(d.supplier,500)||!timestamp(d.createdAt)||!timestamp(d.updatedAt)||Date.parse(d.updatedAt)<Date.parse(d.createdAt)||
      !optDate(d.expectedDate)||!text(d.notes,100000)||!(order?orderStatuses:requestStatuses).includes(d.status)||
      !Array.isArray(d.lines)||d.lines.length<1||d.lines.length>MAX_LINES)
      fail("Некорректная закупочная запись.");
    if(order&&(!ident(d.requestId)||typeof d.duplicateApproved!=="boolean"))fail("Некорректная связь заказа с заявкой.");
    if((order||["requested","quoted","ordered"].includes(d.status))&&!d.supplier.trim())fail("Укажите поставщика.");
    const receipts=new Set();
    for(const l of d.lines)assertLine(l,order,receipts);
    if(!unique(d.lines)||!unique(d.lines,"rowId")||order&&!unique(d.lines,"requestLineId"))fail("Повторяющиеся закупочные позиции.");
    const t=totals(d);
    if(!order&&["quoted","ordered"].includes(d.status)&&!t.complete)fail("Укажите цены всех позиций предложения.");
    if(order){
      const any=t.receivedLines+t.partialLines>0,all=t.remainingLines===0;
      if((d.status==="draft"||d.status==="ordered")&&any ||
        d.status==="partial"&&(!any||all) || d.status==="received"&&!all ||
        d.status==="cancelled"&&all)fail("Статус заказа не соответствует поставкам.");
    }
    return d;
  }
  const norm=s=>String(s||"").normalize("NFKC").trim().replace(/\s+/gu," ").toLocaleLowerCase("ru-RU");
  function duplicateKey(d,l){
    const sku=norm(l.sku);
    return JSON.stringify([d.projectId,l.rowId,sku?"sku":"name",sku||norm(l.name),norm(l.brand),norm(l.unit)]);
  }
  function committed(d,l){return d.status==="cancelled"?fixed(l.receivedQty):fixed(l.qty);}
  function assertDocs(items,kind){
    if(!Array.isArray(items)||items.length>MAX_DOCS)fail("Превышен лимит закупочных документов.");
    for(const d of items)assertDoc(d,kind);
    if(!unique(items))fail("Повторяющиеся закупочные документы.");
    return items;
  }
  function assertState(value){
    if(!exact(value,["requests","orders"]))fail("Некорректный раздел закупок.");
    assertDocs(value.requests,"request");assertDocs(value.orders,"order");
    const requestMap=new Map(value.requests.map(r=>[r.id,r]));
    const allIds=new Set(requestMap.keys()),linked=new Set(),normalCommitments=new Set();
    for(const order of value.orders){
      if(allIds.has(order.id)||linked.has(order.requestId))fail("Повторяющийся заказ по заявке.");
      allIds.add(order.id);linked.add(order.requestId);
      const request=requestMap.get(order.requestId);
      if(!request||request.status!=="ordered"||request.projectId!==order.projectId||
        request.projectName!==order.projectName||request.projectCode!==order.projectCode||request.supplier!==order.supplier||
        request.lines.length!==order.lines.length)fail("Заказ не соответствует исходной заявке.");
      const requestLines=new Map(request.lines.map(l=>[l.id,l]));
      const shared=lineKeys.filter(k=>k!=="id");
      for(const line of order.lines){
        const original=requestLines.get(line.requestLineId);
        if(!original||!shared.every(k=>line[k]===original[k]))fail("Снимок заказа отличается от согласованной заявки.");
        if(committed(order,line)>0n&&!order.duplicateApproved){
          const key=duplicateKey(order,line);
          if(normalCommitments.has(key))fail("Повторная закупка требует явного подтверждения.");
          normalCommitments.add(key);
        }
      }
    }
    for(const request of value.requests)if(request.status==="ordered"&&!linked.has(request.id))
      fail("У заказанной заявки отсутствует заказ.");
    return value;
  }
  return {MAX_DOCS,MAX_LINES,MAX_RECEIPTS,assertDoc,assertDocs,assertState,totals,fixed,toNumber,asInput,ident,optDate,isoDate,timestamp,
    duplicateKey,committed,norm};
}
/* END PROCUREMENT_SCHEMA */

  const S=procurementValidation();
  const clone=v=>JSON.parse(JSON.stringify(v));
  let seq=0;
  const uid=()=>root.crypto?.randomUUID?.()||`proc-${Date.now().toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2,10)}`;
  const isoNow=()=>new Date().toISOString();
  const today=()=>isoNow().slice(0,10);
  const nextTime=d=>new Date(Math.max(Date.now(),Date.parse(d.updatedAt),Date.parse(d.createdAt))).toISOString();
  const string=(v,fallback="")=>v===undefined||v===null?fallback:typeof v==="string"?v:(()=>{throw new Error("Некорректный текст.");})();
  const makeNumber=kind=>`${kind==="request"?"ЗП":"ЗК"}-${today().replace(/-/g,"")}-${uid().slice(-6).toUpperCase()}`;
  function normalizeRequest(v){return clone(S.assertDoc(v,"request"));}
  function normalizeOrder(v){return clone(S.assertDoc(v,"order"));}
  function normalizeRequests(v){return clone(S.assertDocs(v===undefined?[]:v,"request"));}
  function normalizeOrders(v){return clone(S.assertDocs(v===undefined?[]:v,"order"));}
  function normalize(v){return clone(S.assertState(v===undefined?{requests:[],orders:[]}:v));}
  function validate(v){try{S.assertState(v);return true;}catch{return false;}}
  function calculate(doc){
    try{
      if(!doc||!["request","order"].includes(doc.kind))throw new Error("Некорректный закупочный документ.");
      S.assertDoc(doc,doc.kind);return S.totals(doc);
    }catch(err){
      return {valid:false,error:err?.message||"Некорректная закупка.",complete:false,unpricedCount:0,net:0,vat:0,total:0,
        plannedNet:0,lineTotals:[],receivedLines:0,partialLines:0,remainingLines:0,totalLines:0};
    }
  }
  function createRequest(project,opts={}){
    if(!SpecCalc||typeof SpecCalc.calculate!=="function")throw new Error("Модуль расчёта недоступен.");
    if(!project||!S.ident(project.id)||!Array.isArray(project.rows))throw new Error("Некорректный проект.");
    const calc=SpecCalc.calculate(project);
    if(!calc.valid)throw new Error(calc.error||"Некорректный расчёт.");
    const groups=new Map((project.assemblies||[]).map(a=>[a.id,a]));
    const seen=new Set();for(const row of project.rows){
      if(!row||!S.ident(row.id)||seen.has(row.id))throw new Error("Некорректные идентификаторы позиций.");
      seen.add(row.id);
    }
    let selected=null;
    if(opts.rowIds!==undefined){
      if(!Array.isArray(opts.rowIds)||opts.rowIds.some(id=>!S.ident(id)||!seen.has(id))||new Set(opts.rowIds).size!==opts.rowIds.length)
        throw new Error("Некорректный выбор позиций.");
      selected=new Set(opts.rowIds);
    }
    const lines=[];
    project.rows.forEach(row=>{
      if(selected&&!selected.has(row.id))return;
      const group=row.assemblyId?groups.get(row.assemblyId):null;
      const effective=S.fixed(row.qty)*BigInt(group?.qty||1);
      if(effective===0n){if(selected)throw new Error("Нельзя включить позицию с нулевым количеством.");return;}
      if(effective>1000000000n*1000000000000n)throw new Error("Количество закупки превышает 1 млрд.");
      lines.push({id:uid(),rowId:row.id,name:string(row.name),sku:string(row.sku),brand:string(row.brand),
        unit:string(row.unit,"шт."),assemblyName:string(group?.name),catalogId:string(row.catalogId),
        qty:S.toNumber(effective),estimatePrice:S.asInput(row.price,1e9),estimateDiscount:S.asInput(row.discount??0,100),
        unitPrice:null,discount:0,vatPct:S.asInput(opts.vatPct??0,100),leadDays:null,expectedDate:""});
    });
    if(lines.length<1)throw new Error("Выберите позиции с ненулевым количеством.");
    if(lines.length>S.MAX_LINES)throw new Error("Превышен лимит позиций закупки (5000).");
    const now=opts.createdAt??isoNow();
    const d={kind:"request",id:uid(),projectId:project.id,projectName:string(project.name,"Проект"),projectCode:string(project.code),
      number:string(opts.number,makeNumber("request")).trim(),supplier:string(opts.supplier).trim(),createdAt:now,updatedAt:now,
      expectedDate:string(opts.expectedDate),notes:string(opts.notes),status:"draft",lines};
    return normalizeRequest(d);
  }
  const quoteFields=new Set(["unitPrice","discount","vatPct","leadDays","expectedDate"]);
  function copyRequest(request,opts={}){
    const original=normalizeRequest(request),now=opts.createdAt??isoNow();
    const d={...original,id:uid(),number:string(opts.number,makeNumber("request")).trim(),supplier:string(opts.supplier).trim(),
      createdAt:now,updatedAt:now,expectedDate:string(opts.expectedDate),notes:string(opts.notes),status:"draft",
      lines:original.lines.map(l=>({...l,id:uid(),unitPrice:null,discount:0,vatPct:S.asInput(opts.vatPct??0,100),leadDays:null,expectedDate:""}))};
    return normalizeRequest(d);
  }
  function editRequest(request,patch={}){
    const d=normalizeRequest(request);
    if(["ordered","cancelled"].includes(d.status))throw new Error("Эта заявка закрыта.");
    if(!patch||typeof patch!=="object"||Array.isArray(patch))throw new Error("Некорректное изменение заявки.");
    const allowed=["number","supplier","expectedDate","notes","vatPct","lines"];
    if(Object.keys(patch).some(k=>!allowed.includes(k)))throw new Error("Нельзя изменять исходный снимок заявки.");
    for(const k of ["number","supplier","expectedDate","notes"])if(Object.hasOwn(patch,k)){
      const v=string(patch[k]);
      if(k==="supplier"&&S.norm(v)!==S.norm(d.supplier)&&d.lines.some(l=>l.unitPrice!==null))
        throw new Error("Для другого поставщика создайте отдельную заявку.");
      d[k]=k==="number"||k==="supplier"?v.trim():v;
    }
    if(Object.hasOwn(patch,"vatPct")){const tax=S.asInput(patch.vatPct,100);for(const l of d.lines)l.vatPct=tax;}
    if(Object.hasOwn(patch,"lines")){
      if(!Array.isArray(patch.lines))throw new Error("Некорректные цены заявки.");
      const byId=new Map(d.lines.map(l=>[l.id,l])),seen=new Set();
      for(const item of patch.lines){
        const line=byId.get(item?.id);
        if(!line||seen.has(item.id)||!item||typeof item!=="object"||Array.isArray(item))throw new Error("Некорректная закупочная позиция.");
        seen.add(item.id);
        for(const [k,v] of Object.entries(item)){
          if(k==="id")continue;
          if(!quoteFields.has(k)){
            if(!Object.hasOwn(line,k)||line[k]!==v)throw new Error("Состав и количество заявки зафиксированы.");
            continue;
          }
          if(k==="unitPrice")line[k]=v===null||v===""?null:S.asInput(v,1e9);
          else if(k==="discount"||k==="vatPct")line[k]=S.asInput(v,100);
          else if(k==="leadDays")line[k]=v===null||v===""?null:(()=>{const n=S.asInput(v,3650);if(!Number.isInteger(n))throw new Error("Срок поставки указывается целыми днями.");return n;})();
          else line[k]=string(v);
        }
      }
    }
    d.updatedAt=nextTime(d);return normalizeRequest(d);
  }
  function transitionRequest(request,status){
    const d=normalizeRequest(request),transitions={draft:["requested","quoted","cancelled"],requested:["quoted","cancelled"],quoted:["ordered","cancelled"],ordered:[],cancelled:[]};
    if(status===d.status)return d;
    if(!transitions[d.status].includes(status))throw new Error("Недопустимый переход статуса заявки.");
    d.status=status;d.updatedAt=nextTime(d);return normalizeRequest(d);
  }
  function duplicates(request,orders=[]){
    const r=normalizeRequest(request),existing=normalizeOrders(orders),keys=new Set(r.lines.map(l=>S.duplicateKey(r,l))),out=[];
    for(const d of existing)for(const l of d.lines){
      const q=S.committed(d,l);
      if(q>0n&&keys.has(S.duplicateKey(d,l)))out.push({rowId:l.rowId,name:l.name,orderId:d.id,number:d.number,supplier:d.supplier,qty:S.toNumber(q),status:d.status});
    }
    return out;
  }
  function createOrderFromRequest(request,opts={}){
    const r=normalizeRequest(request);
    if(r.status!=="quoted"||!S.totals(r).complete)throw new Error("Заказ можно создать только из согласованной заявки с заполненными ценами.");
    const existing=normalizeOrders(opts.existingOrders);
    if(existing.some(o=>o.requestId===r.id))throw new Error("По этой заявке уже создан заказ.");
    const overlaps=duplicates(r,existing);
    if(overlaps.length&&opts.allowDuplicate!==true)throw new Error("Эти позиции уже закупаются по другому заказу. Повторный заказ требует подтверждения.");
    const now=opts.createdAt??isoNow();
    const d={kind:"order",id:uid(),projectId:r.projectId,projectName:r.projectName,projectCode:r.projectCode,
      number:string(opts.number,makeNumber("order")).trim(),supplier:r.supplier,createdAt:now,updatedAt:now,
      expectedDate:string(opts.expectedDate,r.expectedDate),notes:string(opts.notes,r.notes),status:"draft",requestId:r.id,
      duplicateApproved:overlaps.length>0&&opts.allowDuplicate===true,
      lines:r.lines.map(l=>({...clone(l),id:uid(),requestLineId:l.id,receivedQty:0,receipts:[]}))};
    return normalizeOrder(d);
  }
  function transitionOrder(order,status){
    const d=normalizeOrder(order),transitions={draft:["ordered","cancelled"],ordered:["cancelled"],partial:["cancelled"],received:[],cancelled:[]};
    if(status===d.status)return d;
    if(!transitions[d.status].includes(status))throw new Error("Недопустимый переход статуса заказа. Частичная и полная поставка отмечаются приёмкой.");
    d.status=status;d.updatedAt=nextTime(d);return normalizeOrder(d);
  }
  function addReceipt(order,lineId,qty,date=today(),notes=""){
    const d=normalizeOrder(order);
    if(!["ordered","partial"].includes(d.status))throw new Error("Приёмка доступна только для размещённого заказа.");
    const line=d.lines.find(l=>l.id===lineId);
    if(!line)throw new Error("Позиция заказа не найдена.");
    if(line.receipts.length>=S.MAX_RECEIPTS)throw new Error("Достигнут лимит записей приёмки.");
    const value=S.asInput(qty,1e9,true),next=S.fixed(line.receivedQty)+S.fixed(value);
    if(next>S.fixed(line.qty))throw new Error("Поставка превышает оставшееся количество.");
    if(!S.isoDate(date))throw new Error("Некорректная дата приёмки.");
    line.receivedQty=S.toNumber(next);line.receipts.push({id:uid(),qty:value,date,notes:string(notes)});
    d.status=d.lines.every(l=>S.fixed(l.receivedQty)===S.fixed(l.qty))?"received":"partial";
    d.updatedAt=nextTime(d);return normalizeOrder(d);
  }
  function compare(requests){
    const groups=new Map();
    for(const r of normalizeRequests(requests)){
      if(!["quoted","ordered"].includes(r.status))continue;
      const totals=S.totals(r);if(!totals.complete)continue;
      const bom=r.lines.map(l=>[l.rowId,l.name,l.sku,l.brand,l.unit,l.assemblyName,l.catalogId,S.fixed(l.qty).toString()])
        .sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:0);
      const signature=JSON.stringify([r.projectId,bom]);
      if(!groups.has(signature))groups.set(signature,{projectId:r.projectId,signature,comparable:false,offers:[]});
      const allLead=r.lines.every(l=>l.leadDays!==null);
      const allDates=r.lines.every(l=>!!l.expectedDate);
      groups.get(signature).offers.push({id:r.id,supplier:r.supplier,number:r.number,status:r.status,
        net:totals.net,vat:totals.vat,total:totals.total,expectedDate:r.expectedDate||(allDates?r.lines.map(l=>l.expectedDate).sort().at(-1):""),
        leadDays:allLead?Math.max(...r.lines.map(l=>l.leadDays)):null});
    }
    return [...groups.values()].map(g=>({...g,comparable:g.offers.length>=2,
      offers:g.offers.sort((a,b)=>a.total-b.total||a.net-b.net||a.supplier.localeCompare(b.supplier,"ru")||a.id.localeCompare(b.id))}));
  }
  function delivery(order,asOf=today()){
    const d=normalizeOrder(order);
    if(!S.isoDate(asOf))throw new Error("Некорректная дата контроля поставок.");
    let overdueLines=0,unknownDateLines=0;
    const lines=d.lines.map(l=>{
      const remainingQty=S.toNumber(S.fixed(l.qty)-S.fixed(l.receivedQty));
      // Lead days alone do not establish an actual due date without a
      // confirmed placement date; never infer one from a draft creation.
      const expectedDate=l.expectedDate||d.expectedDate;
      const active=["ordered","partial"].includes(d.status)&&remainingQty>0;
      const overdue=active&&!!expectedDate&&expectedDate<asOf;
      if(overdue)overdueLines++;
      if(active&&!expectedDate)unknownDateLines++;
      return {id:l.id,expectedDate,leadDays:l.leadDays,remainingQty,overdue,active};
    });
    return {asOf,lines,overdueLines,unknownDateLines};
  }
  const setStatus=(doc,status)=>doc?.kind==="request"?transitionRequest(doc,status):transitionOrder(doc,status);
  return Object.freeze({normalize,normalizeProcurement:normalize,normalizeRequest,normalizeOrder,normalizeRequests,normalizeOrders,validate,calculate,
    createRequest,copyRequest,editRequest,transitionRequest,createOrderFromRequest,createOrder:createOrderFromRequest,transitionOrder,addReceipt,receive:addReceipt,
    setStatus,duplicates,compare,delivery});
});
