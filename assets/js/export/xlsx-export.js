
/* SpecFlow | local-only XLSX export. No CDN, external links or hidden sheets. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.SpecExport = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
  const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const MAX_ROWS=10000,MAX_TEXT=32767,MAX_CONTENT=2*1024*1024,MAX_PACKAGE=20*1024*1024,MAX_MONEY=1e13;
  const stringValue=v=>typeof v==='string'||typeof v==='number'?String(v):'';
  const safeText=v=>stringValue(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200E\u200F\u061C]/gu,'');
  function escapeXml(v) {
    return stringValue(v).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'')
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
  }
  function xlsxText(value){return escapeXml(safeText(value).slice(0,MAX_TEXT).replace(/_x(?=[\da-fA-F]{4}_)/gi,'_x005F_x'));}
  function textCell(ref, value, style=0) {
    // Inline strings, even for leading =, +, @ or -, cannot become executable Excel formulas.
    return '<c r="'+ref+'" s="'+style+'" t="inlineStr"><is><t xml:space="preserve">'+xlsxText(value)+'</t></is></c>';
  }
  function formulaTextCell(ref, formula, cached, style=13){
    // Formula expressions below are generated exclusively from fixed sheet names and numeric row indices.
    return '<c r="'+ref+'" s="'+style+'" t="str"><f>'+escapeXml(formula)+'</f><v>'+xlsxText(cached)+'</v></c>';
  }
  function num(v){
    if(typeof v!=='number'&&typeof v!=='string')return 0;
    const text=String(v).trim();if(text.length>100)return 0;const normalized=text.replace(/[\u0020\u00A0\u202F]/g,'').replace(',','.');
    if(!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?$/.test(normalized))return 0;
    const n=Number(normalized);return Number.isFinite(n)&&n>=0&&n<=MAX_MONEY?n:0;
  }
  function numberCell(ref, value, style=0){return '<c r="'+ref+'" s="'+style+'"><v>'+num(value)+'</v></c>';}
  function formulaCell(ref, formula, cached, style=6){return '<c r="'+ref+'" s="'+style+'"><f>'+escapeXml(formula)+'</f><v>'+num(cached)+'</v></c>';}
  function row(index, cells, height){return '<row r="'+index+'"'+(height?' ht="'+height+'" customHeight="1"':'')+'>'+cells.join('')+'</row>';}
  function widths(values){return '<cols>'+values.map((width,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+width+'" customWidth="1"/>').join('')+'</cols>';}
  const char = n => String.fromCharCode(65+n);
  const head=(texts,n)=>row(n,texts.map((t,i)=>textCell(char(i+1)+n,t,4)),28);
  function sheet({dim,cols,rows,merged=[],freeze=0,filter='',landscape=false,validation=''}){
    const view=freeze?'<pane ySplit="'+freeze+'" topLeftCell="A'+(freeze+1)+'" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/>':'';
    return XML+'<worksheet xmlns="'+NS+'"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="'+dim+'"/><sheetViews><sheetView workbookViewId="0" showGridLines="0">'+view+'</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>'+widths(cols)+'<sheetData>'+rows.join('')+'</sheetData>'+(filter?'<autoFilter ref="'+filter+'"/>':'')+(merged.length?'<mergeCells count="'+merged.length+'">'+merged.map(r=>'<mergeCell ref="'+r+'"/>').join('')+'</mergeCells>':'')+validation+'<pageMargins left="0.35" right="0.35" top="0.55" bottom="0.55" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="'+(landscape?'landscape':'portrait')+'" fitToWidth="1" fitToHeight="0"/></worksheet>';
  }
  function assemblyPlan(p,t,items,works){
    const source=p.assemblies===undefined?[]:p.assemblies;
    if(!Array.isArray(source)||source.length>100)throw Error('Некорректный список сборок.');
    const active=source.length>0,common={id:'',index:0,label:'Общие позиции (весь заказ)',count:1,estimateRow:31,materials:0n,labor:0n};
    const groups=[common],byId=new Map([['',common]]);
    for(let i=0;i<source.length;i++){
      const a=source[i];if(!a||typeof a!=='object'||Array.isArray(a)||!Object.keys(a).every(k=>['id','name','qty'].includes(k))||typeof a.id!=='string'||!a.id||a.id.length>256||a.id.trim()!==a.id||/[\x00-\x1f\x7f]/u.test(a.id)||typeof a.name!=='string'||a.name.length>4000||byId.has(a.id))throw Error('Некорректный идентификатор сборки.');
      const count=a.qty;if(!Number.isInteger(count)||count<1||count>100000)throw Error('Количество шкафов должно быть целым числом от 1 до 100000.');
      const g={id:a.id,index:i+1,label:(i+1)+'. '+(safeText(a.name).trim()||'Сборка'),count,estimateRow:32+i,materials:0n,labor:0n};groups.push(g);byId.set(a.id,g);
    }
    function make(lines,key,actuals,rowTotals,kind){
      if(active&&(!Array.isArray(actuals)||actuals.length!==lines.length))throw Error('Для экспорта сборок нужно пересчитать количество позиций.');
      if(actuals!==undefined&&(!Array.isArray(actuals)||actuals.length!==lines.length))throw Error('Некорректное количество позиций. Пересчитайте смету.');
      return lines.map((a,i)=>{
        const id=a.assemblyId===undefined?'':a.assemblyId;if(typeof id!=='string'||!byId.has(id))throw Error('Позиция ссылается на отсутствующую сборку.');
        const g=byId.get(id),effective=actuals===undefined?num(a[key]):actuals[i];
        if(typeof effective!=='number'||!Number.isFinite(effective)||effective<0||effective>1e9)throw Error('Некорректное итоговое количество позиции.');
        if(actuals!==undefined&&Math.abs(effective-num(a[key])*g.count)>Math.max(1e-7,effective*1e-14))throw Error('Количество не совпадает с текущей сборкой. Пересчитайте смету.');
        g[kind]+=cents(rowTotals[i]);return {g,effective,per:effective/g.count};
      });
    }
    const quantities=make(items,'qty',t.rowQuantities,t.rowTotals,'materials'),hours=make(works,'hours',t.laborHours,t.laborTotals,'labor');
    const materials=groups.reduce((sum,g)=>sum+g.materials,0n),labor=groups.reduce((sum,g)=>sum+g.labor,0n);
    if(materials!==cents(t.materials)||labor!==cents(t.labor)||(t.subtotal!==undefined&&t.subtotal!==null&&materials+labor!==cents(t.subtotal)))throw Error('Итоги сборок не совпадают со сметой. Пересчитайте смету.');
    if(active&&t.assemblyTotals!==undefined){
      if(!Array.isArray(t.assemblyTotals)||t.assemblyTotals.length!==groups.length)throw Error('Некорректные итоги сборок.');
      const totals=new Map(t.assemblyTotals.map(x=>[x?.id,x]));
      for(const g of groups){const a=totals.get(g.id);if(!a||a.materials!==Number(g.materials)/100||a.labor!==Number(g.labor)/100||a.subtotal!==Number(g.materials+g.labor)/100)throw Error('Итоги сборок не совпадают со сметой. Пересчитайте смету.');}
    }
    return {active,groups,quantities,hours};
  }
  function linkAssembly(ref,g){const expr="'Смета'!$B$"+g.estimateRow;return formulaTextCell(ref,'IF('+expr+'="","",'+expr+')',g.label);}
  function linkAssemblyCount(ref,g){return formulaCell(ref,g.index?"'Смета'!$C$"+g.estimateRow:'1',g.count,14);}
  function estimate(p,t,mt,lt,plan){
    const stages={draft:'Черновик',sent:'КП отправлено',won:'Заказ получен',lost:'Заказ потерян'};
    const stage=Object.hasOwn(stages,p.stage)?stages[p.stage]:'Не указан';
    const label=(n,s,style=0)=>textCell('B'+n,s,style), f=(n,exp,c,style=6)=>formulaCell('D'+n,exp,c,style);
    const merged=['B2:D2','C5:D5','C6:D6','B8:C8','B22:D22','B23:D23','C25:D25','C26:D26','C27:D27'];const rows=[
      row(2,[label(2,'SpecFlow  |  Внутренний расчёт',1)],27),row(3,[label(3,'Смета',2)]),
      row(5,[label(5,'Проект'),textCell('C5',p.name||'Без названия',3)],22),row(6,[label(6,'Заказчик'),textCell('C6',p.client||'Не указан',3)],22),
      row(8,[label(8,'Цена для заказчика, ₽',7),f(8,'D19',t.total,8)],31),head(['Статья','Ставка','Сумма, ₽'],10),
      row(11,[label(11,'Материалы и оборудование'),f(11,"'Спецификация'!J"+mt,t.materials,11)]),
      row(12,[label(12,'Работы'),f(12,"'Работы'!F"+lt,t.labor,11)]),
      row(13,[label(13,'Прямые затраты'),f(13,'SUM(D11:D12)',t.subtotal==null?num(t.materials)+num(t.labor):t.subtotal)]),
      row(14,[label(14,'Накладные расходы'),numberCell('C14',num(p.overheadPct)/100,9),f(14,'ROUND(D13*C14,2)',t.overhead)]),
      row(15,[label(15,'Себестоимость',12),f(15,'SUM(D13:D14)',t.cost,10)],20),
      row(16,[label(16,'Наценка на себестоимость'),numberCell('C16',num(p.markupPct)/100,9),f(16,'ROUND(D15*C16,2)',t.markup)]),
      row(17,[label(17,'Цена без НДС'),f(17,'SUM(D15:D16)',t.net)]),
      row(18,[label(18,'НДС'),numberCell('C18',num(p.vatPct)/100,9),f(18,'ROUND(D17*C18,2)',t.vat)]),
      row(19,[label(19,'Итого к оплате',12),f(19,'SUM(D17:D18)',t.total,10)],23),
      row(22,[label(22,'Внутренний документ: содержит закупочные цены, ставки и наценку.',2)],22),
      row(23,[label(23,'Синие цифры можно менять. Закупочные цены и ставки вводятся без НДС.',2)],20),
      row(25,[label(25,'Код проекта'),textCell('C25',p.code||'Не указан',3)],22),
      row(26,[label(26,'Этап'),textCell('C26',stage,3)],22),
      row(27,[label(27,'Срок выполнения'),textCell('C27',p.deadline||'Не указан',3)],22)
    ];let last=27;
    if(plan.active){
      rows.push(row(29,[label(29,'Состав заказа и прямые затраты',1)],27),head(['Сборка / шкаф','Кол-во шкафов','Материалы + работы, ₽'],30));merged.push('B29:D29');
      for(const g of plan.groups){const i=g.estimateRow,index=g.index;
        const sum="ROUND(SUMIF('Спецификация'!$N$6:$N$"+(mt-1)+","+index+",'Спецификация'!$J$6:$J$"+(mt-1)+")+SUMIF('Работы'!$J$6:$J$"+(lt-1)+","+index+",'Работы'!$F$6:$F$"+(lt-1)+"),2)";
        rows.push(row(i,[label(i,g.label,index?3:2),index?numberCell('C'+i,g.count,3):textCell('C'+i,'Весь заказ',2),f(i,sum,Number(g.materials+g.labor)/100,11)],22));last=i;
      }
      rows.push(row(last+1,[label(last+1,'Итого прямые затраты',12),f(last+1,'ROUND(SUM(D31:D'+last+'),2)',t.subtotal??t.materials+t.labor,10)],24));
      rows.push(row(last+3,[label(last+3,'Количество шкафов меняйте здесь. Общие позиции учитываются один раз.',2)],22));merged.push('B'+(last+3)+':D'+(last+3));last+=3;
    }
    const validation=plan.active?'<dataValidations count="1"><dataValidation type="whole" operator="between" allowBlank="0" showErrorMessage="1" errorStyle="stop" errorTitle="Количество шкафов" error="Введите целое число от 1 до 100000." sqref="C32:C'+(30+plan.groups.length)+'"><formula1>1</formula1><formula2>100000</formula2></dataValidation></dataValidations>':'';
    return sheet({dim:'A1:D'+last,cols:[2.0,41,20,24],merged,rows,validation});
  }
  function parts(p,t,items,last,plan){
    const cols=['№','Артикул','Марка','Наименование','Ед.',plan.active?'Кол-во заказа':'Кол-во','Цена без НДС, ₽','Скидка','Сумма, ₽'];if(plan.active)cols.push('Сборка / шкаф','Кол-во на один','Кол-во шкафов','№ сборки');
    const rs=[row(2,[textCell('B2','Материалы и оборудование',1)],27),row(3,[textCell('B3',plan.active?'Спецификация · общее количество по заказу':'Спецификация',2)]),head(cols,5)];
    for(let i=0;i<items.length;i++){
      const a=items[i]||{}, n=i+6,{g,effective,per}=plan.quantities[i];
      const cells=[numberCell('B'+n,i+1),textCell('C'+n,a.sku),textCell('D'+n,a.brand),textCell('E'+n,a.name),textCell('F'+n,a.unit||'шт.'),plan.active?formulaCell('G'+n,'ROUND(L'+n+'*M'+n+',12)',effective,14):numberCell('G'+n,effective,3),numberCell('H'+n,num(a.price),5),numberCell('I'+n,Math.min(100,num(a.discount))/100,9),formulaCell('J'+n,'ROUND(G'+n+'*H'+n+'*(1-I'+n+'),2)',t.rowTotals[i])];
      if(plan.active)cells.push(linkAssembly('K'+n,g),numberCell('L'+n,per,3),linkAssemblyCount('M'+n,g),numberCell('N'+n,g.index));rs.push(row(n,cells,22));
    }
    if(!items.length) rs.push(row(6,[textCell('E6','Нет позиций',2)]));
    rs.push(row(last,[textCell('E'+last,'Итого по материалам',12),formulaCell('J'+last,'SUM(J6:J'+(last-1)+')',t.materials,10)],24));
    const end=plan.active?'N':'J';return sheet({dim:'A1:'+end+last,cols:[2,6,23,20,49,10,14,23,14,23,...(plan.active?[32,18,18,12]:[])],rows:rs,merged:['B2:'+end+'2'],freeze:5,filter:'B5:'+end+(last-1),landscape:true});
  }
  function works(p,t,items,last,plan){
    const cols=['№','Вид работ',plan.active?'Часы заказа':'Часы','Ставка, ₽/ч','Сумма, ₽'];if(plan.active)cols.push('Сборка / шкаф','Часов на один','Кол-во шкафов','№ сборки');
    const rs=[row(2,[textCell('B2','Трудозатраты',1)],27),row(3,[textCell('B3',plan.active?'Работы · общие часы по заказу':'Работы',2)]),head(cols,5)];
    for(let i=0;i<items.length;i++){const a=items[i]||{}, n=i+6,{g,effective,per}=plan.hours[i];const cells=[numberCell('B'+n,i+1),textCell('C'+n,a.name),plan.active?formulaCell('D'+n,'ROUND(H'+n+'*I'+n+',12)',effective,14):numberCell('D'+n,effective,3),numberCell('E'+n,num(a.rate),5),formulaCell('F'+n,'ROUND(D'+n+'*E'+n+',2)',t.laborTotals[i])];if(plan.active)cells.push(linkAssembly('G'+n,g),numberCell('H'+n,per,3),linkAssemblyCount('I'+n,g),numberCell('J'+n,g.index));rs.push(row(n,cells,22));}
    if(!items.length) rs.push(row(6,[textCell('C6','Нет работ',2)]));
    rs.push(row(last,[textCell('C'+last,'Итого по работам',12),formulaCell('F'+last,'SUM(F6:F'+(last-1)+')',t.labor,10)],24));
    const end=plan.active?'J':'F';return sheet({dim:'A1:'+end+last,cols:[2,6,48,16,24,24,...(plan.active?[34,18,18,12]:[])],rows:rs,merged:['B2:'+end+'2'],freeze:5,filter:'B5:'+end+(last-1),landscape:plan.active});
  }
  // Every project position remains a distinct row. Supplier groups summarize money only,
  // never quantities across different units or supplier offers from the live catalog.
  function cents(n){return BigInt(Math.round(n*100));}
  function purchaseGroups(items,t){
    const grouped=new Map();let total=0n;
    for(let i=0;i<items.length;i++){
      const a=items[i],supplier=safeText(a.supplier).normalize('NFC').trim().replace(/\s+/gu,' '),key=supplier?supplier.normalize('NFKC').toLocaleLowerCase('ru-RU'):null;
      if(supplier.length>MAX_TEXT-20)throw Error('Слишком длинное название поставщика.');
      if(!grouped.has(key))grouped.set(key,{supplier:supplier||'Поставщик не назначен',assigned:key!==null,lines:[],total:0n});
      const g=grouped.get(key),sum=cents(t.rowTotals[i]);g.lines.push({a,i,sum});g.total+=sum;total+=sum;
    }
    if(total!==cents(t.materials))throw Error('Итог закупки не совпадает со спецификацией. Пересчитайте смету.');
    return [...grouped.values()].sort((a,b)=>a.assigned===b.assigned?a.supplier.localeCompare(b.supplier,'ru-RU'):a.assigned?-1:1).map((g,i)=>({...g,id:i+1}));
  }
  function purchasing(p,t,items,plan){
    const groups=purchaseGroups(items,t),lastDetail=Math.max(1,items.length)+5,summaryHeader=lastDetail+3,summaryStart=summaryHeader+1,grand=summaryStart+groups.length;
    const cols=['Группа','Поставщик','Дата прайса','№ сметы','Артикул','Марка','Наименование','Ед.',plan.active?'Кол-во заказа':'Кол-во','Цена без НДС, ₽','Скидка','Сумма, ₽'];if(plan.active)cols.push('Сборка / шкаф','Кол-во на один','Кол-во шкафов','№ сборки');
    const rs=[row(2,[textCell('B2','Закупка  |  Внутренний документ',1)],27),row(3,[textCell('B3','Здесь только материалы. Закупочные цены и поставщики зафиксированы в смете.',2)],22),row(4,[textCell('B4','Всего по всем позициям, без НДС',7),formulaCell('M4','M'+grand,t.materials,8)],31),head(cols,5)];
    const end=plan.active?'Q':'M';const merges=['B2:'+end+'2','B3:'+end+'3','B4:L4'];let n=6;
    const linked=(col,i)=>plan.active?"INDEX('Спецификация'!$"+col+"$6:$"+col+"$"+(items.length+5)+",MATCH($E"+n+",'Спецификация'!$B$6:$B$"+(items.length+5)+",0))":"'Спецификация'!$"+col+'$'+(i+6);
    const linkedText=(ref,col,i,v)=>{const a=linked(col,i);return formulaTextCell(ref,'IF('+a+'="","",'+a+')',v);};
    for(const g of groups){for(const {a,i} of g.lines){
      const q=plan.quantities[i];const cells=[numberCell('B'+n,g.id),textCell('C'+n,g.supplier,g.assigned?0:2),textCell('D'+n,g.assigned?(a.supplierDate||'—'):'—'),plan.active?numberCell('E'+n,i+1):formulaCell('E'+n,linked('B',i),i+1,14),linkedText('F'+n,'C',i,a.sku),linkedText('G'+n,'D',i,a.brand),linkedText('H'+n,'E',i,a.name),linkedText('I'+n,'F',i,a.unit||'шт.'),formulaCell('J'+n,linked('G',i),q.effective,14),formulaCell('K'+n,linked('H',i),num(a.price),11),formulaCell('L'+n,linked('I',i),Math.min(100,num(a.discount))/100,15),formulaCell('M'+n,linked('J',i),t.rowTotals[i],11)];if(plan.active)cells.push(linkedText('N'+n,'K',i,q.g.label),formulaCell('O'+n,linked('L',i),q.per,14),formulaCell('P'+n,linked('M',i),q.g.count,14),formulaCell('Q'+n,linked('N',i),q.g.index,14));rs.push(row(n,cells,22));n++;
    }}
    if(!items.length)rs.push(row(6,[textCell('H6','Нет позиций',2)]));
    rs.push(row(summaryHeader,[textCell('B'+summaryHeader,'Группа',4),textCell('C'+summaryHeader,'Итоги по поставщикам',4),textCell('M'+summaryHeader,'Сумма, ₽',4)],25));merges.push('C'+summaryHeader+':L'+summaryHeader);
    for(let i=0;i<groups.length;i++){
      const g=groups[i],r=summaryStart+i;
      // Numeric group IDs avoid Excel wildcard/criteria interpretation of user supplier names;
      // SUMIF remains correct after sorting the detail table using the filter header.
      rs.push(row(r,[numberCell('B'+r,g.id),textCell('C'+r,g.assigned?'Поставщик: '+g.supplier:'Поставщик не назначен'),formulaCell('M'+r,'SUMIF($B$6:$B$'+lastDetail+',B'+r+',$M$6:$M$'+lastDetail+')',Number(g.total)/100)],22));merges.push('C'+r+':L'+r);
    }
    rs.push(row(grand,[textCell('C'+grand,'Итого по закупке, без НДС',12),formulaCell('M'+grand,groups.length?'SUM(M'+summaryStart+':M'+(grand-1)+')':"'Спецификация'!$J$7",t.materials,10)],25));merges.push('C'+grand+':L'+grand);
    rs.push(row(grand+2,[textCell('B'+(grand+2),'Количество не суммируется между единицами измерения. Проверьте актуальность цен перед заказом.',2)],22));merges.push('B'+(grand+2)+':'+end+(grand+2));
    return sheet({dim:'A1:'+end+(grand+2),cols:[2,9,29,17,11,22,18,42,10,14,23,14,23,...(plan.active?[32,18,18,12]:[])],rows:rs,merged:merges,freeze:5,filter:'B5:'+end+lastDetail,landscape:true});
  }
  // Excel styles: neutral section headers, navy totals, blue editable numbers, green cross-sheet links.
  const font=(size,color,bold=false)=>'<font>'+(bold?'<b/>':'')+'<sz val="'+size+'"/><color rgb="FF'+color+'"/><name val="Aptos"/><family val="2"/></font>';
  const fill=color=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+color+'"/><bgColor indexed="64"/></patternFill></fill>';
  const xf=(fontId=0,fillId=0,numFmtId=0,borderId=0)=>'<xf numFmtId="'+numFmtId+'" fontId="'+fontId+'" fillId="'+fillId+'" borderId="'+borderId+'" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"/></xf>';
  const styles=XML+'<styleSheet xmlns="'+NS+'"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00;[Red](#,##0.00);0.00"/><numFmt numFmtId="165" formatCode="0.00%"/></numFmts><fonts count="7">'+[font(10,'192D37'),font(14,'132F3A',true),font(10,'495F6B'),font(10,'125397'),font(10,'FFFFFF',true),font(10,'193440',true),font(10,'216147')].join('')+'</fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fill('DFE9EB')+fill('183B45')+'</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFB6C7CD"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="16">'+[xf(),xf(1,0,0,1),xf(2),xf(3),xf(5,2),xf(3,0,164),xf(0,0,164),xf(4,3),xf(4,3,164),xf(3,0,165),xf(5,2,164),xf(6,0,164),xf(5,2),xf(6),xf(6),xf(6,0,165)].join('')+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const sheetNames=['Смета','Спецификация','Работы','Закупка'];
  const workbook=XML+'<workbook xmlns="'+NS+'" xmlns:r="'+REL+'"><bookViews><workbookView activeTab="0"/></bookViews><sheets>'+sheetNames.map((x,i)=>'<sheet name="'+x+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets><calcPr calcId="191029" calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1" iterate="0"/></workbook>';
  const rel=(id,kind,path)=>'<Relationship Id="rId'+id+'" Type="'+REL+'/'+kind+'" Target="'+path+'"/>';
  const relations=links=>XML+'<Relationships xmlns="'+PKG+'">'+links.join('')+'</Relationships>';
  const override=(path,type)=>'<Override PartName="/'+path+'" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.'+type+'+xml"/>';
  const contentTypes=XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+override('xl/workbook.xml','sheet.main')+override('xl/styles.xml','styles')+sheetNames.map((_,i)=>override('xl/worksheets/sheet'+(i+1)+'.xml','worksheet')).join('')+'</Types>';
  const encoder=new TextEncoder();
  const table=Uint32Array.from({length:256},(_,i)=>{let v=i;for(let j=0;j<8;j++)v=v&1?(v>>>1)^0xedb88320:v>>>1;return v>>>0;});
  function crc32(bytes){let crc=0xffffffff;for(const b of bytes)crc=(crc>>>8)^table[(crc^b)&255];return (crc^0xffffffff)>>>0;}
  const concat=arrays=>{const out=new Uint8Array(arrays.reduce((n,a)=>n+a.length,0));let pos=0;for(const a of arrays){out.set(a,pos);pos+=a.length;}return out;};
  function zip(entries){
    const files=[],central=[];let offset=0;
    for(const [path,xml] of entries){
      const name=encoder.encode(path),data=encoder.encode(xml);if(offset+data.length+1024>MAX_PACKAGE)throw Error('Слишком большой файл Excel. Разделите проект.');const crc=crc32(data),local=new Uint8Array(30+name.length),lh=new DataView(local.buffer),cd=new Uint8Array(46+name.length),ch=new DataView(cd.buffer);
      lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x0800,true);lh.setUint16(12,33,true);lh.setUint32(14,crc,true);lh.setUint32(18,data.length,true);lh.setUint32(22,data.length,true);lh.setUint16(26,name.length,true);local.set(name,30);
      ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x0800,true);ch.setUint16(14,33,true);ch.setUint32(16,crc,true);ch.setUint32(20,data.length,true);ch.setUint32(24,data.length,true);ch.setUint16(28,name.length,true);ch.setUint32(42,offset,true);cd.set(name,46);
      files.push(local,data);central.push(cd);offset+=local.length+data.length;
    }
    const size=central.reduce((n,x)=>n+x.length,0),tail=new Uint8Array(22),end=new DataView(tail.buffer);end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);end.setUint32(12,size,true);end.setUint32(16,offset,true);return concat([...files,...central,tail]);
  }
  function exportBytes(project,totals){
    const p=project||{},t=totals, r=Array.isArray(p.rows)?p.rows:[], l=Array.isArray(p.labor)?p.labor:[];
    if(!t||t.valid===false||!Array.isArray(t.rowTotals)||!Array.isArray(t.laborTotals)||t.rowTotals.length!==r.length||t.laborTotals.length!==l.length)throw Error('Для экспорта нужен пересчитанный проект.');
    if(r.length+l.length>MAX_ROWS)throw Error('Слишком много строк для экспорта. Разделите проект.');
    let chars=0;const checkText=v=>{if(typeof v==='number'||typeof v==='string'){const n=String(v).length;if(n>MAX_TEXT||(chars+=n)>MAX_CONTENT)throw Error('Слишком много текста для экспорта. Разделите проект.');}else if(v!=null)throw Error('Некорректное текстовое поле проекта.');};
    checkText(p.name);checkText(p.client);checkText(p.code);checkText(p.stage);checkText(p.deadline);
    for(const entry of r){if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('Некорректная строка проекта.');for(const k of ['name','sku','brand','unit','supplier','supplierDate']){checkText(entry[k]);if(k!=='supplierDate')checkText(entry[k]);}}
    for(const entry of l){if(!entry||typeof entry!=='object'||Array.isArray(entry))throw Error('Некорректная строка проекта.');checkText(entry.name);}
    const moneyValue=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=MAX_MONEY&&Math.round(x*100)/100===x;
    if(!['materials','labor','overhead','cost','markup','net','vat','total'].every(k=>moneyValue(t[k]))||t.subtotal!=null&&!moneyValue(t.subtotal)||![...t.rowTotals,...t.laborTotals].every(moneyValue))throw Error('Некорректные суммы проекта. Пересчитайте смету.');
    const plan=assemblyPlan(p,t,r,l);
    if(plan.active){for(const g of plan.groups)checkText(g.label);for(const q of plan.quantities){checkText(q.g.label);checkText(q.g.label);}for(const q of plan.hours)checkText(q.g.label);}
    const mr=Math.max(1,r.length)+6,lr=Math.max(1,l.length)+6;
    return zip([['[Content_Types].xml',contentTypes],['_rels/.rels',relations([rel(1,'officeDocument','xl/workbook.xml')])],['xl/workbook.xml',workbook],['xl/_rels/workbook.xml.rels',relations([...sheetNames.map((_,i)=>rel(i+1,'worksheet','worksheets/sheet'+(i+1)+'.xml')),rel(sheetNames.length+1,'styles','styles.xml')])],['xl/styles.xml',styles],['xl/worksheets/sheet1.xml',estimate(p,t,mr,lr,plan)],['xl/worksheets/sheet2.xml',parts(p,t,r,mr,plan)],['xl/worksheets/sheet3.xml',works(p,t,l,lr,plan)],['xl/worksheets/sheet4.xml',purchasing(p,t,r,plan)]]);
  }
  function download(project,totals){
    const bytes=exportBytes(project,totals),url=URL.createObjectURL(new Blob([bytes],{type:MIME}));const anchor=document.createElement('a');
    const stem=safeText(project&&project.name).replace(/[\\/:*?"<>|\x00-\x1F\u200B-\u200D\u2060\uFEFF]/gu,' ').replace(/\s+/g,' ').trim().slice(0,90)||'Проект';
    anchor.href=url;anchor.download='SpecFlow — '+stem+' — внутренняя смета.xlsx';document.body.appendChild(anchor);try{anchor.click();}finally{anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
  }
  return Object.freeze({exportBytes,download});
});
