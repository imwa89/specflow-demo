
/* SpecFlow: quantity-only planning of PLC I/O modules. No selection by electrical
 * rating, protocol, compatibility, wiring, safety or certification. */
(function (root) {
  'use strict';
  const SIGNALS = Object.freeze({
    DI: Object.freeze({ label:'Дискретные входы', capacity:16, demoId:'cat-di-16', demoSku:'SF-DI-16' }),
    DO: Object.freeze({ label:'Дискретные выходы', capacity:8, demoId:'cat-do-08', demoSku:'SF-DO-08' }),
    AI: Object.freeze({ label:'Аналоговые входы', capacity:4, demoId:'cat-ai-04', demoSku:'SF-AI-04' }),
    AO: Object.freeze({ label:'Аналоговые выходы', capacity:2, demoId:'cat-ao-02', demoSku:'SF-AO-02' }),
  });
  const TYPES = Object.keys(SIGNALS);
  const WARNING = 'Это количественная оценка модулей ввода-вывода, не проект шкафа и не инженерный подбор. Проектировщик должен проверить типы сигналов, напряжение, ток, совместимость с ПЛК, питание, топологию, комплектность и требования безопасности. Стоимости берутся только из выбранных позиций каталога; условные позиции с ценой 0 не оценены.';
  const own = (x,k) => Object.prototype.hasOwnProperty.call(x,k);
  const str = v => typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  const idOf = r => str(r?.id ?? r?._id);
  const idValid = id => id && id.length <= 128 && !/[\x00-\x1f\x7f]/u.test(id);
  const bounded = (x, length) => str(x).slice(0,length);
  function integer(v,min,max) {
    if(typeof v!=='number' && typeof v!=='string')return null;
    if(typeof v==='string' && !/^\d+$/.test(v.trim()))return null;
    const n=Number(v);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
  }
  function reserveBasis(v) {
    if(typeof v!=='number'&&typeof v!=='string')return null;
    const s=String(v).trim().replace(',','.');
    if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;
    const [whole,fraction='']=s.split('.');const value=Number(whole)*100+Number(fraction.padEnd(2,'0'));
    return Number.isSafeInteger(value)&&value>=0&&value<=100000?value:null;
  }
  function catalogIndex(catalog) {
    const all=new Map();
    for(const item of Array.isArray(catalog)?catalog:[]) {
      if(!item||typeof item!=='object')continue;
      const id=idOf(item);if(!idValid(id))continue;
      if(all.has(id))all.set(id,null);else all.set(id,item);
    }
    return all;
  }
  function demoSignal(item) {
    if(!item)return null;
    return TYPES.find(k=>idOf(item)===SIGNALS[k].demoId&&str(item.sku)===SIGNALS[k].demoSku&&str(item.brand)==='Без привязки')||null;
  }
  function demoFor(index,k) {
    const item=index.get(SIGNALS[k].demoId);return demoSignal(item)===k?item:null;
  }
  function pieceUnit(unit) { return !str(unit)||['шт','шт.','штука','штук','pc','pcs','piece'].includes(str(unit).toLowerCase()); }
  function itemPrice(item) {
    try {
      if(root.SpecSuppliers?.best) {
        const source=root.SpecSuppliers.best(item);
        if(Number.isFinite(source.price)&&source.price>=0&&source.price<=1e9)return {price:source.price,supplier:bounded(source.supplier,500),date:bounded(source.date,500),offer:source.source==='offer'};
      }
    } catch(_){}
    const raw=item?.price;
    const n=typeof raw==='number' || typeof raw==='string' && /^\d+(?:[.,]\d+)?$/.test(raw.trim()) ? Number(String(raw).replace(',','.')) : NaN;
    return {price:Number.isFinite(n)&&n>=0&&n<=1e9?n:0,supplier:'',date:'',offer:false};
  }
  function plan(config={},catalog=[]) {
    const input=config&&typeof config==='object'?config:{};
    const signalConfig=input.signals&&typeof input.signals==='object'?input.signals:{};
    const errors=[], warnings=[], signals={}, rows=[];
    const basis=reserveBasis(own(input,'reservePct')?input.reservePct:20);
    if(basis===null)errors.push('Резерв: от 0 до 1000%, до двух знаков после запятой.');
    const idx=catalogIndex(catalog);
    const totals={required:0,reserveRequired:0,planned:0,channels:0,spare:0,modules:0,materialCost:0,unpricedModules:0};
    const lines=[];
    for(const type of TYPES){
      const d=SIGNALS[type], v=signalConfig[type]&&typeof signalConfig[type]==='object'?signalConfig[type]:{};
      const count=integer(own(v,'count')?v.count:0,0,1000000),capacity=integer(own(v,'capacity')?v.capacity:d.capacity,1,4096);
      if(count===null)errors.push(type+': число сигналов — целое от 0 до 1 000 000.');
      if(capacity===null)errors.push(type+': каналов на модуль — целое от 1 до 4096.');
      if(count===null||capacity===null||basis===null)continue;
      // Exact decimal percentage (basis points) avoids e.g. 100*1.1 becoming
      // 110.00000000000001 and erroneously requiring a 12th 10-channel module.
      const target=count*(10000+basis), planned=Math.ceil(target/10000), modules=Math.ceil(target/(capacity*10000));
      const channels=modules*capacity,spare=channels-count,reserveRequired=planned-count;
      const selected=own(v,'catalogId')?str(v.catalogId):idOf(demoFor(idx,type));
      const item=selected?idx.get(selected):null;
      if(selected&&!item&&modules)errors.push(type+': выбранная позиция не найдена или неоднозначна; выберите другой артикул.');
      if(item&&modules){
        if(!pieceUnit(item.unit))errors.push(type+': выбранная позиция не имеет единицы «шт.»; количество модулей нельзя достоверно пересчитать в упаковки или метры.');
        const demo=demoSignal(item);
        if(demo&&demo!==type)errors.push(type+': выбран учебный модуль другого типа сигнала.');
        if(demo===type&&capacity!==d.capacity)errors.push(type+': выбран учебный модуль на '+d.capacity+' каналов; исправьте вместимость или выберите другую позицию.');
        if(!str(item.name))errors.push(type+': заполните название выбранной позиции в каталоге.');
      }
      const p=item?itemPrice(item):{price:0,supplier:'',date:'',offer:false};
      const source=item?(demoSignal(item)?'demo':p.offer?'supplier':'catalog'):'placeholder';
      const name=item?bounded(item.name,4000):`Модуль ${type}, ${capacity} кан. (не выбран; цена не задана)`;
      const entry={type,label:d.label,count,capacity,planned,reserveRequired,modules,channels,spare,catalogId:item?idOf(item):'',name,unitPrice:p.price,source,cost:Math.round((p.price*modules+Number.EPSILON)*100)/100,unpriced:modules>0&&p.price===0};
      signals[type]=entry;
      totals.required+=count;totals.reserveRequired+=reserveRequired;totals.planned+=planned;totals.channels+=channels;totals.spare+=spare;totals.modules+=modules;totals.materialCost+=entry.cost;
      if(entry.unpriced)totals.unpricedModules+=modules;
      if(!modules)continue;
      if(!item)warnings.push(type+': артикул и цена не заданы.');
      else if(source==='demo')warnings.push(type+': используется демонстрационный артикул; проверьте закупочную цену.');
      else if(p.price===0)warnings.push(type+': цена в каталоге не задана или равна 0; уточните закупочную стоимость.');
      rows.push({id:'io-'+type.toLowerCase(),name,sku:item?bounded(item.sku,500):'',brand:item?bounded(item.brand,500):'',category:item?bounded(item.category||'Ввод-вывод',500):'Ввод-вывод',unit:item?bounded(item.unit||'шт.',500):'шт.',qty:modules,price:p.price,discount:0,...(item?{catalogId:idOf(item)}:{}),...(p.supplier?{supplier:p.supplier,supplierDate:p.date}:{})});
      lines.push(`${type}: ${count} сигн. + резерв ${reserveRequired}, ${modules} мод. × ${capacity} = ${channels} кан. (свободно ${spare}). ${source==='placeholder'?'Артикул и цена не выбраны.':source==='demo'?'Демонстрационная позиция.':p.price===0?'Цена не задана.':''}`.trim());
    }
    totals.materialCost = Math.round(totals.materialCost*100)/100;
    const valid=errors.length===0;
    const name=bounded(input.name,200)||'Черновик I/O';
    const template=valid?{name,status:'draft',rows,labor:[],notes:`Планирование количества I/O · резерв ${basis/100}%\n${lines.join('\n')}\n\n${WARNING}`} : null;
    return {valid,errors,warnings,signals,totals,template};
  }
  const el=(tag,cls='',txt)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=String(txt);return n;};
  const field=(label,control)=>{const wrap=el('label','field');wrap.append(el('span','',label),control);return wrap;};
  const textInput=(value,maxLength=200)=>{const n=el('input');n.type='text';n.value=String(value??'');n.maxLength=maxLength;return n;};
  const numberInput=(value,min,max,step='1')=>{const n=el('input');n.type='number';n.value=String(value);n.min=String(min);n.max=String(max);n.step=String(step);n.required=true;return n;};
  function makeButton(text,kind=''){const b=el('button','btn'+(kind?' '+kind:''),text);b.type='button';return b;}
  const money=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(n);
  function open(adapter) {
    if(!adapter||typeof adapter.createProject!=='function')throw new TypeError('SpecIO: нужен обработчик создания проекта.');
    if(adapter.canCreate&&adapter.canCreate()===false)return null;
    const catalog=typeof adapter.getCatalog==='function'?adapter.getCatalog():adapter.catalog;
    const items=catalogIndex(catalog);
    const dlg=el('dialog','modal io-dialog');dlg.setAttribute('aria-label','Планировщик каналов ввода-вывода');
    const form=el('form');form.append(el('h2','','Планировщик каналов I/O'),el('p','muted','Рассчитайте число модулей для заданного количества сигналов и создайте отдельный черновик сметы.'));
    const top=el('div','form-grid');const name=textInput('Черновик I/O');name.required=true;
    const reserve=numberInput(20,0,1000,0.01);top.append(field('Название будущего проекта',name),field('Резерв каналов, %',reserve));form.append(top);
    const grid=el('div','io-grid'), controls={};
    for(const type of TYPES){
      const d=SIGNALS[type],card=el('section','io-channel panel');card.append(el('h3','io-card-title',`${type} · ${d.label}`));
      const count=numberInput(0,0,1000000),capacity=numberInput(d.capacity,1,4096),filter=textInput('',300),select=el('select');
      filter.placeholder='Поиск по названию или артикулу';filter.setAttribute('aria-label','Поиск артикула '+type);
      filter.disabled=items.size===0;
      const label=el('small','muted');
      const selected=idOf(demoFor(items,type));
      const fill=(current,query='')=>{
        select.replaceChildren();const blank=el('option','','Без артикула · цена не задана');blank.value='';select.append(blank);
        const q=query.toLocaleLowerCase('ru-RU');const chosen=current?items.get(current):null;
        let found=0, shown=0;const limit=100;
        const option=(id,item)=>{const o=el('option','',`${str(item.name)||'Без названия'}${str(item.sku)?' · '+str(item.sku):''}${str(item.brand)?' · '+str(item.brand):''}`);o.value=id;select.append(o);};
        if(chosen){option(current,chosen);shown++;}
        for(const [id,item] of items){
          if(!item)continue;
          const matches=!q||[item.name,item.sku,item.brand].some(x=>str(x).toLocaleLowerCase('ru-RU').includes(q));
          if(!matches)continue;found++;if(id===current||shown>=limit)continue;option(id,item);shown++;
        }
        select.value=chosen?current:'';
        label.textContent=found>limit?'Найдено '+found+' позиций, показаны первые '+limit+'. Уточните поиск.':'Выберите точную позицию из каталога или оставьте условный модуль.';
      };
      fill(selected);
      filter.addEventListener('input',()=>{fill(select.value,filter.value);refresh();});
      card.append(field('Требуется сигналов',count),field('Каналов на один модуль',capacity),field('Найти позицию в каталоге',filter),field('Артикул модуля ('+type+')',select),label);
      controls[type]={count,capacity,select};grid.append(card);
    }
    form.append(grid,el('p','io-warning',WARNING));
    const preview=el('div','io-preview');preview.setAttribute('aria-live','polite');form.append(preview);
    const errNode=el('p','io-warning');errNode.setAttribute('role','alert');errNode.hidden=true;form.append(errNode);
    const cancel=makeButton('Отмена'),create=makeButton('Создать черновик','primary');create.type='submit';
    const actions=el('div','actions io-actions');actions.append(cancel,create);form.append(actions);dlg.append(form);
    const read=()=>({name:name.value,reservePct:reserve.value,signals:Object.fromEntries(TYPES.map(k=>[k,{count:controls[k].count.value,capacity:controls[k].capacity.value,catalogId:controls[k].select.value}]))});
    function refresh(){
      const result=plan(read(),catalog);
      preview.replaceChildren();preview.append(el('h3','','Предварительная спецификация'));
      if(!result.valid){for(const error of result.errors)preview.append(el('p','io-warning',error));create.disabled=true;return result;}
      const tw=el('div','table-wrap'),table=el('table'),head=el('thead'),hr=el('tr');
      for(const h of ['Сигналы','Требуется','С резервом','Модулей','Каналов','Свободно','Закупка, ₽'])hr.append(el('th','',h));head.append(hr);table.append(head);
      const tbody=el('tbody');for(const type of TYPES){const x=result.signals[type],row=el('tr');for(const val of [type,x.count,x.planned,x.modules,x.channels,x.spare,x.unpriced?'Не оценено':money(x.cost)])row.append(el('td','',val));tbody.append(row);}table.append(tbody);tw.append(table);preview.append(tw);
      const t=result.totals;preview.append(el('p','','Итого: '+t.modules+' мод. · '+t.channels+' кан. · свободно '+t.spare+' · закупка '+money(t.materialCost)+(t.unpricedModules?' (не оценено '+t.unpricedModules+' мод.)':'')));
      for(const warn of result.warnings)preview.append(el('p','muted',warn));
      if(t.modules===0)preview.append(el('p','muted','Укажите хотя бы один сигнал для создания черновика.'));
      create.disabled=t.modules===0||!str(name.value)||!!(adapter.canCreate&&adapter.canCreate()===false);
      return result;
    }
    form.addEventListener('input',refresh);form.addEventListener('change',refresh);cancel.addEventListener('click',()=>dlg.close());
    form.addEventListener('submit',event=>{
      event.preventDefault();errNode.hidden=true;const result=refresh();
      if(create.disabled||!result.valid)return;
      try {
        // Root may reject if company/scope changed while the modal was open.
        if(adapter.createProject(result.template)===false){errNode.textContent='Рабочее пространство или права доступа изменились. Черновик не создан.';errNode.hidden=false;return;}
        dlg.close();
      }catch(err){errNode.textContent='Не удалось создать черновик. Проверьте данные и повторите.';errNode.hidden=false;}
    });
    dlg.addEventListener('close',()=>dlg.remove());document.body.append(dlg);refresh();dlg.showModal();return dlg;
  }
  const api=Object.freeze({plan,open,SIGNALS});root.SpecIO=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
