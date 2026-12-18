'use strict';
const $=id=>document.getElementById(id);
const cfg=JSON.parse($('config').textContent);
const map=new Map(cfg.sources.map(s=>[s.id,s]));
const surahs=new Map(cfg.surahs.map(s=>[s.number,s]));
const imported=new Map(), cache=new Map(), marked=new Set();
const APP_VERSION=cfg.releaseVersion, BACKUP_FORMAT='tafsir-atlas-backup/2', PREF_KEY='tafsir-atlas/preferences/1';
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
 $('download-text').disabled=true;
 $('print').disabled=true;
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
 words.append(node('small',sub,'choice-meta'));label.append(words);parent.append(label);
}
function paintSources(){
 const choices=$('choices'), tr=$('translation-choice'), rf=$('reference-choice'), inv=$('inventory'), importMenu=$('import-source');
 choices.replaceChildren();tr.replaceChildren();rf.replaceChildren();inv.replaceChildren();
 const old=importMenu.value;importMenu.replaceChildren();
 for(const s of cfg.sources){
   if(s.legacy)continue;
   if(s.kind==='translation')makeChoice(s,tr);
   else if(selected(s)){
      if(s.reference&&!rf.hasChildNodes())rf.append(node('p','فهارس وروابط المصادر','translation-label'));
      makeChoice(s,s.reference?rf:choices);
   }else{
      const li=node('li'), title=s.url?safeLink(s.url,s.title):node('strong',s.title);
      li.append(title,document.createTextNode(' — '+(s.note||'يتطلب نصًا محليًا.')));for(const item of s.researchLinks||[])li.append(document.createTextNode(' · '),safeLink(item.url,item.title));
      inv.append(li);
   }
   if(!s.placeholder){const opt=node('option',s.title);opt.value=s.id;importMenu.append(opt);}
 }
 if(map.has(old)&&!map.get(old).placeholder&&!map.get(old).legacy)importMenu.value=old;
 $('other').classList.toggle('hidden',!inv.children.length);
 paintImportChoice();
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
}
function label(s,a,b=a){return s+':'+a+(b!==a?'–'+b:'')}
function gaps(arr){
 const r=[];
 for(const x of arr){const a=r.at(-1);if(a&&a[1]+1===x)a[1]=x;else r.push([x,x]);}
 return r.map(([a,b])=>a===b?String(a):a+'–'+b).join('، ');
}
function cleanedFilename(result){return 'tafsir-atlas-'+result.surah.number+'-'+result.first+(result.first===result.last?'':'-'+result.last)}
async function compose(s,first,last){
 const q=await fromPack('quran',s.number), rows=[], sources=[];
 for(let a=first;a<=last;a++){
  const text=q[a-1];if(typeof text!=='string'||!text)throw new Error('تعذّر التحقق من نص الآية '+a+'.');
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
 return {surah:s,first,last,rows,sources,pack:activePack(),translations:sources.filter(x=>x.source.kind==='translation'),commentaries:sources.filter(x=>x.source.kind!=='translation'),added:AtlasLocal.matches(additions,activePack(),s.number,first,last,true)};
}
function sourceMeta(x){return [x.source.edition,x.source.credit,x.source.scope].filter(Boolean).join(' · ');}
const abstract='نص القرآن وترجمات معاني الآيات، ثم مواد التفسير العربي. قد يشرح مصدر عدة آيات في موضع واحد؛ يُنقل الموضع كاملًا كما ورد. غياب النص في نسخة لا يعني أن المؤلف لم يفسّر الآية.';
function asTxt(r){
 const s=r.surah.number, lines=['أطلس التفسير','سورة '+r.surah.name+' | '+label(s,r.first,r.last),abstract,'','نص الآيات'];
 if(r.pack)lines.splice(2,0,'الحزمة: '+r.pack);
 for(const [v,t] of r.rows)lines.push('['+label(s,v)+'] '+t);
 if(r.translations.length){
  lines.push('','========================================','ترجمات معاني الآيات | Qur’an verse translations',label(s,r.first,r.last));
  for(const {source,passes,missing,parts,coveredCount} of r.translations){
   lines.push('',source.translator||displayTitle(source),'النص المتاح: '+coveredCount+' من '+r.rows.length+' آية');
   if(source.edition)lines.push(source.edition);
   if(source.url)lines.push('المصدر: '+source.url);
   if(source.licenseUrl)lines.push('حقوق الاستخدام: '+source.licenseUrl);
   if(source.license)lines.push(source.license);
   if(!parts.length)lines.push('لا يوجد نص لهذه الترجمة ضمن الملفات المختارة. افتح نسخة محلية مصرحًا بها.');
   if(missing.length)lines.push('لا نص للآيات: '+missing.map(a=>label(s,a)).join('، ')+'.');
   for(const part of parts.filter(p=>p.type==='file')){
    lines.push('نسخة محلية: '+part.title+' | '+part.edition+(part.sourceUrl?' | '+part.sourceUrl:''));
   }
   for(const p of passes){
    lines.push('['+label(s,p.a)+'] '+p.text+(p.part.type==='file'?' [نسخة محلية: '+p.part.edition+']':''));
    if(p.notes)lines.push(p.notes);
   }
   if(source.notice&&parts.some(p=>p.type==='bundled'))lines.push(source.notice);
  }
 }
 const written=r.added.filter(x=>x.kind==='written'), recordings=r.added.filter(x=>x.kind==='recording');
 if(r.commentaries.length||written.length)lines.push('','========================================','التفسير العربي | Arabic tafsir',label(s,r.first,r.last));
 for(const {source,passes,missing,parts,coveredCount,refs,index} of r.commentaries){
  lines.push('','========================================',source.title);
  if(!index||parts.length)lines.push('التغطية: '+coveredCount+' من '+r.rows.length+' آية');
  if(index){
   lines.push('إحالات فقط. لا ينقل هذا الفهرس نصوص الدروس.','الفهرس الرسمي: '+index);
   if(!refs.length)lines.push('لا توجد إحالة مطابقة في الفهرس الذي تحقّقنا منه للآيات المختارة.');
   if(source.reference?.note)lines.push(source.reference.note);
   for(const [a,b,u,title,locator] of refs)lines.push('['+label(s,a,b)+'] '+(title||'الدرس الرسمي')+(locator?'، '+locator:'')+': '+u);
  }
  if(parts.some(p=>p.type==='bundled')){lines.push(sourceMeta({source}),source.url,source.license||'');if(source.notice)lines.push(source.notice);}
  const local=parts.filter(p=>p.type==='file');if(local.length)lines.push('نسخ محلية، ببيانات الإحالة التي قدمها صاحب الملف:',...local.map(p=>p.title+' | '+p.edition));
  if(missing.length&&(!index||parts.length))lines.push('لا نص في النسخ المختارة للآيات: '+gaps(missing)+'.');
  for(const p of passes){
   const meta=[p.part.type==='file'?p.part.title+' | '+p.part.edition:'',p.locator].filter(Boolean).join(' · ');
   lines.push('','['+label(s,p.a,p.b)+']'+(meta?' '+meta:''),p.text);
   if(p.notes)lines.push(p.notes);
  }
 }
 if(written.length){lines.push('','نصوص تفسير أضفتها');for(const piece of written)appendLocalText(lines,piece,r);}
 if(recordings.length){lines.push('','========================================','تفريغ تسجيلات أضفتها | Recording transcripts');for(const piece of recordings)appendLocalText(lines,piece,r);}
 lines.push('','حقوق المصادر','المصحف بالرسم العثماني — مشروع تنزيل، الإصدار 1.1 · https://tanzil.net/',cfg.quranNotice);
 return lines.join('\n')+'\n';
}
function section(head,level=3){const s=node('section',null,'section');s.append(node('h'+level,head,level===2?'source-name':''));return s;}
function printTree(target,r,lim=Infinity,print=false){
 target.replaceChildren();
 const head=node(print?'h1':'h2',print?'أطلس التفسير':'معاينة الملف');
 if(!print){head.id='preview-title';head.tabIndex=-1;}
 target.append(head);
 const range=node('p','سورة '+r.surah.name+' ');range.append(nb('('+label(r.surah.number,r.first,r.last)+')'));target.append(range);
 if(r.pack)target.append(node('p','الحزمة: '+r.pack,'meta'));
 target.append(node('p',abstract,'notice'));
 const q=section('نص الآيات',print?2:3), list=node('ol',null,'verse-grid');
 for(const [v,t] of r.rows.slice(0,lim)){
  const row=node('li');row.append(nb(label(r.surah.number,v)),node('span',t,'verse-body'));list.append(row);
 }
 q.append(list);
 if(r.rows.length>lim)q.append(node('p','المعاينة مختصرة. الملفّان يتضمنان الآيات كلّها.','muted small'));
 target.append(q);
 if(r.translations.length){
  const group=section('ترجمات معاني الآيات',print?2:3);group.id=print?'print-verses':'preview-verses';
  for(const x of r.translations){
   const {source,passes,parts,missing,coveredCount}=x;
   const e=section(source.translator||displayTitle(source),print?3:4);e.classList.add('translation-source');e.dataset.source=source.id;
   e.firstChild.lang='en';e.firstChild.dir='ltr';
   const meta=node('p',source.edition?source.edition+' · ':null,'meta');
   if(source.url)meta.append(safeLink(source.url,'المصدر'));
   if(source.licenseUrl)meta.append(document.createTextNode(' · '),safeLink(source.licenseUrl,'حقوق الاستخدام'));
   e.append(meta,node('p','النص المتاح: '+coveredCount+' من '+r.rows.length+' آية.','meta'));
   for(const p of parts.filter(p=>p.type==='file')){
    const m=node('p','نسخة محلية: '+p.title+' · '+p.edition+' ','meta');
    if(p.sourceUrl)m.append(safeLink(p.sourceUrl,'مصدر النسخة'));e.append(m);
   }
   if(!parts.length)e.append(node('p','لا يوجد نص ضمن الملفات المختارة لهذه الترجمة.','gaps small'));
   if(missing.length)e.append(node('p','لا نص للآيات: '+gaps(missing)+'.','gaps small'));
   const list=node('ol',null,'verse-grid');list.dir='ltr';list.lang='en';
   for(const p of passes.slice(0,lim)){
    const line=node('li',null,'translation-pass');
    const v=node('div',null,'translation-body');
    v.append(node('p',p.text));
    if(p.notes)v.append(node('p',p.notes,'small muted'));
    if(p.part.type==='file')v.append(node('p',p.part.edition,'meta'));
    line.append(nb(label(r.surah.number,p.a)),v);list.append(line);
   }
   e.append(list);
   if(passes.length>lim)e.append(node('p','معاينة مختصرة؛ يتضمن التنزيل كل النصوص المتاحة.','muted small'));
   group.append(e);
  }
  target.append(group);
 }
 const arabic=section('التفسير العربي',print?2:3);arabic.id=print?'print-commentary':'preview-commentary';
 for(const x of r.commentaries){
   const b=section(x.source.title,print?3:4);
  if(!x.index||x.parts.length)b.append(node('p','التغطية: '+x.coveredCount+' من '+r.rows.length+' آية.','meta'));
  if(x.index){
   const notice=node('p','إحالات فقط، دون نقل نصوص الدروس. ','meta');
   notice.append(safeLink(x.index,'الفهرس الرسمي'));b.append(notice);
   if(!x.refs.length)b.append(node('p','لا توجد إحالة مطابقة في الفهرس الذي تحقّقنا منه للآيات المختارة.','gaps small'));
   if(x.refs.length){const list=node('ul',null,'trail');for(const [a,c,u,title,locator] of x.refs){const row=node('li');row.append(nb(label(r.surah.number,a,c)),safeLink(u,title||'الدرس الرسمي'));if(locator)row.append(node('span',' · '+locator,'muted small'));list.append(row);}b.append(list);}
   if(x.source.reference?.note)b.append(node('p',x.source.reference.note,'meta'));
  }
  if(x.parts.some(p=>p.type==='bundled')){
   const p=node('p',sourceMeta(x)+' ','meta');p.append(safeLink(x.source.url,'المصدر'));if(x.source.licenseUrl){p.append(document.createTextNode(' · '),safeLink(x.source.licenseUrl,'حقوق الاستخدام'))}b.append(p);
  }
  if(x.parts.some(p=>p.type==='file'))b.append(node('p','يتضمّن نصوصًا من ملفاتك المحلية. تبقى كل طبعة مميّزة في الإحالات.','meta'));
  if(x.missing.length&&(!x.index||x.parts.length))b.append(node('p','لا نص في النسخ المختارة للآيات: '+gaps(x.missing)+'.','gaps small'));
  for(const p of x.passes.slice(0,lim)){
   const g=node('div',null,'passage'), hx=node(print?'h3':'h4'), title=label(r.surah.number,p.a,p.b);
   hx.append(nb(title));
   if(p.part.type==='file')hx.append(document.createTextNode(p.part.title+' · '+p.part.edition+' '));
   if(p.locator)hx.append(node('span',p.locator,'muted small'));
   const t=node('p',p.text,'text-block');
   if(x.source.kind==='translation'){t.lang='en';t.dir='ltr';t.classList.add('en');}
   g.append(hx,t);
   if(p.notes){const nt=node('p',p.notes,'text-block small en');nt.lang='en';nt.dir='ltr';g.append(nt);}
   b.append(g);
  }
  if(x.passes.length>lim)b.append(node('p','تظهر هنا الفقرات الأولى. التنزيل يحتوي على '+x.passes.length+' فقرة.','muted small'));
   arabic.append(b);
 }
 const written=r.added.filter(x=>x.kind==='written'), recordings=r.added.filter(x=>x.kind==='recording');
 if(written.length){
  const own=section('نصوص تفسير أضفتها',print?3:4);own.classList.add('local-page-gap');
  own.id=print?'print-written-additions':'preview-written-additions';
  for(const x of written)appendVisualPiece(own,x,r,lim);
  arabic.append(own);
 }
 if(r.commentaries.length||written.length)target.append(arabic);
 if(recordings.length){
  const media=section('تفريغ تسجيلات أضفتها',print?2:3);media.id=print?'print-recording-additions':'preview-recording-additions';
  for(const x of recordings)appendVisualPiece(media,x,r,lim);target.append(media);
 }
 if(print){
  const rights=section('حقوق المصادر',2), credits=node('p',null,'meta');credits.append(node('span','المصحف بالرسم العثماني، الإصدار 1.1. '),safeLink('https://tanzil.net/','مشروع تنزيل'));
  const copyright=node('p',cfg.quranNotice,'notes-pre en tanzil-notice');copyright.dir='ltr';copyright.lang='en';rights.append(credits,copyright);
  for(const x of r.sources){
   if(x.source.notice&&x.parts.some(p=>p.type==='bundled')){
    const nt=node('p',x.source.notice,'notes-pre en english-notice');nt.lang='en';nt.dir='ltr';rights.append(nt);
   }
  }
  target.append(rights);
 }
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
   selected:[...marked],updateAuto:$('update-auto').checked,pack:activePack(),localFlags:additions.map(x=>[x.id,x.enabled])};
}
function normalizePrefs(p, transfer=false){
 if(!p||!surahs.has(p.surah)||!Number.isInteger(p.first)||!Number.isInteger(p.last)||
   p.first<1||p.last<p.first||p.last>surahs.get(p.surah).count||!Array.isArray(p.selected)||p.selected.length>100)
   throw new Error('الإعدادات في الملف غير صالحة.');
 return {surah:p.surah,first:p.first,last:p.last,
   selected:[...new Set(p.selected.filter(key=>typeof key==='string'&&map.has(key)&&!map.get(key).placeholder&&!map.get(key).legacy))],
   updateAuto:transfer?false:p.updateAuto===true,pack:AtlasLocal.packName(typeof p.pack==='string'?p.pack:''),
   localFlags:Array.isArray(p.localFlags)?p.localFlags.slice(0,100).filter(x=>Array.isArray(x)&&typeof x[0]==='string'&&typeof x[1]==='boolean'):[]};
}
function applyPrefs(good){
 $('surah').value=String(good.surah);$('first').value=String(good.first);$('last').value=String(good.last);setRange();
 marked.clear();for(const key of good.selected)if(selected(map.get(key)))marked.add(key);
 $('update-auto').checked=good.updateAuto;$('pack-name').value=good.pack;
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
  if(![BACKUP_FORMAT,'tafsir-atlas-backup/1'].includes(backup?.schema))throw new Error('هذا الملف ليس نسخة من أطلس التفسير.');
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
  if(result.kind==='new')banner.append(node('span','أطلس التفسير '+result.version+' متاح. '),safeLink(result.url,'افتح صفحة التحديث'));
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
$('update-check').addEventListener('click',checkUpdates);
$('export-backup').addEventListener('click',()=>{
 if(ready)save(JSON.stringify({schema:BACKUP_FORMAT,preferences:prefs(),packages:packedInputs(),additions:persistedPieces(additions)}),'tafsir-atlas-backup.json','application/json;charset=utf-8');
});
$('backup-file').addEventListener('change',()=>{$('restore-backup').disabled=!$('backup-file').files.length;});
$('restore-backup').addEventListener('click',restoreBackup);
$('form').addEventListener('submit',async e=>{
 e.preventDefault();if(busy||!ready)return;
 const s=surahs.get(Number($('surah').value)), first=number($('first').value), last=number($('last').value);
 if(first===null||first<1||first>s.count){displayStatus('اكتب رقم الآية الأولى من 1 إلى '+s.count+'.',true);$('first').focus();return;}
 if(last===null||last<first||last>s.count){displayStatus('اكتب رقم الآية الأخيرة من '+first+' إلى '+s.count+'.',true);$('last').focus();return;}
 if(!marked.size&&!AtlasLocal.matches(additions,activePack(),s.number,first,last,true).length){displayStatus('اختر مصدرًا أو أضف نصًّا لهذه الآيات.',true);($('choices').querySelector('input')||$('all')).focus();return;}
 persistPreferences();
 const version=rev;
 busy=true;$('prepare').disabled=true;displayStatus('يجري تجهيز الملف…');
 try{
  const r=await compose(s,first,last);
  if(version!==rev)return;
  current=r;
  printTree($('preview'),r,8);$('preview').classList.remove('hidden');
  $('download-text').disabled=false;$('print').disabled=false;
  displayStatus('الملف جاهز للتنزيل.');$('preview-title').focus({preventScroll:true});
 }catch(e){if(version===rev){current=null;displayStatus(e.message||'تعذّر تجهيز الملف.',true);}}
 finally{busy=false;$('prepare').disabled=false;if(version!==rev)displayStatus('تغيّر الاختيار. جهّز الملف مرة أخرى.');}
});
$('download-text').addEventListener('click',()=>{if(current)save(asTxt(current),cleanedFilename(current)+'.txt','text/plain;charset=utf-8')});
$('print').addEventListener('click',()=>{
 if(!current)return;
 const target=$('print-document');printTree(target,current,Infinity,true);target.classList.add('ready');
 const prior=document.title;document.title=cleanedFilename(current);
 window.addEventListener('afterprint',()=>{document.title=prior;},{once:true});
 requestAnimationFrame(()=>window.print());
});
