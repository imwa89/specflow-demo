
/* SpecFlow project dossier — staging UI only. No direct backend calls here.
 * Adapter translates the approved server contract to this view's camelCase DTOs.
 * mount(container,{context,isCurrent,api,onAccessLost?}); closeAll() aborts every
 * in-flight request/modal and clears sensitive DOM when workspace/view changes.
 * context:{mode:'local'|'cloud',enabled,saved,uploadsEnabled,syntheticOnly,
 *   companyId,companyName,projectId,projectName,companyRevision,role}
 * api methods receive final {signal,...} options. See DOC_UI_CONTRACT.md.
 */
(function(root){
  'use strict';
  const CAT={rd:'Рабочая документация (РД)',schematic:'Электрические схемы',drawing:'Чертежи',specification:'Спецификации',plc:'PLC и исходники',quote:'Коммерческие предложения',contract:'Договоры',addendum:'Доп. соглашения',invoice:'Счета',acceptance_act:'Акты',other:'Прочее'};
  const RESTRICTED=new Set(['contract','addendum','invoice','acceptance_act']);
  const WORKFLOW={draft:'Черновик',review:'На согласовании',in_review:'На согласовании',approved:'Согласован',rework:'На доработку',changes_requested:'На доработку'};
  const REVIEW_EVENT={submit:'Отправлено на согласование',submitted:'Отправлено на согласование',approve:'Согласовано',approved:'Согласовано',rework:'Возвращено на доработку',business_status:'Ручная отметка статуса'};
  const SIGNATURE={unsigned:'Не подписан',pending:'На подписи',signed_own:'Подписан нашей стороной',signed_counterparty:'Подписан контрагентом',signed_both:'Подписан обеими сторонами',cancelled:'Отклонён / отменён'};
  const FILE_LIMIT=20*1024*1024;
  const DEMO=Object.freeze([{name:'Схема управления насосным шкафом — пример',category:'schematic',accessClass:'company',currentVersion:{versionNo:2,sizeBytes:128000,workflowStatus:'review',createdAt:'2026-01-01T10:00:00Z',createdByName:'Демо-инженер'}},{name:'Рабочая документация ШУ — пример',category:'rd',accessClass:'company',currentVersion:{versionNo:1,sizeBytes:244000,workflowStatus:'draft',createdAt:'2026-01-02T10:00:00Z',createdByName:'Демо-инженер'}},{name:'Договор DEMO — пример закрытого документа',category:'contract',accessClass:'restricted',currentVersion:{versionNo:1,sizeBytes:44000,workflowStatus:'approved',signatureStatus:'unsigned',createdAt:'2026-01-03T10:00:00Z',createdByName:'Демо-владелец'}}]);
  const instances=new Set();
  const text=v=>typeof v==='string'||typeof v==='number'?String(v):'';
  const own=(x,k)=>!!x&&Object.prototype.hasOwnProperty.call(x,k);
  const isRecord=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const validId=v=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\x00-\x1f\x7f]/u.test(v);
  const natural=v=>Number.isSafeInteger(v)&&v>=0;
  const asText=(v,max=4000)=>text(v).slice(0,max);
  const date=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toLocaleString('ru-RU'):v?'Дата неизвестна':'—';
  const shortDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split('-').reverse().join('.'):date(v);
  const bytes=v=>!natural(v)?'—':v<1024?v+' Б':v<1048576?(v/1024).toLocaleString('ru-RU',{maximumFractionDigits:1})+' КБ':(v/1048576).toLocaleString('ru-RU',{maximumFractionDigits:2})+' МБ';
  const catLabel=v=>CAT[v]||'Документ';
  const wf=v=>WORKFLOW[v]||'Статус не подтверждён';
  const signature=v=>SIGNATURE[v]||'Не указан';
  const versionLabel=v=>natural(v?.versionNo)&&v.versionNo>0?'v'+v.versionNo:'Версия';
  function el(tag,cls='',value){const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=text(value);return n;}
  function append(n,...children){n.append(...children);return n;}
  function button(label,action,fn,opts={}){const b=el('button','btn'+(opts.kind?' '+opts.kind:''),label);b.type='button';b.dataset.docAction=action;if(opts.id)b.dataset.id=opts.id;if(opts.versionId)b.dataset.versionId=opts.versionId;b.disabled=!!opts.disabled;b.addEventListener('click',fn);return b;}
  function actions(...children){return append(el('div','actions document-actions'),...children);}
  function field(label,control){return append(el('label','field'),el('span','',label),control);}
  function input(name,value='',type='text',opts={}){const n=el(type==='textarea'?'textarea':'input');n.name=name;if(type!=='textarea')n.type=type;n.value=text(value);for(const [k,v]of Object.entries(opts))n[k]=v;return n;}
  function option(label,value){const n=el('option','',label);n.value=text(value);return n;}
  function select(name,entries,current=''){const n=el('select');n.name=name;for(const [value,label]of entries)n.append(option(label,value));n.value=text(current);return n;}
  function badge(label,status,cls='document-status'){const n=el('span','badge '+cls,label);n.dataset.status=status;return n;}
  function warning(s){return el('p','document-warning',s);}
  function panel(title,description=''){const n=el('section','panel document-card');n.append(el('h3','',title));if(description)n.append(el('p','muted',description));return n;}
  function meta(label,value){return append(el('div','document-meta'),el('small','muted',label),el('strong','',value||'—'));}
  function grid(...fields){return append(el('div','form-grid document-form'),...fields);}
  function demo(container){const section=el('section','documents-dashboard');section.append(el('h2','','Документы проекта'),warning('Демонстрационные метаданные. Все названия, размеры и статусы ниже вымышлены. Файлы не загружены, скачивание и загрузка недоступны. Личная смета в браузере не является закрытым архивом РД.'));
    const list=el('div','document-list');for(const d of DEMO){const c=panel(d.name);c.append(badge(catLabel(d.category),'category'),badge(d.accessClass==='restricted'?'Только владелец (пример)':'Компания (пример)',d.accessClass,'document-access'),badge(wf(d.currentVersion.workflowStatus),d.currentVersion.workflowStatus),el('p','muted',versionLabel(d.currentVersion)+' · '+bytes(d.currentVersion.sizeBytes)+' · '+d.currentVersion.createdByName),el('p','muted','Не проверен антивирусом · пример'));list.append(c);}section.append(list);container.replaceChildren(section);}
  function mountWorkspace(container){demo(container);const item={dispose(){container.replaceChildren();instances.delete(item);},ready:Promise.resolve(false),refresh:async()=>false};instances.add(item);return item;}
  function closeAll(){for(const item of [...instances])item.dispose();}
  root.SpecDocumentsUI=Object.freeze({mountWorkspace,mount:mountWorkspace,closeAll});
})(typeof globalThis!=='undefined'?globalThis:this);
