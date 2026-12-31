'use strict';
'use strict';
const MawridPacks=(()=>{
const schema='mawrid-tafsir-pack-v1', maxFile=96*1024*1024,maxBytes=176*1024*1024,maxSources=8;
const locale=new Map([['source-route-context','سياق من فهرس المصدر'],['user-supplied-context','سياق مضاف محليًا'],['print-context','سياق من الطبعة المطبوعة'],['verified-group','تفسير مجموعة آيات'],['verified-verse','تفسير الآية']]);
const flags=new Map([['verse-title-only','عنوان الآية فقط'],['reference-only','إحالة فقط'],['source-repeat-or-cross-reference','تكرار أو إحالة في المصدر'],['no-print-locator','لا يوجد موضع مطبوع'],['source-hints-unverified','إشارات الآيات غير مؤكدة']]);
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
const str=(x,n=300)=>typeof x==='string'?x.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,n):'';
const https=x=>{try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password?u.href:'';}catch{return '';}};
const inRange=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
function normalize(pack,counts,{publicReview=null}={}){
 if(!record(pack)||pack.schema!==schema||!record(pack.book)||!record(pack.provenance)||!record(pack.chapters))throw new Error('صيغة حزمة التفسير غير معروفة.');
 const b=pack.book,p=pack.provenance, local=!publicReview;
 const title=str(b.title), bookId=(Number.isSafeInteger(b.id)&&b.id>0?String(b.id):str(b.id)), version=str(p.version,80);
 if(!title||!bookId||!version)throw new Error('اسم التفسير أو إصدار الحزمة مفقود.');
 const meta={id:publicReview?.id||'', title, edition:str(b.edition), kind:'tafsir', packLocal:local, packOptIn:true, creditGroup:'portable-pack',
  credit:str(p.attribution)||[str(p.provider)||'ملف محلي',version,title].join(' · '),
  url:https(p.sourceBook)||https(p.source), licenseUrl:local?'':https(publicReview.licenseUrl),
  scope:local?'ملف محلي؛ لم تُراجَع الطبعة أو حقوق النشر.':'طبعة وحقوق مراجعة لهذه الحزمة.'};
 if(publicReview){
  if(str(publicReview.title)!==title||!meta.licenseUrl||!https(publicReview.citation)||!str(publicReview.attribution))
   throw new Error('بيانات الإذن المستقل لا تطابق الحزمة.');
  meta.credit=str(publicReview.attribution);meta.url=https(publicReview.citation);
  if(publicReview.edition)meta.edition=str(publicReview.edition);
 }
 const chapters=Object.create(null);let added=0;
 for(const [key,entries] of Object.entries(pack.chapters)){
  const s=Number(key), count=counts.get(s);
  if(String(s)!==key||!count||!Array.isArray(entries))throw new Error('ترقيم السور في الحزمة غير صالح.');
  if(entries.length>8000)throw new Error('الحزمة تحتوي على مقاطع كثيرة جدًا في سورة واحدة.');
  const out=[];
  for(const x of entries){
   if(!record(x)||!inRange(x.from,1,count)||!inRange(x.to,x.from,count)||!locale.has(x.scope)||
     typeof x.text!=='string'||!x.text.trim()||x.text.length>350000||!Array.isArray(x.sourceAyahs)||
     x.sourceAyahs.length>count||x.sourceAyahs.some(a=>!inRange(a,1,count)))throw new Error('نص أو نطاق غير صالح في السورة '+s+'.');
   // Upstream marks these as known incorrect routes (e.g., book preliminaries
   // erroneously attached to al-Nās). They stay in the pack for audit only.
   if(x.scope==='source-route-context'&&Array.isArray(x.flags)&&x.flags.includes('misrouted-source'))continue;
   let scope=x.scope;
   if(scope==='verified-verse'||scope==='verified-group'){
    if(scope==='verified-verse'&&x.from!==x.to||scope==='verified-group'&&x.from===x.to)throw new Error('حدود غير صالحة لمقطع التفسير.');
    if(local||!publicReview.scopes?.includes(scope))scope='user-supplied-context';
   }
   const loc=record(x.locator)?x.locator:null;
   // These are supplied labels, not a certification that the quoted page was checked.
   const locator=loc?(str(loc.label)||[
    loc.part!=null?'ج '+str(String(loc.part),40):'',
    loc.page!=null?'ص '+str(String(loc.page),40):''
   ].filter(Boolean).join('، ')):'';
   out.push([x.from,x.to,x.text,locator,scope,[...new Set(x.sourceAyahs)].sort((a,b)=>a-b),Array.isArray(x.flags)?[...new Set(x.flags.slice(0,20).filter(f=>flags.has(f)))].map(f=>flags.get(f)):[]]);
   if(++added>50000)throw new Error('الحزمة تتجاوز الحد الأقصى للمقاطع.');
  }
  if(out.length)chapters[key]=out.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 }
 if(!added)throw new Error('لا تحتوي الحزمة على نص تفسير.');
 return {meta,chapters};
}
function qualifier(scope){return locale.get(scope);}
function isGrouped(scope){return scope==='verified-group'||scope==='verified-verse';}
return {schema,maxFile,maxBytes,maxSources,normalize,qualifier,isGrouped};
})();
if(typeof module==='object'&&module.exports)module.exports=MawridPacks;

