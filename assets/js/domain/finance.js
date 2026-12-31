
/* SpecFlow finance — owner-ledger domain model. No network, persistence, banking,
 * automatic booking/payments or accounting/tax advice. All money is RUB cents. */
(function(root,factory){'use strict';const api=factory(root);if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root)root.SpecFinance=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
'use strict';
const MAX_CENTS=1000000000000000,MAX_TOTAL=BigInt(MAX_CENTS),MAX_EVENTS=10000,MAX_VAT_BPS=10000,DEN=10000n;
const ENTRY_TYPES=Object.freeze(['client_payment','supplier_payment','other_payment','expense']);
const EXPENSE_CATEGORIES=Object.freeze(['materials','labor','services','logistics','overhead','other']);
const VAT_BASES=Object.freeze(['net','gross','none','unknown']);
const INPUT_KEYS=['type','category','date','currency','amountCents','vatBasis','vatRateBps','reference','note','orderId','orderLineId'];
const CORE_KEYS=['id','seq','projectId','actorId','createdAt','kind'];
const ENTRY_KEYS=[...CORE_KEYS,...INPUT_KEYS],REVERSAL_KEYS=[...CORE_KEYS,'targetId','reason'];
class FinanceError extends Error{constructor(code,message){super(message);this.name='FinanceError';this.code=code;}}
const fail=(code,message)=>{throw new FinanceError(code,message);};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const allowed=(o,keys,required=keys)=>obj(o)&&Object.keys(o).every(k=>keys.includes(k))&&required.every(k=>own(o,k));
function identifier(x,label='Идентификатор'){
 if(typeof x!=='string'||!x||x.length>256||x.trim()!==x||/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(x))fail('INVALID_ID',label+' некорректен.');return x;
}
function optionalId(x){if(x===undefined||x==='')return '';return identifier(x);}
// Deliberately no bank-account/card/IBAN fields. Refuse obvious long account/card
// strings in optional free text too; this is not reliable detection of all secrets.
function safeText(value,max,{required=false}={}){
 if(value===undefined)value='';if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\p{Cs}\p{Zl}\p{Zp}]/u.test(value))fail('INVALID_TEXT','Некорректный текст финансовой записи.');
 const s=value.normalize('NFC').trim(),candidate=s.normalize('NFKC');
 if(required&&!s)fail('INVALID_TEXT','Укажите причину исправления.');
 if(s.length>max||/(?:^|[^\d])(?:\d[ \u00A0\u202F-]?){13,}(?:[^\d]|$)/u.test(candidate)||/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/iu.test(candidate))fail('PRIVATE_BANK_DETAILS','Не сохраняйте номера счетов, карт или банковские реквизиты.');
 return s;
}
function calendarDate(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(s)||Number(s.slice(0,4))<1900)return false;const d=new Date(s+'T00:00:00.000Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===s;}
function requireDay(s){if(!calendarDate(s))fail('INVALID_DATE','Укажите календарную дату в формате ГГГГ-ММ-ДД.');return s;}
function canonicalTime(s){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/u.test(s)||!calendarDate(s.slice(0,10))||Number(s.slice(11,13))>23||Number(s.slice(14,16))>59||Number(s.slice(17,19))>59)fail('INVALID_TIME','Некорректное время записи.');const n=Date.parse(s);if(!Number.isFinite(n))fail('INVALID_TIME','Некорректное время записи.');return new Date(n).toISOString();}
function decimalParts(value,label){
 if(typeof value==='number'){if(!Number.isFinite(value)||value<0||Math.round(value*100)/100!==value)fail('INVALID_NUMBER',label+' должно иметь не больше двух десятичных знаков.');value=String(value);}
 if(typeof value!=='string'||value.length>64)fail('INVALID_NUMBER','Некорректное число: '+label+'.');
 const s=value.trim().replace(/[\u00a0\u202f]/gu,' '),m=/^(\d+|\d{1,3}(?: \d{3})+)(?:[.,](\d{1,2}))?$/u.exec(s);if(!m)fail('INVALID_NUMBER','Введите '+label+' без отрицательных значений, не более двух десятичных знаков.');
 const whole=m[1].replace(/ /g,''),fraction=(m[2]||'').padEnd(2,'0');return BigInt(whole)*100n+BigInt(fraction||'0');
}
function bounded(n,signed=false){if(typeof n!=='bigint'||n>MAX_TOTAL||n<(signed?-MAX_TOTAL:0n))fail('AMOUNT_LIMIT','Сумма превышает допустимый предел расчёта. Разделите реестр.');return Number(n);}
function money(n,{allowZero=true}={}){if(!Number.isSafeInteger(n)||n<0||n>MAX_CENTS||(!allowZero&&n===0))fail('INVALID_AMOUNT','Сумма должна быть положительным целым числом копеек в допустимом диапазоне.');return n;}
function parseRubles(value){const cents=decimalParts(value,'сумму в рублях');return money(bounded(cents),{allowZero:false});}
function parseVatRate(value){const bps=decimalParts(value,'ставку НДС в процентах');if(bps>BigInt(MAX_VAT_BPS))fail('INVALID_VAT','Ставка НДС должна быть от 0 до 100%.');return Number(bps);}
function formatRubles(cents){if(!Number.isSafeInteger(cents)||Math.abs(cents)>MAX_CENTS)fail('INVALID_AMOUNT','Некорректная сумма.');const n=BigInt(cents),abs=n<0n?-n:n;return (n<0n?'-':'')+String(abs/100n)+','+String(abs%100n).padStart(2,'0');}
const halfUp=(n,d)=>(n+d/2n)/d;
function amounts(amountCents,vatBasis,vatRateBps){
 const a=BigInt(money(amountCents,{allowZero:false}));if(!VAT_BASES.includes(vatBasis))fail('INVALID_VAT','Укажите, как учтён НДС.');
 if(vatBasis==='unknown'){if(vatRateBps!==null)fail('INVALID_VAT','Неизвестный НДС не должен иметь ставку.');return {netCents:null,vatCents:null,grossCents:Number(a)};}
 if(vatBasis==='none'){if(vatRateBps!==null)fail('INVALID_VAT','Для суммы без НДС ставка не указывается.');return {netCents:Number(a),vatCents:0,grossCents:Number(a)};}
 if(!Number.isInteger(vatRateBps)||vatRateBps<0||vatRateBps>MAX_VAT_BPS)fail('INVALID_VAT','Ставка должна быть целым числом сотых долей процента (0–10000).');
 const rate=BigInt(vatRateBps);if(vatBasis==='net'){const vat=halfUp(a*rate,DEN);return {netCents:Number(a),vatCents:bounded(vat),grossCents:bounded(a+vat)};}
 // Gross basis: extract VAT, round once, net is the exact residual.
 const vat=halfUp(a*rate,DEN+rate);return {netCents:bounded(a-vat),vatCents:bounded(vat),grossCents:Number(a)};
}
function entryInput(raw){
 if(!allowed(raw,INPUT_KEYS,['type','date','currency','amountCents','vatBasis','vatRateBps']))fail('INVALID_ENTRY','Некорректные поля финансовой записи.');
 const {type,date,currency,amountCents,vatBasis,vatRateBps}=raw;if(!ENTRY_TYPES.includes(type)||currency!=='RUB')fail('INVALID_ENTRY','Поддерживаются только разрешённые записи в рублях (RUB).');
 const category=raw.category===undefined?'':raw.category;if(type==='expense'?!EXPENSE_CATEGORIES.includes(category):category!=='')fail('INVALID_CATEGORY','Категория фактических затрат обязательна; платежи не являются затратами.');
 requireDay(date);amounts(amountCents,vatBasis,vatRateBps);
 if(type!=='expense'&&vatBasis==='net')fail('INVALID_VAT','Для денежного платежа укажите фактически полученную/уплаченную сумму, не расчёт из суммы без НДС.');
 const orderId=optionalId(raw.orderId),orderLineId=optionalId(raw.orderLineId);if(orderLineId&&!orderId)fail('INVALID_REFERENCE','Для позиции закупки требуется заказ.');
 if((orderId||orderLineId)&&type!=='supplier_payment'&&!(type==='expense'&&category==='materials'))fail('INVALID_REFERENCE','Ссылка на закупку допустима только для платежа поставщику или фактических материалов.');
 return {type,category,date,currency,amountCents,vatBasis,vatRateBps,reference:safeText(raw.reference,120),note:safeText(raw.note,400),orderId,orderLineId};
}
function createLedger(projectId){return Object.freeze({projectId:identifier(projectId,'Проект'),revision:0,events:Object.freeze([])});}
function eventCore(raw,projectId,seq,previousTime){
 if(!obj(raw)||!['entry','reversal'].includes(raw.kind)||!allowed(raw,raw.kind==='entry'?ENTRY_KEYS:REVERSAL_KEYS))fail('INVALID_LEDGER','Некорректная финансовая история.');
 const id=identifier(raw.id),actorId=identifier(raw.actorId,'Автор записи');if(raw.projectId!==projectId||raw.seq!==seq)fail('INVALID_LEDGER','Неверная последовательность или проект записи.');
 const createdAt=canonicalTime(raw.createdAt);if(createdAt!==raw.createdAt||previousTime&&createdAt<previousTime)fail('INVALID_LEDGER','Некорректная хронология журнала.');
 return {kind:raw.kind,id,seq,projectId,actorId,createdAt};
}
function normalizeLedger(ledger){
 if(!allowed(ledger,['projectId','revision','events'])||!Array.isArray(ledger.events)||ledger.events.length>MAX_EVENTS||ledger.revision!==ledger.events.length)fail('INVALID_LEDGER','Некорректный финансовый журнал или превышен лимит записей.');
 const projectId=identifier(ledger.projectId,'Проект'),ids=new Set(),entries=new Set(),reversed=new Set(),events=[];let previous='';
 for(let i=0;i<ledger.events.length;i++){
  const raw=ledger.events[i],core=eventCore(raw,projectId,i+1,previous);if(ids.has(core.id))fail('DUPLICATE_ID','Повторяется идентификатор финансовой записи.');ids.add(core.id);previous=core.createdAt;
  if(raw.kind==='entry'){const input=Object.fromEntries(INPUT_KEYS.map(k=>[k,raw[k]])),data=entryInput(input);if(JSON.stringify(data)!==JSON.stringify(input))fail('INVALID_LEDGER','Неканонические поля финансовой записи.');entries.add(core.id);events.push(Object.freeze({...core,...data}));}
  else{const targetId=identifier(raw.targetId,'Исправляемая запись'),reason=safeText(raw.reason,400,{required:true});if(reason!==raw.reason||!entries.has(targetId)||reversed.has(targetId))fail('INVALID_REVERSAL','Исправление должно ссылаться на существующую активную запись этого проекта.');reversed.add(targetId);events.push(Object.freeze({...core,targetId,reason}));}
 }
 return Object.freeze({projectId,revision:events.length,events:Object.freeze(events)});
}
function validateLedger(value){try{normalizeLedger(value);return true;}catch{return false;}}
function contextCore(ledger,context,expectedRevision,kind){
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision!==ledger.revision)fail('CONFLICT','Финансовый журнал изменился. Обновите данные.');
 if(ledger.events.length>=MAX_EVENTS)fail('LEDGER_LIMIT','Достигнут предел записей проекта.');
 if(!allowed(context,['id','actorId','createdAt','today'],['id','actorId','createdAt']))fail('INVALID_CONTEXT','Не указаны автор и время финансовой операции.');
 const id=identifier(context.id),actorId=identifier(context.actorId,'Автор'),createdAt=canonicalTime(context.createdAt);if(ledger.events.some(x=>x.id===id))fail('DUPLICATE_ID','Идентификатор операции уже использован.');
 if(ledger.events.length&&createdAt<ledger.events[ledger.events.length-1].createdAt)fail('INVALID_TIME','Время не может быть раньше последней записи.');
 if(own(context,'today'))requireDay(context.today);
 return {kind,id,seq:ledger.revision+1,projectId:ledger.projectId,actorId,createdAt};
}
function withEvent(ledger,event){return Object.freeze({projectId:ledger.projectId,revision:ledger.revision+1,events:Object.freeze([...ledger.events,Object.freeze(event)])});}
function appendEntry(value,input,context,expectedRevision){
 const ledger=normalizeLedger(value),core=contextCore(ledger,context,expectedRevision,'entry'),data=entryInput(input);
 if(own(context,'today')&&data.date>context.today)fail('FUTURE_FACT','Фактическая операция не может иметь будущую дату.');
 const next=withEvent(ledger,{...core,...data});aggregate(activeEntries(next));return next;
}
function reverseEntry(value,targetId,reason,context,expectedRevision){
 const ledger=normalizeLedger(value),core=contextCore(ledger,context,expectedRevision,'reversal');identifier(targetId,'Исправляемая запись');
 if(!ledger.events.some(e=>e.kind==='entry'&&e.id===targetId)||ledger.events.some(e=>e.kind==='reversal'&&e.targetId===targetId))fail('INVALID_REVERSAL','Запись отсутствует или уже исправлена.');
 const next=withEvent(ledger,{...core,targetId,reason:safeText(reason,400,{required:true})});aggregate(activeEntries(next));return next;
}
function activeEntries(value,asOfRevision){
 const ledger=normalizeLedger(value);const rev=asOfRevision===undefined?ledger.revision:asOfRevision;if(!Number.isSafeInteger(rev)||rev<0||rev>ledger.revision)fail('INVALID_PERIOD','Неизвестная версия финансового журнала.');
 const visible=ledger.events.slice(0,rev),reversed=new Set(visible.filter(e=>e.kind==='reversal').map(e=>e.targetId));return visible.filter(e=>e.kind==='entry'&&!reversed.has(e.id));
}
function possibleDuplicates(value,input){const target=entryInput(input);const fingerprint=e=>JSON.stringify([e.type,e.category,e.date,e.amountCents,e.vatBasis,e.vatRateBps,e.reference,e.orderId,e.orderLineId]);const key=fingerprint(target);return activeEntries(value).filter(e=>fingerprint(e)===key).map(e=>({id:e.id,date:e.date,seq:e.seq}));}
function periodFilter(from,to){const a=from===undefined||from===''||from===null?null:requireDay(from),b=to===undefined||to===''||to===null?null:requireDay(to);if(a&&b&&a>b)fail('INVALID_PERIOD','Дата начала периода позже даты окончания.');return {from:a,to:b};}
function buckets(){return {gross:0n,knownNet:0n,knownVat:0n,count:0,unknown:0};}
function addExpense(bucket,a){bucket.gross+=BigInt(a.grossCents);bucket.count++;if(a.netCents===null)bucket.unknown++;else{bucket.knownNet+=BigInt(a.netCents);bucket.knownVat+=BigInt(a.vatCents);}}
function objectBucket(b){return {count:b.count,unknownVatCount:b.unknown,grossCents:bounded(b.gross),knownNetCents:bounded(b.knownNet),knownVatCents:bounded(b.knownVat),netCents:b.unknown?null:bounded(b.knownNet),vatCents:b.unknown?null:bounded(b.knownVat)};}
function aggregate(entries){
 const expense=buckets(),categories=Object.fromEntries(EXPENSE_CATEGORIES.map(k=>[k,buckets()]));let totalActiveGross=0n,incoming=0n,supplierOut=0n,otherOut=0n,clientPayments=0,supplierPayments=0,otherPayments=0;
 for(const e of entries){const a=amounts(e.amountCents,e.vatBasis,e.vatRateBps);totalActiveGross+=BigInt(a.grossCents);bounded(totalActiveGross);if(e.type==='expense'){addExpense(expense,a);addExpense(categories[e.category],a);}else if(e.type==='client_payment'){incoming+=BigInt(a.grossCents);clientPayments++;}else if(e.type==='supplier_payment'){supplierOut+=BigInt(a.grossCents);supplierPayments++;}else if(e.type==='other_payment'){otherOut+=BigInt(a.grossCents);otherPayments++;}}
 const out=supplierOut+otherOut;return {entryCount:entries.length,expense:objectBucket(expense),byCategory:Object.fromEntries(EXPENSE_CATEGORIES.map(k=>[k,objectBucket(categories[k])])),cash:{clientReceivedCents:bounded(incoming),supplierPaidCents:bounded(supplierOut),otherPaidCents:bounded(otherOut),cashInCents:bounded(incoming),cashOutCents:bounded(out),netMovementCents:bounded(incoming-out,true),clientPaymentCount:clientPayments,supplierPaymentCount:supplierPayments,otherPaymentCount:otherPayments}};
}
function rubleMoneyToCents(n){if(typeof n!=='number'||!Number.isFinite(n)||n<0||Math.round(n*100)/100!==n)fail('INVALID_PLAN','Расчёт сметы содержит некорректную сумму.');return money(Math.round(n*100));}
function planned(project,calc){
 const empty={valid:false,complete:false,reason:'invalid',source:'current_estimate',netCents:null,costCents:null,totalGrossCents:null,materialsCents:null,laborCents:null,overheadCents:null,indicative:null,projectDate:calendarDate(project?.deadline)?project.deadline:null};
 if(typeof calc!=='function')return {...empty,error:'Модуль расчёта сметы недоступен.'};
 if(!Array.isArray(project.rows)||!Array.isArray(project.labor))return {...empty,error:'Смета не рассчитана.'};
 try{const t=calc(project);if(!t?.valid)return {...empty,error:'Смета не рассчитана.'};
 const q=t.rowQuantities,h=t.laborHours;if(!Array.isArray(q)||q.length!==project.rows.length||!Array.isArray(h)||h.length!==project.labor.length||[...q,...h].some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0))return {...empty,error:'Не удалось определить объём сметы.'};
 const hasItems=q.some(x=>x>0)||h.some(x=>x>0),unpriced=q.some((x,i)=>x>0&&!(Number(project.rows[i]?.price)>0))||h.some((x,i)=>x>0&&!(Number(project.labor[i]?.rate)>0));
 const figures={netCents:rubleMoneyToCents(t.net),costCents:rubleMoneyToCents(t.cost),totalGrossCents:rubleMoneyToCents(t.total),materialsCents:rubleMoneyToCents(t.materials),laborCents:rubleMoneyToCents(t.labor),overheadCents:rubleMoneyToCents(t.overhead)};
 if(BigInt(figures.materialsCents)+BigInt(figures.laborCents)+BigInt(figures.overheadCents)!==BigInt(figures.costCents)||figures.netCents<figures.costCents||figures.totalGrossCents<figures.netCents)fail('INVALID_PLAN','Некорректные итоги плана.');
 if(!hasItems||unpriced)return {...empty,valid:true,reason:!hasItems?'empty':'unpriced',error:!hasItems?'В смете нет позиций.':'В смете есть позиции без цены.',indicative:figures};
 return {...empty,...figures,valid:true,complete:true,reason:null,error:'',indicative:figures};
 }catch{return {...empty,error:'Смета не рассчитана.'};}
}
const SCALE=1000000000000n,PCT=100n*SCALE;
function fixed(value,max){if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>max)fail('INVALID_ORDER','Некорректное число закупки.');const m=/^(\d+)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(String(value));if(!m)fail('INVALID_ORDER','Некорректное число закупки.');const f=m[2]||'',n=BigInt(m[1]+f),shift=Number(m[3]||0)-f.length+12;if(!n||shift< -110)return 0n;if(shift>110)fail('INVALID_ORDER','Число закупки вне диапазона.');return shift>=0?n*10n**BigInt(shift):halfUp(n,10n**BigInt(-shift));}
function pricedExtent(qty,line){const net=halfUp(qty*fixed(line.unitPrice,1e9)*(PCT-fixed(line.discount,100))*100n,SCALE*SCALE*PCT),vat=halfUp(net*fixed(line.vatPct,100),PCT);return [net,vat,net+vat];}
const extentAdd=(a,b)=>{for(let i=0;i<3;i++)a[i]+=b[i];};
const norm=s=>typeof s==='string'?s.normalize('NFKC').trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru-RU'):'';
function procurementReference(projectId,orders,calc){
 if(orders===undefined)return null;
 const source='procurement_reference_not_booked';if(!Array.isArray(orders)||orders.length>1000||typeof calc!=='function')return {valid:false,error:'Реестр заказов недоступен.',source};
 // A cancelled remainder isn't a commitment; an already received part still
 // has an order-price reference. No commitment/receipt becomes a booked expense.
 const committed=[0n,0n,0n],received=[0n,0n,0n],ids=new Set(),normalCommitments=new Set();let orderCount=0,draftOrders=0,cancelledOrders=0,receivedLines=0,partialLines=0,linesSeen=0;
 try{for(const o of orders){if(!obj(o))fail('INVALID_ORDER','Некорректный заказ.');if(o.projectId!==projectId)continue;if(typeof o.id!=='string'||!o.id||ids.has(o.id)||!['draft','ordered','partial','received','cancelled'].includes(o.status)||!Array.isArray(o.lines)||typeof o.duplicateApproved!=='boolean')fail('INVALID_ORDER','Некорректный заказ.');ids.add(o.id);linesSeen+=o.lines.length;if(linesSeen>MAX_EVENTS)fail('INVALID_ORDER','Слишком много строк закупки.');
  const t=calc(o);if(!t?.valid||!t.complete||!Array.isArray(t.lineTotals)||t.lineTotals.length!==o.lines.length)fail('INVALID_ORDER','Заказ не рассчитан.');
  if(o.status==='draft')draftOrders++;else if(o.status==='cancelled')cancelledOrders++;
  const check=[0n,0n,0n];let hasCommitment=false;const rowIds=new Set();
  for(let i=0;i<o.lines.length;i++){
   const l=o.lines[i],c=t.lineTotals[i];if(!obj(l)||!obj(c)||!c.priced||typeof l.rowId!=='string'||!l.rowId||rowIds.has(l.rowId))fail('INVALID_ORDER','Некорректная строка заказа.');rowIds.add(l.rowId);
   const fullQty=fixed(l.qty,1e9),got=fixed(l.receivedQty,1e9);if(!fullQty||got>fullQty||fixed(c.qty,1e9)!==fullQty||fixed(c.receivedQty,1e9)!==got||fixed(c.remainingQty,1e9)!==fullQty-got)fail('INVALID_ORDER','Несогласованные количества закупки.');
   const full=pricedExtent(fullQty,l),actual=[BigInt(rubleMoneyToCents(c.net)),BigInt(rubleMoneyToCents(c.vat)),BigInt(rubleMoneyToCents(c.total))];if(full.some((x,i)=>x!==actual[i]))fail('INVALID_ORDER','Несогласованные суммы закупки.');extentAdd(check,full);
   const committedQty=o.status==='draft'?0n:o.status==='cancelled'?got:fullQty;if(!committedQty)continue;hasCommitment=true;
   const key=JSON.stringify([l.rowId,norm(l.sku)?'sku':'name',norm(l.sku)||norm(l.name),norm(l.brand),norm(l.unit)]);if(!o.duplicateApproved&&normalCommitments.has(key))fail('INVALID_ORDER','Повторная закупка не подтверждена.');if(!o.duplicateApproved)normalCommitments.add(key);
   const a=committedQty===fullQty?full:pricedExtent(committedQty,l),b=got===fullQty?full:pricedExtent(got,l);if(a.some((x,i)=>x<b[i]))fail('INVALID_ORDER','Поступление превышает заказ.');extentAdd(committed,a);extentAdd(received,b);if(got===fullQty)receivedLines++;else if(got>0n)partialLines++;
  }
  if(check[0]!==BigInt(rubleMoneyToCents(t.net))||check[1]!==BigInt(rubleMoneyToCents(t.vat))||check[2]!==BigInt(rubleMoneyToCents(t.total)))fail('INVALID_ORDER','Несогласованные итоги заказа.');if(hasCommitment)orderCount++;
 }
 const pending=committed.map((x,i)=>x-received[i]);const [committedNetCents,committedVatCents,committedGrossCents]=committed.map(x=>bounded(x)),[receivedNetCents,receivedVatCents,receivedGrossCents]=received.map(x=>bounded(x)),[pendingNetCents,pendingVatCents,pendingGrossCents]=pending.map(x=>bounded(x));
 return {valid:true,source,orderCount,draftOrders,cancelledOrders,receivedLines,partialLines,committedNetCents,committedVatCents,committedGrossCents,receivedNetCents,receivedVatCents,receivedGrossCents,pendingNetCents,pendingVatCents,pendingGrossCents,netCents:committedNetCents,vatCents:committedVatCents,grossCents:committedGrossCents};
 }catch{return {valid:false,error:'Реестр заказов не удалось сверить.',source};}
}
function summarize(project,value,options={}){
 if(!obj(project)||!obj(options))fail('INVALID_PROJECT','Некорректный проект.');const ledger=normalizeLedger(value);if(project.id!==ledger.projectId)fail('PROJECT_SCOPE','Финансовый журнал относится к другому проекту.');
 const range=periodFilter(options.from,options.to),revision=options.asOfRevision===undefined?ledger.revision:options.asOfRevision,all=activeEntries(ledger,revision),period=all.filter(e=>(!range.from||e.date>=range.from)&&(!range.to||e.date<=range.to));
 const lifetime=aggregate(all),actual=range.from||range.to?aggregate(period):lifetime,plan=planned(project,options.calculateEstimate??root.SpecCalc?.calculate);
 const comparison=!plan.valid?{differenceCents:null,reason:'plan_invalid'}:!plan.complete?{differenceCents:null,reason:plan.reason==='empty'?'plan_empty':'plan_unpriced'}:!lifetime.expense.count?{differenceCents:null,reason:'no_expenses'}:lifetime.expense.netCents===null?{differenceCents:null,reason:'unknown_vat'}:{differenceCents:bounded(BigInt(plan.costCents)-BigInt(lifetime.expense.netCents),true),reason:null};
 return {projectId:ledger.projectId,currency:'RUB',ledgerRevision:ledger.revision,asOfRevision:revision,period:range,planned:plan,actual,lifetime,comparison:{...comparison,basis:'whole_project_plan_vs_recorded_expense_net'},procurementReference:procurementReference(project.id,options.orders,options.calculateOrder??root.SpecProcurement?.calculate)};
}
const normalizeEntryInput=entryInput,normalizeReversalReason=reason=>safeText(reason,400,{required:true});
return Object.freeze({MAX_CENTS,MAX_EVENTS,MAX_VAT_BPS,ENTRY_TYPES,EXPENSE_CATEGORIES,VAT_BASES,FinanceError,normalizeEntryInput,normalizeReversalReason,parseRubles,parseVatRate,formatRubles,amounts,createLedger,normalizeLedger,validateLedger,appendEntry,reverseEntry,activeEntries,possibleDuplicates,summarize});
});
