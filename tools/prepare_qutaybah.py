#!/usr/bin/env python3
"""Extract only verified verse-addressed classical glosses from Quranpedia book 341.

Run with the licensed 341 gzip and the verified predecessor archive, not with the
live per-ayah API. The edition's broad retrieval ranges are not verse evidence.
"""
from collections import defaultdict
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

from lxml import html

ROOT=Path(__file__).resolve().parent.parent
LOCK=json.loads((ROOT/'src/data-lock.json').read_text())
SOURCE_SHA='0f566aa46be740ddda299c6d3d978199af54f71ce4a1c17c6ee080fd2e20664a'
NUM=str.maketrans('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789')
MARK=re.compile(r'^\s*([٠-٩]{1,3})-\s*$')
IN_HEADING=re.compile(r'^\s*[,،]?(?:و\s*)?([٠-٩]{1,3})-\s*')
PLAIN=re.compile(r'^\s*(?:و\s*)?([٠-٩]{1,3})(-|\s)(?=\s*[\[\(\u0621-\u064a])')
MARKS=re.compile(r'[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06edـ]')
WORD=re.compile(r'[\u0621-\u063a\u0641-\u064a]+')
# These are quote-and-pointer entries with no independent gloss. Mixed entries
# with an actual explanation followed by a published cross-reference are kept.
POINTERS={(2,1),(5,33),(5,106),(6,74),(6,154),(7,17),(11,17),(11,107),
          (12,110),(14,7),(25,77),(27,11),(30,1),(30,28),(37,89),(44,29),
          (44,45),(50,27),(69,45),(77,30),(76,21),(104,7)}

# Manual corrections for misnumbered printed rubrics. The quoted anchor must
# still validate against the corrected verse. Coordinates include the page and a
# unique opening phrase so a future edition cannot change the target silently.
CORRECT=(
 (3,153,101,'و الامنه',(154,154),'و الامنه'),
 (5,48,126,'فمن تصدق به',(45,45),None),
 (7,5,146,'وادعوه خوفا وطمعا',(56,56),None),
 (21,17,243,'لا يسبقونه بالقول',(27,27),None),
 (30,26,290,'ان كذبوا بايات الله',(10,10),None),
 (34,26,306,'الا كافه للناس',(28,28),None),
 (38,58,328,'الغساق',(57,57),None),
 (55,66,383,'خيرات حسان',(70,70),None),
 (56,17,385,'باكواب واباريق',(18,19),None),
 (80,21,439,'فمن شاء ذكره',(12,12),None),
)


def verified_quran(path):
    with path.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=LOCK['base_archive_sha256']:
            raise ValueError('The predecessor archive is not the reviewed one.')
    with zipfile.ZipFile(path) as z:
        old=z.read('Tafsir Source Pack.html')
    q=base64.b64decode(re.search(rb'id="data-quran">([A-Za-z0-9+/=]+)',old).group(1),validate=True)
    if hashlib.sha256(q).hexdigest()!=LOCK['previous_payloads']['quran']:
        raise ValueError('The reference Qur’an text did not pass validation.')
    raw=subprocess.run(['node','-e','const fs=require("node:fs"),z=require("node:zlib");process.stdout.write(z.brotliDecompressSync(fs.readFileSync(0)));'],input=q,capture_output=True,check=True).stdout
    return {int(s):t for s,t in json.loads(raw).items()}


def events(fragment):
    doc=html.fragment_fromstring(fragment,create_parent='div')
    notes=doc.xpath('.//div[@class="foot-notes"]')
    numbers=set()
    for n in notes:
        numbers.update(re.findall(r'\(([٠-٩]{1,2})\)',n.text_content()))
        n.drop_tree()
    def clean(x):
        if not x:return ''
        return re.sub(r'\s*«([٠-٩]{1,2})»',lambda m:'' if m[1] in numbers else m[0],x.replace('\r',''))
    def walk(n):
        if n.tag=='span' and n.get('class')=='text-danger':
            m=MARK.fullmatch(n.text_content())
            if not m:raise ValueError('Unrecognized verse rubric.')
            yield int(m[1].translate(NUM));return
        if n.tag in ('br','p','tr','h3'):yield '\n'
        if n.tag=='td':yield '  '
        if n.text:yield clean(n.text)
        for child in n:
            yield from walk(child)
            if child.tail:yield clean(child.tail)
        if n.tag in ('p','tr','h3'):yield '\n'
    yield from walk(doc)