const $=id=>document.getElementById(id);
const cfg=JSON.parse($('config').textContent);
const sources=new Map(cfg.sources.map(s=>[s.id,s]));
const portableLocal=new Map();
let portableSeq=0, portableSize=0;
const allSources=()=>sources.values();
const portableSourceLabel=s=>s.title+(s.packLocal?' · محلي':'');
async function readPortable(file,limit){
 if(file.size>limit)throw new Error('يتجاوز الملف الحد الأقصى المسموح به.');
 if(!/\.gz$/i.test(file.name||''))return {text:await file.text(),size:file.size};
 if(typeof DecompressionStream!=='function')throw new Error('هذا المتصفح لا يدعم ضغط GZIP. استعمل نسخة JSON غير مضغوطة.');
 const stream=file.stream().pipeThrough(new DecompressionStream('gzip')),reader=stream.getReader();
 const decoder=new TextDecoder('utf-8',{fatal:true}), chunks=[];
 let total=0;
 try{
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   total+=value.byteLength;
   if(total>limit)throw new Error('يتجاوز حجم الملف بعد فك الضغط الحد المسموح به.');
   chunks.push(decoder.decode(value,{stream:true}));
  }
  chunks.push(decoder.decode());
  return {text:chunks.join(''),size:total};
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
function setupPortable(){
 const area=node('details',null,'small'),trigger=node('summary','حزم التفسير المحلية');
 const note=node('p','اختر ملفات حزم التفسير بصيغة JSON أو JSON.GZ. تبقى في هذه الصفحة فقط ولا تُرفع أو تُحفَظ. إغلاق الصفحة يزيلها.');
 const pick=node('input');pick.type='file';pick.accept='.json,.json.gz,application/json,application/gzip';pick.multiple=true;pick.id='tafsir-local-files';pick.autocomplete='off';
 const pickLabel=node('label','ملفات الحزم ');pickLabel.htmlFor=pick.id;pickLabel.append(pick);
 const remove=node('button','إزالة الحزم المحلية');remove.type='button';remove.id='tafsir-local-clear';remove.disabled=true;
 const status=node('p','');status.id='tafsir-local-status';status.setAttribute('role','status');
 const filter=node('input');filter.type='search';filter.id='tafsir-local-filter';filter.placeholder='بحث في أسماء التفاسير';
 const filterLabel=node('label','بحث ');filterLabel.htmlFor=filter.id;filterLabel.append(filter);filterLabel.hidden=true;
 area.append(trigger,note,pickLabel,' ',remove,status,filterLabel);
 $('form').before(area);
 pick.addEventListener('change',async()=>{
  pick.disabled=true;remove.disabled=true;
  try{
   const files=Array.from(pick.files||[]), errors=[];let ok=0;
   const counts=new Map(cfg.surahs.map(s=>[s.number,s.count]));
   if(files.length>MawridPacks.maxSources)throw new Error('اختر ثماني حزم أو أقل.');
   for(const f of files){
    if(portableLocal.size>=MawridPacks.maxSources||f.size>MawridPacks.maxFile||portableSize+f.size>MawridPacks.maxBytes){
     errors.push('تجاوز الحد الأقصى للحزم أو حجم الملفات.');continue;
    }
    try{
     const input=await readPortable(f,Math.min(MawridPacks.maxFile,MawridPacks.maxBytes-portableSize));
     const pack=MawridPacks.normalize(JSON.parse(input.text),counts);
     const id='local-pack-'+(++portableSeq);
     pack.meta.id=id;portableSize+=input.size;portableLocal.set(id,pack.chapters);sources.set(id,pack.meta);ok++;
    }catch(e){errors.push(e instanceof SyntaxError?'ملف JSON غير صالح.':e.message);}
   }
   filterLabel.hidden=portableLocal.size===0;
   if(ok){paintSources();paintPermissions();invalidate();}
   status.textContent=[ok?'أضيفت '+ok+' من الحزم. اختر ما تريد منها.':'',...new Set(errors)].filter(Boolean).join(' ');
  }catch(e){status.textContent=e.message;}
  finally{pick.value='';pick.disabled=false;remove.disabled=portableLocal.size===0;}
 });
 remove.addEventListener('click',()=>{
  for(const id of portableLocal.keys()){sources.delete(id);marked.delete(id);}
  portableLocal.clear();portableSize=0;filter.value='';filterLabel.hidden=true;remove.disabled=true;
  paintSources();paintPermissions();invalidate();status.textContent='أزيلت الحزم المحلية.';
 });
 filter.addEventListener('input',paintSources);
}

const surahs=new Map(cfg.surahs.map(s=>[s.number,s]));
const marked=new Set(cfg.sources.filter(s=>!s.packOptIn).map(s=>s.id));
const cache=new Map();
let current=null, rev=0, pending;
const sourceActions=['copy-text','download-text','print'];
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
// This is a reading label only; edition metadata and quoted material are immutable.
const sourceTitle=s=>s.id==='makki'?s.title.replace('مكّي','مكي'):s.title;
function makeChoice(s,parent){
 const label=node('label',null,'choice'), box=node('input');box.type='checkbox';box.value=s.id;box.checked=marked.has(s.id);box.id='select-'+s.id;
 box.addEventListener('change',()=>{box.checked?marked.add(s.id):marked.delete(s.id);invalidate();});
 const words=node('span',s.packLocal?portableSourceLabel(s):sourceTitle(s));if(isTranslation(s)){words.lang='en';words.dir='ltr';}
 label.append(box,words);parent.append(label);
}
function paintSources(){
 const tafsir=$('choices'), translations=$('translation-choice');
 tafsir.replaceChildren();translations.replaceChildren();
 const query=($('tafsir-local-filter')?.value||'').trim().normalize('NFKC').toLocaleLowerCase();
 for(const s of allSources()){
  if(query&&!isTranslation(s)&&!s.title.normalize('NFKC').toLocaleLowerCase().includes(query))continue;
  makeChoice(s,isTranslation(s)?translations:tafsir);
 }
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
 if(portableLocal.has(id))return portableLocal.get(id)[surah]||[];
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
 const rows=await decodePack(bytes,surah,signal);
 cache.set(id,{surah,rows});
 return rows;
}
function decodePack(bytes,surah,signal){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const worker=new Worker(cfg.decoderWorker);
  const finish=(fn,value)=>{worker.terminate();signal.removeEventListener('abort',abort);fn(value);};
  const abort=()=>finish(reject,signal.reason);
  signal.addEventListener('abort',abort,{once:true});
  worker.onmessage=({data})=>{
   if(Array.isArray(data?.rows))finish(resolve,data.rows);
   else finish(reject,new Error('تعذّر فتح نص المصدر في هذا المتصفح.'));
  };
  worker.onerror=()=>finish(reject,new Error('تعذّر فتح نص المصدر في هذا المتصفح.'));
  worker.postMessage({bytes:bytes.buffer,surah},[bytes.buffer]);
 });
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
  for(const [a,b,text,extra,scope,hints,flags] of await fromPack(id,s.number,signal)){
   if(a>last||b<first)continue;
   passes.push({a,b,text,locator:isTranslation(source)?'':extra||'',notes:isTranslation(source)?extra||'':'',scope:source.creditGroup==='portable-pack'?scope:null,hints,flags});
  }
  passes.sort((a,b)=>a.a-b.a||a.b-b.b);
  if(passes.length)found.push({source,passes});
 }
 return {surah:s,first,last,rows,sources:found,arabic,translations:found.filter(x=>isTranslation(x.source)),
  commentaries:found.filter(x=>!isTranslation(x.source))};
}

