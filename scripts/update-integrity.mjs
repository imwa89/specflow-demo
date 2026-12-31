/* Maintain static demo SRI and hash-only script-src; no network or dependencies.
 * node scripts/update-integrity.mjs [--check]
 * Conservatively accepts the demo's explicit, quoted HTML asset tags only.
 */
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {resolve,dirname,relative,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';

const args=process.argv.slice(2);
if(args.length>1||(args.length===1&&args[0]!=='--check'))throw new Error('Usage: node scripts/update-integrity.mjs [--check]');
const check=args[0]==='--check';
const root=realpathSync(resolve(dirname(fileURLToPath(import.meta.url)),'..'));
const index=resolve(root,'index.html');
const fail=message=>{throw new Error(message);};
function regular(file){
 if(realpathSync(file)!==file||!lstatSync(file).isFile())fail('Not a regular local file: '+relative(root,file));
 return readFileSync(file);
}
const html=regular(index).toString('utf8');
if(/<base\b|<style\b|\son[a-z]+\s*=/i.test(html))fail('Base URL, inline CSS blocks and inline event handlers are forbidden');
const parsed=[];
const seenPaths=new Set();
const scriptHashes=[];
function attrs(raw){
 const map=new Map(),pattern=/\s+([A-Za-z][A-Za-z0-9_:-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/gy;
 let i=0;
 while(i<raw.length){
  if(/^\s*$/.test(raw.slice(i)))break;
  pattern.lastIndex=i;
  const m=pattern.exec(raw);
  if(!m)fail('Expected quoted explicit attributes: '+raw.slice(0,100));
  const key=m[1].toLowerCase();
  if(map.has(key))fail('Duplicate attribute: '+key);
  const quoteOffset=m[0].indexOf('=')+1;
  const tail=m[0].slice(quoteOffset);
  const valStart=m.index+quoteOffset+tail.search(/["']/)+1;
  const value=m[2]??m[3];
  map.set(key,{value,start:valStart,end:valStart+value.length});
  i=pattern.lastIndex;
 }
 return map;
}
function digest(src,extension){
 if(typeof src!=='string'||!new RegExp('^(?:\\./)?assets/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+\\.'+extension+'$').test(src)||src.includes('..'))fail('Nonlocal or unsafe asset: '+String(src));
 const path=resolve(root,src);
 const rel=relative(root,path);
 if(rel.startsWith('..')||isAbsolute(rel))fail('Asset escaped root: '+src);
 if(seenPaths.has(path))fail('Duplicate asset: '+src);
 seenPaths.add(path);
 return 'sha256-'+createHash('sha256').update(regular(path)).digest('base64');
}
const edits=[];
const tags=/<(script|link|style|meta)\b([^<>]*)>(?:)/gi;
let lastScriptEnd=0;
for(const m of html.matchAll(tags)){
 if(m.index<lastScriptEnd)continue;
 const tag=m[1].toLowerCase(),raw=m[2],offset=m.index+1+m[1].length;
 const a=attrs(raw);
 if(tag==='style')fail('Inline CSS block is not allowed');
 if(tag==='meta'){
  if(a.get('http-equiv')?.value.toLowerCase()==='content-security-policy'){
   if(!a.has('content'))fail('CSP meta missing content');
   const c=a.get('content');
   parsed.push({content:c.value,start:offset+c.start});
  }
  continue;
 }
 if(tag==='script'){
  const ending=/<\/script\s*>/gi;ending.lastIndex=m.index+m[0].length;
  const end=ending.exec(html);
  if(!end||html.slice(m.index+m[0].length,end.index).trim()!=='')fail('Inline or malformed script is forbidden');
  lastScriptEnd=ending.lastIndex;
  if(!a.has('src')||a.has('href'))fail('Script must have a local src');
  if(a.has('async')||a.has('type')&& !/^(?:text|application)\/javascript$/.test(a.get('type').value))fail('Scripts must remain ordered classic scripts');
 }else{
  if(a.get('rel')?.value.toLowerCase()!=='stylesheet'||!a.has('href')||a.has('src'))fail('Only local stylesheet links are allowed');
  if(a.has('disabled')||a.has('media')&&a.get('media').value!=='all')fail('Stylesheet must load unconditionally');
 }
 const integrity=a.get('integrity');
 if(!integrity||!/^sha256-[A-Za-z0-9+/]{43}=$/.test(integrity.value))fail('Missing or invalid single SHA-256 integrity');
 const updated=digest(a.get(tag==='script'?'src':'href').value,tag==='script'?'js':'css');
 edits.push({start:offset+integrity.start,end:offset+integrity.end,value:updated});
 if(tag==='script'){
  if(scriptHashes.includes(updated))fail('Duplicate script payload hash');
  scriptHashes.push(updated);
 }
}
const scriptOpenings=[...html.matchAll(/<script\b/gi)].length;
const scriptClosings=[...html.matchAll(/<\/script\s*>/gi)].length;
const linkOpenings=[...html.matchAll(/<link\b/gi)].length;
if(scriptOpenings!==scriptHashes.length||scriptClosings!==scriptHashes.length||scriptHashes.length===0||linkOpenings!==seenPaths.size-scriptHashes.length)fail('Malformed asset markup');
if(parsed.length!==1)fail('Exactly one CSP meta policy is required');
const p=parsed[0];
const directives=p.content.split(';').map(d=>d.trim()).filter(Boolean).map(d=>d.split(/\s+/));
const names=directives.map(d=>d[0].toLowerCase());
if(new Set(names).size!==names.length)fail('Duplicate CSP directive');
const scriptSrc=directives.find(d=>d[0]==='script-src');
if(!scriptSrc||scriptSrc.length<2||!scriptSrc.slice(1).every(t=>/^'sha256-[A-Za-z0-9+/]{43}='$/.test(t)))fail('CSP script-src must contain only SHA-256 hashes');
if(names.includes('script-src-elem'))fail('CSP script-src-elem would override hashes');
const matches=[...p.content.matchAll(/(^|;)\s*script-src\s+([^;]+?)(\s*)(?=;|$)/g)];
if(matches.length!==1)fail('Malformed CSP script-src');
const s=matches[0];
const prefixLength=s[0].indexOf(s[2]);
edits.push({start:p.start+s.index+prefixLength,end:p.start+s.index+prefixLength+s[2].length,value:scriptHashes.map(v=>"'"+v+"'").join(' ')});
let updated=html;
for(const edit of edits.sort((a,b)=>b.start-a.start))updated=updated.slice(0,edit.start)+edit.value+updated.slice(edit.end);
if(check&&updated!==html){console.error('Integrity metadata is stale; run node scripts/update-integrity.mjs');process.exitCode=1;}
else{
 if(!check&&updated!==html)writeFileSync(index,updated,'utf8');
 console.log('Integrity '+(check?'verified':'updated')+': '+scriptHashes.length+' scripts, '+(seenPaths.size-scriptHashes.length)+' styles');
}
