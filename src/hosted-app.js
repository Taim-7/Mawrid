'use strict';
const $=id=>document.getElementById(id);
const cfg=JSON.parse($('config').textContent);
const sources=new Map(cfg.sources.map(s=>[s.id,s]));
const surahs=new Map(cfg.surahs.map(s=>[s.number,s]));
const marked=new Set(cfg.sources.filter(s=>s.initial).map(s=>s.id));
const cache=new Map();
let current=null, rev=0, pending;
const sourceActions=['copy-text','download-text','print','download-manifest'];
const nb=x=>{const s=document.createElement('bdi');s.className='passage-no';s.dir='ltr';s.textContent=x;return s};
const node=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==null&&value!==undefined)e.textContent=value;if(cls)e.className=cls;return e};
function safeLink(url,title){
 const a=node('a',title||url);
 try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw 0;a.href=u.href;a.target='_blank';a.rel='noreferrer noopener';}
 catch{return node('span',title||url);}
 return a;
}
function displayStatus(message,error=false,target=$('status')){
 target.textContent=message;target.classList.toggle('error',error);
}
function resetOutput(){
 current=null;
 $('preview').classList.add('hidden');
 $('print-document').classList.remove('ready');
 $('print-document').replaceChildren();
 for(const id of sourceActions)$(id).disabled=true;
 displayStatus('',false,$('copy-feedback'));
 $('preview-section').classList.remove('is-ready');
}
function invalidate(){
 const changed=!!(current||pending||$('status').textContent);
 rev++;
 pending?.abort();
 pending=undefined;
 $('prepare').disabled=false;
 resetOutput();
 paintSelection();
 if(changed)displayStatus('تغيّر الاختيار. اعرض المعاينة مرة أخرى.');
}
function save(contents,name){
 const url=URL.createObjectURL(new Blob([contents],{type:'text/plain;charset=utf-8'}));
 const a=node('a');a.href=url;a.download=name;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function digits(v){return String(v).trim().replace(/[٠-٩]/g,x=>String(x.charCodeAt(0)-1632)).replace(/[۰-۹]/g,x=>String(x.charCodeAt(0)-1776))}
function number(v){const x=digits(v);return /^[0-9]{1,3}$/.test(x)?Number(x):null}
const isTranslation=s=>s.kind==='translation';
function makeChoice(s,parent){
 const label=node('label',null,'choice'), box=node('input');box.type='checkbox';box.value=s.id;box.checked=marked.has(s.id);box.id='select-'+s.id;
 box.addEventListener('change',()=>{box.checked?marked.add(s.id):marked.delete(s.id);invalidate();});
 const words=node('span',s.title);if(isTranslation(s)){words.lang='en';words.dir='ltr';}
 label.append(box,words);parent.append(label);
}
function paintSources(){
 const tafsir=$('choices'), translations=$('translation-choice');
 tafsir.replaceChildren();translations.replaceChildren();
 for(const s of cfg.sources)makeChoice(s,isTranslation(s)?translations:tafsir);
 paintSelection();
}
function paintSelection(){
 const total=marked.size;
 $('selection-count').textContent=total?'المصادر المختارة: '+total:'لم تختر مصدرًا بعد.';
 const s=surahs.get(Number($('surah').value)), a=number($('first').value), b=number($('last').value);
 const summary=$('range-summary');
 if(s&&a&&b&&a<=b&&b<=s.count){
  const order=node('bdi',a===b?String(a):a+'–'+b);
  order.dir='ltr';summary.replaceChildren(s.name+' · ',order);
 }else summary.textContent='حدّد الآيات';
}
function setRange(change=false){
 const s=surahs.get(Number($('surah').value));
 $('range-help').textContent='عدد آيات '+s.name+': '+s.count+'.';
 if(change){$('first').value='1';$('last').value=String(s.count);invalidate();}
 paintSelection();
}
function label(s,a,b=a){return s+':'+a+(b!==a?'–'+b:'')}
function cleanId(id){return /^[-a-z0-9]+$/.test(id);}
async function checkedAsset(part,signal){
 if(!/^assets\/data-[a-z0-9-]+\.[0-9a-f]{12}\.[0-9]{3}\.bin$/.test(part.path))
  throw new Error('تعذّر التحقق من مسار المصدر.');
 const url=new URL(part.path,window.location.href);
 const response=await fetch(url,{signal,mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'});
 if(!response.ok||!response.body)throw new Error('تعذّر تحميل المصدر. تحقّق من الاتصال وأعد المحاولة.');
 const reader=response.body.getReader(), bytes=new Uint8Array(part.size);let length=0;
 try{
  for(;;){
   const item=await reader.read();
   if(item.done)break;
   if(length+item.value.byteLength>bytes.length)throw new Error('ملف المصدر غير صالح.');
   bytes.set(item.value,length);length+=item.value.byteLength;
  }
 }finally{await reader.cancel().catch(()=>{});}
 if(length!==bytes.byteLength)throw new Error('لم يكتمل تحميل المصدر. أعد المحاولة.');
 return bytes;
}
async function fromPack(id,surah,signal){
 const hit=cache.get(id);if(hit?.surah===surah)return hit.rows;
 if(!cleanId(id)||!Object.hasOwn(cfg.assets,id))throw new Error('البيانات غير متاحة لهذا المصدر.');
 if(typeof TextDecoder!=='function'||!globalThis.crypto?.subtle)
  throw new Error('افتح نسخة الويب عبر HTTPS في متصفح حديث.');
 const asset=cfg.assets[id], bytes=new Uint8Array(asset.size);let offset=0;
 for(let i=0;i<asset.parts.length;i+=6){
  const slice=asset.parts.slice(i,i+6);
  for(const result of await Promise.all(slice.map(part=>checkedAsset(part,signal)))){
   bytes.set(result,offset);offset+=result.byteLength;
  }
 }
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
 if(offset!==asset.size||digest!==asset.sha256)throw new Error('لم تُطابق بيانات المصدر النسخة المعتمدة.');
 if(signal.aborted)throw signal.reason;
 const dec=globalThis.SourcePackBrotli?.brotliDecode;
 if(typeof dec!=='function')throw new Error('تعذّر فتح نص المصدر في هذا المتصفح.');
 const rows=onlySurah(new TextDecoder('utf-8',{fatal:true}).decode(dec(new Int8Array(bytes.buffer))),surah);
 cache.set(id,{surah,rows});
 return rows;
}
async function compose(s,first,last,arabic,keys,signal){
 const q=arabic?await fromPack('quran',s.number,signal):null, rows=[], found=[];
 for(let a=first;a<=last;a++){
  const text=q?q[a-1]:null;
  if(q&&(typeof text!=='string'||!text))throw new Error('تعذّر التحقق من نص الآية '+a+'.');
  rows.push([a,text]);
 }
 for(const id of keys){
  const source=sources.get(id), passes=[];
  for(const [a,b,text,extra] of await fromPack(id,s.number,signal)){
   if(a>last||b<first)continue;
   passes.push({a,b,text,locator:isTranslation(source)?'':extra||'',notes:isTranslation(source)?extra||'':''});
  }
  passes.sort((a,b)=>a.a-b.a||a.b-b.b);
  if(passes.length)found.push({source,passes});
 }
 return {surah:s,first,last,rows,sources:found,arabic,translations:found.filter(x=>isTranslation(x.source)),
  commentaries:found.filter(x=>!isTranslation(x.source))};
}

function onlySurah(json, surah){
 // All verified payloads are JSON maps from a sūrah number to an array. Locate
 // the requested array without constructing all the other chapters as objects.
 const head=/^\s*\{/u.exec(json);
 if(!head)throw new Error('تعذّرت قراءة فهرس السور.');
 let i=head[0].length;
 for(;;){
  while(/\s/u.test(json[i]||'')||json[i]===',')i++;
  if(json[i]==='}')return [];
  const key=/^"([0-9]{1,3})"\s*:\s*\[/u.exec(json.slice(i,i+24));
  if(!key)throw new Error('تعذّرت قراءة بيانات السورة.');
  const start=i+key[0].length-1;
  let depth=0,string=false;
  for(i=start;i<json.length;i++){
   const c=json[i];
   if(string){
    if(c.charCodeAt(0)===92)i++;
    else if(c==='"')string=false;
   }else if(c==='"')string=true;
   else if(c==='[')depth++;
   else if(c===']'&&--depth===0)break;
  }
  if(i>=json.length)throw new Error('لم يكتمل نص السورة في المصدر.');
  if(Number(key[1])===surah)return JSON.parse(json.slice(start,i+1));
  i++;
 }
}
function cleanedFilename(r){
 const name=(r.surah.fileName||r.surah.translit||String(r.surah.number)).normalize('NFKD').replace(/\p{M}/gu,'').replace(/['’ʻʿʾ]/gu,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'');
 return (name||'Surah-'+r.surah.number)+'_'+r.first+(r.first===r.last?'':'-'+r.last);
}
function rangeTitle(r){return 'سورة '+r.surah.name+(r.first===r.last?' | الآية '+r.first:' | الآيات من '+r.first+' إلى '+r.last);}
function sourceMeta(x){return [x.source.edition,x.source.credit,x.source.scope].filter(Boolean).join(' · ');}
function terms(r){
 const used=r.sources.map(x=>x.source);
 const groups=new Set(used.map(s=>s.creditGroup));
 const notes=[];
 const en=used.filter(x=>x.creditGroup==='quranenc');
 if(en.length)notes.push({name:'QuranEnc.com: '+en.map(s=>s.translator+' — '+s.publisher+', v'+s.version).join('; ')+'.',en:true,url:'https://quranenc.com'});
 if(groups.has('tafsircenter'))notes.push({name:'بيانات مركز تفسير للدراسات القرآنية، CC BY 4.0 · https://tafsir.net؛ اخترنا نطاق الآيات ورتّبنا عرضه دون إعادة صياغة.',url:'https://creativecommons.org/licenses/by/4.0/',uri:true});
 if(groups.has('quranpedia'))notes.push({name:'بيانات الموسوعة القرآنية، ملفات 2026-08-10، في فهرس 2026-12-16 (Quranpedia.net)',url:'https://api.quranpedia.net/dumps/LICENSE.md',uri:true});
 if(groups.has('wikisource'))notes.push({name:'مختارات البخاري: مساهمو ويكي مصدر العربية، مراجعة 21928؛ اقتُصرت المواضع ووُحّدت المسافات. CC BY-SA 4.0',url:'https://creativecommons.org/licenses/by-sa/4.0/',uri:true});
 if(r.arabic)notes.push({name:cfg.quranNotice,en:true});
 return notes;
}
function asTxt(r){
 const s=r.surah.number, lines=[rangeTitle(r)];
 if(r.translations.length){
  lines.push('','ترجمات معاني الآيات');
  for(const x of r.translations){
   lines.push('',x.source.translator||x.source.title);
   for(const p of x.passes){
    lines.push('['+label(s,p.a)+'] '+p.text);
    if(p.notes)lines.push(p.notes);
   }
  }
 }
 if(r.arabic){
  lines.push('','نص الآيات');
  for(const [v,t] of r.rows)lines.push('['+label(s,v)+'] '+t);
 }
 if(r.commentaries.length)lines.push('','التفسير');
 for(const x of r.commentaries){
  lines.push('',x.source.title);
  for(const p of x.passes){
   const info=p.locator;
   lines.push('','['+label(s,p.a,p.b)+']'+(info?' '+info:''),p.text);
  }
 }
 const credits=terms(r);if(credits.length)lines.push('','نسبة النصوص',...credits.map(x=>x.name+(x.uri?' · '+x.url:'')));
 return lines.join('\n')+'\n';
}
function asManifest(r){
 const lines=[rangeTitle(r),'بيانات المصادر والأذونات'];
 for(const x of r.sources){
  const s=x.source;
  lines.push('',s.title,sourceMeta(x));
  if(s.url)lines.push('المصدر: '+s.url);
  if(s.licenseUrl)lines.push('حقوق الاستخدام: '+s.licenseUrl);
  if(s.license)lines.push(s.license);
  if(s.notice)lines.push(s.notice);
 }
 if(r.arabic)lines.push('','مشروع تنزيل · https://tanzil.net/docs/text_license',cfg.quranNotice);
 return lines.join('\n')+'\n';
}
function section(head,level=3){const s=node('section',null,'section');s.append(node('h'+level,head,level===2?'source-name':''));return s;}
function rangeMeta(r,p){
 const h=node('p',null,'source-locator');
 h.append(nb(label(r.surah.number,p.a,p.b)));
 const detail=p.locator;
 if(detail)h.append(node('span',detail));
 return h;
}
function printTree(target,r,lim=Infinity,print=false){
 target.replaceChildren();
 const head=node(print?'h1':'h2',rangeTitle(r));
 if(!print){head.id='preview-title';head.tabIndex=-1;}
 target.append(head);
 if(!print){
  target.append(node('p','معاينة مختصرة. النسخة المحفوظة تتضمّن كامل النص المتاح.','preview-intro'));
  const groups=[
   ['preview-verses','الترجمات',r.translations.length],
   ['preview-ayahs','الآيات',r.arabic],
   ['preview-commentary','التفسير',r.commentaries.length]
  ].filter(([, , present])=>present);
  if(groups.length>1){
   const n=node('nav',null,'preview-nav');n.setAttribute('aria-label','أقسام المعاينة');
   for(const [id,title] of groups){
    const jump=node('a',title);jump.href='#'+id;
    jump.addEventListener('click',event=>{event.preventDefault();const t=$(id)?.firstElementChild;if(t){t.tabIndex=-1;t.focus();t.scrollIntoView({block:'start'});}});
    n.append(jump);
   }
   target.append(n);
  }
 }
 if(r.translations.length){
  const group=section('ترجمات معاني الآيات',print?2:3);group.id=print?'print-verses':'preview-verses';
  for(const x of r.translations){
   const {source,passes}=x;
   const e=section(source.translator||source.title,print?3:4);e.classList.add('translation-source');e.dataset.source=source.id;
   e.firstChild.lang='en';e.firstChild.dir='ltr';
   const list=node('ol',null,'verse-grid');list.dir='ltr';list.lang='en';
   for(const p of passes.slice(0,lim)){
    const line=node('li',null,'translation-pass'), v=node('div',null,'translation-body');
    v.append(node('p',p.text));
    if(p.notes)v.append(node('p',p.notes,'small muted translation-note'));
    line.append(nb(label(r.surah.number,p.a)),v);list.append(line);
   }
   e.append(list);group.append(e);
  }
  target.append(group);
 }
 if(r.arabic){
  const q=section('نص الآيات',print?2:3), list=node('ol',null,'verse-grid');q.id=print?'print-ayahs':'preview-ayahs';
  for(const [v,t] of r.rows.slice(0,lim)){
   const row=node('li');row.append(nb(label(r.surah.number,v)),node('span',t,'verse-body'));list.append(row);
  }
  q.append(list);target.append(q);
 }
 function addSource(group,x){
  const b=section(x.source.title,print?3:4);
  b.dataset.source=x.source.id;
  for(const p of x.passes.slice(0,lim)){
   const row=node('div',null,'passage');
   row.append(rangeMeta(r,p),node('p',p.text,'text-block'));b.append(row);
  }
  group.append(b);
 }
 if(r.commentaries.length){
  const commentary=section('التفسير',print?2:3);commentary.id=print?'print-commentary':'preview-commentary';
  for(const x of r.commentaries)addSource(commentary,x);
  target.append(commentary);
 }
 const credits=terms(r);
 if(credits.length){
  const box=section('نسبة النصوص',print?2:3);box.classList.add('rights-footer');
  for(const x of credits){
   const n=node('p',x.url?null:x.name,'notes-pre');if(x.en){n.dir='ltr';n.lang='en';n.classList.add('en');}
   if(x.url)n.append(safeLink(x.url,x.name));box.append(n);
  }
  target.append(box);
 }
}
async function copyCurrent(){
 if(!current)return;
 const chosen=current, value=asTxt(chosen);
 try{await navigator.clipboard.writeText(value);}
 catch{
  const field=node('textarea');field.setAttribute('aria-label','نسخ النص');field.className='clipboard-helper';field.value=value;document.body.append(field);
  field.focus({preventScroll:true});field.select();let ok;try{ok=document.execCommand('copy');}catch{}finally{field.remove();}
  if(current===chosen)$('copy-text').focus();
  if(!ok){displayStatus('لم يُسمح بالنسخ. يمكنك تنزيل TXT.',true,$('copy-feedback'));return;}
 }
 if(current===chosen)displayStatus('نُسخ النص.',false,$('copy-feedback'));
}
function paintPermissions(){
 const known=$('permission-known');
 const q=node('p',null,'small');q.append('نص المصحف: ',safeLink('https://tanzil.net/docs/text_license','مشروع تنزيل، نسخة 1.1'));known.append(q);
 for(const s of cfg.sources){
  const e=node('article',null,'lic-item');e.append(node('h3',s.title),node('p',sourceMeta({source:s}),'meta'));
  const links=node('p',null,'lic-links small');
  if(s.url)links.append(safeLink(s.url,'المصدر'));
  if(s.licenseUrl)links.append(safeLink(s.licenseUrl,'الرخصة أو شروط الاستخدام'));
  if(s.notice)e.append(node('p',s.notice,'small en notes-pre'));
  e.append(links);known.append(e);
 }
 const held=$('permission-check');
 if(cfg.withheld.length){
  $('withheld').hidden=false;
  for(const s of cfg.withheld){
   const item=node('li',s.title);
   if(s.url)item.append(' · ',safeLink(s.url,'صفحة المصدر'));
   held.append(item);
  }
 }
}
for(const s of cfg.surahs){const opt=node('option',s.number+' · '+s.name);opt.value=String(s.number);$('surah').append(opt);}
$('surah').value='5';
$('version-label').textContent='Mawrid · '+cfg.releaseVersion;
$('settings-jump').addEventListener('click',()=>{$('settings').open=true;});
$('surah').addEventListener('change',()=>setRange(true));
$('first').addEventListener('input',invalidate);
$('last').addEventListener('input',invalidate);
$('export-arabic').addEventListener('change',invalidate);
$('all').addEventListener('click',()=>{for(const s of cfg.sources)if(!isTranslation(s))marked.add(s.id);paintSources();invalidate();});
$('clear').addEventListener('click',()=>{for(const s of cfg.sources)if(!isTranslation(s))marked.delete(s.id);paintSources();invalidate();});
$('form').addEventListener('submit',async e=>{
 e.preventDefault();if(pending)return;
 const s=surahs.get(Number($('surah').value)), first=number($('first').value), last=number($('last').value);
 if(first===null||first<1||first>s.count){displayStatus('اكتب رقم الآية الأولى من 1 إلى '+s.count+'.',true);$('first').focus();return;}
 if(last===null||last<first||last>s.count){displayStatus('اكتب رقم الآية الأخيرة من '+first+' إلى '+s.count+'.',true);$('last').focus();return;}
 const arabic=$('export-arabic').checked;
 const ids=cfg.sources.map(q=>q.id).filter(id=>marked.has(id));
 if(!arabic&&!ids.length){displayStatus('اختر مصدرًا أو أدرج نصّ الآيات.',true);($('translation-choice').querySelector('input')||$('export-arabic')).focus();return;}
 const version=rev, task=pending=new AbortController();
 resetOutput();$('prepare').disabled=true;displayStatus('يجري تحميل المصادر وتجهيز المعاينة…');
 const timer=setTimeout(()=>task.abort(),65_000);
 try{
  const r=await compose(s,first,last,arabic,ids,task.signal);
  if(version!==rev||pending!==task)return;
  if(!r.arabic&&!r.sources.length){displayStatus('لا نص للآيات المختارة في هذه المصادر.',true);return;}
  current=r;
  printTree($('preview'),r,8);$('preview').classList.remove('hidden');
  for(const id of sourceActions)$(id).disabled=false;
  $('preview-section').classList.add('is-ready');
  displayStatus('الملف جاهز.');$('output-head').tabIndex=-1;$('output-head').focus();
 }catch(e){if(version===rev&&pending===task){resetOutput();displayStatus(task.signal.aborted?'لم يكتمل التحميل. تحقّق من الاتصال وأعد المحاولة.':e.message||'تعذّر تجهيز الملف.',true);}}
 finally{clearTimeout(timer);if(pending===task){pending=undefined;$('prepare').disabled=false;}}
});
$('copy-text').addEventListener('click',copyCurrent);
$('download-text').addEventListener('click',()=>{if(current)save(asTxt(current),cleanedFilename(current)+'.txt');});
$('download-manifest').addEventListener('click',()=>{if(current)save(asManifest(current),cleanedFilename(current)+'_Sources.txt');});
$('print').addEventListener('click',()=>{
 if(!current)return;
 const target=$('print-document');printTree(target,current,Infinity,true);target.classList.add('ready');
 const prior=document.title;document.title=cleanedFilename(current);
 window.addEventListener('afterprint',()=>{document.title=prior;},{once:true});
 requestAnimationFrame(()=>window.print());
});
setRange();paintSources();paintPermissions();
