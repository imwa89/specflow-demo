/* Local-only static regression against the exact approved standalone demo.
 * Run from anywhere: node --test path/to/tests/regression.test.mjs
 * No network, publication, credentials or application persistence. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync,readdirSync,lstatSync,realpathSync,existsSync} from 'node:fs';
import {resolve,relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {createContext,Script} from 'node:vm';
const root=fileURLToPath(new URL('../',import.meta.url));
const baselinePath=new URL('../../github-pages-static-demo/index.html',import.meta.url);
const baseline=existsSync(baselinePath)?readFileSync(baselinePath,'utf8'):null;
const pinned=JSON.parse(readFileSync(new URL('./baseline-manifest.json',import.meta.url),'utf8'));
const candidate=readFileSync(resolve(root,'index.html'),'utf8');
const digest=s=>createHash('sha256').update(s).digest('hex');
const originalAssets=pinned.assets;
const attrs=tag=>{
 const obj=Object.create(null);
 for(const [,name,dq,sq,bare] of tag.matchAll(/([^\s=<>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g)){
  const key=name.toLowerCase();assert(!Object.hasOwn(obj,key),'duplicate attribute '+key);obj[key]=dq??sq??bare??'';
 }
 return obj;
};
const loaded=[...candidate.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>|<link\b([^>]*)>|<style\b([^>]*)>([\s\S]*?)<\/style>/gi)]
 .flatMap(m=>{
  if(m[1]!==undefined){const a=attrs(m[1]);return [{type:'script',src:a.src,inner:m[2],attrs:a}];}
  if(m[3]!==undefined){const a=attrs(m[3]);return a.rel==='stylesheet'?[{type:'style',src:a.href,attrs:a}]:[];}
  return [{type:'style',src:undefined,inner:m[5],attrs:attrs(m[4])}];
 });
const site='https://example.github.io/specflow-demo/';
const assetPath=src=>{
 assert.equal(typeof src,'string','external asset required');
 assert.match(src,/^(?:\.\/)?assets\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(?:js|css)$/,'nonportable asset reference '+src);
 assert(!src.includes('..'),'path traversal');const u=new URL(src,site);
 assert.equal(u.origin,new URL(site).origin);assert(u.pathname.startsWith('/specflow-demo/assets/'));
 const path=resolve(root,u.pathname.slice('/specflow-demo/'.length));
 assert.equal(realpathSync(path),path,'no symlink');assert(lstatSync(path).isFile());return path;
};
const readAsset=a=>readFileSync(assetPath(a.src),'utf8');

test('baseline has fixed 24 classic scripts and 17 styles; external assets preserve bytes and order',()=>{
 assert.equal(originalAssets.filter(a=>a.type==='script').length,24);
 assert.equal(originalAssets.filter(a=>a.type==='style').length,17);
 assert.equal(loaded.length,originalAssets.length);const seen=new Set();
 for(const [i,a] of loaded.entries()){
  assert.equal(a.type,originalAssets[i].type,'order '+i);
  if(a.type==='script')assert.equal(a.inner.trim(),'','no inline script body');
  const path=assetPath(a.src);assert(!seen.has(path),'duplicate load');seen.add(path);
  const bytes=readAsset(a);assert.equal(digest(bytes),originalAssets[i].sha256,'byte mismatch: '+a.src);
  assert.equal(a.attrs.integrity,'sha256-'+createHash('sha256').update(bytes).digest('base64'),'invalid SRI: '+a.src);
  if(a.type==='script')assert.doesNotThrow(()=>new Script(bytes,{filename:a.src}));
 }
});
test('all JS/CSS assets are referenced once, local paths close under /specflow-demo/',()=>{
 const walk=dir=>readdirSync(dir).flatMap(name=>{const p=resolve(dir,name),s=lstatSync(p);assert(!s.isSymbolicLink());return s.isDirectory()?walk(p):[p];});
 const files=walk(resolve(root,'assets')).filter(p=>/\.(?:js|css)$/.test(p));
 const refs=loaded.map(a=>assetPath(a.src));assert.deepEqual(files.sort(),refs.sort());
 for(const a of loaded){
  if(a.type==='script'){
   assert(!Object.hasOwn(a.attrs,'async'),'async breaks ordered classic scripts');
   assert(!Object.hasOwn(a.attrs,'type')||/^(?:text|application)\/javascript$/.test(a.attrs.type),'must remain classic script');
  }else{
   assert(!Object.hasOwn(a.attrs,'disabled'));assert(!Object.hasOwn(a.attrs,'media')||a.attrs.media==='all');
   assert(!/@import\s/gi.test(readAsset(a)),'CSS dependency not externalized');
   for(const [,url] of readAsset(a).matchAll(/url\(\s*['"]?([^)'"]+)['"]?\s*\)/gi))
    assert(/^(?:data:|#)/.test(url),'unexpected CSS runtime URL '+url);
  }
 }
 const scripts=loaded.filter(a=>a.type==='script');
 assert(scripts.every(a=>Object.hasOwn(a.attrs,'defer')===Object.hasOwn(scripts[0].attrs,'defer')),'mixed deferred and blocking script order');
});
function stripMarkup(s){
 return s.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
 .replace(/<link\b[^>]*>/gi,t=>/\brel\s*=\s*["']stylesheet["']/i.test(t)?'':t)
 .replace(/<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["'][^>]*>/gi,'')
 .replace(/<!--[\s\S]*?-->/g,'').replace(/>\s+</g,'><').trim();
}
test('visible page DOM/markup stays unchanged except assets and CSP',()=>{
 assert.equal(digest(stripMarkup(candidate)),pinned.markupSha256);
 if(baseline!==null){assert.equal(digest(baseline),pinned.baselineSha256);assert.equal(stripMarkup(candidate),stripMarkup(baseline));
  const actual=[...baseline.matchAll(/<(style|script)\b([^>]*)>([\s\S]*?)<\/\1>/gi)].map(m=>({type:m[1].toLowerCase(),sha256:digest(m[3])}));
  assert.deepEqual(actual,pinned.assets);
 }
});
test('strict static-demo CSP denies remote channels and preserves offline safety guards',()=>{
 const metas=[...candidate.matchAll(/<meta\b([^>]*)>/gi)].map(m=>attrs(m[1]));
 const policies=metas.filter(a=>a['http-equiv']?.toLowerCase()==='content-security-policy');
 assert.equal(policies.length,1);
 const policy=Object.fromEntries(policies[0].content.split(';').map(x=>x.trim()).filter(Boolean).map(x=>{const [key,...v]=x.split(/\s+/);return [key,v];}));
 for(const directive of ['default-src','connect-src','object-src','frame-src','worker-src','media-src','base-uri','form-action','script-src-attr']){
  assert.deepEqual(policy[directive],["'none'"],directive);
 }
 assert.deepEqual(policy['script-src'],loaded.filter(a=>a.type==='script').map(a=>"'"+a.attrs.integrity+"'"));
 assert(policy['style-src'].includes("'self'"));assert(policy['style-src'].every(x=>["'self'","'unsafe-inline'"].includes(x)));
 assert(policy['img-src'].every(x=>["'self'","data:","blob:","'none'"].includes(x)));
 assert(policy['font-src'].every(x=>["'none'","'self'"].includes(x)));
 assert(metas.some(a=>a.name==='referrer'&&a.content==='no-referrer'));
 assert(!/<base\b|\son[a-z]+\s*=|(?:href|src|action)\s*=\s*["'](?:https?:|\/\/|javascript:)/i.test(candidate),'inline event/remote URL');
 const src=loaded.filter(a=>a.type==='script').map(readAsset);
 assert(src[0].includes("document.addEventListener('submit'")&&src[0].includes('preventDefault()'));
 assert(src.some(x=>x.includes('globalThis.SpecTeam=Object.freeze')&&x.includes('sync:()=>false')));
 assert(src.at(-1).includes("$('#new-project').onclick=()=>false"));
});
test('last CSS layer retains responsive summary totals and text wrapping',()=>{
 const a=loaded.filter(a=>a.type==='style').at(-1);const css=readAsset(a);
 assert.match(css,/\.summary\s+\.grand\s*\{[^}]*flex-wrap\s*:\s*wrap/);
 assert.match(css,/\.summary\s+\.grand\s*>\s*:first-child\s*\{[^}]*min-width\s*:\s*0[^}]*overflow-wrap\s*:\s*anywhere/);
 assert.match(css,/\.summary\s+\.grand\s*>\s*:last-child\s*\{[^}]*max-width\s*:\s*100%[^}]*white-space\s*:\s*normal[^}]*overflow-wrap\s*:\s*anywhere/);
});
test('ordered classic domain scripts initialize and synthetic workspace computes in isolated VM',()=>{
 const listeners=[];
 const ctx=createContext({TextEncoder,TextDecoder,URL,Blob,crypto:globalThis.crypto,
  document:{addEventListener:(...args)=>listeners.push(args)},
  fetch(){assert.fail('network request attempted');},
  XMLHttpRequest:function(){assert.fail('network request attempted');},
  localStorage:{getItem(){assert.fail('unexpected persistence read');},setItem(){assert.fail('unexpected persistence write');}}
 });
 const scripts=loaded.filter(a=>a.type==='script');
 for(const a of scripts.slice(0,-1))new Script(readAsset(a),{filename:a.src}).runInContext(ctx,{timeout:2000});
 assert(listeners.some(a=>a[0]==='submit'));
 assert.equal(ctx.SpecTeam.sync(),false);assert.equal(ctx.SpecCalc.calculate({rows:[{qty:2,price:1.15}],vatPct:20}).total,2.76);
 const state=ctx.SpecDemo.createState({
  seed:ctx.SpecSeed,calc:ctx.SpecCalc,procurement:ctx.SpecProcurement,execution:ctx.SpecExecution,
  config:ctx.SpecConfig,revisions:ctx.SpecRevisions,asOf:'2026-12-30'});
 assert.equal(state.projects.length,7);
 assert(state.projects.every(p=>ctx.SpecDemo.isSyntheticProject(p)&&ctx.SpecCalc.calculate(p).valid));
 assert.equal(ctx.SpecProcurement.validate(state.procurement),true);
 assert.equal(ctx.SpecExecution.validate(state.execution),true);
 assert(!JSON.stringify(state).includes('@'));assert.equal(state.settings.sellerDetails,'');
 assert(state.projects.every(p=>p.contact===''&&p.sellerDetails===''));
});
