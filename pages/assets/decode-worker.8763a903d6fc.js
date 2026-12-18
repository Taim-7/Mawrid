'use strict';
importScripts('./decoder.79717573a26e.js');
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
self.onmessage=({data:{bytes,surah}})=>{
 try{
  const dec=globalThis.SourcePackBrotli.brotliDecode;
  const json=new TextDecoder('utf-8',{fatal:true}).decode(dec(new Int8Array(bytes)));
  self.postMessage({rows:onlySurah(json,surah)});
 }catch{
  self.postMessage({error:true});
 }
};
