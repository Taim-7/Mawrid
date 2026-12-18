from pathlib import Path
import argparse,json,gzip,re,hashlib,collections,unicodedata
from html.parser import HTMLParser
root=Path(__file__).resolve().parent.parent
p=argparse.ArgumentParser(description="Prepare locked classical additions from local, previously verified official dumps.")
p.add_argument("--upstream",type=Path,required=True)
p.add_argument("--out",type=Path,required=True)
opts=p.parse_args()
opts.out.mkdir(parents=True,exist_ok=True)
cfg=json.loads((root/"src/catalog.json").read_text())
manifest=json.loads((opts.upstream/"manifest.json").read_text());delta=json.loads((opts.upstream/"changes.json").read_text())
lock=json.loads((root/"src/data-lock.json").read_text())
assert manifest['version']=='2026-12-16'
quran_pedia_terms='https://api.quranpedia.net/dumps/LICENSE.md'
addr=[None]+[(s['number'],a) for s in cfg['surahs'] for a in range(1,s['count']+1)]; indices={x:i for i,x in enumerate(addr) if x}
def fetch_cached(i):
 name=f'tafsir-book-{i}.json.gz'
 m=next(x for x in manifest['files'] if x['name']==name)
 b=(opts.upstream/name).read_bytes()
 assert len(b)==m['bytes'] and hashlib.sha256(b).hexdigest()==m['sha256']
 assert not any(i in x['books'] for x in [*delta['removed'],*manifest['removed_books']])
 for k in ('books','ayah_book_contents'):
  a=delta['changes'][k]; assert not a['truncated']
  assert not any(v.get('id')==i or v.get('book_id')==i for v in a['rows'])
 data=json.loads(gzip.decompress(b));assert data['book']['id']==i
 return data,m
class Body(HTMLParser):
 def __init__(self):super().__init__(convert_charrefs=True);self.out=[];self.notes=False
 def handle_starttag(self,t,attributes):
  a=dict(attributes)
  if self.notes:return
  if t=='div' and a.get('class')=='foot-notes':self.notes=True;return
  if t in ('br','p'):self.out.append('\n')
  elif t in ('strong','span'):pass
  else:raise ValueError(t)
 def handle_endtag(self,t):
  if t=='p' and not self.notes:self.out.append('\n')
  elif not self.notes and t not in ('strong','span','br'):raise ValueError(t)
 def handle_data(self,d):
  if not self.notes:self.out.append(d)
 def handle_comment(self,d):raise ValueError('unexpected markup')
def flat(text):
 b=Body();b.feed(text);b.close()
 return ''.join(b.out).replace('\r\n','\n').replace('\r','').strip()
def unmark(text):return ''.join(c for c in unicodedata.normalize('NFKD',text) if unicodedata.category(c)!='Mn')
supp={}
for id,i in [('ath-thawri',27758),('ibn-mundhir',295)]:
 data,file=fetch_cached(i); editions=collections.defaultdict(lambda:(set(),set())); skipped=collections.Counter()
 assert data['license']['version']=='2026-08-10'
 assert (i==27758 and data['book']['author']['id']==14513) or (i==295 and data['book']['author']['id']==4883)
 for row in data['ayahs']:
  s,a=row['surah'],row['ayah']; index=indices[(s,a)]
  if i==295 and s not in (2,3,4):
   skipped['preface or outside printed surviving chapters']+=1;continue
  for p in row['content']:
   if not re.fullmatch(r'\d{1,4}(?:,\d{1,4}){0,285}',p.get('ayahs') or ''):
    skipped['bad verse range']+=1;continue
   key=tuple(map(int,p['ayahs'].split(',')))
   if index not in key or key!=tuple(range(key[0],key[-1]+1)) or any(not 0<n<len(addr) or addr[n][0]!=s for n in key):
    skipped['bad verse anchors']+=1;continue
   page=p['page']; volume=p['part']
   if not isinstance(page,int) or not 1<=page<=1000 or volume not in ('1','2') or (i==295 and page<39):
    skipped['bad locator or introduction']+=1;continue
   try: text=flat(p['text'])
   except ValueError:skipped['unhandled document formatting']+=1;continue
   cleaned=unmark(text)
   if not text or re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|(?:قال|قلت|كتب)\s+المحقق|حقوق الطبع|الحقوق محفوظة|مقدمة التحقيق|قدم للكتاب|مقدمة المحقق',cleaned):
    skipped['empty or modern note']+=1;continue
   if i==295 and not re.search(r'(?m)^\s*[٠-٩]{1,4}\s*[-–]\s*(?:حدثنا|أخبرنا|قال|أنا|ذكر)',cleaned):
    # It is safer to omit a continuation-only page than to silently assign printed apparatus.
    skipped['no opening report marker']+=1;continue
   if i==27758 and not re.search(r'(?m)^\s*[٠-٩]{1,4}\s*[:\-–]',cleaned):
    skipped['no report marker']+=1;continue
   group,confirm=editions[key];group.add((int(volume),page,text));confirm.add(index)
 output=collections.defaultdict(list)
 for key,(group,confirm) in sorted(editions.items()):
  if confirm!=set(key) or len(group)!=len(set((v,p) for v,p,t in group)):
   skipped['not confirmed at every key or conflicting locator']+=1;continue
  s,a=addr[key[0]]; _,b=addr[key[-1]]
  rows=sorted(group)
  # Refuse to pass off disjoint, partially omitted page text as a single continuous report.
  for v,p,t in rows:
   loc=('ص '+str(p)+' (ترقيم النسخة الرقمية)') if i==27758 else ('ج '+str(v)+'، ص '+str(p)+' (المتن من النسخة الرقمية)')
   output[str(s)].append([a,b,t,loc])
 samples=[(a,b,p) for a,b,t,p in output.get('5',[]) if b>=20 and a<=40]
 if i==27758: assert len(samples)==1 and samples[0][:2]==(20,20)
 if i==295: assert not output.get('5') and all(int(key) in (2,3,4) for key in output) and any(a==272 for a,b,t,p in output['2'])
 covered=sum(len({a for x,y,*_ in r for a in range(x,y+1)}) for r in output.values())
 assert covered>100
 plain=json.dumps(output,ensure_ascii=False,separators=(',',':')).encode('utf-8')
 if hashlib.sha256(plain).hexdigest()!=lock['new_payloads'][id]:raise ValueError('Review required after upstream change: '+id)
 target=opts.out/f'{id}.json'
 if target.exists() and target.read_bytes()!=plain:raise ValueError('Refusing to replace different existing bytes: '+str(target))
 if not target.exists():target.write_bytes(plain)
 print(id, covered, 'verse addresses; verified')