function cleanedFilename(r){
 const name=(r.surah.fileName||r.surah.translit||String(r.surah.number)).normalize('NFKD').replace(/\p{M}/gu,'').replace(/['’ʻʿʾ]/gu,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'');
 return (name||'Surah-'+r.surah.number)+'_'+r.first+(r.first===r.last?'':'-'+r.last);
}
function rangeTitle(r){return 'سورة '+r.surah.name+(r.first===r.last?' | الآية '+r.first:' | الآيات من '+r.first+' إلى '+r.last);}
function sourceMeta(x){return [x.source.edition,x.source.credit,x.source.scope].filter(Boolean).join(' · ');}
function publicationCredit(source){
 // QuranEnc requires naming the publisher, source and version. Unlike the
 // Creative Commons witnesses below, it does not require an export hyperlink.
 if(source.creditGroup==='quranenc')return {text:`${source.publisher} · QuranEnc.com · v${source.version}`,en:true};
 if(source.creditGroup==='wikisource')return {text:'ويكي مصدر العربية، مراجعة 21928 · مختارات بتنسيق منقّح · CC BY-SA 4.0',url:source.url,license:source.licenseUrl};
 if(source.creditGroup==='portable-pack')return {text:source.credit+(source.packLocal?' · حزمة محلية غير مراجعة للنشر':''),url:source.url,license:source.licenseUrl};
 if(source.creditGroup==='tafsircenter')return {text:'مركز تفسير للدراسات القرآنية · مختارات · CC BY 4.0',url:'https://tafsir.net',license:'https://creativecommons.org/licenses/by/4.0/'};
 return null;
}
function creditText(source){
 const credit=publicationCredit(source);
 if(!credit)return '';
 return credit.text+((credit.license||source.creditGroup==='portable-pack')&&credit.url?' · '+credit.url:'')+(credit.license?' · '+credit.license:'');
}
function appendPrintCredit(target,source){
 const credit=publicationCredit(source);if(!credit)return;
 const el=node('p',null,'small source-publication');
 if(credit.en){el.dir='ltr';el.lang='en';}
 el.append(credit.url?safeLink(credit.url,credit.text):credit.text);
 if(credit.license)el.append(' · ',safeLink(credit.license,'الرخصة'));
 target.append(el);
}
// TXT and the clipboard share a document, not a transcription of the interface.
// Each source owns its entries. In particular a range from the edition must not
// be split or relabelled as though there were a separate comment for each verse.
const noteHeading='Translation notes';
function reference(r,p){return label(r.surah.number,p.a,p.b);}
function packHeading(p){return MawridPacks.qualifier(p.scope)||'';}
function packHints(p){return p.hints?.length?'إشارات الفهرس (ليست حدود التفسير): '+p.hints.join('، '):'';}
function packFlags(p){return p.flags?.length?p.flags.join(' · '):'';}
function packLocatorLabel(p){return p.scope&&!MawridPacks.isGrouped(p.scope)?'الموضع بحسب المصدر: ':'الموضع: ';}
function asTxt(r){
 const lines=['# '+rangeTitle(r)];
 const heading=(level,title)=>lines.push('','#'.repeat(level)+' '+title);
 const verse=(ref,level=4)=>heading(level,'['+ref+']');
 const book=(source,title)=>{
  heading(3,title);const credit=creditText(source);if(credit)lines.push(credit);
 };
 if(r.translations.length){
  heading(2,'ترجمات معاني الآيات');
  for(const {source,passes} of r.translations){
   book(source,source.translator||sourceTitle(source));
   for(const p of passes){
    verse(reference(r,p));lines.push(p.text);
    if(p.notes)lines.push('',noteHeading+':',p.notes);
   }
  }
 }
 if(r.arabic){
  heading(2,'نص الآيات');lines.push(cfg.quranNotice);
  for(const [v,t] of r.rows){verse(label(r.surah.number,v),3);lines.push(t);}
 }
 if(r.commentaries.length)heading(2,'التفسير');
 for(const {source,passes} of r.commentaries){
  book(source,sourceTitle(source));
  for(const p of passes){
   if(p.scope){
    heading(4,packHeading(p)+' | '+(MawridPacks.isGrouped(p.scope)?'':'اختيار ')+'['+reference(r,p)+']');
    if(packHints(p))lines.push(packHints(p));
    if(packFlags(p))lines.push(packFlags(p));
   }else verse(reference(r,p));
   if(p.locator)lines.push(packLocatorLabel(p)+p.locator);
   lines.push('',p.text);
  }
 }
 return lines.join('\n')+'\n';
}
function section(head,level=3){const s=node('section',null,'section');s.append(node('h'+level,head,level===2?'source-name':''));return s;}
function rangeMeta(r,p,level){
 const h=node('h'+level,null,'source-locator');
 if(p.scope)h.append(node('span',packHeading(p)+(MawridPacks.isGrouped(p.scope)?'':' · اختيار '),'folio'));
 h.append(nb(reference(r,p)));
 const detail=p.scope&&p.locator?packLocatorLabel(p)+p.locator:p.locator;
 if(detail){const locator=node('span',detail,'folio');locator.lang='ar';h.append(locator);}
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
   const e=section(source.translator||sourceTitle(source),print?3:4);e.classList.add('translation-source');e.dataset.source=source.id;
   e.firstChild.lang='en';e.firstChild.dir='ltr';
   if(print)appendPrintCredit(e,source);
   const list=node('ol',null,'verse-grid');list.dir='ltr';list.lang='en';
   for(const p of passes.slice(0,lim)){
    const line=node('li',null,'translation-pass'), v=node('div',null,'translation-body');
    v.append(node('p',p.text));
    if(p.notes){
     const n=node('div',null,'translator-notes');
     n.append(node('div',noteHeading,'translator-notes-title'),node('p',p.notes,'small muted translation-note'));
     v.append(n);
    }
    const ref=node(print?'h4':'h5',null,'verse-reference');ref.append(nb(reference(r,p)));
    line.append(ref,v);list.append(line);
   }
   e.append(list);group.append(e);
  }
  target.append(group);
 }
 if(r.arabic){
  const q=section('نص الآيات',print?2:3), list=node('ol',null,'verse-grid');q.id=print?'print-ayahs':'preview-ayahs';
  if(print){const n=node('p',cfg.quranNotice,'notes-pre small source-publication');n.dir='ltr';n.lang='en';q.append(n);}
  for(const [v,t] of r.rows.slice(0,lim)){
   const row=node('li'), h=node(print?'h3':'h4',null,'verse-reference');h.append(nb(label(r.surah.number,v)));
   row.append(h,node('span',t,'verse-body'));list.append(row);
  }
  q.append(list);target.append(q);
 }
 function addSource(group,x){
  const b=section(sourceTitle(x.source),print?3:4);
  b.dataset.source=x.source.id;
  if(print||x.source.creditGroup==='portable-pack')appendPrintCredit(b,x.source);
  for(const p of x.passes.slice(0,lim)){
   const row=node('div',null,'passage');
   row.append(rangeMeta(r,p,print?4:5));
   if(p.scope){
    row.dataset.scope=p.scope;
    if(packHints(p))row.append(node('p',packHints(p),'small'));
    if(packFlags(p))row.append(node('p',packFlags(p),'small'));
   }
   row.append(node('p',p.text,'text-block'));b.append(row);
  }
  group.append(b);
 }
 if(r.commentaries.length){
  const commentary=section('التفسير',print?2:3);commentary.id=print?'print-commentary':'preview-commentary';
  for(const x of r.commentaries)addSource(commentary,x);
  target.append(commentary);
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
 const known=$('permission-known');known.replaceChildren();
 const q=node('p',null,'small');q.append('نص المصحف: ',safeLink('https://tanzil.net/docs/text_license','مشروع تنزيل، نسخة 1.1'));known.append(q);
 for(const s of allSources()){
  const e=node('article',null,'lic-item');e.append(node('h3',sourceTitle(s)),node('p',sourceMeta({source:s}),'meta'));
  const links=node('p',null,'lic-links small');
  if(s.url)links.append(safeLink(s.url,'المصدر'));
  if(s.licenseUrl)links.append(safeLink(s.licenseUrl,'الرخصة أو شروط الاستخدام'));
  if(s.notice)e.append(node('p',s.notice,'small en notes-pre'));
  e.append(links);known.append(e);
 }
}
for(const s of cfg.surahs){const opt=node('option',s.number+' · '+s.name);opt.value=String(s.number);$('surah').append(opt);}
$('surah').value='5';
$('version-label').textContent='Mawrid · '+cfg.releaseVersion;
$('settings-jump').addEventListener('click',e=>{e.preventDefault();$('settings').showModal();});
$('close-settings').addEventListener('click',()=>$('settings').close());
$('settings').addEventListener('close',()=>{
 // Native close normally restores the opener. Its queued event can arrive
 // after the reader has already moved into a range field; never steal that focus.
 const active=document.activeElement;
 if(active===document.body||$('settings').contains(active))$('settings-jump').focus({preventScroll:true});
});
$('surah').addEventListener('change',()=>setRange(true));
$('first').addEventListener('input',invalidate);
$('last').addEventListener('input',invalidate);
$('export-arabic').addEventListener('change',invalidate);
$('all').addEventListener('click',()=>{for(const s of allSources())if(!isTranslation(s))marked.add(s.id);paintSources();invalidate();});
$('clear').addEventListener('click',()=>{for(const s of allSources())if(!isTranslation(s))marked.delete(s.id);paintSources();invalidate();});
$('form').addEventListener('submit',async e=>{
 e.preventDefault();if(pending)return;
 const s=surahs.get(Number($('surah').value)), first=number($('first').value), last=number($('last').value);
 if(first===null||first<1||first>s.count){displayStatus('اكتب رقم الآية الأولى من 1 إلى '+s.count+'.',true);$('first').focus();return;}
 if(last===null||last<first||last>s.count){displayStatus('اكتب رقم الآية الأخيرة من '+first+' إلى '+s.count+'.',true);$('last').focus();return;}
 const arabic=$('export-arabic').checked;
 const ids=[...allSources()].map(q=>q.id).filter(id=>marked.has(id));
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
$('print').addEventListener('click',()=>{
 if(!current)return;
 const target=$('print-document');printTree(target,current,Infinity,true);target.classList.add('ready');
 const prior=document.title;document.title=cleanedFilename(current);
 window.addEventListener('afterprint',()=>{document.title=prior;},{once:true});
 requestAnimationFrame(()=>window.print());
});
setupPortable();setRange();paintSources();paintPermissions();


// Public Mushaf reader. Only the existing publication-reviewed data is read.
// The older source picker remains available, but is not an extra step for readers.
(()=>{
 if(new URLSearchParams(location.search).get('view')==='classic')return;
 const form=$('form'), preview=$('preview-section'), portable=$('tafsir-local-files')?.closest('details');
 for(const el of [form,preview])if(el)el.hidden=true;
 if(portable){$('settings').insertBefore(portable,$('permission-known'));const info=portable.querySelector('p');if(info)info.textContent='استورد حزم التفسير بصيغة JSON أو JSON.GZ من جهازك. تُضاف إلى التنزيل تلقائيًا، ولا تُرفع إلى الإنترنت.';}
 const intro=document.querySelector('.hero');if(intro)intro.hidden=true;
 const main=node('section',null,'reader-picker');main.id='mushaf';
 const heading=node('h1','اختر الآيات');const hint=node('p','انقر الآيات في المصحف، ثم نزّل تفسيرها في ملف نصي.','picker-help');
 const nav=node('div',null,'reader-controls');
 const sl=node('select');sl.id='mushaf-surah';sl.setAttribute('aria-label','السورة');
 for(const s of surahs.values()){const o=node('option',s.number+' · '+s.name);o.value=s.number;sl.append(o);}
 sl.value='5';const field=node('input');field.type='search';field.id='mushaf-query';field.placeholder='٢٤،٢٦ أو كلمات من الآية';field.setAttribute('aria-label','ابحث في السورة أو اكتب أرقام الآيات');
 function button(title,id){const b=node('button',title);b.type='button';b.id=id;return b;}
 const apply=button('تحديد','mushaf-apply');nav.append(sl,field,apply);
 const result=node('p',null,'picker-status');result.id='mushaf-status';result.setAttribute('role','status');
 const results=node('div',null,'reader-hits');results.hidden=true;
 const pages=node('article',null,'mushaf-sheet');pages.id='mushaf-page';pages.setAttribute('aria-label','آيات السورة');
 const pageNav=node('div',null,'reader-pages');const prev=button('السابق','mushaf-prev'),next=button('التالي','mushaf-next'),pos=node('span');
 pageNav.append(prev,pos,next);
 const actions=node('div',null,'reader-actions');const summary=node('span');
 const all=button('كل السورة','mushaf-all'), clear=button('مسح التحديد','mushaf-clear'),down=button('تنزيل التفسير','mushaf-txt');down.className='primary';
 actions.append(summary,all,clear,down);main.append(heading,hint,nav,results,result,pages,pageNav,actions);form.before(main);
 const classic=node('a','طريقة العرض السابقة');const u=new URL(location.href);u.searchParams.set('view','classic');classic.href=u.href;$('settings').append(classic);
 const selected=new Map(),qcache=new Map();let cursor=0,rows=[],loadId=0,loading=null,exp=null,ready=false;
 const ps=12, fmt=x=>Number(x).toLocaleString('ar-EG',{useGrouping:false});
 const sn=()=>Number(sl.value), choices=()=>{if(!selected.has(sn()))selected.set(sn(),new Set());return selected.get(sn());};
 function normal(t){return String(t).normalize('NFKD').replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/[^\u0621-\u064a0-9 ]/g,'').replace(/\s+/g,' ').trim();}
 const ranges=x=>{const ints=[];for(const a of [...x].sort((a,b)=>a-b)){const z=ints.at(-1);if(z&&a===z[1]+1)z[1]=a;else ints.push([a,a]);}return ints;};
 function controls(){const n=[...selected.values()].reduce((k,set)=>k+set.size,0);
   summary.textContent=n?'الآيات المحددة: '+fmt(n):'لم تُحدّد آيات';clear.disabled=!n||!!exp;down.disabled=!n||!!exp||!ready;
   all.disabled=!ready||!!exp;field.disabled=sl.disabled=apply.disabled=!!exp;prev.disabled=!ready||cursor===0;next.disabled=!ready||cursor+ps>=rows.length;}
 function paint(){pages.replaceChildren();const set=choices(),s=surahs.get(sn());
   const title=node('h2','سورة '+s.name);pages.append(title);for(let k=cursor;k<Math.min(cursor+ps,rows.length);k++){
    const b=button('','ayah-'+(k+1));b.className='mushaf-ayah';b.setAttribute('aria-pressed',String(set.has(k+1)));b.disabled=!!exp;
    b.append(document.createTextNode(rows[k]+' '),node('span',fmt(k+1),'ayah-index'));b.addEventListener('click',()=>{set.has(k+1)?set.delete(k+1):set.add(k+1);b.setAttribute('aria-pressed',String(set.has(k+1)));controls();});pages.append(b,document.createTextNode(' '));}
   pos.textContent=ready?fmt(cursor+1)+' – '+fmt(Math.min(cursor+ps,rows.length))+' / '+fmt(rows.length):'';controls();}
 async function load(){const id=++loadId,s=sn();loading?.abort();loading=new AbortController();const sg=loading.signal;cursor=0;rows=[];ready=false;field.value='';results.hidden=true;result.textContent='جارٍ فتح السورة…';paint();
  try{let q=qcache.get(s);if(!q){q=await fromPack('quran',s,sg);if(sg.aborted)return;qcache.set(s,q);}
   if(id!==loadId)return;if(q.length!==surahs.get(s).count)throw Error('لم يكتمل نص السورة.');
   rows=q;ready=true;result.textContent='';paint();}
  catch(e){if(id===loadId&&!sg.aborted)result.textContent='تعذّر فتح السورة. اخترها مجددًا أو حدّث الصفحة.';}}
 function numberList(v){v=digits(v).replace(/\s+/g,'');if(!v||!/^\d+(?:[-–]\d+)?(?:[,،]\d+(?:[-–]\d+)?)*$/.test(v))return null;
  const out=new Set();for(const x of v.split(/[,،]/)){const [a,bb]=x.split(/[-–]/).map(Number),b=bb??a;if(a<1||b>rows.length||a>b)return null;for(let i=a;i<=b;i++)out.add(i);}return out;}
 function search(){if(!ready||exp)return;results.replaceChildren();results.hidden=true;const v=field.value.trim();if(!v)return;
  if(/^[\d٠-٩۰-۹\s,،–-]+$/.test(v)){const nums=numberList(v);if(!nums){result.textContent='تحقّق من أرقام الآيات ومن ترتيب النطاق.';return;}
   const set=choices();for(const a of nums)set.add(a);cursor=Math.floor((Math.min(...nums)-1)/ps)*ps;result.textContent='تمّ التحديد.';paint();return;}
  const n=normal(v);const hits=n?rows.map((q,i)=>(normal(q).includes(n)||normal(q.replace(/ٰ/g,'ا')).includes(n))?i+1:0).filter(Boolean):[];result.textContent=hits.length?'نتائج البحث: '+fmt(hits.length):'لا توجد آية مطابقة في هذه السورة.';
  for(const a of hits){const b=button(fmt(a)+' · '+rows[a-1],'hit-'+a);b.addEventListener('click',()=>{choices().add(a);cursor=Math.floor((a-1)/ps)*ps;paint();results.hidden=true;$('ayah-'+a)?.focus();});results.append(b);}results.hidden=!hits.length;}
 prev.onclick=()=>{cursor=Math.max(0,cursor-ps);paint();};next.onclick=()=>{if(cursor+ps<rows.length)cursor+=ps;paint();};
 apply.onclick=search;field.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();search();}};
 field.oninput=()=>{results.hidden=true;result.textContent='';};
 sl.onchange=load;all.onclick=()=>{for(let i=1;i<=rows.length;i++)choices().add(i);paint();};clear.onclick=()=>{selected.clear();result.textContent='';paint();};
 down.onclick=async()=>{if(exp||!ready)return;const sg=(exp=new AbortController()).signal;paint();result.textContent='جارٍ تجهيز التفسير…';
  try{const ids=[...allSources()].map(x=>x.id);const chunks=[],names=[];
    for(const [s,set] of [...selected.entries()].filter(e=>e[1].size).sort((a,b)=>a[0]-b[0])){const sgName=surahs.get(s),rs=ranges(set),first=rs[0][0],last=rs.at(-1)[1];
      const r=await compose(sgName,first,last,true,ids,sg);
      const label=rs.map(([a,b])=>a===b?fmt(a):fmt(a)+'–'+fmt(b)).join('، ');
      const matches=p=>rs.some(([a,b])=>p.a<=b&&p.b>=a);
      const lines=['سورة '+sgName.name+' | '+label,'',...r.rows.filter(x=>set.has(x[0])).map(([a,t])=>t+' ﴿'+fmt(a)+'﴾')],credits=new Set([cfg.quranNotice]);
      for(const {source,passes} of r.sources){const kept=passes.filter(matches);if(!kept.length)continue;
        lines.push('',sourceTitle(source));const credit=creditText(source);if(credit)credits.add(credit);
        const seen=new Set();for(const p of kept){const key=JSON.stringify([p.a,p.b,p.text,p.notes,p.scope]);if(seen.has(key))continue;seen.add(key);
         if(p.scope&&!MawridPacks.isGrouped(p.scope))lines.push(packHeading(p));lines.push('['+reference(r,p)+']',p.text);if(p.notes)lines.push(p.notes);}
      }
      if(credits.size)lines.push('','المصادر وحقوق النصوص',...[...credits].filter(Boolean));chunks.push(lines.join('\n'));names.push(s+'_'+(first===last?first:first+'-'+last));
    }
    if(chunks.length){save('\uFEFF'+chunks.join('\n\n────────\n\n')+'\n',(names.length===1?'Mawrid-'+names[0]:'Mawrid-selected-verses')+'.txt');result.textContent='تمّ تنزيل الملف.';}}
  catch(e){result.textContent='لم يكتمل التنزيل. '+(e.message||'أعد المحاولة.');}
  finally{exp=null;paint();}};
 load();
})();
