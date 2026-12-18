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
