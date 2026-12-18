from pathlib import Path

def patch_app(src,here):
    def sub(old,new):
        nonlocal src
        if src.count(old)!=1:raise ValueError(f'Baseline application anchor mismatch: {old!r}')
        src=src.replace(old,new)
    sub("'use strict';\n", "'use strict';\n"+(here/'pack-adapter.js').read_text()+'\n')
    sub('const marked=new Set(cfg.sources.map(s=>s.id));','const marked=new Set(cfg.sources.filter(s=>!s.packOptIn).map(s=>s.id));')
    sub('const surahs=new Map', (here/'picker.js').read_text()+'\nconst surahs=new Map')
    sub("const words=node('span',sourceTitle(s));","const words=node('span',s.packLocal?portableSourceLabel(s):sourceTitle(s));")
    sub(' for(const s of cfg.sources)makeChoice(s,isTranslation(s)?translations:tafsir);',""" const query=($('tafsir-local-filter')?.value||'').trim().normalize('NFKC').toLocaleLowerCase();
 for(const s of allSources()){
  if(query&&!isTranslation(s)&&!s.title.normalize('NFKC').toLocaleLowerCase().includes(query))continue;
  makeChoice(s,isTranslation(s)?translations:tafsir);
 }""")
    sub('async function fromPack(id,surah,signal){','async function fromPack(id,surah,signal){\n if(portableLocal.has(id))return portableLocal.get(id)[surah]||[];')
    sub('for(const [a,b,text,extra] of await fromPack(id,s.number,signal)){','for(const [a,b,text,extra,scope,hints,flags] of await fromPack(id,s.number,signal)){')
    sub("passes.push({a,b,text,locator:isTranslation(source)?'':extra||'',notes:isTranslation(source)?extra||'':''});",
        "passes.push({a,b,text,locator:isTranslation(source)?'':extra||'',notes:isTranslation(source)?extra||'':'',scope:source.creditGroup==='portable-pack'?scope:null,hints,flags});")
    sub("if(source.creditGroup==='tafsircenter')","if(source.creditGroup==='portable-pack')return {text:source.credit+(source.packLocal?' · حزمة محلية غير مراجعة للنشر':''),url:source.url,license:source.licenseUrl};\n if(source.creditGroup==='tafsircenter')")
    sub("credit.text+(credit.license?' · '+credit.url+' · '+credit.license:'')","credit.text+(credit.url?' · '+credit.url:'')+(credit.license?' · '+credit.license:'')")
    # Retain historic export link format for original public sources.
    sub("return credit.text+(credit.url?' · '+credit.url:'')+(credit.license?' · '+credit.license:'');","return credit.text+((credit.license||source.creditGroup==='portable-pack')&&credit.url?' · '+credit.url:'')+(credit.license?' · '+credit.license:'');")
    sub("function reference(r,p){return label(r.surah.number,p.a,p.b);}","""function reference(r,p){return label(r.surah.number,p.a,p.b);}
function packHeading(p){return MawridPacks.qualifier(p.scope)||'';}
function packHints(p){return p.hints?.length?'إشارات الفهرس (ليست حدود التفسير): '+p.hints.join('، '):'';}
function packFlags(p){return p.flags?.length?p.flags.join(' · '):'';}
function packLocatorLabel(p){return p.scope&&!MawridPacks.isGrouped(p.scope)?'الموضع بحسب المصدر: ':'الموضع: ';}""")
    sub("""   verse(reference(r,p));
   if(p.locator)lines.push('الموضع: '+p.locator);
   lines.push('',p.text);""","""   if(p.scope){
    heading(4,packHeading(p)+' | '+(MawridPacks.isGrouped(p.scope)?'':'اختيار ')+'['+reference(r,p)+']');
    if(packHints(p))lines.push(packHints(p));
    if(packFlags(p))lines.push(packFlags(p));
   }else verse(reference(r,p));
   if(p.locator)lines.push(packLocatorLabel(p)+p.locator);
   lines.push('',p.text);""")
    sub(" h.append(nb(reference(r,p)));"," if(p.scope)h.append(node('span',packHeading(p)+(MawridPacks.isGrouped(p.scope)?'':' · اختيار '),'folio'));\n h.append(nb(reference(r,p)));")
    sub("const detail=p.locator;","const detail=p.scope&&p.locator?packLocatorLabel(p)+p.locator:p.locator;")
    sub("  if(print)appendPrintCredit(b,x.source);","  if(print||x.source.creditGroup==='portable-pack')appendPrintCredit(b,x.source);")
    sub("   row.append(rangeMeta(r,p,print?4:5),node('p',p.text,'text-block'));b.append(row);","""   row.append(rangeMeta(r,p,print?4:5));
   if(p.scope){
    row.dataset.scope=p.scope;
    if(packHints(p))row.append(node('p',packHints(p),'small'));
    if(packFlags(p))row.append(node('p',packFlags(p),'small'));
   }
   row.append(node('p',p.text,'text-block'));b.append(row);""")
    sub(" const known=$('permission-known');"," const known=$('permission-known');known.replaceChildren();")
    sub(" for(const s of cfg.sources){\n  const e=node('article'"," for(const s of allSources()){\n  const e=node('article'")
    sub("for(const s of cfg.sources)if(!isTranslation(s))marked.add(s.id);","for(const s of allSources())if(!isTranslation(s))marked.add(s.id);")
    sub("for(const s of cfg.sources)if(!isTranslation(s))marked.delete(s.id);","for(const s of allSources())if(!isTranslation(s))marked.delete(s.id);")
    sub("const ids=cfg.sources.map(q=>q.id).filter(id=>marked.has(id));","const ids=[...allSources()].map(q=>q.id).filter(id=>marked.has(id));")
    sub("setRange();paintSources();paintPermissions();","setupPortable();setRange();paintSources();paintPermissions();")
    return src