def clean(text):
    # Represent line breaks in the edition as plain text, not PDF/HTML markup.
    return '\n'.join(line.strip() for line in text.splitlines() if line.strip())


def initial_units(book):
    pages={}
    for row in book['ayahs']:
        for part in row['content']:
            # pp. 3–37 are back-indexed to sūrah 114 despite being the preface
            # and general vocabulary. Page 479 is a separate book colophon.
            p=part['page']
            if p<39 or p>478:continue
            assert part['part']=='1'
            key=(row['surah'],p)
            if key in pages and pages[key]!=part['text']:
                raise ValueError(f'Conflicting copies of this page: {key}.')
            pages[key]=part['text']
    units=[]
    active=None
    page_track={}
    last=(0,0)
    for (surah,page),fragment in sorted(pages.items()):
        if page in page_track and page_track[page]!=surah:
            raise ValueError('A cross-sūrah page was not reviewed.')
        page_track[page]=surah
        if last!=(surah,page-1): active=None
        elif active: active[4]+='\n'
        last=(surah,page)
        for sig in events(fragment):
            if isinstance(sig,int):
                active=[surah,sig,page,page,'']
                units.append(active)
            elif active is not None:
                active[4]+=sig
                if sig.strip():active[3]=page
    return units


def sub_units(entry):
    s,a,p,q,body=entry
    pages=(p,q)
    body=clean(body)
    nums=[a]
    # A chain of numbers before the first word labels one shared commentary.
    while (m:=IN_HEADING.match(body)):
        nums.append(int(m[1].translate(NUM)))
        body=body[m.end():]
    lines=[]
    for line in body.splitlines():
        # Some printed headings lost their color span in the upstream digitization.
        # Treat an unstyled verse label as a new address only on a new line, and
        # still require an independently checked opening quote before including it.
        m=PLAIN.match(line)
        n=int(m[1].translate(NUM)) if m else None
        if m and (m[2]=='-' or n in (40,53,156,285)) and lines:
            yield s,nums,*pages,clean('\n'.join(lines))
            nums=[n];lines=[line[m.end():].strip()]
        else:lines.append(line)
    yield s,nums,*pages,clean('\n'.join(lines))


def normalized(s):
    # Match wording, not vowel signs or Uthmani/Imlaei orthographic differences.
    s=MARKS.sub('',s).translate(str.maketrans('أإآٱىةؤئ','اااايهوي'))
    return [x for x in WORD.findall(s)]


def word_variants(text):
    # Glosses often cite the word without the Qur'an's definite article or
    # conjunction. An Uthmani dagger alif may be explicit in the printed gloss.
    out={text}
    if len(text)>4 and text[0] in 'وف':out.add(text[1:])
    out.update(x[2:] for x in tuple(out) if len(x)>4 and x.startswith('ال'))
    return out


def nearly(t,v):
    a,b=word_variants(t),word_variants(v)
    if a & b:return True
    # Orthographic fallback only on substantial stems, not one-letter matches.
    if any(len(x)>5 and len(y)>5 and x[-2:] in ('ون','ين') and y[-2:] in ('ون','ين')
           and x[:-2].replace('ا','')==y[:-2].replace('ا','') for x in a for y in b):return True
    return any(len(x.replace('ا',''))>=3 and x.replace('ا','')==y.replace('ا','') for x in a for y in b if max(len(x),len(y))>=4 and min(len(x),len(y))>=3)


