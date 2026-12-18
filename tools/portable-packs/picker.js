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
