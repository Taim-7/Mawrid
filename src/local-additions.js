/* Store user text verbatim; derive only display metadata from caption syntax. */
const AtlasLocal = (() => {
 const forms=['text','srt','vtt'];
 const kinds=['written','recording'];
 const statusLabels={
  'unknown':'المصدر أو طريقة التفريغ غير مؤكدة',
  'youtube-auto':'تسميات توضيحية تلقائية من YouTube؛ قد تخطئ',
  'local-auto':'تفريغ آلي من تسجيل محلي؛ قد يخطئ',
  'human-supplied':'تفريغ يدوي بحسب ما أدخلت؛ لم يتحقق التطبيق منه'
 };
 const packName=value=>String(value??'').trim().normalize('NFKC').slice(0,80);
 const valid=(value,max,blank=true)=>typeof value==='string'&&value.length<=max&&(blank||!!value.trim())&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
 const formatTime=sec=>[Math.floor(sec/3600),Math.floor((sec%3600)/60),Math.floor(sec%60)].map(x=>String(x).padStart(2,'0')).join(':');
 function seconds(mark) {
  const s=/^(?:(\d{1,4}):)?(\d{1,2}):([0-5]\d)(?:[.,](\d{3}))?$/u.exec(mark);
  if(!s||Number(s[2])>=60&&s[1])return null;
  const value=3600*Number(s[1]||0)+60*Number(s[2])+Number(s[3])+Number(s[4]||0)/1000;
  return value<=7*86400?value:null;
 }
 function youtubeId(input){
  if(!input)return '';
  if(!valid(input,1000))return '';
  try{
   const u=new URL(input.trim());
   if(u.protocol!=='https:'||u.username||u.password||u.port)return '';
   const host=u.hostname.toLowerCase();
   let id='';
   if(host==='youtu.be')id=u.pathname.slice(1);
   else if(['www.youtube.com','youtube.com','m.youtube.com'].includes(host)){
    if(u.pathname==='/watch')id=u.searchParams.get('v')||'';
    else{
     const m=/^\/(?:shorts|live)\/([A-Za-z0-9_-]{11})\/?$/u.exec(u.pathname);
     if(m)id=m[1];
    }
   }
   return /^[A-Za-z0-9_-]{11}$/u.test(id)?id:'';
  }catch{return '';}
 }
 function clipURL(id,t){
  if(!/^[A-Za-z0-9_-]{11}$/u.test(id))return '';
  const url=new URL('https://www.youtube.com/watch');
  url.searchParams.set('v',id);
  if(Number.isFinite(t)&&t>=0&&t<=7*86400)url.searchParams.set('t',String(Math.floor(t))+'s');
  return url.href;
 }
 function parseTimed(body,format){
  const input=body.replace(/^\uFEFF/u,'').split(/\r\n|\n|\r/u);
  if(format==='text'){
   // Parse only unambiguous timestamp-only lines. Otherwise preserve all prose as one block.
   const start= input.findIndex(x=>x.trim());
   if(start<0||!input[start].match(/^\s*\d{1,3}:\d{2}(?::\d{2})?\s*$/u))return [];
   const markers=input.reduce((out,line,i)=>{
    if(/^\s*\d{1,3}:\d{2}(?::\d{2})?\s*$/u.test(line)){
      const start=seconds(line.trim());if(start!==null)out.push([i,start,line.trim()]);
    }
    return out;
   },[]);
   if(markers.length<2||markers.some(([line,t],j)=>j>0&&t<markers[j-1][1]))return [];
   return markers.map(([line,start,label],i)=>({start,end:null,label,content:input.slice(line+1,markers[i+1]?.[0]??input.length).join('\n')}));
  }
  if(format==='vtt'){
   if(!/^WEBVTT(?:[ \t].*)?$/u.test(input[0]||''))throw new Error('ملف VTT يبدأ بسطر WEBVTT.');
   const split=input.findIndex(x=>!x.trim());if(split<1)throw new Error('لم نجد فواصل تسميات صالحة في ملف VTT.');
   input.splice(0,split+1);
  }
  let sections=[], section=[];
  for(const line of [...input,'']){
   if(!line.trim()){if(section.length)sections.push(section);section=[];}
   else section.push(line);
  }
  const cues=[];
  for(const seg of sections){
   if(format==='vtt'&&/^(?:NOTE|STYLE|REGION)(?:[ \t]|$)/u.test(seg[0]))continue;
   // SRT and WebVTT can have a cue-number or identifier before the timings.
   let i=seg[0].includes('-->')?0:1;
   if(typeof seg[i]!=='string')throw new Error('يوجد مقطع دون توقيت صالح.');
   const m=/^\s*((?:\d{1,4}:)?\d{1,2}:\d{2}[.,]\d{3})\s+-->\s+((?:\d{1,4}:)?\d{1,2}:\d{2}[.,]\d{3})(?:[ \t]+.*)?$/u.exec(seg[i]);
   if(!m||(format==='srt'&&i===1&&!/^\d+$/u.test(seg[0].trim())))throw new Error('تعذّرت قراءة توقيت في ملف '+format.toUpperCase()+'.');
   const start=seconds(m[1]), end=seconds(m[2]), content=seg.slice(i+1).join('\n');
   if(start===null||end===null||end<=start||!content.trim())throw new Error('توقيت أو نصّ مقطع غير صالح.');
   cues.push({start,end,label:m[1]+' → '+m[2],content});
   if(cues.length>25000)throw new Error('يحتوي الملف على أكثر من 25 ألف مقطع. اختر جزءًا أصغر.');
  }
  if(!cues.length)throw new Error('لا يوجد نص موقّت في الملف.');
  return cues;
 }
 function validate(raw,surahs){
  if(!raw||!kinds.includes(raw.kind)||!valid(raw.id,75,false)||!/^[a-z0-9-]+$/u.test(raw.id)||
    !Number.isInteger(raw.surah)||!surahs.has(raw.surah)||!Number.isInteger(raw.first)||
    !Number.isInteger(raw.last)||raw.first<1||raw.last<raw.first||raw.last>surahs.get(raw.surah).count||
    !valid(raw.title,250)||!valid(raw.author,200)||!valid(raw.source,750)||
    !valid(raw.body,4*1024*1024,false)||!valid(raw.pack,80))
    throw new Error('تحقّق من السورة والآيات، وأدخل نصًّا صالحًا.');
  const clean={id:raw.id,kind:raw.kind,pack:packName(raw.pack),surah:raw.surah,first:raw.first,last:raw.last,
    title:raw.title.trim(),author:raw.author.trim(),source:raw.source.trim(),body:raw.body,enabled:raw.enabled!==false};
  if(raw.kind==='recording'){
   if(!forms.includes(raw.format)||!Object.hasOwn(statusLabels,raw.status))throw new Error('اختر نوع التفريغ ومصدره.');
   if(raw.video&&!youtubeId(raw.video))throw new Error('رابط التسجيل يجب أن يكون رابط YouTube صالحًا.');
   clean.format=raw.format;clean.status=raw.status;
   clean.video=raw.video?clipURL(youtubeId(raw.video)):'';
   // Validate, but do not store a second copy of the cue text or change the original.
   parseTimed(clean.body,clean.format);
  }
  return clean;
 }
 function collect(rows,surahs){
  if(!Array.isArray(rows)||rows.length>100)throw new Error('تعذّرت قراءة إضافات الحزم. الحد 100 إضافة.');
  const found=new Set(), result=[];let size=0;
  for(const raw of rows){
   const x=validate(raw,surahs);
   size+=x.body.length;
   if(size>24*1024*1024||found.has(x.id))throw new Error('النسخة تحتوي على إضافات مكررة أو نص كبير جدًا.');
   found.add(x.id);result.push(x);
  }
  return result;
 }
 function matches(rows,pack,s,a,z,enabledOnly=false){
  return rows.filter(x=>x.pack===packName(pack)&&x.surah===s&&x.first<=z&&x.last>=a&&(!enabledOnly||x.enabled));
 }
 function decode(bytes){
   const v=new Uint8Array(bytes);
   const encoding=v[0]===0xFF&&v[1]===0xFE?'utf-16le':v[0]===0xFE&&v[1]===0xFF?'utf-16be':'utf-8';
   try{return new TextDecoder(encoding,{fatal:true}).decode(v);}
   catch{throw new Error('لم تُقرأ ترميز الملف. احفظه UTF-8 أو UTF-16 مع علامة الترميز.');}
 }
 return {packName,seconds,youtubeId,clipURL,parseTimed,validate,collect,matches,decode,formatTime,statusLabels};
})();
