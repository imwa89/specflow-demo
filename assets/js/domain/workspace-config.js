
/* SpecFlow workspace defaults and privacy-preserving reusable templates. */
(function(root){
  'use strict';
  const DEFAULTS=Object.freeze({seller:'',sellerDetails:'',validity:'',notes:'',prefix:'SF',overheadPct:10,markupPct:20,vatPct:0});
  const PREFIX=/^[A-Z0-9][A-Z0-9-]{0,15}$/;
  const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const read=(x,k)=>object(x)&&own(x,k)?x[k]:undefined;
  const fail=message=>{throw new Error(message);};
  function cleanText(value,max,fallback=''){
    const s=typeof value==='string'?value:typeof value==='number'&&Number.isFinite(value)?String(value):fallback;
    return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu,'').slice(0,max).replace(/[\uD800-\uDBFF]$/u,'');
  }
  function number(value){
    if(typeof value==='number')return Number.isFinite(value)?value:NaN;
    if(typeof value==='string'&&/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())){const n=Number(value.trim().replace(',','.'));return Number.isFinite(n)?n:NaN;}
    return NaN;
  }
  function settingRate(value,max,fallback){const n=number(value);return Number.isFinite(n)?Math.min(max,Math.max(0,n)):fallback;}
  function normalizeSettings(input){
    const rawPrefix=cleanText(read(input,'prefix'),100).trim();
    const prefix=/^[A-Za-z0-9][A-Za-z0-9-]{0,15}$/.test(rawPrefix)?rawPrefix.toUpperCase():'';
    return {
      seller:cleanText(read(input,'seller'),4000),sellerDetails:cleanText(read(input,'sellerDetails'),4000),validity:cleanText(read(input,'validity'),4000),notes:cleanText(read(input,'notes'),100000),
      prefix:PREFIX.test(prefix)?prefix:DEFAULTS.prefix,
      overheadPct:settingRate(read(input,'overheadPct'),1000,DEFAULTS.overheadPct),markupPct:settingRate(read(input,'markupPct'),1000,DEFAULTS.markupPct),vatPct:settingRate(read(input,'vatPct'),100,DEFAULTS.vatPct),
    };
  }
  const validId=id=>typeof id==='string'&&id.length>0&&id.length<=256&&id.trim()===id&&!/[\x00-\x1f\x7f]/u.test(id);
  function checkedId(value,label,optional=false){
    if(optional&&(value===undefined||value===''))return '';
    if(!validId(value))fail('Некорректный идентификатор: '+label);
    return value;
  }
  function array(value,max,label,required=true){
    if(!required&&value===undefined)return [];
    if(!Array.isArray(value)||value.length>max||value.some(v=>!object(v)))fail('Некорректный список: '+label);
    return value;
  }
  function unique(items,label){const ids=new Set();for(const item of items){if(ids.has(item.id))fail('Дублирующийся идентификатор: '+label);ids.add(item.id);}}
  function finite(value,max,label,fallback){
    if(value===undefined&&fallback!==undefined)return fallback;
    const n=number(value);if(!Number.isFinite(n)||n<0||n>max)fail('Некорректное значение: '+label);return n===0?0:n;
  }
  function effectiveWithin(value,multiplier){
    // The calculator and server use 12 decimal places of fixed precision for
    // quantity/hour multiplication; avoid producing a template they reject.
    if(multiplier===1)return true;
    const m=/^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));if(!m)return false;
    const fraction=m[2]||'', exponent=Number(m[3]||0)-fraction.length+12,n=BigInt(m[1]+fraction);
    const fixed=exponent>=0?n*10n**BigInt(exponent):(()=>{const d=10n**BigInt(-exponent);return(n+d/2n)/d;})();
    return fixed*BigInt(multiplier)<=1000000000n*1000000000000n;
  }
  function timestamp(value){
    if(typeof value!=='string'||value.length>64||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))fail('Некорректная дата шаблона');
    const day=value.slice(0,10), date=new Date(day+'T00:00:00.000Z');
    if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==day||Number(value.slice(11,13))>23||Number(value.slice(14,16))>59||Number(value.slice(17,19))>59||!Number.isFinite(Date.parse(value)))fail('Некорректная дата шаблона');
    const normalized=new Date(value).toISOString();if(!/^\d{4}-/.test(normalized))fail('Некорректная дата шаблона');return normalized;
  }
  let sequence=0;
  function freshId(used,prefix='tpl'){
    let candidate;do {sequence=(sequence+1)%Number.MAX_SAFE_INTEGER;const token=root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);candidate=prefix+'-'+sequence.toString(36)+'-'+token;}while(used.has(candidate)||!validId(candidate));used.add(candidate);return candidate;
  }
  function content(project,keepPrices,assembliesRequired){
    if(!object(project))fail('Некорректный проект или шаблон');
    const assemblies=array(read(project,'assemblies'),100,'шкафы',assembliesRequired).map(a=>{
      const qty=finite(read(a,'qty'),100000,'количество шкафов');if(!Number.isInteger(qty)||qty<1)fail('Количество шкафов должно быть целым положительным числом');
      return {id:checkedId(read(a,'id'),'шкаф'),name:cleanText(read(a,'name'),4000,'Шкаф')||'Шкаф',qty};
    });
    unique(assemblies,'шкафы');const groups=new Map(assemblies.map(a=>[a.id,a.qty]));
    const rows=array(read(project,'rows'),20000,'оборудование').map(r=>{
      const assemblyId=checkedId(read(r,'assemblyId'),'шкаф позиции',true),qty=finite(read(r,'qty'),1e9,'количество позиции');
      if(assemblyId&&(!groups.has(assemblyId)||!effectiveWithin(qty,groups.get(assemblyId))))fail('Позиция ссылается на отсутствующий шкаф или превышает лимит количества');
      const item={id:checkedId(read(r,'id'),'позиция'),name:cleanText(read(r,'name'),4000),sku:cleanText(read(r,'sku'),500),brand:cleanText(read(r,'brand'),500),category:cleanText(read(r,'category'),500),unit:cleanText(read(r,'unit'),500)||'шт.',qty,price:keepPrices?finite(read(r,'price'),1e9,'закупочная цена'):0,discount:keepPrices?finite(read(r,'discount'),100,'скидка',0):0,assemblyId};
      const catalogId=checkedId(read(r,'catalogId'),'каталожная позиция',true);if(catalogId)item.catalogId=catalogId;
      if(keepPrices){const supplier=cleanText(read(r,'supplier'),500),supplierDate=cleanText(read(r,'supplierDate'),500);if(supplier)item.supplier=supplier;if(supplierDate)item.supplierDate=supplierDate;}
      return item;
    });
    unique(rows,'позиции');
    const labor=array(read(project,'labor'),20000,'работы').map(r=>{
      const assemblyId=checkedId(read(r,'assemblyId'),'шкаф работы',true),hours=finite(read(r,'hours'),1e9,'часы работы');
      if(assemblyId&&(!groups.has(assemblyId)||!effectiveWithin(hours,groups.get(assemblyId))))fail('Работа ссылается на отсутствующий шкаф или превышает лимит часов');
      return {id:checkedId(read(r,'id'),'работа'),name:cleanText(read(r,'name'),4000),hours,rate:keepPrices?finite(read(r,'rate'),1e9,'ставка работы'):0,assemblyId};
    });
    unique(labor,'работы');
    return {assemblies,rows,labor};
  }
  function safeTemplateName(value){const name=cleanText(value,4000).trim();if(!name)fail('Введите название шаблона');return name;}
  function createTemplate(project,options={}){
    if(!object(options))fail('Некорректные параметры шаблона');
    // No implicit copy of the active project's title, customer, contact,
    // commercial terms, seller, project code or revision history. The name
    // and description are provided by the person explicitly.
    const name=safeTemplateName(read(options,'name')),description=cleanText(read(options,'description'),4000);
    const body=content(project,read(options,'keepPrices')===true,false);
    const used=new Set([read(project,'id'),...body.rows.map(v=>v.id),...body.labor.map(v=>v.id),...body.assemblies.map(v=>v.id)]);
    const result={id:freshId(used),name,description,createdAt:new Date().toISOString(),rows:body.rows,labor:body.labor,assemblies:body.assemblies};
    if(read(options,'includeNotes')===true)result.notes=cleanText(read(project,'notes'),100000);
    return result;
  }
  function normalizeTemplate(template){
    if(!object(template))fail('Некорректный шаблон');
    // Only explicit fields cross the local/cloud backup boundary. Invalid
    // known fields or unknown assembly references are never silently dropped.
    const body=content(template,true,true);
    const result={id:checkedId(read(template,'id'),'шаблон'),name:safeTemplateName(read(template,'name')),description:cleanText(read(template,'description'),4000),createdAt:timestamp(read(template,'createdAt')),rows:body.rows,labor:body.labor,assemblies:body.assemblies};
    if(own(template,'notes'))result.notes=cleanText(read(template,'notes'),100000);
    return result;
  }
  function cloneTemplate(template){
    const t=normalizeTemplate(template), used=new Set([t.id,...t.rows.map(r=>r.id),...t.labor.map(r=>r.id),...t.assemblies.map(r=>r.id)]);
    const groups=new Map();const assemblies=t.assemblies.map(a=>{const id=freshId(used,'group');groups.set(a.id,id);return {...a,id};});
    const remap=id=>id?groups.get(id):'';
    const rows=t.rows.map(r=>({...r,id:freshId(used,'row'),assemblyId:remap(r.assemblyId)}));
    const labor=t.labor.map(r=>({...r,id:freshId(used,'labor'),assemblyId:remap(r.assemblyId)}));
    return {name:t.name,rows,labor,assemblies,notes:t.notes||''};
  }
  const api=Object.freeze({DEFAULTS,normalizeSettings,createTemplate,normalizeTemplate,cloneTemplate});root.SpecConfig=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