def match(tokens, verse):
    """Score a quote at the start of a gloss, rather than later cross-references."""
    if not tokens:return 0
    c=0
    wrappers={'و','ف','وقوله','قوله','وقول','قال','تعالي','وقولها','الواو','قاله','وقولهم','وكذا'}
    for i,v in enumerate(verse):
        for j,w in enumerate(tokens[:4]):
            if j and tokens[j-1] not in wrappers:break
            if not nearly(w,v):continue
            u=min(len(tokens)-j,len(verse)-i)
            k=1
            while k<u and nearly(tokens[j+k],verse[i+k]): k+=1
            if k==1 and len(w)<4:continue
            score=sum(len(x) for x in tokens[j:j+k])+5*(k-1)-(w!=v)
            c=max(c,score)
    return c


def build(book,quran,*,report=False):
    grouped=defaultdict(list);rejected=[];patches=set()
    verse={s:[normalized(v) for v in vs] for s,vs in quran.items()}
    for unit in initial_units(book):
        for s,ids,p,q,body in sub_units(unit):
            if not body or ids!=sorted(set(ids)) or not 0<min(ids)<=max(ids)<=len(verse[s]):
                continue
            tokens=normalized(body)
            k=' '.join(tokens)
            for sc,a,page,prefix,target,shorten in CORRECT:
                if (s,ids[0],p)==(sc,a,page) and k.startswith(prefix):
                    ids=list(range(target[0],target[1]+1));patches.add((sc,a,page,prefix))
                    if shorten:
                        # This printed line runs into an unnumbered illustration of
                        # a word in a different sūrah. Keep only the securely placed
                        # first gloss. The source prose itself is otherwise intact.
                        body=body.split('\n',1)[0]
                        tokens=normalized(body)
                    break
            if any((s,n) in POINTERS for n in ids) and re.search(r"المشكل|قد تقدم|مبين",body):
                rejected.append((s,ids,p,'referral',body));continue
            low,high=ids[0],ids[-1]
            editor_locator='ص '+(str(p) if p==q else str(p)+' إلى '+str(q))
            here=max(match(tokens,verse[s][n-1]) for n in ids)
            outside=max((match(tokens,verse[s][n-1]) for n in range(max(1,low-4),min(high+4,len(verse[s]))+1) if n not in ids),default=0)
            if here<4 or outside>here+4:
                rejected.append((s,ids,p,'anchor',body));continue
            # Do not interpolate a number that the edition does not name.
            if ids==list(range(low,high+1)):
                grouped[str(s)].append([low,high,body,editor_locator])
            else:
                for n in ids:
                    if match(tokens,verse[s][n-1])>=4:
                        grouped[str(s)].append([n,n,body,editor_locator])
    for s,rows in grouped.items():
        ordered=sorted(rows,key=lambda r:(r[0],r[1]))
        grouped[s]=[r for i,r in enumerate(ordered) if i==0 or r!=ordered[i-1]]
    if report:
        for s,ids,p,kind,body in rejected:
            print(s,ids,p,kind,body.replace('\n',' ')[:120])
        print('Manual corrections matched:',sorted(patches))
    expected={(sc,a,p,prefix) for sc,a,p,prefix,*_ in CORRECT}
    if patches!=expected:
        raise ValueError(f'Manual verse-anchor review incomplete: {expected-patches}.')
    return dict(grouped)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dump',type=Path,required=True)
    p.add_argument('--base',type=Path,required=True)
    p.add_argument('--out',type=Path,required=True)
    p.add_argument('--audit',action='store_true')
    a=p.parse_args()
    raw=a.dump.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=SOURCE_SHA:
        raise ValueError('The Quranpedia download does not match the published checksum.')
    j=json.loads(gzip.decompress(raw))
    if j['book']['id']!=341 or j['book']['mohaqeq']!='سعيد اللحام' or j['license']['version']!='2026-08-10':
        raise ValueError('Unexpected edition metadata.')
    result=build(j,verified_quran(a.base),report=a.audit)
    data=json.dumps(result,ensure_ascii=False,separators=(',',':')).encode()
    a.out.write_bytes(data)
    print('Verified entries:',sum(map(len,result.values())),'sūrahs:',len(result),'sha256:',hashlib.sha256(data).hexdigest())


if __name__=='__main__':main()
