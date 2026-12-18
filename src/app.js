'use strict';
const $=id=>document.getElementById(id);
const cfg=JSON.parse($('config').textContent);
const map=new Map(cfg.sources.map(s=>[s.id,s]));
const surahs=new Map(cfg.surahs.map(s=>[s.number,s]));
const imported=new Map(), cache=new Map(), marked=new Set();
const APP_VERSION=cfg.releaseVersion, BACKUP_FORMAT='tafsir-atlas-backup/2', PREF_KEY='tafsir-atlas/preferences/1';
$('version-label').textContent='Mawrid · '+APP_VERSION;
let current=null, rev=0, busy=false, loadingImport=false, ready=false, checkingUpdate=false, storageAvailable=true, additions=[];
const nb=x=>{const s=document.createElement('bdi');s.className='passage-no';s.dir='ltr';s.textContent=x;return s};
const node=(tag,value,cls)=>{const e=document.createElement(tag);if(value!==null&&value!==undefined)e.textContent=value;if(cls)e.className=cls;return e};
function safeLink(url,title){
 const a=node('a',title||url);try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password)throw 0;a.href=u.href;a.target='_blank';a.rel='noreferrer noopener'}catch{return node('span',title||url)}
 return a;
}
function displayStatus(message,error=false,target=$('status')){
 target.textContent=message;target.classList.toggle('error',error);
}
function invalidate(message='تغيّر الاختيار. جهّز الملف مرة أخرى.'){
 rev++;
 const has=current!==null;
 current=null;
 $('preview').classList.add('hidden');
 $('print-document').classList.remove('ready');
 $('print-document').replaceChildren();
 for(const id of ['copy-text','download-text','print','download-manifest'])$(id).disabled=true;
 paintSelection();
 displayStatus('',false,$('copy-feedback'));
 $('preview-section').classList.remove('is-ready');
 if(has) displayStatus(message);
}
function sampleFile(){
 const s=map.get($('import-source').value);
 if(!s)return;
 const f=s.kind==='translation' ? {schema:AtlasTranslators.id,source_id:s.id,title:s.custom?'اسم المترجم':s.translator||s.title,edition:'اكتب اسم الطبعة',source_url:'',verses:[{surah:103,verse:1,text:'Replace this sample with your permitted English verse translation.'}]} :
 {schema:'tafsir-source-pack/1',source_id:s.id,title:s.title,edition:'اسم الناشر والطبعة',passages:[{surah:103,first:1,last:3,locator:'ج 1، ص 12',text:'ضع هنا النص الحرفي من نسختك. هذا مثال للصيغة فقط.'}]};
 save(JSON.stringify(f,null,2)+'\n',s.kind==='translation'?'translation-import-example.json':'tafsir-import-example.json','application/json;charset=utf-8');
}
function save(contents,name,mime){
 const url=URL.createObjectURL(new Blob([contents],{type:mime}));
 const a=node('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function digits(v){return String(v).trim().replace(/[٠-٩]/g,x=>String(x.charCodeAt(0)-1632)).replace(/[۰-۹]/g,x=>String(x.charCodeAt(0)-1776))}
function number(v){const x=digits(v);return /^[0-9]{1,3}$/.test(x)?Number(x):null}
function displayTitle(s){const group=imported.get(s.id);return s.custom&&group?.length?group[0].title:s.title;}
function selected(s){return !s.placeholder&&!s.legacy&&(s.kind==='translation'||!!s.reference||!!$('data-'+s.id)||imported.has(s.id))}
function makeChoice(s,parent){
 const label=node('label',null,'choice'), box=node('input');box.type='checkbox';box.value=s.id;box.checked=marked.has(s.id);box.id='select-'+s.id;
 box.disabled=!!s.placeholder;
 box.addEventListener('change',()=>{box.checked?marked.add(s.id):marked.delete(s.id);invalidate();persistPreferences()});label.append(box);
 const words=node('span',displayTitle(s));const sub=imported.has(s.id)?'من ملفاتك':(s.badge||(s.reference?'إحالات وروابط':s.kind==='translation'&&!$('data-'+s.id)?'يمكن فتح نسخة محلية':'متاح دون اتصال'));
 if(s.kind==='translation'){words.lang='en';words.dir='ltr';}
 label.append(words);const meta=node('small',sub,'choice-meta');meta.dir='rtl';label.append(meta);parent.append(label);
}
function paintSources(){
 const choices=$('choices'), tr=$('translation-choice'), rf=$('reference-choice'), rp=$('report-choice'), inv=$('inventory'), importMenu=$('import-source');
 for(const parent of [choices,tr,rf,rp,inv])parent.replaceChildren();
 const old=importMenu.value;importMenu.replaceChildren();
 for(const s of cfg.sources){
   if(s.legacy)continue;
   if(s.kind==='translation')makeChoice(s,tr);
   else if(selected(s)){
      makeChoice(s,s.kind==='reports'?rp:s.reference?rf:choices);
   }else{
      const li=node('li'), title=s.url?safeLink(s.url,s.title):node('strong',s.title);
      li.append(title,document.createTextNode(' — '+(s.note||'يتطلب نصًا محليًا.')));for(const item of s.researchLinks||[])li.append(document.createTextNode(' · '),safeLink(item.url,item.title));
      inv.append(li);
   }
   if(!s.placeholder){const opt=node('option',s.title);opt.value=s.id;importMenu.append(opt);}
 }
 if(map.has(old)&&!map.get(old).placeholder&&!map.get(old).legacy)importMenu.value=old;
 $('other').classList.toggle('hidden',!inv.children.length);
 paintImportChoice();paintSelection();
}
function paintSelection(){
 const total=marked.size;
 $('selection-count').textContent=total?'المصادر المختارة: '+total:'لم تختر مصدرًا بعد.';
 const s=surahs.get(Number($('surah').value));
 const a=number($('first').value), b=number($('last').value);
 const summary=$('range-summary');
 if(s&&a&&b&&a<=b&&b<=s.count){
  const order=node('bdi',a===b?String(a):a+'–'+b);
  order.dir='ltr';summary.replaceChildren(s.name+' · ',order);
 }else summary.textContent='حدّد الآيات';
}
function paintImportChoice(){
 const s=map.get($('import-source').value), translation=s?.kind==='translation';
 $('remove-import').disabled=!imported.has(s?.id);
 $('import-translation-details').hidden=!translation;
 $('translation-import-help').hidden=!translation;
 $('local-translator-input').hidden=!s?.custom;
 $('import-file').accept=translation?'.json,.txt,.tsv,application/json,text/plain':'.json,application/json';
}
function checkLength(v,max,required=true){
 return typeof v==='string'&&(!required||!!v.trim())&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);
}
function parseImport(js,s){
 if(s.kind==='translation')return AtlasTranslators.normalize(js,s,surahs,checkLength);
 if(!js||!['tafsir-source-pack/1','warraq-tafsir/1'].includes(js.schema)||(js.schema==='tafsir-source-pack/1'&&js.source_id!==s.id)||
    !checkLength(js.title,250)||!checkLength(js.edition,400)||!Array.isArray(js.passages)||!js.passages.length||js.passages.length>12000)
   throw new Error('صيغة الملف أو المصدر لا تطابق الاختيار.');
 // A Warraq pack has no source id; the author/title is kept visible rather than attributed silently.
 const groups={}, keys=new Map();
 for(const p of js.passages){
   if(!p||!Number.isInteger(p.surah)||!Number.isInteger(p.first)||!Number.isInteger(p.last)||
      !surahs.has(p.surah)||p.first<1||p.last<p.first||p.last>surahs.get(p.surah).count||
      !checkLength(p.text,120000)||(p.locator!==undefined&&!checkLength(p.locator,300,false)))
      throw new Error('في الملف نصّ أو رقم آية غير صالح.');
   const key=p.surah+':'+p.first+':'+p.last+':'+(p.locator||'');
   if(keys.has(key)){if(keys.get(key)===p.text)continue;throw new Error('في الملف نصّان مختلفان للمرجع نفسه. ميّز بينهما في خانة المرجع.')}
   keys.set(key,p.text);(groups[p.surah]??=[]).push([p.first,p.last,p.text,p.locator||'']);
 }
 for(const rs of Object.values(groups))rs.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 return {title:js.title,edition:js.edition,groups};
}
const MB=1024*1024;
function localItem(s,name,size,doc){
 if(!checkLength(name,255)||!Number.isSafeInteger(size)||size<1||size>48*MB)throw new Error('اسم الملف أو حجمه غير صالح.');
 return {name,size,doc,...parseImport(doc,s)};
}
function localKey(p){return p.name+'\n'+p.edition}
function packedInputs(mapValue=imported){
 return [...mapValue].map(([id,arr])=>[id,arr.map(p=>({name:p.name,size:p.size,document:p.doc}))]);
}
async function addFiles(){
 const s=map.get($('import-source').value), files=[...$('import-file').files], out=$('import-status');
 if(!files.length){displayStatus('اختر ملفًا من جهازك.',true,out);return;}
 const bytes=files.reduce((n,x)=>n+x.size,0);
 if(loadingImport||!ready)return;
 if(files.length>30||bytes>48*MB||(imported.get(s.id)||[]).reduce((n,x)=>n+x.size,0)+bytes>96*MB){displayStatus('حمّل حتى 30 ملفًا بحجم إجمالي لا يتجاوز 48 ميبيبايت في الدفعة.',true,out);return;}
 loadingImport=true;$('import-now').disabled=true;
 try{
  const next=[];
  for(const f of files){
   let doc;
   if(f.name.toLowerCase().endsWith('.json')&&f.size){
    try{doc=JSON.parse((await f.text()).replace(/^\uFEFF/u,''))}catch{throw new Error('تعذّرت قراءة صيغة JSON: '+f.name)}
   } else if(s.kind==='translation'&&/\.(?:txt|tsv)$/iu.test(f.name)&&f.size){
    doc=AtlasTranslators.fromLines(await f.text(),s,$('translation-edition').value.trim(),$('translation-url').value.trim(),$('translator-name').value.trim());
   } else throw new Error(s.kind==='translation'?'اختر ملف ترجمة JSON أو TXT أو TSV.':'اختر ملف تفسير JSON صالحًا.');
   next.push(localItem(s,f.name,f.size,doc));
  }
  const group=imported.get(s.id)||[], seen=new Set(group.map(localKey));
  if(s.custom&&new Set([...group,...next].map(p=>p.title.trim().toLowerCase())).size>1)throw new Error('تسع الخانة مترجمًا واحدًا. أزل ملفات المترجم السابق أولًا.');
  for(const f of next){const k=localKey(f);if(seen.has(k))throw new Error('الملف محمّل بالفعل: '+f.name);seen.add(k);}
  imported.set(s.id,[...group,...next]);marked.add(s.id);invalidate();paintSources();$('import-file').value='';
  const saved=await persistImports();persistPreferences();
  displayStatus('أضيف '+next.length+' ملف إلى «'+s.title+'».'+(saved?'':' للجلسة الحالية فقط؛ احفظ نسخةً محلية من الإعدادات.'),!saved,out);
 }catch(e){displayStatus(e.message||'لم يمكن تحميل الملف.',true,out);}
 finally{loadingImport=false;$('import-now').disabled=false;}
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
async function fromPack(id,surah){
 const hit=cache.get(id);if(hit?.surah===surah)return hit.rows;
 const el=$('data-'+id);
 if(!el)throw new Error('البيانات غير متاحة لهذا المصدر.');
 if(typeof TextDecoder!=='function')throw new Error('افتح الملف بإصدار حديث من Edge أو Chrome أو Firefox.');
 const encoded=atob(el.textContent.trim()), compressed=new Uint8Array(encoded.length);
 for(let i=0;i<encoded.length;i++)compressed[i]=encoded.charCodeAt(i);
 const dec=globalThis.SourcePackBrotli?.brotliDecode;
 if(typeof dec!=='function')throw new Error('لم يعمل قارئ البيانات المحلي.');
 const bytes=dec(new Int8Array(compressed.buffer,compressed.byteOffset,compressed.byteLength));
 const rows=onlySurah(new TextDecoder('utf-8',{fatal:true}).decode(bytes),surah);cache.set(id,{surah,rows});
 return rows;
}
function setRange(change=false){
 const s=surahs.get(Number($('surah').value));
 $('range-help').textContent='عدد آيات '+s.name+': '+s.count+'.';
 if(change){$('first').value='1';$('last').value=String(s.count);invalidate();}
 paintSelection();
}
function label(s,a,b=a){return s+':'+a+(b!==a?'–'+b:'')}
function gaps(arr){
 const r=[];
 for(const x of arr){const a=r.at(-1);if(a&&a[1]+1===x)a[1]=x;else r.push([x,x]);}
 return r.map(([a,b])=>a===b?String(a):a+'–'+b).join('، ');
}
async function compose(s,first,last){
 const arabic=$('export-arabic').checked, q=arabic?await fromPack('quran',s.number):null, rows=[], sources=[];
 for(let a=first;a<=last;a++){
  const text=q?q[a-1]:null;if(q&&(typeof text!=='string'||!text))throw new Error('تعذّر التحقق من نص الآية '+a+'.');
  rows.push([a,text]);
 }
 for(const source of cfg.sources.filter(x=>marked.has(x.id))){
   const passes=[], covered=new Set(), parts=[];
   if($('data-'+source.id)){
    const found=await fromPack(source.id,s.number);
    parts.push({type:'bundled',edition:source.edition,found});
   }
   for(const p of imported.get(source.id)||[])parts.push({type:'file',edition:p.edition,title:p.title,name:p.name,sourceUrl:p.sourceUrl,found:p.groups[String(s.number)]||[]});
   const localDedup=new Set();
   for(const p of parts){
    for(const entry of p.found){
     const [a,b,text,extra]=entry;
     if(a>last||b<first)continue;
     const record={a,b,text,locator:source.kind==='translation'?'':extra||'',notes:source.kind==='translation'?extra||'':'',part:p};
     const k=JSON.stringify([p.type,p.edition,p.title,a,b,text,record.locator,record.notes]);
     if(localDedup.has(k))continue;localDedup.add(k);
     for(let v=Math.max(a,first);v<=Math.min(b,last);v++)covered.add(v);
     passes.push(record);
    }
   }
   passes.sort((a,b)=>a.a-b.a||a.b-b.b||(a.part.type==='file')-(b.part.type==='file'));
   const refs=source.reference?.lessons[String(s.number)]?.filter(l=>l[0]<=last&&l[1]>=first)||[];
   const index=source.reference?.indices[String(s.number)]||source.reference?.url||null;
   const missing=rows.map(r=>r[0]).filter(x=>!covered.has(x));
   sources.push({source,passes,missing,parts,coveredCount:covered.size,refs,index});
 }
 return {surah:s,first,last,rows,sources,arabic,pack:activePack(),translations:sources.filter(x=>x.source.kind==='translation'),commentaries:sources.filter(x=>x.source.kind==='tafsir'),reports:sources.filter(x=>x.source.kind==='reports'),added:AtlasLocal.matches(additions,activePack(),s.number,first,last,true)};
}
function cleanedFilename(r){
 const name=(r.surah.fileName||r.surah.translit||String(r.surah.number)).normalize('NFKD').replace(/\p{M}/gu,'').replace(/['’ʻʿʾ]/gu,'').replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'');
 return (name||'Surah-'+r.surah.number)+'_'+r.first+(r.first===r.last?'':'-'+r.last);
}
function rangeTitle(r){return 'سورة '+r.surah.name+(r.first===r.last?' | الآية '+r.first:' | الآيات من '+r.first+' إلى '+r.last);}
function sourceMeta(x){return [x.source.edition,x.source.credit,x.source.scope].filter(Boolean).join(' · ');}
function terms(r){
 const used=r.sources.filter(x=>x.passes.some(p=>p.part.type==='bundled')).map(x=>x.source);
 const groups=new Set(used.map(s=>s.creditGroup));
 const notes=[];
 const en=used.filter(x=>x.creditGroup==='quranenc');
 if(en.length)notes.push({name:'QuranEnc.com: '+en.map(s=>s.translator+' — '+s.publisher+', v'+s.version).join('; ')+'.',en:true,url:'https://quranenc.com'});
 if(groups.has('tafsircenter'))notes.push({name:'بيانات مركز تفسير للدراسات القرآنية، CC BY 4.0',url:'https://creativecommons.org/licenses/by/4.0/',uri:true});
 if(groups.has('quranpedia'))notes.push({name:'بيانات الموسوعة القرآنية، نسخة 2026-08-10 (Quranpedia.net)',url:'https://quranpedia.net'});
 if(groups.has('wikisource'))notes.push({name:'مختارات البخاري: مساهمو ويكي مصدر العربية، مراجعة 21928؛ اقتُصرت المواضع ووُحّدت المسافات. CC BY-SA 4.0',url:'https://creativecommons.org/licenses/by-sa/4.0/',uri:true});
 if(r.arabic)notes.push({name:cfg.quranNotice,en:true});
 return notes;
}
function missingLabel(x){
 if(x.index&&!x.passes.length)return x.refs.length?'إحالات للقراءة؛ لا يُنقل نص هذه المواضع.':'لا توجد إحالة متحقّقة لهذه الآيات.';
 if(!x.passes.length)return 'لا نص متاح لهذه الآيات في النسخة المختارة.';
 if(x.missing.length)return 'لا نص متاح للآيات: '+gaps(x.missing)+'.';
 return '';
}
function formatRef(r, a, b, title, locator){
 return '['+label(r.surah.number,a,b)+'] '+(title||'إحالة للقراءة')+(locator?' · '+locator:'');
}
function asTxt(r){
 const s=r.surah.number, lines=[rangeTitle(r)];
 if(r.pack)lines.push(r.pack);
 if(r.arabic){
  lines.push('','نص الآيات');
  for(const [v,t] of r.rows)lines.push('['+label(s,v)+'] '+t);
 }
 if(r.translations.length){
  lines.push('','ترجمات معاني الآيات');
  for(const x of r.translations){
   lines.push('',x.source.translator||displayTitle(x.source));
   const missing=missingLabel(x);if(missing)lines.push(missing);
   for(const p of x.passes){
    lines.push('['+label(s,p.a)+'] '+p.text+(p.part.type==='file'?' — '+p.part.edition:''));
    if(p.notes)lines.push(p.notes);
   }
  }
 }
 function commentary(heading, list){
  if(!list.length)return;
  if(heading)lines.push('',heading);
  for(const x of list){
   lines.push('',x.source.title);
   const missing=missingLabel(x);if(missing)lines.push(missing);
   for(const [a,b,,title,locator] of x.refs)lines.push(formatRef(r,a,b,title,locator));
   for(const p of x.passes){
    const meta=[p.part.type==='file'?p.part.title+' · '+p.part.edition:'',p.locator].filter(Boolean).join(' · ');
    lines.push('','['+label(s,p.a,p.b)+']'+(meta?' '+meta:''),p.text);
   }
  }
 }
 const written=r.added.filter(x=>x.kind==='written'), recordings=r.added.filter(x=>x.kind==='recording');
 if(r.commentaries.length||written.length)lines.push('','التفسير العربي');
 commentary(null,r.commentaries);
 if(written.length){lines.push('','نصوص تفسير أضفتها');for(const x of written)appendLocalText(lines,x,r);}
 commentary('روايات وآثار في التفسير',r.reports);
 if(recordings.length){lines.push('','تفريغ تسجيلات أضفتها');for(const x of recordings)appendLocalText(lines,x,r);}
 const credits=terms(r);if(credits.length)lines.push('','نسبة النصوص',...credits.map(x=>x.name+(x.uri?' · '+x.url:'')));
 return lines.join('\n')+'\n';
}
function asManifest(r){
 const lines=[rangeTitle(r),'بيانات المصادر والأذونات'];
 if(r.pack)lines.push('الحزمة: '+r.pack);
 for(const x of r.sources){
  const s=x.source, hasBundled=x.passes.some(p=>p.part.type==='bundled');
  lines.push('',s.title,sourceMeta(x));
  if(s.url)lines.push('المصدر: '+s.url);
  if(s.licenseUrl)lines.push('حقوق الاستخدام: '+s.licenseUrl);
  if(s.license)lines.push(s.license);
  if(s.notice&&hasBundled)lines.push(s.notice);
  if(x.index)lines.push('الفهرس: '+x.index);
  if(s.reference?.note)lines.push(s.reference.note);
  for(const [a,b,u,t,loc] of x.refs)lines.push(formatRef(r,a,b,t,loc)+' · '+u);
  for(const p of x.parts.filter(p=>p.type==='file')){
   lines.push('نسخة محلية: '+p.title+' · '+p.edition+(p.sourceUrl?' · '+p.sourceUrl:''));
  }
  const missing=missingLabel(x);if(missing)lines.push(missing);
 }
 for(const x of r.added){
  lines.push('',pieceTitle(x),'['+label(x.surah,x.first,x.last)+'] · إضافة محلية');
  if(x.author)lines.push(x.author);
  if(x.source)lines.push(x.source);
  if(x.video)lines.push(x.video);
 }
 if(r.arabic)lines.push('','مشروع تنزيل · https://tanzil.net/docs/text_license',cfg.quranNotice);
 return lines.join('\n')+'\n';
}
function section(head,level=3){const s=node('section',null,'section');s.append(node('h'+level,head,level===2?'source-name':''));return s;}
function rangeMeta(r,p){
 const h=node('p',null,'source-locator');
 h.append(nb(label(r.surah.number,p.a,p.b)));
 const detail=[p.part.type==='file'?p.part.title+' · '+p.part.edition:'',p.locator].filter(Boolean).join(' · ');
 if(detail)h.append(node('span',detail));
 return h;
}
function printTree(target,r,lim=Infinity,print=false){
 target.replaceChildren();
 const head=node(print?'h1':'h2',rangeTitle(r));
 if(!print){head.id='preview-title';head.tabIndex=-1;}
 target.append(head);
 if(r.pack)target.append(node('p',r.pack,'meta'));
 if(!print){
  target.append(node('p','معاينة مختصرة. النسخة المحفوظة تتضمّن كامل النص المتاح.','preview-intro'));
  const groups=[
   ['preview-ayahs','الآيات',r.arabic],
   ['preview-verses','الترجمات',r.translations.length],
   ['preview-commentary','التفسير',r.commentaries.length||r.added.some(x=>x.kind==='written')],
   ['preview-reports','الروايات',r.reports.length],
   ['preview-recording-additions','التفريغ',r.added.some(x=>x.kind==='recording')]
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
 if(r.arabic){
  const q=section('نص الآيات',print?2:3), list=node('ol',null,'verse-grid');q.id=print?'print-ayahs':'preview-ayahs';
  for(const [v,t] of r.rows.slice(0,lim)){
   const row=node('li');row.append(nb(label(r.surah.number,v)),node('span',t,'verse-body'));list.append(row);
  }
  q.append(list);target.append(q);
 }
 if(r.translations.length){
  const group=section('ترجمات معاني الآيات',print?2:3);group.id=print?'print-verses':'preview-verses';
  for(const x of r.translations){
   const {source,passes}=x;
   const e=section(source.translator||displayTitle(source),print?3:4);e.classList.add('translation-source');e.dataset.source=source.id;
   e.firstChild.lang='en';e.firstChild.dir='ltr';
   const missing=missingLabel(x);if(missing)e.append(node('p',missing,'gaps small'));
   const list=node('ol',null,'verse-grid');list.dir='ltr';list.lang='en';
   for(const p of passes.slice(0,lim)){
    const line=node('li',null,'translation-pass'), v=node('div',null,'translation-body');
    v.append(node('p',p.text));
    if(p.notes)v.append(node('p',p.notes,'small muted translation-note'));
    if(p.part.type==='file')v.append(node('p',p.part.edition,'meta'));
    line.append(nb(label(r.surah.number,p.a)),v);list.append(line);
   }
   e.append(list);group.append(e);
  }
  target.append(group);
 }
 function addSource(group,x){
  const b=section(x.source.title,print?3:4), missing=missingLabel(x);
  b.dataset.source=x.source.id;
  if(missing)b.append(node('p',missing,'gaps small'));
  if(x.refs.length){
   const list=node('ul',null,'trail');
   for(const [a,c,u,title,locator] of x.refs){
    const row=node('li');row.append(nb(label(r.surah.number,a,c)),safeLink(u,title||'إحالة للقراءة'));
    if(locator)row.append(node('span',' · '+locator,'muted small'));list.append(row);
   }b.append(list);
  }
  for(const p of x.passes.slice(0,lim)){
   const row=node('div',null,'passage');
   row.append(rangeMeta(r,p),node('p',p.text,'text-block'));b.append(row);
  }
  group.append(b);
 }
 const written=r.added.filter(x=>x.kind==='written'), recordings=r.added.filter(x=>x.kind==='recording');
 if(r.commentaries.length||written.length){
  const arabic=section('التفسير العربي',print?2:3);arabic.id=print?'print-commentary':'preview-commentary';
  for(const x of r.commentaries)addSource(arabic,x);
  if(written.length){
   const own=section('نصوص تفسير أضفتها',print?3:4);own.classList.add('local-page-gap');
   own.id=print?'print-written-additions':'preview-written-additions';
   for(const x of written)appendVisualPiece(own,x,r,lim, true,print?4:5);
   arabic.append(own);
  }
  target.append(arabic);
 }
 if(r.reports.length){
  const reports=section('روايات وآثار في التفسير',print?2:3);reports.id=print?'print-reports':'preview-reports';
  for(const x of r.reports)addSource(reports,x);
  target.append(reports);
 }
 if(recordings.length){
  const media=section('تفريغ تسجيلات أضفتها',print?2:3);media.id=print?'print-recording-additions':'preview-recording-additions';
  for(const x of recordings)appendVisualPiece(media,x,r,lim, true,print?3:4);target.append(media);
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
  const field=node('textarea');field.setAttribute('aria-label','نسخ النص');field.style.cssText='position:fixed;inset-block-start:0;opacity:0;pointer-events:none';field.value=value;document.body.append(field);
  field.focus({preventScroll:true});field.select();let ok;try{ok=document.execCommand('copy');}catch{}finally{field.remove();}
  if(current===chosen)$('copy-text').focus();
  if(!ok){displayStatus('لم يُسمح بالنسخ. يمكنك تنزيل TXT.',true,$('copy-feedback'));return;}
 }
 if(current===chosen)displayStatus('نُسخ النص.',false,$('copy-feedback'));
}
for(const s of cfg.surahs){const opt=node('option',s.number+' · '+s.name);opt.value=String(s.number);$('surah').append(opt);}
$('surah').value='5';
for(const s of cfg.sources)if(s.initial&&selected(s))marked.add(s.id);
function paintPermissions(){
 const check=$('permission-check'), known=$('permission-known');
 const pending=cfg.sources.filter(x=>!x.placeholder&&!x.legacy&&!$('data-'+x.id));
 pending.sort((a,b)=>Number(!cfg.rights[a.id])-Number(!cfg.rights[b.id]));
 for(const s of pending){
  const e=node('article',null,'lic-item'), d=cfg.rights[s.id]||{};
  e.append(node('h4',s.title),node('p',d.status||'لم يُتحقق من إذن التضمين أو التصدير لهذه النسخة.','muted small'));
  e.append(node('p',d.owner||'جهة الحقوق أو ناشر النسخة المقصودة غير متحقق.','small'));
  const group=node('p',null,'lic-links small'), src=d.source||s.url||s.reference?.url;
  if(src)group.append(safeLink(src,'المصدر أو الطبعة'));
  else group.append(node('span','لا يوجد رابط مطابق متحقق لهذه الطبعة.','muted'));
  if(d.other)group.append(safeLink(d.other,d.otherLabel||'نسخة للقراءة'));
  if(d.terms)group.append(safeLink(d.terms,'شروط الاستخدام'));
  if(d.contact)group.append(safeLink(d.contact,'قناة التواصل أو طلب الإذن'));
  e.append(group);
  if(d.ask)e.append(node('p',d.ask,'muted small'));
  check.append(e);
 }
 for(const s of cfg.sources.filter(x=>!!$('data-'+x.id))){
  const e=node('article',null,'lic-item'); e.append(node('h4',s.title),node('p',sourceMeta({source:s}),'meta'));
  const a=node('p',null,'lic-links small');
  if(s.url)a.append(safeLink(s.url,'المصدر'));
  if(s.licenseUrl)a.append(safeLink(s.licenseUrl,'الرخصة أو شروط الاستخدام'));
  e.append(a);known.append(e);
 }
 const q=node('p',null,'small');q.append(node('span','نص المصحف: '),safeLink('https://tanzil.net/','مشروع تنزيل، نسخة 1.1'));known.append(q);
}
$('licence-jump').addEventListener('click',()=>{$('licensing').open=true;});

function prefs(){
 const surah=Number($('surah').value), first=number($('first').value), last=number($('last').value);
 const count=surahs.get(surah)?.count;
 return {surah,first:first&&first<=count?first:1,last:last&&last>=first&&last<=count?last:count,
   selected:[...marked],updateAuto:$('update-auto').checked,arabic:$('export-arabic').checked,pack:activePack(),localFlags:additions.map(x=>[x.id,x.enabled])};
}
function normalizePrefs(p, transfer=false){
 if(!p||!surahs.has(p.surah)||!Number.isInteger(p.first)||!Number.isInteger(p.last)||
   p.first<1||p.last<p.first||p.last>surahs.get(p.surah).count||!Array.isArray(p.selected)||p.selected.length>100)
   throw new Error('الإعدادات في الملف غير صالحة.');
 return {surah:p.surah,first:p.first,last:p.last,
   selected:[...new Set(p.selected.map(key=>key==='abdel-haleem'?'hilali-khan':key).filter(key=>typeof key==='string'&&map.has(key)&&!map.get(key).placeholder&&!map.get(key).legacy))],
   arabic:p.arabic===true,updateAuto:transfer?false:p.updateAuto===true,pack:AtlasLocal.packName(typeof p.pack==='string'?p.pack:''),
   localFlags:Array.isArray(p.localFlags)?p.localFlags.slice(0,100).filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&typeof x[1]==='boolean'):[]};
}
function applyPrefs(good){
 $('surah').value=String(good.surah);$('first').value=String(good.first);$('last').value=String(good.last);setRange();
 marked.clear();for(const key of good.selected)if(selected(map.get(key)))marked.add(key);
 $('update-auto').checked=good.updateAuto;$('export-arabic').checked=good.arabic;$('pack-name').value=good.pack;if(good.pack)$('pack-settings').open=true;
 const flags=new Map(good.localFlags||[]);for(const piece of additions)if(flags.has(piece.id))piece.enabled=flags.get(piece.id);
}
function unavailableStorage(){
 storageAvailable=false;
 displayStatus('تعذّر الحفظ على هذا المتصفح. يمكنك استخدام «حفظ نسخة محلية».',true,$('storage-status'));
}
function prefsMirror(value){
 try{localStorage.setItem(PREF_KEY,JSON.stringify(value));return true;}catch{return false;}
}
function persistPreferences(){
 if(!ready)return;
 const value=prefs();prefsMirror(value);
 if(storageAvailable)return AtlasStore.set('preferences',value).catch(unavailableStorage);
}
async function persistImports(){
 if(!storageAvailable)return false;
 try{await AtlasStore.set('packages',packedInputs());return true;}
 catch{unavailableStorage();return false;}
}
function unpackInputs(rows){
 if(!Array.isArray(rows)||rows.length>map.size)throw new Error('قائمة الملفات في النسخة غير صالحة.');
 const result=new Map();let total=0;
 for(const pair of rows){
  if(!Array.isArray(pair)||pair.length!==2)throw new Error('قائمة الملفات في النسخة غير صالحة.');
  const [key,items]=pair,source=map.get(key);
  if(!source||source.placeholder||result.has(key)||!Array.isArray(items)||items.length>300)throw new Error('مصدر أو مجموعة غير صالحة في النسخة.');
  const group=[], keys=new Set();let bytes=0;
  for(const item of items){
   if(!item||typeof item!=='object')throw new Error('ملف محلي غير صالح.');
   const size=Math.max(item.size,JSON.stringify(item.document??null).length);
   const p=localItem(source,item.name,size,item.document), k=localKey(p);
   if(keys.has(k))throw new Error('نسخ محلية مكررة في الملف.');
   keys.add(k);group.push(p);bytes+=p.size;
  }
  if(source.custom&&new Set(group.map(p=>p.title.trim().toLowerCase())).size>1)throw new Error('تسع الخانة مترجمًا واحدًا. لم تتغيّر ملفاتك.');
  total+=bytes;
  if(bytes>96*MB||total>128*MB)throw new Error('النسخة المحلية أكبر من الحد المتاح للاستعادة.');
  result.set(key,group);
 }
 return result;
}
function useInputs(other){imported.clear();for(const [key,arr] of other)imported.set(key,arr);}
async function restoreBackup(){
 if(loadingImport||!ready)return;
 const input=$('backup-file'), out=$('storage-status'), f=input.files[0];
 if(!f)return;
 if(!f.size||f.size>176*MB){displayStatus('اختر نسخة JSON بحجم لا يتجاوز 176 ميبيبايت.',true,out);return;}
 loadingImport=true;$('restore-backup').disabled=true;
 try{
  const backup=JSON.parse(await f.text());
  if(![BACKUP_FORMAT,'tafsir-atlas-backup/1'].includes(backup?.schema))throw new Error('هذا الملف ليس نسخة احتياطية من مورد.');
  const preference=normalizePrefs(backup.preferences,true), other=unpackInputs(backup.packages), combined=new Map(imported);
  const pulled=AtlasLocal.collect(backup.additions??[],surahs), byId=new Map(additions.map(p=>[p.id,p]));
  for(const piece of pulled){const prior=byId.get(piece.id);if(prior&&JSON.stringify(prior)!==JSON.stringify(piece))throw new Error('توجد إضافة مختلفة بالمعرّف نفسه. لم تتغيّر حزمك.');byId.set(piece.id,piece);}
  const combinedAdditions=AtlasLocal.collect([...byId.values()],surahs);
  for(const [id,items] of other){
   const group=[...(combined.get(id)||[])], keys=new Map(group.map(p=>[localKey(p),p]));
   for(const incoming of items){
    const existing=keys.get(localKey(incoming));
    if(!existing){group.push(incoming);continue;}
    if(JSON.stringify(existing.doc)!==JSON.stringify(incoming.doc))throw new Error('توجد نسختان مختلفتان بالاسم نفسه. لم تتغيّر ملفاتك.');
   }
   if(group.reduce((n,p)=>n+p.size,0)>96*MB)throw new Error('المجموع أكبر من الحد لمصدر واحد. لم تتغيّر ملفاتك.');
   combined.set(id,group);
  }
  // Check bounds again after merging, before making any changes.
  const checked=unpackInputs(packedInputs(combined));
  if(storageAvailable){try{await AtlasStore.restore({prefs:preference,packages:packedInputs(checked),additions:persistedPieces(combinedAdditions)});}catch{unavailableStorage();}}
  additions=combinedAdditions;useInputs(checked);applyPrefs(preference);prefsMirror(preference);invalidate();paintSources();paintAdditions();input.value='';
  displayStatus(storageAvailable?'استُعيدت النسخة. ملفاتك الموجودة محفوظة.':'استُعيدت النسخة لهذه الجلسة فقط.',!storageAvailable,out);
 }catch(e){displayStatus(e.message||'تعذّرت استعادة النسخة.',true,out);}
 finally{loadingImport=false;$('restore-backup').disabled=!input.files.length;}
}
async function checkUpdates(){
 if(!ready||checkingUpdate)return;
 checkingUpdate=true;const out=$('update-status');
 $('update-check').disabled=true;displayStatus('يجري التحقق من الإصدار…',false,out);
 try{
  const result=await AtlasUpdate.check(APP_VERSION);out.replaceChildren();
  const msg={
    new:'إصدار '+result.version+' متاح. نزّل الملف من GitHub وافتحه بنفسك.',
    current:'الإصدار المنشور المتاح ليس أحدث من إصدارك.',
    'private-or-unavailable':'لا يمكن قراءة الإصدارات هنا. افتح GitHub بعد تسجيل الدخول إذا كان المستودع خاصًا.',
    offline:'تعذّر الاتصال بـ GitHub. يمكنك متابعة العمل دون اتصال.',
    unavailable:'تعذّر جلب معلومات التحديث من GitHub الآن.',
    unverified:'رد GitHub لا يطابق إصدارًا مستقرًا من المستودع المعيّن.'
  }[result.kind];
  out.append(node('span',msg));
  const banner=$('update-banner');banner.hidden=result.kind!=='new';banner.replaceChildren();
  if(result.kind==='new')banner.append(node('span','مورد '+result.version+' متاح. '),safeLink(result.url,'افتح صفحة التحديث'));
  if(result.kind==='new'||result.kind==='private-or-unavailable')out.append(document.createTextNode(' '),safeLink(result.url,result.kind==='new'?'افتح صفحة التحديث':'افتح الإصدارات'));
  if(result.digest&&result.kind==='new')out.append(node('p','SHA-256 (GitHub): '+result.digest,'meta en'));
 }finally{checkingUpdate=false;$('update-check').disabled=false;}
}
async function initialize(){
 $('prepare').disabled=true;
 try{
  const [p,rows,localRows]=await Promise.all([AtlasStore.get('preferences'),AtlasStore.get('packages'),AtlasStore.get('additions')]);
  if(localRows)additions=AtlasLocal.collect(localRows,surahs);
  if(rows)useInputs(unpackInputs(rows));
  let local;try{const raw=localStorage.getItem(PREF_KEY);if(raw)local=normalizePrefs(JSON.parse(raw));}catch{}
  if(local||p)applyPrefs(local||normalizePrefs(p));
 }catch{
  unavailableStorage();
  try{const raw=localStorage.getItem(PREF_KEY);if(raw)applyPrefs(normalizePrefs(JSON.parse(raw)));}catch{}
 }
 finally{ready=true;$('prepare').disabled=false;setRange();paintSources();paintPermissions();paintAdditions();}
 if($('update-auto').checked)checkUpdates();
}
$('settings-jump').addEventListener('click',()=>{$('settings').open=true;});
$('surah').addEventListener('change',()=>{setRange(true);persistPreferences()});
$('first').addEventListener('input',()=>invalidate());
$('last').addEventListener('input',()=>invalidate());
for(const id of ['first','last'])$(id).addEventListener('blur',()=>persistPreferences());
$('all').addEventListener('click',()=>{for(const s of cfg.sources)if(s.kind!=='translation'&&!s.manual&&selected(s))marked.add(s.id);paintSources();invalidate();persistPreferences();$('all').focus();});
$('clear').addEventListener('click',()=>{marked.clear();paintSources();invalidate();persistPreferences();$('clear').focus();});
$('import-now').addEventListener('click',addFiles);
$('download-template').addEventListener('click',sampleFile);
$('import-source').addEventListener('change',()=>{paintImportChoice();displayStatus('',false,$('import-status'));});
$('remove-import').addEventListener('click',async ()=>{
 if(loadingImport||!ready)return;
 const id=$('import-source').value;imported.delete(id);if(!selected(map.get(id)))marked.delete(id);
 invalidate();paintSources();const saved=await persistImports();persistPreferences();
 displayStatus(saved?'أزيلت النسخ المحلية.':'أزيلت النسخ لهذه الجلسة فقط.',!saved,$('import-status'));$('import-source').focus();
});
$('update-auto').addEventListener('change',()=>persistPreferences());
$('export-arabic').addEventListener('change',()=>{invalidate();persistPreferences()});
$('update-check').addEventListener('click',checkUpdates);
$('export-backup').addEventListener('click',()=>{
 if(ready)save(JSON.stringify({schema:BACKUP_FORMAT,preferences:prefs(),packages:packedInputs(),additions:persistedPieces(additions)}),'Mawrid_Backup.json','application/json;charset=utf-8');
});
$('backup-file').addEventListener('change',()=>{$('restore-backup').disabled=!$('backup-file').files.length;});
$('restore-backup').addEventListener('click',restoreBackup);
$('form').addEventListener('submit',async e=>{
 e.preventDefault();if(busy||!ready)return;
 const s=surahs.get(Number($('surah').value)), first=number($('first').value), last=number($('last').value);
 if(first===null||first<1||first>s.count){displayStatus('اكتب رقم الآية الأولى من 1 إلى '+s.count+'.',true);$('first').focus();return;}
 if(last===null||last<first||last>s.count){displayStatus('اكتب رقم الآية الأخيرة من '+first+' إلى '+s.count+'.',true);$('last').focus();return;}
 if(!$('export-arabic').checked&&!marked.size&&!AtlasLocal.matches(additions,activePack(),s.number,first,last,true).length){displayStatus('اختر مصدرًا أو أضف نصًّا لهذه الآيات.',true);($('choices').querySelector('input')||$('all')).focus();return;}
 persistPreferences();
 const version=rev;
 busy=true;$('prepare').disabled=true;displayStatus('يجري تجهيز الملف…');
 try{
  const r=await compose(s,first,last);
  if(version!==rev)return;
  current=r;
  printTree($('preview'),r,8);$('preview').classList.remove('hidden');
  for(const id of ['copy-text','download-text','print','download-manifest'])$(id).disabled=false;
  $('preview-section').classList.add('is-ready');
  displayStatus('الملف جاهز.');$('output-head').tabIndex=-1;$('output-head').focus();
 }catch(e){if(version===rev){current=null;displayStatus(e.message||'تعذّر تجهيز الملف.',true);}}
 finally{busy=false;$('prepare').disabled=false;if(version!==rev)displayStatus('تغيّر الاختيار. جهّز الملف مرة أخرى.');}
});
$('copy-text').addEventListener('click',copyCurrent);
$('download-text').addEventListener('click',()=>{if(current)save(asTxt(current),cleanedFilename(current)+'.txt','text/plain;charset=utf-8')});
$('download-manifest').addEventListener('click',()=>{if(current)save(asManifest(current),cleanedFilename(current)+'_Sources.txt','text/plain;charset=utf-8')});
$('print').addEventListener('click',()=>{
 if(!current)return;
 const target=$('print-document');printTree(target,current,Infinity,true);target.classList.add('ready');
 const prior=document.title;document.title=cleanedFilename(current);
 window.addEventListener('afterprint',()=>{document.title=prior;},{once:true});
 requestAnimationFrame(()=>window.print());
});
