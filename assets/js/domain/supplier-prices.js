
/* SpecFlow • supplier price comparison. No network lookups; all offers are user imports. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (root) root.SpecSuppliers = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function str(v) { return typeof v === "string" || typeof v === "number" ? String(v).normalize("NFKC").trim().replace(/\s+/gu, " ") : ""; }
  function norm(v) { return str(v).toLocaleLowerCase("ru-RU"); }
  function unitKey(v) {
    const u = norm(v).replace(/\.$/, "");
    const aliases = { "шт": "шт", "штука": "шт", "штук": "шт", "pcs": "шт", "pc": "шт", "piece": "шт",
      "м": "м", "m": "м", "метр": "м", "метров": "м", "кг": "кг", "kg": "кг", "комплект": "комплект", "компл": "комплект", "упаковка": "упаковка", "уп": "упаковка" };
    return Object.prototype.hasOwnProperty.call(aliases,u) ? aliases[u] : u;
  }
  function compatibleUnit(a, b) { const x=unitKey(a), y=unitKey(b); return !x || !y || x === y; }

  // Accept exact numeric entries and Russian/Excel-formatted decimal numbers. Reject
  // negative values, placeholders, malformed thousands grouping and out-of-range data.
  function priceOf(v, allowZero=false) {
    if (typeof v !== "string" && typeof v !== "number") return null;
    if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) return null;
    const s = String(v).normalize("NFKC").trim();
    if (!s || s.length > 100) return null;
    if (s.includes(" ") && !/^\+?\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/u.test(s)) return null;
    const m=/^\+?(\d*)(?:[.,](\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(s.replace(/ /g, ""));
    if (!m || (!m[1] && !m[2])) return null;
    const frac=m[2]||"", n=BigInt((m[1]||"0")+frac);
    const exp=Number(m[3]||0)-frac.length+2;
    if(exp>30 || exp < -110) return (allowZero && exp < -110) ? 0 : null;
    const cents=exp>=0 ? n*10n**BigInt(exp) : (()=>{const d=10n**BigInt(-exp);return (n+d/2n)/d;})();
    // This limit matches SpecCalc's total-money domain.
    if(cents>1000000000000000n || (!allowZero && cents===0n)) return null;
    return Number(cents)/100;
  }
  function dateOf(v) {
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0,10);
    const s = str(v);
    if (!s) return "";
    const iso=/^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(s);
    const local=/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
    let value;
    if(iso) value=iso[1]+"-"+iso[2]+"-"+iso[3];
    else if(local) value=local[3]+"-"+local[2].padStart(2,"0")+"-"+local[1].padStart(2,"0");
    else return null;
    const d=new Date(value+"T00:00:00.000Z");
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===value ? value : null;
  }
  function today() { return new Date().toISOString().slice(0,10); }
  function idOf(r) { return r?.id ?? r?._id ?? ""; }
  function identityKey(item) {
    const brand=norm(item?.brand), sku=norm(item?.sku);
    if(sku)return JSON.stringify(["sku",brand,sku]);
    const name=norm(item?.name);
    return name?JSON.stringify(["name",brand,name]):"";
  }
  function indexAdd(map,key,item) {
    if(!key)return;
    const matches=map.get(key);
    if(matches)matches.push(item);
    else map.set(key,[item]);
  }
  function identityIndex(items) {
    const map=new Map();
    for(const item of items)indexAdd(map,identityKey(item),item);
    return map;
  }
  function validOffer(o) {
    if (!o || typeof o !== "object" || o.demo===true || o.legacy===true || o.source==="demo" || o.source==="legacy") return null;
    const price=priceOf(o.price), supplier=str(o.supplier), date=dateOf(o.date);
    if (price===null || !supplier || date===null) return null;
    return {supplier,price,date};
  }
  function offers(item) {
    // At most the latest offer per supplier: do not compare a cheaper but superseded quote.
    const distinct=new Map();
    for(const raw of Array.isArray(item?.offers) ? item.offers : []) {
      const o=validOffer(raw);
      if(!o) continue;
      const key=norm(o.supplier), existing=distinct.get(key);
      if(!existing || o.date>=existing.date) distinct.set(key,o);
    }
    return [...distinct.values()];
  }
  function best(item) {
    const all=offers(item);
    all.sort((a,b)=>a.price-b.price || b.date.localeCompare(a.date) || norm(a.supplier).localeCompare(norm(b.supplier),"ru"));
    if(all.length)return {...all[0],source:"offer"};
    return {price:priceOf(item?.price,true)??0,supplier:"",date:"",source:"catalog"};
  }

  function merge(catalog,records,supplierName,date) {
    // Clone only the catalog and its offers. Existing project rows are snapshots;
    // they are deliberately never involved in supplier import.
    const list=(Array.isArray(catalog)?catalog:[]).filter(r=>r&&typeof r==="object")
      .map(r=>({...r,offers:Array.isArray(r.offers)?r.offers.map(o=>o&&typeof o==="object"?{...o}:o):[]}));
    const incoming=Array.isArray(records)?records:[];
    const supplier=str(supplierName);
    const parsedDate=dateOf(date);
    const day=parsedDate===""?today():parsedDate;
    const usedIds=new Set(list.map(r=>String(idOf(r))));
    const byIdentity=identityIndex(list);
    let counter=0;
    function id() {
      let value;
      do {
        value="cat-"+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+"-"+(++counter).toString(36)+"-"+Math.random().toString(36).slice(2));
      } while(usedIds.has(value));
      usedIds.add(value);
      return value;
    }
    let added=0, updated=0, skipped=0;
    if(!supplier || !day)return {catalog:list,added,updated,skipped:incoming.length};
    for(const raw of incoming){
      const p=priceOf(raw?.price);
      if(!raw || typeof raw!=="object" || p===null){skipped++;continue;}
      const ref={name:str(raw.name),sku:str(raw.sku),brand:str(raw.brand),unit:str(raw.unit),category:str(raw.category)};
      if(!ref.sku&&!ref.name){skipped++;continue;}
      // Strict SKU + brand identity; empty SKU only falls back to exact
      // name + brand when both records have no SKU. Ambiguity is a skip.
      const key=identityKey(ref);
      const candidates=byIdentity.get(key)||[];
      if(candidates.length>1){skipped++;continue;}
      const item=candidates[0];
      const offer={supplier,price:p,date:day};
      if(item){
        if(!compatibleUnit(ref.unit,item.unit)){skipped++;continue;}
        const current=offers(item), prior=current.find(o=>norm(o.supplier)===norm(supplier));
        if(prior && (prior.date>day || (prior.date===day && prior.price===p))){skipped++;continue;}
        // Preserve the item's manually entered/demo fallback price and metadata.
        // Never create a synthetic supplier offer from it.
        item.offers=current.filter(o=>norm(o.supplier)!==norm(supplier));
        item.offers.push(offer);
        if(!str(item.unit)&&ref.unit)item.unit=ref.unit;
        if(!str(item.name)&&ref.name)item.name=ref.name;
        if(!str(item.category)&&ref.category)item.category=ref.category;
        updated++;
      }else{
        if(!ref.name){skipped++;continue;}
        const itemId=id();
        const addedItem={id:itemId,_id:itemId,...ref,unit:ref.unit||"шт.",category:ref.category||"Прочее",price:p,offers:[offer]};
        list.push(addedItem);
        indexAdd(byIdentity,key,addedItem);
        added++;
      }
    }
    return {catalog:list,added,updated,skipped};
  }

  function resolve(row,byId,byIdentity) {
    if(str(row.catalogId)){
      const candidates=byId.get(String(row.catalogId))||[];
      if(candidates.length!==1)return null;
      const item=candidates[0];
      // A linked snapshot remains authoritative unless the user has edited its
      // explicit identity (e.g. substituted a different part under the same row).
      if(norm(row.sku) && norm(row.sku)!==norm(item.sku))return null;
      if(norm(row.brand) && norm(row.brand)!==norm(item.brand))return null;
      if(!norm(row.sku) && !norm(item.sku) && norm(row.name) && norm(row.name)!==norm(item.name))return null;
      return compatibleUnit(row.unit,item.unit)?item:null;
    }
    // Never use a free-text substring, row id, or fuzzy matching to reprice.
    const candidates=byIdentity.get(identityKey(row))||[];
    return candidates.length===1 && compatibleUnit(row.unit,candidates[0].unit)?candidates[0]:null;
  }
  function preview(project,catalog) {
    const items=Array.isArray(catalog)?catalog.filter(r=>r&&typeof r==="object"):[];
    const byIdentity=identityIndex(items), byId=new Map();
    for(const item of items)indexAdd(byId,String(idOf(item)),item);
    const rows=Array.isArray(project)?project:(Array.isArray(project?.rows)?project.rows:[]);
    const result=[];
    rows.forEach((row,index)=>{
      if(!row || typeof row!=="object")return;
      const item=resolve(row,byId,byIdentity);
      if(!item||!str(idOf(item)))return;
      const next=best(item), oldPrice=priceOf(row.price,true);
      // A malformed/absent fallback price must not be used to silently zero a row.
      if(next.source==="catalog" && priceOf(item.price,true)===null)return;
      if(oldPrice===null || oldPrice===next.price)return;
      result.push({index,rowId:idOf(row),catalogId:idOf(item),name:str(row.name)||str(item.name),
        oldPrice,newPrice:next.price,price:next.price,oldSupplier:str(row.supplier),supplier:next.supplier,date:next.date,source:next.source});
    });
    return result;
  }

  return Object.freeze({merge,best,preview,previewRepricing:preview,offers,normalize:norm,priceOf});
});
