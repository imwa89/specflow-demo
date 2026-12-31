
/* SpecFlow procurement. Documents are local/cloud workspace records, not external orders.
 * No email, supplier API, or payment is triggered by any control. */
(function(root){
  'use strict';
  const activeDialogs=new Set();
  const R_STATUS={draft:'Черновик',requested:'Запрошено',quoted:'Предложения получены',ordered:'Выбрано для заказа',cancelled:'Отменена'};
  const O_STATUS={draft:'Черновик',ordered:'Заказ оформлен',partial:'Частично получен',received:'Получен полностью',cancelled:'Отменён'};
  const text=v=>String(v??'');
  const fmt=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:12});
  const fmtMoney=new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2});
  const num=v=>Number.isFinite(Number(v))?fmt.format(Number(v)):'—';
  const money=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?fmtMoney.format(Number(v)):'—';
  const today=()=>{const d=new Date();return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10);};
  const date=v=>v?(/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split('-').reverse().join('.'):Number.isFinite(Date.parse(v))?new Date(v).toLocaleDateString('ru-RU'):v):'Не указан';
  const deep=x=>JSON.parse(JSON.stringify(x));
  function el(tag,cls='',value){const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=text(value);return n;}
  function append(parent,...children){parent.append(...children);return parent;}
  function btn(label,action,fn,opts={}){const b=el('button','btn'+(opts.kind?' '+opts.kind:''),label);b.type='button';b.dataset.procAction=action;if(opts.id)b.dataset.id=opts.id;if(opts.lineId)b.dataset.lineId=opts.lineId;if(opts.offerId)b.dataset.offerId=opts.offerId;if(opts.status)b.dataset.status=opts.status;b.disabled=!!opts.disabled;b.addEventListener('click',fn);return b;}
  function actions(...children){return append(el('div','actions purchase-actions'),...children);}
  function field(label,control){return append(el('label','field'),el('span','',label),control);}
  function option(label,value){const n=el('option','',label);n.value=text(value);return n;}
  function input(name,value='',type='text',opts={}){const n=el(type==='textarea'?'textarea':'input');n.name=name;if(type!=='textarea')n.type=type;n.value=text(value);for(const [k,v]of Object.entries(opts))n[k]=v;return n;}
  function badge(status,kind){const n=el('span','badge purchase-status',(kind==='request'?R_STATUS:O_STATUS)[status]||status);n.dataset.status=status;return n;}
  function table(headers,cls=''){const wrap=el('div','table-wrap '+cls);wrap.tabIndex=0;wrap.setAttribute('aria-label','Таблица закупки');const t=el('table'),h=el('thead'),r=el('tr'),body=el('tbody');for(const x of headers)r.append(el('th','',x));h.append(r);t.append(h,body);wrap.append(t);return {wrap,body};}
  function row(cells){const r=el('tr');for(const x of cells){const td=el('td');if(x&&typeof x==='object'&&typeof x.tagName==='string')td.append(x);else td.textContent=text(x);r.append(td);}return r;}
  function section(title,description=''){const s=el('section','purchase-section panel');s.append(el('h2','',title));if(description)s.append(el('p','muted',description));return s;}
  function longText(value,cls='muted'){const n=el('p',cls,value);if(n.style)n.style.whiteSpace='pre-wrap';return n;}
  function dialog(title,description,onSubmit){
    const dlg=el('dialog','modal purchase-dialog');dlg.setAttribute('aria-label',title);const form=el('form');form.append(el('h2','',title));if(description)form.append(el('p','muted',description));
    const content=el('div','purchase-dialog-content'),status=el('p','purchase-note');status.setAttribute('role','alert');status.hidden=true;
    const cancel=btn('Отмена','cancel-dialog',()=>dlg.close()),submit=btn('Сохранить','submit-dialog',()=>{}, {kind:'primary'});submit.type='submit';
    form.append(content,status,actions(cancel,submit));dlg.append(form);
    form.addEventListener('submit',ev=>{ev.preventDefault();status.hidden=true;try{const ok=onSubmit();if(ok!==false)dlg.close();}catch(err){status.textContent=err?.message||'Проверьте данные.';status.hidden=false;}});
    activeDialogs.add(dlg);dlg.addEventListener('close',()=>{activeDialogs.delete(dlg);dlg.remove();});document.body.append(dlg);return {dlg,content,submit,form,status,show:()=>dlg.showModal()};
  }
  function numberInput(name,val,max=1e9,step='any'){return input(name,val,'number',{required:true,min:'0',max:String(max),step:String(step)});}
  const value=n=>n.value;
  const requiredText=(n,label)=>{const s=text(n.value).trim();if(!s)throw Error('Заполните: '+label);return s;};
  const numeric=(n,label,min=0,max=1e9)=>{const raw=text(n.value).trim(),v=Number(raw);if(!raw||!Number.isFinite(v)||v<min||v>max)throw Error('Проверьте поле «'+label+'».');return v;};
  function mount(container,adapter){
    if(!container||!adapter||!['getProject','getProjects','getProcurement','getCatalog','canEdit','commitProcurement'].every(k=>typeof adapter[k]==='function'))throw Error('Некорректный адаптер закупок.');
    const model=root.SpecProcurement;if(!model)throw Error('Модуль закупок недоступен.');
    let filter='project:'+adapter.getProject().id, reqSelected='',ordSelected='', reqPage=0,ordPage=0,reqLinePage=0,ordLinePage=0,notice='';
    const readable=()=>container.isConnected!==false&&(typeof adapter.canRead!=='function'||adapter.canRead()===true);
    const editable=()=>readable()&&adapter.canEdit()===true;
    const load=()=>model.normalize(adapter.getProcurement());
    const getReq=(state,id)=>state.requests.find(r=>r.id===id);
    const getOrder=(state,id)=>state.orders.find(r=>r.id===id);
    const relevantOrders=(state,id)=>state.orders.filter(o=>o.requestId===id&&o.status!=='cancelled');
    function mutate(fn,message){
      if(!editable())throw Error('Рабочее пространство или права доступа изменились. Изменения не сохранены.');
      const state=load();fn(state);const next=model.normalize(state);
      if(!editable()||adapter.commitProcurement(next)===false)throw Error('Рабочее пространство изменилось или лимит записей превышен.');
      notice=message||'Сохранено в рабочем пространстве.';render();return true;
    }
    function guarded(fn){if(!readable()){closeAll();return;}try{fn();}catch(error){notice=error?.message||'Не удалось выполнить действие.';render();}}
    function updateReq(state,id,next){const i=state.requests.findIndex(x=>x.id===id);if(i<0)throw Error('Заявка не найдена.');state.requests[i]=next;}
    function updateOrder(state,id,next){const i=state.orders.findIndex(x=>x.id===id);if(i<0)throw Error('Заказ не найден.');state.orders[i]=next;}
    const matches=doc=>filter==='all'||filter==='project:'+doc.projectId;
    const projectLabel=(doc,projects)=>{const p=projects.find(x=>x.id===doc.projectId);return (doc.projectCode?doc.projectCode+' · ':'')+(doc.projectName||p?.name||'Проект')+(!p?' · архив':'');};
    function pager(total,page,fn,size=20){const pages=Math.max(1,Math.ceil(total/size));return actions(el('small','muted',`Страница ${page+1} из ${pages}`),btn('Назад','page-prev',()=>fn(Math.max(0,page-1)),{disabled:page===0}),btn('Далее','page-next',()=>fn(Math.min(pages-1,page+1)),{disabled:page>=pages-1}));}
    function formGrid(...fields){return append(el('div','form-grid'),...fields);}
    function openRequest(){
      if(!editable())return;const p=deep(adapter.getProject()),t=root.SpecCalc.calculate(p);if(!t.valid)throw Error(t.error||'Проверьте расчёт проекта.');
      const eligible=p.rows.map((r,i)=>({...r,effectiveQty:t.rowQuantities?.[i]??r.qty})).filter(r=>r.effectiveQty>0);
      if(!eligible.length)throw Error('Добавьте в смету оборудование с положительным количеством.');
      const choice=new Set(eligible.map(r=>r.id));let query='',page=0;
      const supplier=input('supplier','','text',{maxLength:500}),number=input('number','','text',{maxLength:128}),expected=input('expectedDate','','date'),notes=input('notes','','textarea',{maxLength:4000,rows:3});
      const d=dialog('Новая заявка поставщику','Снимок выбранного оборудования из проекта «'+p.name+'». Количество уже рассчитано на весь заказ, включая тираж шкафов; исходная смета не изменится. Ничего не отправляется автоматически.',()=>{
        if(!choice.size)throw Error('Выберите хотя бы одну позицию.');if(choice.size>5000)throw Error('В одной заявке не более 5000 позиций.');if(adapter.getProject().id!==p.id)throw Error('Активный проект изменился.');
        return mutate(state=>{const request=model.createRequest(adapter.getProject(),{supplier:text(supplier.value).trim(),number:text(number.value).trim()||undefined,expectedDate:expected.value,notes:notes.value,rowIds:[...choice]},adapter.getCatalog());state.requests.push(request);filter='project:'+request.projectId;reqSelected=request.id;reqPage=0;reqLinePage=0;},'Заявка создана как снимок сметы.');
      });
      d.submit.textContent='Создать заявку';d.content.append(formGrid(field('Поставщик (необязательно)',supplier),field('Номер заявки (необязательно)',number),field('Желаемая дата поставки',expected)),field('Внутренние заметки',notes));
      const search=input('search','','search',{placeholder:'Найти позицию по названию или артикулу'}),box=el('div','purchase-order-lines'),count=el('p','muted');
      function draw(){const filtered=eligible.filter(r=>[r.name,r.sku,r.brand].some(x=>text(x).toLowerCase().includes(query)));page=Math.min(page,Math.max(0,Math.ceil(filtered.length/30)-1));box.replaceChildren();const t=table(['Выбор','Наименование / артикул','Количество на заказ']);for(const r of filtered.slice(page*30,page*30+30)){const chk=input('line','','checkbox');chk.checked=choice.has(r.id);chk.setAttribute('aria-label','Выбрать '+r.name);chk.addEventListener('change',()=>{if(chk.checked)choice.add(r.id);else choice.delete(r.id);count.textContent=`Выбрано ${choice.size} из ${eligible.length} · максимум 5000`;d.submit.disabled=!choice.size||choice.size>5000;});t.body.append(row([chk,append(el('div'),el('strong','',r.name),el('small','muted',r.sku)),num(r.effectiveQty)+' '+r.unit]));}box.append(t.wrap,pager(filtered.length,page,p=>{page=p;draw();},30));count.textContent=`Выбрано ${choice.size} из ${eligible.length} · максимум 5000`;d.submit.disabled=!choice.size||choice.size>5000;}
      search.addEventListener('input',()=>{query=text(search.value).toLowerCase();page=0;draw();});d.content.append(field('Поиск по составу',search),actions(btn('Выбрать всё','select-all',()=>{for(const r of eligible)choice.add(r.id);draw();}),btn('Снять всё','clear-selection',()=>{choice.clear();draw();}),count),box);draw();d.show();
    }
    function openQuote(requestId){
      if(!editable())return;const state=load(),request=getReq(state,requestId);if(!request||['ordered','cancelled'].includes(request.status))throw Error('Заявка закрыта.');
      const supplier=input('supplier',request.supplier||'','text',{maxLength:500}),number=input('number',request.number||'','text',{maxLength:128,required:true}),expected=input('expectedDate',request.expectedDate||'','date'),notes=input('notes',request.notes||'','textarea',{maxLength:4000,rows:3});
      const values=new Map(request.lines.map(l=>[l.id,{unitPrice:l.unitPrice===null?'':text(l.unitPrice),discount:text(l.discount??0),vatPct:text(l.vatPct??0),leadDays:l.leadDays===null?'':text(l.leadDays??''),expectedDate:l.expectedDate||''}]));
      const box=el('div','purchase-order-lines');let page=0;
      function patch(complete){
        const lines=request.lines.map(l=>{const x=values.get(l.id);const price=x.unitPrice.trim()===''?null:numeric({value:x.unitPrice},'цена: '+l.name);const lead=x.leadDays.trim()===''?null:numeric({value:x.leadDays},'срок: '+l.name,0,3650);if(lead!==null&&!Number.isInteger(lead))throw Error('Срок поставки должен быть целым числом дней.');if(complete&&price===null)throw Error('Заполните цену по всем позициям: '+l.name);return {id:l.id,unitPrice:price,discount:numeric({value:x.discount},'скидка',0,100),vatPct:numeric({value:x.vatPct},'НДС',0,100),leadDays:lead,expectedDate:x.expectedDate};});
        return {supplier:complete?requiredText(supplier,'поставщик'):text(supplier.value).trim(),number:text(number.value).trim(),expectedDate:expected.value,notes:notes.value,lines};
      }
      function commit(complete){const changes=patch(complete);return mutate(s=>{const r=getReq(s,requestId);if(!r||['ordered','cancelled'].includes(r.status))throw Error('Заявка закрыта.');let next=model.editRequest(r,changes);if(complete&&next.status!=='quoted')next=model.transitionRequest(next,'quoted');updateReq(s,requestId,next);},complete?'Предложение поставщика зафиксировано. Его можно сравнить с другими заявками по тому же снимку.':'Черновые цены сохранены.');}
      const d=dialog('Внести предложение поставщика','Введите закупочную цену за единицу без НДС для каждой позиции. Пустая цена означает «не оценено» (ноль — действительная нулевая цена). Сроки и НДС поставщика указываются вручную; смета не изменится.',()=>commit(true));
      d.submit.textContent='Зафиксировать предложение';
      function draw(){box.replaceChildren();const t=table(['Позиция / количество','Цена без НДС, ₽','Скидка, %','НДС, %','Срок, дней','Дата поставки']);
        function cell(line,key,type,max){const saved=values.get(line.id),control=type==='date'?input(key,saved[key],'date'):input(key,saved[key],'number',{min:'0',max:String(max),step:key==='leadDays'?'1':'any'});control.setAttribute('aria-label',`Поле ${key}: ${line.name}`);control.addEventListener('input',()=>saved[key]=control.value);control.addEventListener('change',()=>saved[key]=control.value);return control;}
        for(const l of request.lines.slice(page*20,page*20+20)){t.body.append(row([append(el('div'),el('strong','',l.name),el('small','muted',num(l.qty)+' '+l.unit)),cell(l,'unitPrice','number',1e9),cell(l,'discount','number',100),cell(l,'vatPct','number',100),cell(l,'leadDays','number',3650),cell(l,'expectedDate','date',0)]));}
        box.append(t.wrap,pager(request.lines.length,page,x=>{page=x;draw();}));}
      d.content.append(formGrid(field('Поставщик',supplier),field('Номер заявки',number),field('Ожидаемая дата всей поставки',expected)),field('Внутренние заметки',notes),box,actions(btn('Сохранить частично','save-quote-draft',()=>{try{if(commit(false))d.dlg.close();}catch(err){d.status.textContent=err?.message||'Проверьте данные.';d.status.hidden=false;}})));draw();d.show();
    }
    function copyRequest(id){
      if(!editable()||typeof model.copyRequest!=='function')return;
      const original=getReq(load(),id);if(!original)throw Error('Заявка не найдена.');
      const supplier=input('supplier','','text',{maxLength:500}),number=input('number','','text',{maxLength:128}),expected=input('expectedDate','','date'),notes=input('notes','','textarea',{maxLength:4000,rows:3});
      const d=dialog('Копия заявки другому поставщику','Сохраняется точно такой же снимок состава и количеств; цены предложения очищаются. Это позволяет сравнивать одинаковый комплект, даже если исходная смета изменилась.',()=>mutate(state=>{const r=getReq(state,id);if(!r)throw Error('Заявка не найдена.');const next=model.copyRequest(r,{supplier:text(supplier.value).trim(),number:text(number.value).trim()||undefined,expectedDate:expected.value,notes:notes.value});state.requests.push(next);filter='project:'+next.projectId;reqSelected=next.id;reqPage=0;reqLinePage=0;},'Создана отдельная заявка с тем же снимком BOM.'));
      d.submit.textContent='Создать копию заявки';d.content.append(formGrid(field('Поставщик (необязательно)',supplier),field('Номер новой заявки (необязательно)',number),field('Желаемая дата поставки',expected)),field('Внутренние заметки',notes));d.show();
    }
    function openOrder(requestId){
      if(!editable())return;const state=load(),request=getReq(state,requestId);if(!request||request.status!=='quoted'||relevantOrders(state,requestId).length)throw Error('Нужно полностью оценённое предложение без действующего заказа.');
      const number=input('number','','text',{maxLength:128}),expected=input('expectedDate',request.expectedDate||'','date'),notes=input('notes','','textarea',{maxLength:4000,rows:3});
      const estimate=model.calculate(request);
      const d=dialog('Выбрать предложение и подготовить заказ',`Поставщик: ${request.supplier}. Все ${request.lines.length} позиций будут скопированы в отдельный черновик заказа по согласованным ценам. Итого: ${money(estimate.total)}. SpecFlow ничего не отправит и не купит.`,()=>{
        return mutate(s=>{const r=getReq(s,requestId);if(!r||r.status!=='quoted'||relevantOrders(s,requestId).length)throw Error('Заявка недоступна или уже связана с действующим заказом.');const duplicates=model.duplicates(r,s.orders)||[];
          let allowDuplicate=false;if(duplicates.length){const list=duplicates.slice(0,8).map(x=>`${x.name} · ${x.number||'без номера'} · ${x.supplier} · ${num(x.qty)}`).join('\n');allowDuplicate=root.confirm('Внимание: позиции уже включены в другие закупки этого проекта.\n'+list+(duplicates.length>8?'\n… и ещё '+(duplicates.length-8):'')+'\nСоздать дублирующий заказ намеренно?');if(!allowDuplicate)throw Error('Заказ не создан: предупреждение о дублировании отклонено.');}
          const order=model.createOrderFromRequest(r,{number:text(number.value).trim()||undefined,expectedDate:expected.value,notes:notes.value,existingOrders:s.orders,allowDuplicate});s.orders.push(order);updateReq(s,r.id,model.transitionRequest(r,'ordered'));ordSelected=order.id;ordLinePage=0;ordPage=0;
        },'Черновик заказа создан. Оформление поставщику выполняется отдельно.');
      });
      d.submit.textContent='Выбрать и создать черновик заказа';d.content.append(formGrid(field('Номер заказа (необязательно)',number),field('Ожидаемая дата поставки',expected)),field('Внутренние заметки',notes));d.show();
    }
    function openReceipt(orderId,lineId){
      if(!editable())return;const s=load(),o=getOrder(s,orderId),l=o?.lines.find(x=>x.id===lineId);if(!l||!['ordered','partial'].includes(o.status))throw Error('Поставка доступна только по оформленному заказу.');
      const calc=model.calculate(o),i=o.lines.findIndex(x=>x.id===lineId),remaining=calc.lineTotals?.[i]?.remainingQty??Number(l.qty)-Number(l.receivedQty||0);if(!(remaining>0))throw Error('Позиция уже полностью получена.');
      const qty=numberInput('qty','',remaining),receivedDate=input('date',today(),'date',{required:true}),notes=input('notes','','textarea',{maxLength:4000,rows:3});qty.min='0.000000000001';
      const d=dialog('Зафиксировать поступление',l.name+' · осталось '+num(remaining)+' '+l.unit+'. Введите фактически принятое количество.',()=>mutate(st=>{const current=getOrder(st,orderId);if(!current)throw Error('Заказ недоступен.');const entered=numeric(qty,'полученное количество',Number.MIN_VALUE,remaining);updateOrder(st,orderId,model.addReceipt(current,lineId,entered,receivedDate.value,notes.value));},'Поступление зафиксировано.'));
      d.submit.textContent='Зафиксировать поступление';d.content.append(formGrid(field('Фактически получено, '+l.unit,qty),field('Дата поступления',receivedDate)),actions(btn('Всё оставшееся','fill-receipt',()=>qty.value=text(remaining))),field('Заметка о поступлении',notes));d.show();
    }
    function transitionRequest(id,status){if(!editable())return;const s=load(),r=getReq(s,id);if(!r)throw Error('Заявка не найдена.');if(status==='cancelled'&&relevantOrders(s,id).length)throw Error('Заявка уже связана с действующим заказом.');if(!root.confirm(status==='requested'?'Отметить заявку как запрошенную? Система ничего не отправляет поставщику.':'Отменить заявку? История останется в рабочем пространстве.'))return;mutate(x=>updateReq(x,id,model.transitionRequest(getReq(x,id),status)),'Статус заявки обновлён.');}
    function transitionOrder(id,status){if(!editable())return;if(!root.confirm(status==='ordered'?'Отметить заказ как оформленный? Это только запись в SpecFlow, заказ поставщику не отправляется.':'Отменить заказ? Зафиксированные поступления останутся в истории. Система ничего не отменяет у поставщика.'))return;mutate(s=>{const o=getOrder(s,id);if(!o)throw Error('Заказ не найден.');updateOrder(s,id,model.transitionOrder(o,status));},'Статус заказа обновлён.');}
    function requestDetail(state,request){
      const panel=section('Заявка '+(request.number||'без номера'),'Снимок спецификации; изменения сметы не меняют эту заявку. Все цены и предложения внутренние.');
      const header=append(el('div','panel-head'),badge(request.status,'request'),el('span','muted',projectLabel(request,adapter.getProjects())));panel.append(header);
      panel.append(el('p','','Поставщик: '+(request.supplier||'не назначен')));if(request.expectedDate)panel.append(el('p','muted','Ожидаемая дата: '+date(request.expectedDate)));if(request.notes)panel.append(longText(request.notes));
      const t=model.calculate(request);panel.append(el('p','purchase-summary',t.valid?`Позиций: ${request.lines.length} · без цены: ${t.unpricedCount||0} · без НДС ${money(t.net)} · НДС ${money(t.vat)} · ${t.complete?'Итого':'Оценено на'} ${money(t.total)}`:t.error||'Ошибка расчёта'));
      const controls=actions(btn('Скачать заявку поставщику (Excel)','export-request',()=>guarded(()=>root.SpecProcExport.downloadRequest(request)),{id:request.id}),btn('Печать заявки / PDF','print-request',()=>guarded(()=>root.SpecProcExport.printRequest(request)),{id:request.id}));
      if(editable()){
        if(typeof model.copyRequest==='function')controls.append(btn('Копия для другого поставщика','copy-request',()=>guarded(()=>copyRequest(request.id)),{id:request.id}));
        if(request.status==='draft'&&text(request.supplier).trim())controls.append(btn('Отметить запрошенной','request-status',()=>guarded(()=>transitionRequest(request.id,'requested')),{id:request.id,status:'requested'}));
        if(!['cancelled','ordered'].includes(request.status))controls.append(btn('Внести предложение','quote-request',()=>guarded(()=>openQuote(request.id)),{kind:'primary',id:request.id}));
        if(request.status==='quoted'&&!relevantOrders(state,request.id).length)controls.append(btn('Выбрать и подготовить заказ','order-from-request',()=>guarded(()=>openOrder(request.id)),{kind:'primary',id:request.id}));
        if(!['cancelled','ordered'].includes(request.status)&&!relevantOrders(state,request.id).length)controls.append(btn('Отменить заявку','request-status',()=>guarded(()=>transitionRequest(request.id,'cancelled')),{kind:'danger',id:request.id,status:'cancelled'}));
      }
      panel.append(controls);reqLinePage=Math.min(reqLinePage,Math.max(0,Math.ceil(request.lines.length/25)-1));const tbl=table(['Позиция','Количество','Смета за ед.','Предложение за ед. без НДС','Скидка / НДС','Итого','Срок / дата'],'purchase-order-lines');
      for(const [offset,l] of request.lines.slice(reqLinePage*25,reqLinePage*25+25).entries()) {const lt=t.lineTotals?.[reqLinePage*25+offset]||{},desc=append(el('div'),el('strong','',l.name),el('small','muted',[l.sku,l.brand,l.assemblyName].filter(Boolean).join(' · ')));tbl.body.append(row([desc,num(l.qty)+' '+l.unit,money(l.estimatePrice),l.unitPrice===null?'Не оценено':money(l.unitPrice),num(l.discount||0)+'% / '+num(l.vatPct||0)+'%',l.unitPrice===null?'—':money(lt.total),[l.leadDays!==null&&l.leadDays!==undefined?num(l.leadDays)+' дн.':'',l.expectedDate?date(l.expectedDate):''].filter(Boolean).join(' · ')||'—']));}
      panel.append(tbl.wrap);if(request.lines.length>25)panel.append(pager(request.lines.length,reqLinePage,p=>{reqLinePage=p;render();},25));return panel;
    }
    function comparison(requests){
      const panel=section('Сравнение предложений','Ранжируются только полностью оценённые заявки одного проекта с одинаковым снимком BOM. Учитывайте также сроки, условия и техническую совместимость.');const groups=model.compare(requests)||[];
      if(!groups.length)panel.append(el('p','empty','Полностью оценённых предложений пока нет.'));
      for(const group of groups){const records=group.offers||[];if(!records.length)continue;const t=table(['Поставщик / заявка','Без НДС','НДС','Итого','Срок / дата',''],'supplier-compare');const best=group.comparable?Math.min(...records.map(x=>Number(x.total))):NaN;
        for(const offer of records){const desc=append(el('div'),el('strong','',offer.supplier),el('small','muted',offer.number||''));const totalCell=append(el('div'),el('strong',offer.total===best?'supplier-best':'',money(offer.total)));if(group.comparable&&offer.total===best)totalCell.append(el('small','muted','Минимальная сумма'));const open=btn('Открыть заявку','open-request',()=>{reqSelected=offer.id;reqLinePage=0;render();},{id:offer.id});t.body.append(row([desc,money(offer.net),money(offer.vat),totalCell,[offer.leadDays!==null&&offer.leadDays!==undefined?num(offer.leadDays)+' дн.':'',offer.expectedDate?date(offer.expectedDate):''].filter(Boolean).join(' · ')||'—',open]));}
        const first=requests.find(r=>r.id===records[0].id);panel.append(el('p','muted',(first?projectLabel(first,adapter.getProjects())+' · ':'')+(group.comparable?'Сопоставимых предложений: '+records.length:'Одно предложение; сравнивать пока не с чем.')),t.wrap);}
      return panel;
    }
    function orderDetail(state,order){
      const panel=section('Заказ '+(order.number||'без номера'),'Согласованные закупочные цены сохранены отдельно от исходной сметы.');panel.append(append(el('div','panel-head'),badge(order.status,'order'),el('span','muted',projectLabel(order,adapter.getProjects()))));panel.append(el('p','','Поставщик: '+order.supplier));if(order.expectedDate){const late=order.expectedDate<today()&&['ordered','partial'].includes(order.status);panel.append(el('p',late?'purchase-note warning':'muted',(late?'Просрочено · ':'Ожидаемая дата: ')+date(order.expectedDate)));}if(order.notes)panel.append(longText(order.notes));
      const t=model.calculate(order),delivery=model.delivery?model.delivery(order,today()):null,deliveryById=new Map((delivery?.lines||[]).map(x=>[x.id,x]));if(delivery?.overdueLines)panel.append(el('p','purchase-note warning','Просрочено позиций: '+delivery.overdueLines));if(delivery?.unknownDateLines)panel.append(el('p','muted','Без установленной даты поставки: '+delivery.unknownDateLines));panel.append(el('p','purchase-summary',t.valid?`Без НДС ${money(t.net)} · НДС ${money(t.vat)} · Итого ${money(t.total)}${Number.isFinite(t.plannedNet)?' · Смета без НДС '+money(t.plannedNet)+' · отклонение '+money(t.net-t.plannedNet):''}`:t.error||'Ошибка расчёта'));
      const ctr=actions();if(editable()&&order.status==='draft')ctr.append(btn('Отметить заказ оформленным','order-status',()=>guarded(()=>transitionOrder(order.id,'ordered')),{kind:'primary',id:order.id,status:'ordered'}));if(editable()&&['draft','ordered','partial'].includes(order.status))ctr.append(btn('Отменить заказ','order-status',()=>guarded(()=>transitionOrder(order.id,'cancelled')),{kind:'danger',id:order.id,status:'cancelled'}));panel.append(ctr);
      const completed=Number.isFinite(t.receivedLines)?t.receivedLines:order.lines.filter(l=>Number(l.receivedQty)>=Number(l.qty)).length;const progress=el('progress');progress.max=Math.max(1,order.lines.length);progress.value=completed;progress.setAttribute('aria-label','Полностью получено позиций');panel.append(append(el('div','purchase-progress'),el('strong','',`Полностью получено ${completed} из ${order.lines.length} позиций`),progress));
      ordLinePage=Math.min(ordLinePage,Math.max(0,Math.ceil(order.lines.length/25)-1));const tbl=table(['Позиция','Заказано / получено','Осталось','Цена без НДС','Итого','Срок / дата','Поступление'],'purchase-order-lines');for(const [offset,l] of order.lines.slice(ordLinePage*25,ordLinePage*25+25).entries()){
        const lt=t.lineTotals?.[ordLinePage*25+offset]||{},remaining=lt.remainingQty??Math.max(0,Number(l.qty)-Number(l.receivedQty||0));const desc=append(el('div'),el('strong','',l.name),el('small','muted',[l.sku,l.brand,l.assemblyName].filter(Boolean).join(' · ')));
        if(l.receipts?.length){const detail=el('details');detail.append(el('summary','',`Поступлений: ${l.receipts.length}`));for(const rec of l.receipts.slice().reverse())detail.append(el('p','muted',date(rec.date)+' · '+num(rec.qty)+' '+l.unit+(rec.notes?' · '+rec.notes:'')));desc.append(detail);}
        const ctrl=editable()&&['ordered','partial'].includes(order.status)&&remaining>0?btn('+ Поступление','receive',()=>guarded(()=>openReceipt(order.id,l.id)),{id:order.id,lineId:l.id}):el('span','muted','—');
        const due=deliveryById.get(l.id),dueText=(due?.overdue?'Просрочено · ':'')+(due?.expectedDate?date(due.expectedDate):l.leadDays!==null&&l.leadDays!==undefined?num(l.leadDays)+' дн. (без даты)':'—');const dueCell=el('span',due?.overdue?'purchase-note warning':'muted',dueText);tbl.body.append(row([desc,num(l.qty)+' / '+num(l.receivedQty||0)+' '+l.unit,num(remaining)+' '+l.unit,money(l.unitPrice),money(lt.total??lt.net),dueCell,ctrl]));}
      panel.append(tbl.wrap);if(order.lines.length>25)panel.append(pager(order.lines.length,ordLinePage,p=>{ordLinePage=p;render();},25));return panel;
    }
    function docList(docs,kind,projects){
      let page=kind==='request'?reqPage:ordPage;page=Math.min(page,Math.max(0,Math.ceil(docs.length/20)-1));if(kind==='request')reqPage=page;else ordPage=page;
      const list=el('div','purchase-records');for(const doc of docs.slice(page*20,page*20+20)){const card=el('article','purchase-order-card panel');card.append(append(el('div','panel-head'),el('strong','',doc.number||'Без номера'),badge(doc.status,kind)),el('p','muted',projectLabel(doc,projects)),el('p','',doc.supplier||'Разные поставщики'),el('small','muted',`${doc.lines.length} поз. · ${date(doc.createdAt)}`));
        if(kind==='order'){const t=model.calculate(doc);if(t.valid)card.append(el('strong','',money(t.total)));if(model.delivery?.(doc,today())?.overdueLines||doc.expectedDate&&doc.expectedDate<today()&&['ordered','partial'].includes(doc.status)){const late=el('span','badge purchase-status','Просрочено');late.dataset.status='overdue';card.append(late);}}
        const selected=kind==='request'?reqSelected===doc.id:ordSelected===doc.id;card.append(btn(selected?'Открыто':'Открыть',kind==='request'?'open-request':'open-order',()=>{if(kind==='request'){reqSelected=doc.id;reqLinePage=0;}else{ordSelected=doc.id;ordLinePage=0;}render();},{kind:selected?'':'primary',id:doc.id,disabled:selected}));list.append(card);}
      if(!docs.length)list.append(el('p','empty',kind==='request'?'Заявок пока нет. Создайте снимок сметы.':'Заказов пока нет. Выберите предложение и подготовьте заказ.'));
      if(docs.length>20)list.append(pager(docs.length,page,p=>{if(kind==='request')reqPage=p;else ordPage=p;render();}));return list;
    }
    function render(){
      if(!readable()){container.replaceChildren();return;}
      const state=load(),projects=adapter.getProjects(),active=adapter.getProject();container.replaceChildren();const outer=el('div','procurement-dashboard');
      if(notice){const n=el('p','purchase-note',notice);n.setAttribute('role','status');outer.append(n);}
      outer.append(el('p','purchase-note','Заявки и заказы — внутренние записи по снимкам спецификации. SpecFlow не отправляет сообщения, не размещает заказы и не производит оплату. Смета и КП не изменяются.'));
      const filterSelect=el('select');filterSelect.id='purchase-filter';filterSelect.append(option('Все проекты и архив','all'));const options=new Map(projects.map(p=>[p.id,p.name]));for(const doc of [...state.requests,...state.orders])if(!options.has(doc.projectId))options.set(doc.projectId,(doc.projectName||'Проект')+' · архив');for(const [id,name] of options)filterSelect.append(option(name,'project:'+id));if(filter!=='all'&&!options.has(filter.slice(8)))filter='project:'+active.id;filterSelect.value=filter;
      filterSelect.addEventListener('change',()=>{filter=filterSelect.value;reqSelected='';ordSelected='';reqPage=ordPage=0;render();});const panel=el('div','procurement-filter panel');panel.append(field('Проект',filterSelect),actions(...(editable()?[btn('+ Заявка из текущей сметы','create-request',()=>guarded(openRequest),{kind:'primary'})]:[]),btn('Скачать реестр заказов','export-register',()=>guarded(()=>root.SpecProcExport.downloadRegister(state.orders.filter(matches)))),btn('Печать реестра','print-register',()=>guarded(()=>root.SpecProcExport.printRegister(state.orders.filter(matches))))));panel.append(el('p','muted','Новая заявка создаётся из активного проекта: '+active.name));outer.append(panel);
      const requests=state.requests.filter(matches).sort((a,b)=>text(b.updatedAt).localeCompare(text(a.updatedAt))),orders=state.orders.filter(matches).sort((a,b)=>text(b.updatedAt).localeCompare(text(a.updatedAt)));
      const metrics=el('div','cards purchase-summary');for(const [label,v] of [['Заявок',requests.length],['Действующих заказов',orders.filter(o=>['ordered','partial'].includes(o.status)).length],['Полностью получено',orders.filter(o=>o.status==='received').length]])metrics.append(append(el('div','metric'),el('span','',label),el('strong','metric-value',v)));outer.append(metrics);
      const req=section('Заявки и предложения','Вносите предложения поставщиков по снимку спецификации; сравнивайте только одинаковый состав.');req.append(docList(requests,'request',projects));const request=requests.find(x=>x.id===reqSelected);if(request)req.append(requestDetail(state,request));outer.append(req,comparison(requests));
      const ord=section('Заказы и поступления','После оформления отмечайте фактические поступления. Частичный и полный статус вычисляются по количествам.');ord.append(docList(orders,'order',projects));const order=orders.find(x=>x.id===ordSelected);if(order)ord.append(orderDetail(state,order));outer.append(ord);container.append(outer);
    }
    if(readable()&&typeof adapter.initialOrderId==='string'&&adapter.initialOrderId){const state=load(),order=getOrder(state,adapter.initialOrderId);if(order){filter='project:'+order.projectId;ordSelected=order.id;const orderIndex=state.orders.filter(matches).sort((a,b)=>text(b.updatedAt).localeCompare(text(a.updatedAt))).findIndex(o=>o.id===order.id);ordPage=Math.max(0,Math.floor(orderIndex/20));}}
    if(readable()&&typeof adapter.initialRequestId==='string'&&adapter.initialRequestId){const state=load(),request=getReq(state,adapter.initialRequestId);if(request){filter='project:'+request.projectId;reqSelected=request.id;const requestIndex=state.requests.filter(matches).sort((a,b)=>text(b.updatedAt).localeCompare(text(a.updatedAt))).findIndex(r=>r.id===request.id);reqPage=Math.max(0,Math.floor(requestIndex/20));}}
    render();return {render};
  }
  function closeAll(){for(const dlg of [...activeDialogs]){activeDialogs.delete(dlg);try{dlg.returnValue='cancel';if(dlg.open)dlg.close('cancel');dlg.remove();}catch(_){}}}
  const api=Object.freeze({mount,closeAll});root.SpecProcurementUI=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof globalThis!=='undefined'?globalThis:this);
