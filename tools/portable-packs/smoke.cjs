'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),z=require('node:zlib');
const dir=process.argv[2]||'preview', index=fs.readFileSync(dir+'/index.html','utf8');
const raw=index.match(/id="config">([^<]+)<\/script>/)[1], cfg=JSON.parse(raw);
const built=fs.readFileSync(dir+'/'+index.match(/src="(assets\/app\.[a-f0-9]+\.js)"/)[1],'utf8');
const registry={}, listeners=new Map();
function el(tag){
 const classes=new Set(), n={tag,children:[],textContent:'',value:'',style:{},dataset:{},checked:false,listeners:{},
  addEventListener(k,fn){this.listeners[k]=fn}, append(...kids){this.children.push(...kids)},replaceChildren(...kids){this.children=kids},
  before(neighbor){this.prior=neighbor},focus(){},setAttribute(){}, get firstElementChild(){return this.children.find(x=>typeof x!=='string')},
  classList:{add:k=>classes.add(k),toggle(k,v){v?classes.add(k):classes.delete(k)},remove:k=>classes.delete(k)}};
 Object.defineProperty(n,'id',{get(){return this._id},set(v){registry[v]=this;this._id=v}});
 return n;
}
const document={createElement:el,getElementById:id=>registry[id]??=(el('div')),body:el('body')};
document.getElementById('config').textContent=raw;
const vmc=vm.createContext({document, URL, AbortController, Blob, DecompressionStream, TextDecoder, setTimeout, clearTimeout, console, fetch(){throw Error('No network in local fixture');}});
const app=vm.runInContext(built+'\n({compose,asTxt,printTree,allSources,marked,portableLocal,MawridPacks,surahs})',vmc);
const fixture=JSON.parse(fs.readFileSync(__dirname+'/fixture.json','utf8'));
async function simulate(){
 assert.equal(app.marked.size,cfg.sources.length);
 assert.equal(app.portableLocal.size,0);
 const files=registry['tafsir-local-files'];
 const second=JSON.parse(JSON.stringify(fixture));
 second.book.title='Other fixture';
 second.chapters['114']=[{from:1,to:2,text:'<img src="https://secret.invalid/"> نص محلي',scope:'verified-group',sourceAyahs:[1,2]}];
 second.provenance.publicEligible=true;
 const serialized=JSON.stringify(second);
 files.files=[{size:500,text:async()=>'<bad>'},{size:2000,text:async()=>JSON.stringify(fixture)},{size:serialized.length,text:async()=>serialized}];
 await files.listeners.change();
 assert.equal(app.portableLocal.size,2);
 assert.equal(app.marked.size,cfg.sources.length);
 assert.equal(registry['tafsir-local-status'].textContent.includes('ملف JSON غير صالح'),true);
 assert.match(registry['tafsir-local-status'].textContent,/2/);
 const here=app.surahs.get(5), signal=new AbortController().signal;
 const r=await app.compose(here,32,32,false,['local-pack-1'],signal);
 const latin=app.asTxt(r);
 assert.match(latin,/سياق من فهرس المصدر/);
 assert.match(latin,/إشارات الفهرس \(ليست حدود التفسير\): 32، 33/);
 assert.match(latin,/Example digital locator/);
 assert.match(latin,/حزمة محلية غير مراجعة للنشر/);
 assert.doesNotMatch(latin,/نموذج عنوان تجريبي فقط/);
 const next=await app.compose(here,33,33,false,['local-pack-1'],signal);
 assert.match(app.asTxt(next),/عنوان الآية فقط/);
 assert.doesNotMatch(app.asTxt(next),/هذه مادة تجريبية للفهرسة/);
 const absent=await app.compose(here,34,34,false,['local-pack-1'],signal);
 assert.equal(absent.sources.length,0);
 const grouped=await app.compose(app.surahs.get(114),2,2,false,['local-pack-2'],signal);
 assert.match(app.asTxt(grouped),/سياق مضاف محليًا/);
 assert.doesNotMatch(app.asTxt(grouped),/تفسير مجموعة آيات/);
 const print=el('div');app.printTree(print,grouped,Infinity,true);
 const flat=n=>typeof n==='string'?[n]:[n,...n.children.flatMap(flat)];
 const printed=flat(print);
 assert(printed.some(x=>x.tag==='p'&&x.textContent.includes('<img')));
 assert(!printed.some(x=>x.tag==='img'));
 assert(printed.some(x=>x.tag==='div'&&x.dataset.scope==='user-supplied-context'));
 const filter=registry['tafsir-local-filter'];filter.value='other';filter.listeners.input();
 assert.equal(registry.choices.children.length,1);
 assert.match(registry.choices.children[0].children[1].textContent,/Other fixture/);
 const clear=registry['tafsir-local-clear'];clear.listeners.click();assert.equal(app.portableLocal.size,0);assert.equal([...app.allSources()].length,cfg.sources.length);
 const invalid=JSON.parse(JSON.stringify(fixture));invalid.chapters[5][0].to=121;
 assert.throws(()=>app.MawridPacks.normalize(invalid,new Map(cfg.surahs.map(s=>[s.number,s.count]))));
 if(process.argv[3]){
  const compressed=new Blob([fs.readFileSync(process.argv[3])]);
  files.files=[{name:'real.json.gz',size:compressed.size,stream:()=>compressed.stream()}];await files.listeners.change();
  assert.equal(app.portableLocal.size,1,registry['tafsir-local-status'].textContent);
  for(const [s,a,b] of [[1,1,7],[2,1,286],[5,20,40],[114,1,6]]){
   const result=await app.compose(app.surahs.get(s),a,b,false,['local-pack-3'],signal);
   assert(result.commentaries[0].passes.length>0);
   assert(result.commentaries[0].passes.every(x=>x.scope==='source-route-context'));
   console.log('Real imported range',s,a,b,result.commentaries[0].passes.length);
  }
 }
 console.log('Exact bundle: multi-file, invalid JSON, labels, no hint-based reattribution, range, literal DOM, TXT and print DOM, clear/sources, search, no fetch');
}
simulate().catch(e=>{console.error(e);process.exitCode=1;});
