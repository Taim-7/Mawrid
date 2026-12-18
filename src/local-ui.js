/* Range-scoped text and recording notes. No requests except explicit link navigation. */
let editingLocal=null;
let localDirty=false, originalRecording=null;
const fallbackTitle=x=>x.kind==='recording'?'تفريغ تسجيل أضفته':'نص تفسير أضفته';
function activePack(){return AtlasLocal.packName($('pack-name').value)}
function getRange(){
 const s=Number($('surah').value), count=surahs.get(s)?.count;
 let a=number($('first').value), z=number($('last').value);
 if(!a||a>count)a=1;
 if(!z||z<a||z>count)z=count;
 return {s,a,z};
}
function persistedPieces(pieces){
 return pieces.map(x=>({...x}));
}
function pieceTitle(x){return x.title||fallbackTitle(x)}
function pieceSummary(x){
 return [label(x.surah,x.first,x.last),x.author, x.kind==='recording'?'تفريغ تسجيل':'نص مُضاف'].filter(Boolean).join(' · ');
}
function getDraftInput(){
 if(!editingLocal)throw new Error('افتح إضافة قبل الحفظ.');
 return {...editingLocal,surah:Number($('local-surah').value),first:number($('local-first').value),last:number($('local-last').value),
  title:$('local-title').value,author:$('local-author').value,source:$('local-source').value,
  body:originalRecording?.display===$('local-body').value?originalRecording.original:$('local-body').value, format:$('recording-format').value,status:$('recording-status').value,video:$('recording-video').value.trim()};
}
function editLocal(kind, existing=null){
 if(!ready)return;
 if(editingLocal&&localDirty&&!window.confirm('هل تترك التعديل غير المحفوظ؟'))return;
 const r=getRange(), f=existing||{id:crypto.randomUUID?.()||[...crypto.getRandomValues(new Uint32Array(4))].map(n=>n.toString(16)).join('-'),
   kind,pack:activePack(),surah:r.s,first:r.a,last:r.z,title:'',author:'',source:'',body:'',format:'text',status:'unknown',video:'',enabled:true};
 editingLocal={id:f.id,kind:f.kind,pack:f.pack,enabled:f.enabled};
 localDirty=false;
 const form=$('local-editor'); form.hidden=false;
 $('local-editor-title').textContent=existing?(f.kind==='recording'?'تعديل التفريغ':'تعديل نص التفسير'):(f.kind==='recording'?'أضف تفريغ تسجيل':'أضف نصّ تفسير');
 $('editing-pack').textContent='الحزمة: '+(f.pack||'الحزمة الحالية');
 $('local-surah').value=String(f.surah);$('local-first').value=String(f.first);$('local-last').value=String(f.last);
 $('local-title').value=f.title;$('local-author').value=f.author;$('local-source').value=f.source;$('local-body').value=f.body;
 originalRecording=f.kind==='recording'?{original:f.body,display:$('local-body').value}:null;
 $('recording-fields').hidden=f.kind!=='recording';
 $('recording-format').value=f.format||'text';$('recording-status').value=f.status||'unknown';$('recording-video').value=f.video||'';
 $('recording-file').value='';
 $('local-author-label').textContent=f.kind==='recording'?'المتحدث أو القناة (اختياري)':'المؤلف (اختياري)';
 $('local-body-label').textContent=f.kind==='recording'?'نص التفريغ أو محتوى ملف التسميات':'نص التفسير';
 $('save-local').textContent=existing?'احفظ التعديل':'أضف إلى الحزمة';
 $('local-proof').hidden=true;$('local-proof').replaceChildren();
 setRecordingLink();displayStatus('',false,$('local-status'));
 $('local-editor-title').focus();
}
function closeLocal(){
 editingLocal=null;localDirty=false;originalRecording=null;
 $('local-editor').hidden=true;$('local-proof').hidden=true;$('local-proof').replaceChildren();
 $('recording-file').value='';$('local-body').value='';
}
function setRecordingLink(){
 const a=$('recording-watch'), id=AtlasLocal.youtubeId($('recording-video').value);
 a.hidden=!id;if(id)a.href=AtlasLocal.clipURL(id);
 else a.removeAttribute('href');
}
async function persistLocal(){
 if(!storageAvailable)return false;
 try{await AtlasStore.set('additions',persistedPieces(additions));return true;}
 catch{unavailableStorage();return false;}
}
function paintAdditions(){
 const {s,a,z}=getRange(), pack=activePack();const list=$('local-list');list.replaceChildren();
 const names=$('pack-names');names.replaceChildren();
 for(const name of [...new Set(additions.map(x=>x.pack).filter(Boolean))].sort()){
  const option=node('option');option.value=name;names.append(option);
 }
 const found=AtlasLocal.matches(additions,pack,s,a,z);
 for(const f of found){
  const li=node('li');li.dataset.addition=f.id;
  const meta=node('div',null,'local-label');
  meta.append(node('h3',pieceTitle(f),'local-title'),node('p',pieceSummary(f),'small muted'));
  const actions=node('div',null,'local-actions'), enabled=node('label');
  const box=node('input');box.type='checkbox';box.checked=f.enabled;
  enabled.append(box,node('span','أدرج في التصدير'));
  box.setAttribute('aria-label','أدرج '+pieceTitle(f)+' في التصدير');
  box.addEventListener('change',async ()=>{
   f.enabled=box.checked;invalidate();persistPreferences();displayStatus('يجري حفظ الاختيار…',false,$('local-status'));const saved=await persistLocal();
   displayStatus(saved?'حُفظ الاختيار.':'الاختيار لهذه الجلسة فقط.',!saved,$('local-status'));
  });
  const edit=node('button','تعديل');edit.type='button';edit.setAttribute('aria-label','عدّل '+pieceTitle(f));
  edit.addEventListener('click',()=>editLocal(f.kind,f));
  const remove=node('button','إزالة');remove.type='button';remove.setAttribute('aria-label','أزل '+pieceTitle(f));
  remove.addEventListener('click',async ()=>{
   if(!confirm('إزالة هذه الإضافة من الحزمة؟'))return;
   additions=additions.filter(x=>x.id!==f.id);
   if(editingLocal?.id===f.id)closeLocal();
   paintAdditions();invalidate();await persistLocal();
   displayStatus(storageAvailable?'أزيلت الإضافة.':'أزيلت الإضافة في هذه الجلسة.',!storageAvailable,$('local-status'));
   $('add-local-tafsir').focus();
  });
  actions.append(enabled,edit,remove);li.append(meta,actions);list.append(li);
 }
 $('local-empty').textContent=found.length?'':'لا إضافات لهذه الحزمة في نطاق الآيات الحالي.';
 $('legacy-translation-notice').hidden=!(imported.get('third-translation')||[]).length;
}
async function readCaptionFile(){
 const f=$('recording-file').files[0], at=editingLocal;
 if(!f||!at||at.kind!=='recording')return;
 const out=$('local-status');
 try{
  const extension=(f.name.toLowerCase().match(/\.(srt|vtt|txt)$/u)||[])[1];
  if(!extension||!f.size||f.size>8*1024*1024)throw new Error('اختر ملف SRT أو VTT أو TXT بحجم لا يتجاوز 8 ميبيبايت.');
  const format=extension==='txt'?'text':extension;
  const body=AtlasLocal.decode(await f.arrayBuffer());
  if(at!==editingLocal)return;
  if(body.length>4194304||!body.trim())throw new Error('الملف فارغ أو أطول مما يمكن فتحه هنا. اختر جزءًا أصغر.');
  const cues=AtlasLocal.parseTimed(body,format);
  if($('local-body').value.trim()&&$('local-body').value!==body&&!confirm('هل تحلّ محتويات الملف محلّ مسودة التفريغ في المحرر؟'))return;
  $('recording-format').value=format;$('local-body').value=body;originalRecording={original:body,display:$('local-body').value};
  if(!$('local-title').value)$('local-title').value=f.name.replace(/\.(srt|vtt|txt)$/iu,'').slice(0,250);
  localDirty=true;$('local-proof').hidden=true;
  displayStatus(cues.length?'فُتح الملف محليًا: '+cues.length+' مقطعًا موقّتًا.':'فُتح ملف التفريغ محليًا.',false,out);
 }catch(e){
  displayStatus(e?.message||'تعذّر فتح ملف التسميات.',true,out);
 }finally{if(at===editingLocal)$('recording-file').value='';}
}
function safeSource(value){
 const url=AtlasTranslators.sourceURL(value);
 return url?safeLink(url,url):node('span',value);
}
function appendVisualPiece(container,item,r,lim=Infinity){
 const el=node('article',null,'passage local-print');
 const h=node('h4',pieceTitle(item),'local-title');
 el.append(h);
 const meta=node('p',null,'meta');
 meta.append(nb(label(item.surah,item.first,item.last)));
 if(item.author)meta.append(document.createTextNode(' · '+item.author));
 if(item.source)meta.append(document.createTextNode(' · '),safeSource(item.source));
 el.append(meta);
 const scope=item.first<r.first||item.last>r.last;
 if(scope)el.append(node('p','يتقاطع هذا المقطع مع نطاق التصدير، وأُبقي نصّه كاملًا.','small muted local-disclosure'));
 if(item.kind==='written'){
  el.append(node('p','نصّ ألصقته. لم يتحقق التطبيق من نسبته أو مطابقته لطبعة.','small muted local-disclosure'),
    node('p',item.body,'local-preserve '+(Number.isFinite(lim)?'local-proof-text':'')));
 }else{
  el.append(node('p',AtlasLocal.statusLabels[item.status]+'؛ ربطتَ التسجيل بالآيات، لا توقيت كل آية.','small muted local-disclosure'));
  const vid=AtlasLocal.youtubeId(item.video);
  if(vid){const link=node('p',null,'meta');link.append(safeLink(AtlasLocal.clipURL(vid),'افتح الفيديو'));el.append(link);}
  const cues=AtlasLocal.parseTimed(item.body,item.format);
  if(!cues.length)el.append(node('p',item.body,'local-preserve '+(Number.isFinite(lim)?'local-proof-text':'')));
  for(const cue of cues.slice(0,lim)){
   const d=node('div',null,'recording-cue');
   d.append(vid?safeLink(AtlasLocal.clipURL(vid,cue.start),cue.label):node('span',cue.label,'timecode'),
    node('p',cue.content,'local-preserve'));
   d.firstChild.classList.add('timecode');d.firstChild.dir='ltr';
   el.append(d);
  }
  if(cues.length>lim)el.append(node('p','المعاينة تعرض '+lim+' من '+cues.length+' مقطعًا. التصدير يتضمن النص كاملًا.','small muted'));
 }
 container.append(el);
}
function appendLocalText(lines,piece,r){
 lines.push('',pieceTitle(piece),'['+label(piece.surah,piece.first,piece.last)+']'+(piece.author?' · '+piece.author:''));
 if(piece.source)lines.push('المرجع المدخل: '+piece.source);
 if(piece.first<r.first||piece.last>r.last)lines.push('يتقاطع النطاقان. أُبقي المقطع كاملًا.');
 if(piece.kind==='written'){
  lines.push('نصّ ألصقته؛ لم يتحقق التطبيق من نسبته أو مطابقته لطبعة.','',piece.body);
 }else{
  lines.push(AtlasLocal.statusLabels[piece.status]+'؛ الآيات التي ربطتَ بها التسجيل لا تقابل توقيت كل آية.');
  if(piece.video)lines.push('الفيديو: '+piece.video);
  const cues=AtlasLocal.parseTimed(piece.body,piece.format), vid=AtlasLocal.youtubeId(piece.video);
  if(!cues.length)lines.push('',piece.body);
  else{
   for(const cue of cues)lines.push('','['+cue.label+']'+(vid?' '+AtlasLocal.clipURL(vid,cue.start):''),cue.content);
  }
 }
}
for(const s of cfg.surahs){const option=node('option',s.number+' · '+s.name);option.value=String(s.number);$('local-surah').append(option);}
$('add-local-tafsir').addEventListener('click',()=>editLocal('written'));
$('add-local-recording').addEventListener('click',()=>editLocal('recording'));
$('local-surah').addEventListener('change',()=>{
 $('local-first').value='1';$('local-last').value=String(surahs.get(Number($('local-surah').value)).count);
});
for(const id of ['local-surah','local-first','local-last','local-title','local-author','local-source','local-body','recording-video','recording-format','recording-status']){
 for(const kind of ['input','change'])$(id).addEventListener(kind,()=>{
  if(editingLocal)localDirty=true;$('local-proof').hidden=true;
 });
}
$('recording-video').addEventListener('input',setRecordingLink);
$('recording-file').addEventListener('change',readCaptionFile);
$('preview-local').addEventListener('click',()=>{
 const out=$('local-status'), proof=$('local-proof');proof.replaceChildren();
 try{
  const x=AtlasLocal.validate(getDraftInput(),surahs), r=getRange();
  appendVisualPiece(proof,x,{first:r.a,last:r.z},5);proof.hidden=false;proof.tabIndex=-1;proof.focus();
  displayStatus('',false,out);
 }catch(e){proof.hidden=true;displayStatus(e?.message||'تعذّرت المعاينة.',true,out);}
});
$('save-local').addEventListener('click',async ()=>{
 const out=$('local-status');
 try{
  const x=AtlasLocal.validate(getDraftInput(),surahs), exists=additions.some(y=>y.id===x.id);
  const revised=exists?additions.map(y=>y.id===x.id?x:y):[...additions,x];
  additions=AtlasLocal.collect(revised,surahs);closeLocal();paintAdditions();invalidate();persistPreferences();
  const saved=await persistLocal();
  displayStatus(saved?'حُفظت الإضافة لهذه الحزمة.':'حُفظت الإضافة في هذه الجلسة فقط. احفظ نسخة من الإعدادات.',!saved,out);
  $('add-local-tafsir').focus();
 }catch(e){displayStatus(e?.message||'تعذّر حفظ الإضافة.',true,out);}
});
$('cancel-local').addEventListener('click',()=>{closeLocal();$('add-local-tafsir').focus();});
$('pack-name').addEventListener('input',()=>{paintAdditions();invalidate();persistPreferences();});
for(const id of ['first','last','surah'])for(const name of ['input','change'])$(id).addEventListener(name,paintAdditions);
initialize();
