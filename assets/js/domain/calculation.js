
/* SpecFlow • Все публичные суммы в рублях. Расчёт внутри в целых копейках. */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module && module.exports) module.exports = api;
  if (root) root.SpecCalc = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const Z = 0n, ONE = 1n, HUNDRED = 100n;
  const SCALE = 1000000000000n; // 12 decimal places for quantities, inputs and rates.
  const pct = HUNDRED * SCALE;
  const MAX_CENTS = 1000000000000000n; // 10 trillion ₽, safely represents every kopeck.
  const halfUp = (n, d) => (n + d / 2n) / d; // nonnegative integers; ties go up.
  function fixed(v) {
    if (typeof v !== "string" && typeof v !== "number") return Z;
    if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) return Z;
    const s = String(v).trim();
    if (!s || s.length > 100) return Z;
    // Accept a decimal comma and thin or nonbreaking spaces from Russian spreadsheets.
    const m = /^\+?(\d*)(?:\.(\d*))?(?:e([+-]?\d{1,3}))?$/i.exec(s.replace(/[\u0020\u00a0\u202f]/g,"").replace(",","."));
    if (!m || (!m[1] && !m[2])) return Z;
    const frac = m[2] || "", n = BigInt((m[1] || "0") + frac);
    const exp = Number(m[3] || 0) - frac.length + 12;
    if (!n || exp < -110) return Z;
    if (exp > 110) return MAX_CENTS * SCALE; // clearly out of range; checked at stage output.
    return exp < 0 ? halfUp(n, 10n ** BigInt(-exp)) : n * 10n ** BigInt(exp);
  }
  const MAX_EFFECTIVE = 1000000000n * SCALE;
  const MAX_ASSEMBLIES = 100;
  const MAX_ASSEMBLY_QTY = 100000;
  function validAssemblyId(id) {
    return typeof id === "string" && id.length>0 && id.length<=256 && id.trim()===id && !/[\x00-\x1f\x7f]/u.test(id);
  }
  function calculate(input) {
    const p = input && typeof input === "object" ? input : {};
    const rows = Array.isArray(p.rows) ? p.rows : [], works = Array.isArray(p.labor) ? p.labor : [];
    let overflow = false, invalidAssembly = "", quantityOverflow = false;
    const groups = new Map([["", {multiplier:ONE,materials:Z,labor:Z}]]);
    if(p.assemblies !== undefined){
      if(!Array.isArray(p.assemblies)||p.assemblies.length>MAX_ASSEMBLIES){
        invalidAssembly = "Некорректный список шкафов (не более 100 групп).";
      }else{
        for(const assembly of p.assemblies){
          if(!assembly || typeof assembly!=="object" || Array.isArray(assembly) ||
            !Object.keys(assembly).every(key=>["id","name","qty"].includes(key)) ||
            !["id","name","qty"].every(key=>Object.prototype.hasOwnProperty.call(assembly,key)) ||
            !validAssemblyId(assembly.id) || groups.has(assembly.id) ||
            typeof assembly.name!=="string" || assembly.name.length>4000 ||
            !Number.isInteger(assembly.qty) || assembly.qty<1 || assembly.qty>MAX_ASSEMBLY_QTY){
            invalidAssembly = "Некорректная группа шкафов: проверьте уникальность и количество (1–100 000).";
            continue;
          }
          groups.set(assembly.id,{multiplier:BigInt(assembly.qty),materials:Z,labor:Z});
        }
      }
    }
    function rub(cents) {
      if (cents > MAX_CENTS) { overflow = true; return 0; }
      return Number(cents) / 100;
    }
    function quantity(row,key,index,label){
      const id=row.assemblyId===undefined?"":row.assemblyId;
      const group=typeof id==="string"?groups.get(id):undefined;
      if(!group){
        if(!invalidAssembly)invalidAssembly=`${label} №${index+1} привязана к отсутствующей группе шкафов.`;
        return {quantity:Z,group:null};
      }
      const effective=fixed(row[key])*group.multiplier;
      if(effective>MAX_EFFECTIVE){
        quantityOverflow=true;
        return {quantity:Z,group};
      }
      return {quantity:effective,group};
    }
    const rowQuantities=[],laborHours=[];
    const items = Array.from(rows, (entry,index) => {
      const row = entry || {};
      const {quantity:qty,group}=quantity(row,"qty",index,"Позиция оборудования");
      rowQuantities.push(Number(qty)/Number(SCALE));
      const rawDiscount = fixed(row.discount);
      const discount = rawDiscount > pct ? pct : rawDiscount;
      // Quantity is already the full order quantity, including cabinet count.
      // Round the extended discounted line once, never a rounded cabinet × count.
      const cents=halfUp(qty * fixed(row.price) * (pct - discount) * HUNDRED, SCALE * SCALE * pct);
      if(group)group.materials+=cents;
      return cents;
    });
    const steps = Array.from(works, (entry,index) => {
      const row = entry || {};
      const {quantity:hours,group}=quantity(row,"hours",index,"Работа");
      laborHours.push(Number(hours)/Number(SCALE));
      const cents=halfUp(hours * fixed(row.rate) * HUNDRED, SCALE * SCALE);
      if(group)group.labor+=cents;
      return cents;
    });
    const materials = items.reduce((a,b) => a+b, Z), labor = steps.reduce((a,b) => a+b, Z);
    const subtotal = materials + labor;
    const overhead = halfUp(subtotal * fixed(p.overheadPct), pct);
    const cost = subtotal + overhead;
    const markup = halfUp(cost * fixed(p.markupPct), pct);
    const net = cost + markup;
    const vat = halfUp(net * fixed(p.vatPct), pct);
    const total = net + vat;
    const result = {
      materials:rub(materials), labor:rub(labor), subtotal:rub(subtotal), overhead:rub(overhead),
      cost:rub(cost), markup:rub(markup), net:rub(net), vat:rub(vat), total:rub(total),
      marginPct: net ? Number(halfUp(markup * 10000n, net)) / 100 : 0,
      rowTotals:items.map(rub), laborTotals:steps.map(rub),rowQuantities,laborHours,
      assemblyTotals:Array.from(groups,([id,group])=>({
        id,materials:rub(group.materials),labor:rub(group.labor),subtotal:rub(group.materials+group.labor)
      }))
    };
    result.error = invalidAssembly || (quantityOverflow ? "Количество оборудования или трудозатраты с учётом тиража превышают 1 млрд. Уменьшите значения." : "") ||
      (overflow ? "Сумма превышает предел расчёта (10 трлн ₽). Уменьшите значения." : "");
    result.valid = !result.error;
    return result;
  }
  return Object.freeze({ calculate });
});
