
/* SpecFlow • project execution tasks and planned deadlines. No network or notifications. */
(function(root,factory){
  "use strict";
  const api=factory(root);
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(root)root.SpecExecution=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(root){
  "use strict";

/* BEGIN EXECUTION_SCHEMA — inlined unchanged in worker/api.js. */
function executionValidation(){
  const MAX_TASKS=2000;
  const STATUSES=["todo","in_progress","done","cancelled"];
  const PRIORITIES=["low","normal","high"];
  const TASK_KEYS=["id","projectId","projectName","projectCode","title","description","priority","status","dueDate","assigneeId","assigneeName","createdAt","updatedAt","completedAt"];
  const EDIT_KEYS=["title","description","priority","dueDate","assigneeId","assigneeName"];
  const IMMUTABLE_KEYS=["id","projectId","projectName","projectCode","createdAt"];
  const own=(v,k)=>Object.prototype.hasOwnProperty.call(v,k);
  const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
  const exact=(v,ks)=>object(v)&&Object.keys(v).length===ks.length&&ks.every(k=>own(v,k));
  const text=(v,max)=>typeof v==="string"&&v.length<=max;
  const ident=v=>text(v,256)&&v.length>0&&v===v.trim()&&!/[\x00-\x1f\x7f]/u.test(v);
  const title=v=>text(v,250)&&!!v.trim();
  const fail=msg=>{throw new Error(msg);};
  function isoDate(v){
    if(typeof v!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
    const date=new Date(v+"T00:00:00.000Z");
    return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===v;
  }
  function timestamp(v){
    return text(v,64)&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&
      isoDate(v.slice(0,10))&&Number(v.slice(11,13))<=23&&Number(v.slice(14,16))<=59&&Number(v.slice(17,19))<=59&&
      Number.isFinite(Date.parse(v));
  }
  function assertTask(t){
    if(!exact(t,TASK_KEYS)||!ident(t.id)||!ident(t.projectId)||!text(t.projectName,4000)||!text(t.projectCode,128)||
      !title(t.title)||!text(t.description,4000)||!PRIORITIES.includes(t.priority)||!STATUSES.includes(t.status)||
      !(t.dueDate===""||isoDate(t.dueDate))||!(t.assigneeId===""||ident(t.assigneeId))||
      !text(t.assigneeName,200)||t.assigneeName!==t.assigneeName.trim()||!!t.assigneeId&&t.assigneeName!=="")
      fail("Некорректная задача или назначение ответственного.");
    if(!timestamp(t.createdAt)||!timestamp(t.updatedAt)||Date.parse(t.updatedAt)<Date.parse(t.createdAt))
      fail("Некорректные даты изменения задачи.");
    if(t.status==="done"){
      if(!timestamp(t.completedAt)||Date.parse(t.completedAt)<Date.parse(t.createdAt)||Date.parse(t.completedAt)>Date.parse(t.updatedAt))
        fail("У выполненной задачи должна быть корректная дата завершения.");
    }else if(t.completedAt!=="")fail("Дата завершения допустима только для выполненной задачи.");
    return t;
  }
  function assertState(v){
    if(!exact(v,["tasks"])||!Array.isArray(v.tasks)||v.tasks.length>MAX_TASKS)
      fail("Некорректный список задач (не более 2000).");
    const ids=new Set();
    for(const t of v.tasks){
      assertTask(t);
      if(ids.has(t.id))fail("Повторяющийся идентификатор задачи.");
      ids.add(t.id);
    }
    return v;
  }
  // Existing IDs keep their original project snapshot and creation date,
  // even when a project is renamed, deleted, or later restored. Only new
  // assignments need a current-member check; a removed member's unchanged
  // historical assignment remains readable, never grants data access.
  function transitionRequirements(previous,next,projectIds){
    const old=new Map(assertState(previous).tasks.map(t=>[t.id,t]));
    const projects=new Set(projectIds),members=new Set();
    for(const t of assertState(next).tasks){
      const prior=old.get(t.id);
      if(prior){
        if(IMMUTABLE_KEYS.some(k=>prior[k]!==t[k]))fail("Нельзя менять исходный проект или дату создания задачи.");
      }else if(!projects.has(t.projectId)){
        fail("Новая задача должна относиться к существующему проекту.");
      }
      if(t.assigneeId&&(!prior||prior.assigneeId!==t.assigneeId))members.add(t.assigneeId);
    }
    return [...members];
  }
  return {MAX_TASKS,STATUSES,PRIORITIES,EDIT_KEYS,ident,isoDate,timestamp,assertTask,assertState,transitionRequirements};
}
/* END EXECUTION_SCHEMA */

  const S=executionValidation();
  const clone=v=>JSON.parse(JSON.stringify(v));
  let seq=0;
  const uid=()=>root.crypto?.randomUUID?.()||`task-${Date.now().toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2,10)}`;
  const normalizeTask=t=>clone(S.assertTask(t));
  const normalize=v=>clone(S.assertState(v===undefined?{tasks:[]}:v));
  function validate(v){try{S.assertState(v);return true;}catch{return false;}}
  const now=()=>new Date().toISOString();
  const nextTime=t=>new Date(Math.max(Date.now(),Date.parse(t.updatedAt))).toISOString();
  function patchFields(task,patch){
    if(!patch||typeof patch!=="object"||Array.isArray(patch)||Object.keys(patch).some(k=>!S.EDIT_KEYS.includes(k)))
      throw new Error("Недопустимое поле задачи.");
    const result={...task,...patch};
    // Text input is trimmed by the model, not cast/coerced to a string.
    if(typeof result.title==="string")result.title=result.title.trim();
    if(typeof result.assigneeName==="string")result.assigneeName=result.assigneeName.trim();
    return result;
  }
  function create(project,patch={}){
    if(!project||!S.ident(project.id)||typeof project.name!=="string")throw new Error("Выберите проект задачи.");
    const t=now();
    return normalizeTask(patchFields({id:uid(),projectId:project.id,projectName:project.name,projectCode:project.code??"",
      title:"",description:"",priority:"normal",status:"todo",dueDate:"",assigneeId:"",assigneeName:"",
      createdAt:t,updatedAt:t,completedAt:""},patch));
  }
  function update(task,patch={}){
    const t=normalizeTask(task),value=patchFields(t,patch);
    if(S.EDIT_KEYS.some(k=>t[k]!==value[k]))value.updatedAt=nextTime(t);
    return normalizeTask(value);
  }
  function transition(task,status){
    const t=normalizeTask(task);
    if(!S.STATUSES.includes(status))throw new Error("Недопустимый статус задачи.");
    if(status===t.status)return t;
    t.status=status;t.updatedAt=nextTime(t);
    // Reopening explicitly clears completion; finishing again sets a new
    // timestamp. Cancelled tasks are never considered completed.
    t.completedAt=status==="done"?t.updatedAt:"";
    return normalizeTask(t);
  }
  function localToday(){
    const t=new Date();
    return [String(t.getFullYear()).padStart(4,"0"),String(t.getMonth()+1).padStart(2,"0"),String(t.getDate()).padStart(2,"0")].join("-");
  }
  function dueSummary(execution,asOf=localToday()){
    if(!S.isoDate(asOf))throw new Error("Некорректная дата календаря.");
    const {tasks}=normalize(execution);
    const result={asOf,total:tasks.length,open:0,done:0,cancelled:0,todo:0,inProgress:0,overdue:0,dueToday:0,upcoming:0,withoutDeadline:0,
      overdueTasks:[],dueTodayTasks:[],upcomingTasks:[],withoutDeadlineTasks:[]};
    for(const t of tasks){
      if(t.status==="done"){result.done++;continue;}
      if(t.status==="cancelled"){result.cancelled++;continue;}
      result.open++;
      if(t.status==="todo")result.todo++;else result.inProgress++;
      const bucket=!t.dueDate?"withoutDeadline":t.dueDate<asOf?"overdue":t.dueDate===asOf?"dueToday":"upcoming";
      result[bucket]++;result[bucket+"Tasks"].push(t);
    }
    const priority={high:0,normal:1,low:2};
    for(const key of ["overdue","dueToday","upcoming","withoutDeadline"]){
      result[key+"Tasks"].sort((a,b)=>a.dueDate.localeCompare(b.dueDate)||priority[a.priority]-priority[b.priority]||
        a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
    }
    return result;
  }
  return Object.freeze({MAX_TASKS:S.MAX_TASKS,normalize,normalizeExecution:normalize,normalizeTask,validate,create,update,transition,dueSummary,
    transitionRequirements:S.transitionRequirements});
});
