
/* SpecFlow — local procurement documents. Supplier requests and internal registers
   deliberately use different allowlists; no network, automatic sending or scripts. */
(function(root,factory){'use strict';const api=factory(root);if(typeof module!=='undefined'&&module.exports)module.exports=api;if(root)root.SpecProcExport=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
'use strict';
const MAX_ROWS=10000,MAX_ORDERS=2000,MAX_TEXT=32767,MAX_CONTENT=2*1024*1024,MAX_PACKAGE=20*1024*1024,MAX_PRINT_ROWS=1500,MAX_MONEY=1e13;
const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships',PKG='http://schemas.openxmlformats.org/package/2006/relationships',XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const fail=s=>{throw new Error(s);};
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function budget(){let used=0;return (value,copies=1)=>{if(value==null)return '';if(typeof value!=='string'&&typeof value!=='number')fail('Некорректное поле документа.');const s=String(value);if(s.length>MAX_TEXT||(used+=s.length*copies)>MAX_CONTENT)fail('Слишком много текста для выгрузки. Разделите документ.');return s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C\uD800-\uDFFF]/gu,'');};}
const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const escapeXml=s=>escapeHtml(String(s??'').replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/_x(?=[\da-fA-F]{4}_)/gi,'_x005F_x'));
function numeric(x,cap=1e9){if(typeof x!=='number'||!Number.isFinite(x)||x<0||x>cap)fail('Некорректное число в закупочном документе.');return x;}
function currency(x){const n=numeric(x,MAX_MONEY);if(Math.round(n*100)/100!==n)fail('Некорректная денежная сумма документа.');return n;}
const moneyCents=x=>BigInt(Math.round(currency(x)*100));
const moneyValue=c=>{if(c<0n||c>1000000000000000n)fail('Сумма закупок превышает предел выгрузки.');return Number(c)/100;};
function isoDate(raw){if(typeof raw!=='string'||raw.length>40)return '';const s=raw.slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return '';const dt=new Date(s+'T00:00:00Z');return !Number.isNaN(dt.getTime())&&dt.toISOString().slice(0,10)===s?s:'';}
const dateRu=s=>s?`${s.slice(8,10)}.${s.slice(5,7)}.${s.slice(0,4)}`:'—';
const quantityFmt=x=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:12,useGrouping:false}).format(x);
const moneyFmt=x=>new Intl.NumberFormat('ru-RU',{minimumFractionDigits:2,maximumFractionDigits:2,useGrouping:true}).format(x);
function requestData(req){
  if(!record(req)||req.kind!=='request'||!Array.isArray(req.lines)||!req.lines.length||req.lines.length>MAX_ROWS)fail('Запрос должен содержать от 1 до 10 000 позиций.');
  const text=budget(),supplier=text(req.supplier).trim(),number=text(req.number).trim();if(!supplier)fail('Укажите поставщика для запроса.');
  // Deliberate external-document allowlist: not projectName/code, client, contact,
  // assemblyName, notes, prices, discounts, VAT, internal identifiers or history.
  const lines=req.lines.map((l,i)=>{if(!record(l))fail('Некорректная позиция запроса.');const qty=numeric(l.qty);if(qty<=0)fail('Количество в запросе должно быть больше нуля.');const name=text(l.name),sku=text(l.sku);if(!name.trim()&&!sku.trim())fail('Укажите наименование или артикул позиции.');return {index:i+1,name,sku,brand:text(l.brand),unit:text(l.unit)||'шт.',qty};});
  return {supplier,number,created:isoDate(req.createdAt??req.date),expected:isoDate(req.expectedDate),lines};
}
const cell=(value,style=0)=>({value,style}),t=(value,style=0)=>cell(String(value??''),style),n=(value,style=0)=>cell(value,style);
const headings=values=>values.map(v=>t(v,2));
const REQUEST_HEADERS=['№','Наименование','Артикул','Производитель','Ед.','Кол-во'];
function requestSheets(q){const rows=[{cells:[t('Запрос цен и наличия',1)],height:27},{cells:[t('Не является заказом. Просим подтвердить цену, наличие, срок поставки и условия.',5)],height:22},
{cells:[t('Поставщик',3),t(q.supplier)]},{cells:[t('Номер запроса',3),t(q.number||'—')]},{cells:[t('Дата',3),t(dateRu(q.created))]},{cells:[t('Желаемый срок поставки',3),t(dateRu(q.expected))]},
{cells:headings(REQUEST_HEADERS),height:25},...q.lines.map(l=>({cells:[n(l.index),t(l.name),t(l.sku),t(l.brand),t(l.unit),n(l.qty,4)],height:22}))];
return [{name:'Запрос поставщику',rows,widths:[7,44,25,24,12,16],merge:['A1:F1','A2:F2'],freeze:7,filter:'A7:F'+rows.length,landscape:true}];}
// Tiny dependency-free OOXML package. Strings are inlineStr even if they look like formulas.
// This also preserves leading zeros in part numbers; nothing user-provided becomes <f>.
const names=col=>{let s='';for(let i=col+1;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;};
function sheetXml(sh){
 const count=sh.widths.length,last=names(count-1),cols=sh.widths.map((w,i)=>`<col min="${i+1}" max="${i+1}" width="${w}" customWidth="1"/>`).join('');
 const rows=sh.rows.map((r,i)=>`<row r="${i+1}"${r.height?' ht="'+r.height+'" customHeight="1"':''}>${r.cells.map((c,j)=>{if(!c)return '';const ref=names(j)+(i+1),style=c.style||0;if(typeof c.value==='number'){if(!Number.isFinite(c.value))fail('Некорректное число в Excel.');return `<c r="${ref}" s="${style}"><v>${c.value}</v></c>`;}return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(c.value)}</t></is></c>`;}).join('')}</row>`).join('');
 const view=sh.freeze?`<pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze+1}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>`:'';
 return XML+`<worksheet xmlns="${NS}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${last}${sh.rows.length}"/><sheetViews><sheetView workbookViewId="0" showGridLines="0">${view}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows}</sheetData>${sh.filter?`<autoFilter ref="${sh.filter}"/>`:''}${sh.merge?.length?`<mergeCells count="${sh.merge.length}">${sh.merge.map(x=>`<mergeCell ref="${x}"/>`).join('')}</mergeCells>`:''}<pageMargins left="0.35" right="0.35" top="0.55" bottom="0.55" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="${sh.landscape?'landscape':'portrait'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
}
const font=(sz,color,bold=false)=>`<font>${bold?'<b/>':''}<sz val="${sz}"/><color rgb="FF${color}"/><name val="Aptos"/><family val="2"/></font>`;
const fill=color=>`<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
const xf=(fontId=0,fillId=0,numFmtId=0)=>`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>`;
const styles=XML+`<styleSheet xmlns="${NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0.############"/></numFmts><fonts count="5">${[font(10,'192D37'),font(14,'132F3A',true),font(10,'FFFFFF',true),font(10,'193440',true),font(10,'495F6B')].join('')}</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('183B45')+fill('DFE9EB')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="8">${[xf(),xf(1),xf(2,2),xf(3),xf(0,0,165),xf(4),xf(0,0,164),xf(3,3,164)].join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
const encoder=new TextEncoder(),crcTable=Uint32Array.from({length:256},(_,i)=>{let v=i;for(let j=0;j<8;j++)v=v&1?(v>>>1)^0xedb88320:v>>>1;return v>>>0;});
function crc32(bytes){let crc=0xffffffff;for(const b of bytes)crc=(crc>>>8)^crcTable[(crc^b)&255];return (crc^0xffffffff)>>>0;}
function zip(entries){const out=[],central=[];let offset=0;for(const [path,xml] of entries){const name=encoder.encode(path),data=encoder.encode(xml);if(offset+data.length+4096>MAX_PACKAGE)fail('Файл Excel слишком большой. Разделите выгрузку.');const crc=crc32(data),local=new Uint8Array(30+name.length),lh=new DataView(local.buffer),cd=new Uint8Array(46+name.length),ch=new DataView(cd.buffer);lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x0800,true);lh.setUint16(12,33,true);lh.setUint32(14,crc,true);lh.setUint32(18,data.length,true);lh.setUint32(22,data.length,true);lh.setUint16(26,name.length,true);local.set(name,30);ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x0800,true);ch.setUint16(14,33,true);ch.setUint32(16,crc,true);ch.setUint32(20,data.length,true);ch.setUint32(24,data.length,true);ch.setUint16(28,name.length,true);ch.setUint32(42,offset,true);cd.set(name,46);out.push(local,data);central.push(cd);offset+=local.length+data.length;}
 const centralSize=central.reduce((sum,c)=>sum+c.length,0),tail=new Uint8Array(22),end=new DataView(tail.buffer);end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,centralSize,true);end.setUint32(16,offset,true);const result=new Uint8Array(offset+centralSize+22);let p=0;for(const block of [...out,...central,tail]){result.set(block,p);p+=block.length;}return result;
}
function workbook(sheets){
 const rel=(id,kind,target)=>`<Relationship Id="rId${id}" Type="${REL}/${kind}" Target="${target}"/>`,relations=links=>XML+`<Relationships xmlns="${PKG}">${links.join('')}</Relationships>`,override=(path,type)=>`<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${type}+xml"/>`;
 const types=XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+override('xl/workbook.xml','sheet.main')+override('xl/styles.xml','styles')+sheets.map((_,i)=>override('xl/worksheets/sheet'+(i+1)+'.xml','worksheet')).join('')+'</Types>';
 const book=XML+`<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s,i)=>`<sheet name="${escapeXml(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets><calcPr calcMode="auto" iterate="0"/></workbook>`;
 return zip([['[Content_Types].xml',types],['_rels/.rels',relations([rel(1,'officeDocument','xl/workbook.xml')])],['xl/workbook.xml',book],['xl/_rels/workbook.xml.rels',relations([...sheets.map((_,i)=>rel(i+1,'worksheet','worksheets/sheet'+(i+1)+'.xml')),rel(sheets.length+1,'styles','styles.xml')])],['xl/styles.xml',styles],...sheets.map((s,i)=>['xl/worksheets/sheet'+(i+1)+'.xml',sheetXml(s)])]);
}
function filename(value){return String(value??'').replace(/[\\/:*?"<>|\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/gu,' ').replace(/\s+/gu,' ').trim().slice(0,70);}
function downloadBytes(bytes,name,type=MIME){const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}}
function requestBytes(req){return workbook(requestSheets(requestData(req)));}
function downloadRequest(req){const q=requestData(req),bytes=workbook(requestSheets(q));downloadBytes(bytes,'SpecFlow — запрос поставщику'+(filename(q.number)?' '+filename(q.number):'')+'.xlsx');}
function csvCell(value){if(typeof value==='number')return String(value).replace('.',',');let s=String(value??'');const normalized=s.normalize('NFKC').replace(/^[\s\p{Cf}\p{Cc}]+/u,'');if(/^[=+\-@\u2212]/u.test(normalized)||/^0\d+$/.test(normalized))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
function csvRows(rows){return '\ufeff'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';}
function requestCsv(req){const q=requestData(req);return csvRows([['Запрос цен и наличия'],['Поставщик',q.supplier],['Номер запроса',q.number],['Дата',q.created],['Желаемый срок поставки',q.expected],REQUEST_HEADERS,...q.lines.map(l=>[l.index,l.name,l.sku,l.brand,l.unit,l.qty])]);}
function tableHtml(headers,rows){return `<table class="procurement-table" style="min-width:0;width:100%;table-layout:fixed;border-collapse:collapse"><thead><tr>${headers.map(v=>`<th style="white-space:normal;overflow-wrap:anywhere">${escapeHtml(v)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr style="break-inside:avoid">${row.map(v=>`<td style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
function requestHtml(req){const q=requestData(req);if(q.lines.length>MAX_PRINT_ROWS)fail('Для большого запроса используйте Excel.');return `<article class="panel print-sheet quote-sheet procurement-request-print"><div class="quote-top"><div><h2>Запрос цен и наличия</h2><p>Запрос не является заказом</p></div><strong class="quote-brand">SpecFlow</strong></div><p><strong>Поставщик:</strong> ${escapeHtml(q.supplier)}</p><p><strong>Номер запроса:</strong> ${escapeHtml(q.number||'—')} &nbsp; <strong>Дата:</strong> ${dateRu(q.created)}</p><p><strong>Желаемый срок поставки:</strong> ${dateRu(q.expected)}</p><p>Просим подтвердить стоимость, наличие, срок поставки и условия.</p>${tableHtml(REQUEST_HEADERS,q.lines.map(l=>[l.index,l.name,l.sku||'—',l.brand||'—',l.unit,quantityFmt(l.qty)]))}</article>`;}
const ORDER_STATUS={draft:'Черновик',ordered:'Заказан',partial:'Частично получен',received:'Получен',cancelled:'Отменён'};
function calculator(){if(root.SpecProcurement&&typeof root.SpecProcurement.calculate==='function')return root.SpecProcurement.calculate;if(typeof module!=='undefined'&&module.exports&&typeof require==='function')return require('./procurement.js').calculate;fail('Модуль расчёта закупок не загружен.');}
function registerData(input){
  const orders=Array.isArray(input)?input:record(input)&&Array.isArray(input.orders)?input.orders:null;if(!orders||orders.length>MAX_ORDERS)fail('Некорректный реестр или больше 2 000 заказов.');
  const text=budget(),calculate=orders.length?calculator():null;let lineCount=0;const totals={all:[0n,0n,0n],active:[0n,0n,0n]},list=[];
  for(const order of orders){
    if(!record(order)||order.kind!=='order'||!Array.isArray(order.lines)||!Object.hasOwn(ORDER_STATUS,order.status))fail('Некорректный заказ поставщику в реестре.');
    lineCount+=order.lines.length;if(lineCount>MAX_ROWS)fail('В реестре больше 10 000 позиций. Разделите выгрузку.');
    const calc=calculate(order);if(!calc?.valid||!calc.complete||!Array.isArray(calc.lineTotals)||calc.lineTotals.length!==order.lines.length)fail('В реестре есть заказ с неполным или некорректным расчётом.');
    const copies=1+order.lines.length,number=text(order.number,copies),supplier=text(order.supplier,copies),projectCode=text(order.projectCode,copies),projectName=text(order.projectName),status=text(ORDER_STATUS[order.status],copies),created=isoDate(order.createdAt),expected=isoDate(order.expectedDate),net=currency(calc.net),vat=currency(calc.vat),total=currency(calc.total),receivedLines=numeric(calc.receivedLines,MAX_ROWS),partialLines=numeric(calc.partialLines,MAX_ROWS);
    const values=[moneyCents(net),moneyCents(vat),moneyCents(total)],check=[0n,0n,0n];
    const lines=order.lines.map((l,i)=>{if(!record(l))fail('Некорректная позиция заказа.');const c=calc.lineTotals[i];if(!record(c)||!c.priced)fail('В заказе есть позиция без цены.');const amounts=[currency(c.net),currency(c.vat),currency(c.total)];amounts.forEach((v,j)=>check[j]+=moneyCents(v));
      const receipts=Array.isArray(l.receipts)?l.receipts:[];let lastReceipt='';for(const r of receipts){const date=isoDate(r?.date);if(date>lastReceipt)lastReceipt=date;}
      return {index:i+1,name:text(l.name),sku:text(l.sku),brand:text(l.brand),unit:text(l.unit)||'шт.',qty:numeric(c.qty),received:numeric(c.receivedQty),remaining:numeric(c.remainingQty),price:numeric(l.unitPrice),discount:numeric(l.discount??0,100),vatPct:numeric(l.vatPct??0,100),net:amounts[0],vat:amounts[1],total:amounts[2],expected:isoDate(l.expectedDate)||expected,lastReceipt};
    });
    if(values.some((v,i)=>check[i]!==v)||values[0]+values[1]!==values[2])fail('Суммы позиций заказа не совпадают с итогом.');
    // Draft/cancelled orders remain visible individually, but are not counted as committed purchases.
    values.forEach((v,i)=>{totals.all[i]+=v;if(!['draft','cancelled'].includes(order.status))totals.active[i]+=v;});
    list.push({number,supplier,projectCode,projectName,status,created,expected,net,vat,total,receivedLines,partialLines,lines});
  }
  return {orders:list,lineCount,all:totals.all.map(moneyValue),active:totals.active.map(moneyValue)};
}
const ORDER_HEADERS=['№ заказа','Поставщик','Код проекта','Проект','Статус','Создан','Срок поставки','Позиций','Полностью получено поз.','Без НДС, ₽','НДС, ₽','С НДС, ₽'];
const LINE_HEADERS=['№ заказа','Поставщик','Код проекта','Статус','№ поз.','Наименование','Артикул','Производитель','Ед.','Заказано','Получено','Осталось','Цена без НДС, ₽','Скидка, %','НДС, %','Сумма без НДС, ₽','НДС, ₽','С НДС, ₽','Срок поставки','Последняя приёмка'];
function registerSheets(r){
  const totalsRow=(label,values)=>({cells:[t(label,3),...Array(8).fill(null),...values.map(v=>n(v,7))],height:25});
  const orderRows=[{cells:[t('Реестр закупок · внутренний документ',1)],height:27},{cells:[t('Содержит внутренние закупочные цены. Не отправлять поставщикам или заказчикам.',5)],height:22},totalsRow('Заказанные и полученные (без черновиков и отменённых)',r.active),totalsRow('Все заказы в реестре (включая черновики и отменённые)',r.all),{cells:[]},{cells:headings(ORDER_HEADERS),height:25},...r.orders.map(o=>({cells:[t(o.number),t(o.supplier),t(o.projectCode),t(o.projectName),t(o.status),t(dateRu(o.created)),t(dateRu(o.expected)),n(o.lines.length),n(o.receivedLines),n(o.net,6),n(o.vat,6),n(o.total,6)],height:22}))];
  if(!r.orders.length)orderRows.push({cells:[t('Нет заказов',5)]});
  const detailRows=[{cells:[t('Позиции закупок · внутренний документ',1)],height:27},{cells:[t('Цены и статусы из снимков заказов; суммы рассчитаны по позициям с точностью до копейки.',5)],height:22},{cells:headings(LINE_HEADERS),height:25}];
  for(const o of r.orders)for(const l of o.lines)detailRows.push({cells:[t(o.number),t(o.supplier),t(o.projectCode),t(o.status),n(l.index),t(l.name),t(l.sku),t(l.brand),t(l.unit),n(l.qty,4),n(l.received,4),n(l.remaining,4),n(l.price,4),n(l.discount,4),n(l.vatPct,4),n(l.net,6),n(l.vat,6),n(l.total,6),t(dateRu(l.expected)),t(dateRu(l.lastReceipt))],height:22});
  if(!r.lineCount)detailRows.push({cells:[t('Нет позиций',5)]});
  return [{name:'Реестр заказов',rows:orderRows,widths:[21,30,18,35,23,17,17,11,15,20,20,20],merge:['A1:L1','A2:L2','A3:I3','A4:I4'],freeze:6,filter:'A6:L'+orderRows.length,landscape:true},{name:'Позиции заказов',rows:detailRows,widths:[19,27,17,22,10,40,25,24,10,15,15,15,22,14,14,22,20,22,17,18],merge:['A1:T1','A2:T2'],freeze:3,filter:'A3:T'+detailRows.length,landscape:true}];
}
function registerBytes(input){return workbook(registerSheets(registerData(input)));}
function downloadRegister(input){downloadBytes(registerBytes(input),'SpecFlow — внутренний реестр закупок.xlsx');}
function registerCsv(input){const r=registerData(input);return csvRows([['Внутренний реестр закупок — не отправлять поставщикам'],LINE_HEADERS,...r.orders.flatMap(o=>o.lines.map(l=>[o.number,o.supplier,o.projectCode,o.status,l.index,l.name,l.sku,l.brand,l.unit,l.qty,l.received,l.remaining,l.price,l.discount,l.vatPct,l.net,l.vat,l.total,l.expected,l.lastReceipt]))]);}
function registerHtml(input){const r=registerData(input);if(r.orders.length>MAX_PRINT_ROWS)fail('Для большого реестра используйте Excel.');const headers=['№ заказа','Поставщик','Код проекта','Статус','Срок поставки','Полностью получено поз.','Без НДС, ₽','С НДС, ₽'];return `<article class="panel print-sheet quote-sheet procurement-register-print"><div class="quote-top"><div><h2>Реестр закупок</h2><p>Внутренний документ · не отправлять поставщикам</p></div><strong class="quote-brand">SpecFlow</strong></div><p>Заказов: ${r.orders.length} · позиций: ${r.lineCount}</p><p><strong>Заказанные и полученные (без черновиков и отменённых):</strong> ${moneyFmt(r.active[2])} ₽ с НДС (${moneyFmt(r.active[0])} ₽ без НДС, НДС ${moneyFmt(r.active[1])} ₽).</p><p>Все заказы в реестре: ${moneyFmt(r.all[2])} ₽ с НДС.</p>${tableHtml(headers,r.orders.length?r.orders.map(o=>[o.number,o.supplier,o.projectCode||'—',o.status,dateRu(o.expected),`${o.receivedLines} / ${o.lines.length}`,moneyFmt(o.net),moneyFmt(o.total)]):[['Нет заказов','','','','','','','']])}<p>Детализация по каждой позиции доступна в Excel.</p></article>`;}
let printState=null;
function activePrintHtml(){return printState?.html??null;}
function clearPrint(){const previous=printState;printState=null;if(!previous)return;try{previous.win.removeEventListener('beforeprint',previous.overwrite);previous.win.removeEventListener('afterprint',clearPrint);if(previous.doc.title===previous.title)previous.doc.title=previous.oldTitle;previous.target.replaceChildren();}catch{}}
function printMarkup(html,title){
 const win=root.window||root,doc=root.document,target=doc?.getElementById('print-target');if(!target||typeof win.print!=='function')fail('Печать в этом браузере недоступна. Скачайте Excel.');
 clearPrint();const overwrite=()=>{if(printState)target.innerHTML=printState.html;};printState={html,title,oldTitle:doc.title,win,doc,target,overwrite};
 // The app also checks activePrintHtml in its normal beforeprint handler. This final
 // listener is defense-in-depth: an earlier legacy quote handler cannot replace RFQ content.
 try{doc.title=title;target.innerHTML=html;win.addEventListener('beforeprint',overwrite);win.addEventListener('afterprint',clearPrint,{once:true});win.print();}catch(err){clearPrint();throw err;}
}
function printRequest(req){printMarkup(requestHtml(req),'SpecFlow — запрос поставщику');}
function printRegister(input){printMarkup(registerHtml(input),'SpecFlow — внутренний реестр закупок');}
return Object.freeze({requestBytes,registerBytes,requestCsv,registerCsv,requestHtml,registerHtml,downloadRequest,downloadRegister,printRequest,printRegister,activePrintHtml,clearPrint});
});
