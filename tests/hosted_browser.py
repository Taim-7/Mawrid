#!/usr/bin/env python3
"""Use the served page under the real GitHub Pages-style /mawrid/ path."""
import argparse
import gzip
import xml.etree.ElementTree as ET
import hashlib
import http.server
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright
from pypdf import PdfReader

class Site(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        partial=unquote(urlsplit(self.path).path)
        if not partial.startswith('/mawrid/') or '..' in partial.split('/'):
            self.send_error(404);return
        name=partial[len('/mawrid/'):].strip('/') or 'index.html'
        self.server.trace.append(name)
        if self.server.damage==name:
            b=(self.server.root/name).read_bytes()
            b=bytes([b[0]^1])+b[1:]
            self.send_response(200);self.send_header('Content-Type','application/octet-stream')
            self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
            return
        if self.server.delay==name:time.sleep(0.5)
        self.path='/'+name
        return super().do_GET()
    def log_message(self,*_): pass

def source(root,info,key,surah):
    full=b''.join((root/part['path']).read_bytes() for part in info['assets'][key]['parts'])
    assert hashlib.sha256(full).hexdigest()==info['assets'][key]['sha256']
    unpacked=subprocess.run(['node','-e',"const fs=require('fs'), z=require('zlib');process.stdout.write(z.brotliDecompressSync(fs.readFileSync(0)));"],
         input=full,capture_output=True,check=True).stdout
    return json.loads(unpacked)[str(surah)]

def normalize(text):return ' '.join(text.split())

def run(root, proof=None, executable=None, cdp=None, screenshots=False, pdf_bridge=None, require_zamanin=False):
    contents=(root/'index.html').read_text(encoding='utf-8')
    cfg=json.loads(re.search(r'id="config">([^<]+)</script>',contents)[1])
    shell_files=re.findall(r'(?:src|href)="(assets/(?:app|style)\.[a-f0-9]+\.(?:js|css))"',contents)
    assert len(shell_files)==2
    assert not re.search(r'pdf-min-margins|pdf-no-margins|minimum-margins|mawridTight|pdf-margins',
                       contents+''.join((root/p).read_text(encoding='utf-8') for p in shell_files))
    has_picker=any('tafsir-local-files' in (root/p).read_text(encoding='utf-8') for p in shell_files if p.endswith('.js'))
    known={key:source(root,cfg,key,5) for key in ('quran','saheeh','hilali-khan','ibn-qutaybah','samani')}
    entry=lambda key,n:next(r for r in known[key] if r[0]==r[1]==n)
    expected=entry('hilali-khan',32)[2]
    expected_saheeh=entry('saheeh',32)[2]
    zamanin='ibn-abi-zamanin'
    has_zamanin=zamanin in cfg['assets']
    assert not require_zamanin or has_zamanin
    if has_zamanin:
       known[zamanin]=source(root,cfg,zamanin,5)
       assert all(not any(a<=n<=b for a,b,*_ in known[zamanin]) for n in (36,39,40))
    new_sources={'tabari-quranpedia': (29,40), 'makki': (35,37)}
    for key, holes in new_sources.items():
       if key in cfg['assets']:
          known[key]=source(root,cfg,key,5)
          assert all(not any(a<=n<=b for a,b,*_ in known[key]) for n in holes)
    known_lex=next(r for r in known['ibn-qutaybah'] if r[0] <= 32 <= r[1])
    handler=lambda *a,**kw:Site(*a,directory=str(root),**kw)
    with http.server.ThreadingHTTPServer(('127.0.0.1',0),handler) as server:
      server.root=root;server.trace=[];server.damage=None;server.delay=None
      thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
      address='http://127.0.0.1:'+str(server.server_port)+'/mawrid/'
      try:
       with sync_playwright() as pw:
        if cdp:
         browser=pw.chromium.connect_over_cdp(cdp,timeout=15_000)
         context=browser.contexts[0]
         context.grant_permissions(['clipboard-read','clipboard-write'])
        else:
         browser=pw.chromium.launch(executable_path=executable,headless=True,
           args=['--no-sandbox','--disable-dev-shm-usage'])
         context=browser.new_context(viewport={'width':1080,'height':810},accept_downloads=True,permissions=['clipboard-read','clipboard-write'])
        print('Chromium engine '+browser.version,flush=True)
        blocked=[]; private_network=[]
        def route(route):
          request=route.request; url=request.url
          if not url.startswith(address) or request.method!='GET' or request.post_data:
             blocked.append((request.method,url));route.abort()
          else:
             private_network.append(url)
             route.continue_()
        context.route('**/*',route)
        context.add_init_script("""window.testPrintCount=0;window.print=()=>{document.documentElement.dataset.printCalled=String(++window.testPrintCount);};
                  window.testStorage=[];
                  for(const k of ['localStorage','sessionStorage','indexedDB'])
                    Object.defineProperty(window,k,{get(){window.testStorage.push(k);throw Error('Browser-private storage is off limits');}});
                  document.addEventListener('securitypolicyviolation',e=>{(window.cspEvents ||= []).push(e.violatedDirective);});""")
        page=context.pages[0] if cdp else context.new_page()
        page.set_viewport_size({'width':1080,'height':810})
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(address+'?view=classic',wait_until='networkidle',timeout=45000)
        el=page.locator
        try:
          expect(el('#surah')).to_have_value('5',timeout=22000)
        except Exception:
          print('Boot evidence:',page.url,server.trace,errors,blocked,flush=True)
          raise
        assert el('#surah option').count()==114
        assert not [n for n in server.trace if n.endswith('.bin')],server.trace
        assert el('#local-editor, #update-check, #import-source, #backup-file').count()==0
        assert el('input[type=file]').count()==int(has_picker)
        if has_picker:
           field=el('#tafsir-local-files')
           assert field.get_attribute('accept')=='.json,.json.gz,application/json,application/gzip'
           assert field.get_attribute('multiple') is not None and field.get_attribute('autocomplete')=='off'
           assert field.get_attribute('name') is None and field.evaluate('input=>input.form===null')
        assert not page.evaluate('window.testStorage')
        assert {row.get_attribute('value') for row in el('#choices input').all()}=={x['id'] for x in cfg['sources'] if x['kind']!='translation'}
        assert el('#translation-choice input:checked, #choices input:checked').count()==len(cfg['sources'])
        assert el('#settings-jump').count()==1 and el('dialog#settings').count()==1
        assert el('dialog#settings').is_hidden()
        assert not el('#export-arabic').is_checked()
        assert el('#pdf-min-margins, #pdf-no-margins, .pdf-margins').count()==0
        expect(el('#pdf-help')).to_contain_text('حفظ بتنسيق PDF')
        if 'makki' in cfg['assets']:
           pinned=next(x['title'] for x in cfg['sources'] if x['id']=='makki')
           assert 'مكّي' in pinned
           label_makki=pinned.replace('مكّي','مكي')
           expect(el('label:has(#select-makki) span')).to_have_text(label_makki)
        assert el('#select-mukhtasar').count()==0
        page.locator('#settings-jump').click()
        expect(el('#permission-known')).to_contain_text('QuranEnc')
        assert el('a[href="notices/Tanzil-notice.txt"]').count()==1 and el('a[href="data-sources.json"]').count()==1
        assert el('#permission-known a[href="https://api.quranpedia.net/dumps/LICENSE.md"]').count()>0
        el('#close-settings').click()
        assert el('dialog#settings').is_hidden()
        expect(el('#settings-jump')).to_be_focused()
        # Native close immediately restores focus; its later close event must
        # not steal it back if the reader has already moved to an input.
        focused=page.evaluate("""async () => {
          const dialog=document.getElementById('settings'), opener=document.getElementById('settings-jump');
          opener.focus();opener.click();
          const closed=new Promise(ok=>dialog.addEventListener('close',()=>queueMicrotask(()=>ok(document.activeElement.id)),{once:true}));
          document.getElementById('close-settings').click();
          document.getElementById('first').focus();
          return closed;
        }""")
        assert focused=='first',f'Queued dialog close stole focus: {focused}'
        el('#last').fill('٣١')
        expect(el('#last')).to_have_value('٣١')
        el('#first').fill('٣٢')
        expect(el('#first')).to_have_value('٣٢')
        expect(el('#last')).to_have_value('٣١')
        expect(el('#range-summary')).to_have_text('حدّد الآيات')
        el('#prepare').click()
        expect(el('#status')).to_contain_text('اكتب رقم الآية الأخيرة')
        expect(el('#last')).to_be_focused()
        expect(el('#preview')).to_be_hidden()
        for action in ('#copy-text','#download-text','#print'):
           expect(el(action)).to_be_disabled()
        assert not [n for n in server.trace if n.endswith('.bin')],server.trace
        print('✓ Project subpath, 114 sūrahs, translation defaults, no eager corpus fetch, no upload/storage/update or outside requests, accessible provenance and invalid range handling',flush=True)
        el('#last').fill('٣٣');el('#select-ibn-qutaybah').check();el('#export-arabic').check()
        if has_zamanin:
           assert el('#select-'+zamanin).count()==1
           el('#select-'+zamanin).check()
        el('#prepare').click()
        expect(el('#status')).to_have_text('الملف جاهز.',timeout=25_000)
        assert el('#preview [data-source=hilali-khan] li .translation-body p').first.text_content()==expected
        assert el('#preview [data-source=saheeh] li .translation-body p').first.text_content()==expected_saheeh
        assert el('#preview [data-source=ibn-qutaybah] .text-block').first.text_content()==known_lex[2]
        if has_zamanin:
           assert el('#preview [data-source='+zamanin+'] .text-block').all_text_contents()==[entry(zamanin,n)[2] for n in (32,33)]
           assert el('#preview [data-source='+zamanin+'] .source-locator span').all_text_contents()==[entry(zamanin,n)[3] for n in (32,33)]
        for key in new_sources:
           if key in known:
              assert el('#preview [data-source='+key+'] .text-block').all_text_contents()==[entry(key,n)[2] for n in (32,33)]
              assert el('#preview [data-source='+key+'] .source-locator span').all_text_contents()==[entry(key,n)[3] for n in (32,33)]
        assert el('#preview-ayahs .verse-body').first.text_content()==known['quran'][31]
        assert el('#preview [data-source=hilali-khan] li .translation-note').count()==sum(bool(entry('hilali-khan',i)[3]) for i in (32,33))
        assert el('#preview .rights-footer, #preview .source-publication, #download-manifest').count()==0
        assert 'نسبة النصوص' not in el('#preview').inner_text()
        if proof and screenshots:page.screenshot(path=str(proof/'desktop.png'))
        el('#copy-text').click()
        expect(el('#copy-feedback')).to_have_text('نُسخ النص.')
        copied=page.evaluate('navigator.clipboard.readText()')
        assert all(x in copied for x in (expected,expected_saheeh,known_lex[2],known['quran'][31],'QuranEnc.com','Tanzil Project'))
        assert 'نسبة النصوص' not in copied and 'Quranpedia' not in copied and 'Open Quran' not in copied
        assert 'CC BY-SA 4.0' in copied
        # Raw addresses belong only to conditions for reusing the optional
        # Tanzil scripture and the CC BY-SA Wikisource transcription.
        bukhari_meta=next(s for s in cfg['sources'] if s['id']=='bukhari-tafsir')
        required_urls={bukhari_meta['url'],bukhari_meta['licenseUrl'],*re.findall(r'https?://[^\s<>()]+',cfg['quranNotice'])}
        assert set(re.findall(r'https?://[^\s<>()]+',copied))==required_urls
        if 'makki' in cfg['assets']:
           assert '\n### '+label_makki+'\n' in copied and '\n### '+pinned+'\n' not in copied
           expect(el('#preview [data-source=makki]>h4')).to_have_text(label_makki)
        # Scope is explicit even without rich text. An edition's own notes and
        # printed/online folios are metadata for a passage, not part of the quote.
        assert copied.startswith('# ') and copied.count('\n## ترجمات معاني الآيات\n')==1
        assert copied.count('\n## نص الآيات\n')==1 and copied.count('\n## التفسير\n')==1
        for key in ('saheeh','hilali-khan'):
           meta=next(s for s in cfg['sources'] if s['id']==key)
           block=copied.split('\n### '+meta['translator']+'\n',1)[1].split('\n#',1)[0]
           # The credit belongs to the translation and precedes its first verse.
           assert meta['publisher'] in block and 'QuranEnc.com' in block
           for n in (32,33):
              row=entry(key,n)
              exact=f'#### [5:{n}]\n'+row[2]+('\n\nTranslation notes:\n'+row[3] if row[3] else '')+'\n'
              assert copied.count(exact)==1
        lex_title=next(s['title'] for s in cfg['sources'] if s['id']=='ibn-qutaybah')
        assert f'### {lex_title}\n\n#### [5:32]\nالموضع: {known_lex[3]}\n\n{known_lex[2]}\n' in copied
        assert copied.index('QuranEnc.com') < copied.index(expected_saheeh)
        assert copied.index('Tanzil Project') < copied.index(known['quran'][31])
        if has_zamanin:
           assert all(entry(zamanin,n)[2] in copied for n in (32,33))
        for key in new_sources:
           if key in known: assert all(entry(key,n)[2] in copied for n in (32,33))
        with page.expect_download() as wait:el('#download-text').click()
        down=wait.value
        assert down.suggested_filename.endswith('_32-33.txt')
        assert Path(down.path()).read_text(encoding='utf-8')==copied
        if proof:(proof/'Al-Maidah_32-33.txt').write_bytes(Path(down.path()).read_bytes())
        print('✓ All sources default on; single top dialog and identical clipboard/TXT without a references appendix',flush=True)
        el('#print').click();expect(el('html')).to_have_attribute('data-print-called','1')
        for key in new_sources:
           if key in known:
              assert el('#print-document [data-source='+key+'] .text-block').all_text_contents()==[entry(key,n)[2] for n in (32,33)]
        assert el('#print-document [data-source=hilali-khan] li .translation-body p').first.text_content()==expected
        assert el('#print-document #print-ayahs .verse-body').first.text_content()==known['quran'][31]
        if 'makki' in cfg['assets']:expect(el('#print-document [data-source=makki]>h3')).to_have_text(label_makki)
        assert el('#print-document [data-source=saheeh] h4.verse-reference').all_text_contents()==['5:32','5:33']
        assert el('#print-document [data-source=saheeh] .translation-note').all_text_contents()==[entry('saheeh',n)[3] for n in (32,33)]
        for key in ('saheeh','hilali-khan'):
           meta=next(s for s in cfg['sources'] if s['id']==key)
           credit=el('#print-document [data-source='+key+'] .source-publication')
           expect(credit).to_have_text(f"{meta['publisher']} · QuranEnc.com · v{meta['version']}")
           assert credit.locator('a').count()==0
           assert el('#permission-known a[href="'+meta['url']+'"]').count()==1
        assert set(el('#print-document a').evaluate_all("(links) => links.map(x=>x.getAttribute('href'))"))=={bukhari_meta['url'],bukhari_meta['licenseUrl']}
        assert el('#print-document [data-source=ibn-qutaybah] h4 .folio').first.text_content()==known_lex[3]
        with tempfile.TemporaryDirectory(prefix='mawrid-proof-') as temp:
         path=(proof or Path(temp))/'mawrid-print-verification.pdf'
         def capture_pdf(target):
           if pdf_bridge:
             for old in ('print.pdf','print.error'):(pdf_bridge/old).unlink(missing_ok=True)
             (pdf_bridge/'print.request').touch()
             for _ in range(500):
               if (pdf_bridge/'print.pdf').is_file():break
               if (pdf_bridge/'print.error').is_file():raise AssertionError((pdf_bridge/'print.error').read_text())
               time.sleep(.12)
             shutil.copyfile(pdf_bridge/'print.pdf',target)
           else:page.pdf(path=str(target),format='A4',prefer_css_page_size=True,print_background=True,tagged=True)
         capture_pdf(path)
         pdf=PdfReader(path)
         assert 1<=len(pdf.pages)<=40 and pdf.root_object.get('/StructTreeRoot')
         printable=normalize(subprocess.run(['pdftotext','-raw',str(path),'-'],check=True,capture_output=True,text=True).stdout)
         assert normalize(expected).split('(')[0].strip()[:30] in printable
         assert 'Tanzil Project' in printable and 'QuranEnc.com' in printable
         assert 'Translation notes' in printable
         # A structural page may not consist solely of page counters/decoration.
         page_text=subprocess.run(['pdftotext','-raw',str(path),'-'],check=True,capture_output=True,text=True).stdout
         assert all(sum(c.isalpha() for c in b)>12 for b in page_text.rstrip('\f\n').split('\f'))
         assert 'file:' not in printable and 'Mawrid ·' not in printable
         assert 'Quranpedia' not in printable and 'نسبة النصوص' not in printable
         def pdf_links(doc):
           seen=set()
           for sheet in doc.pages:
             for item in sheet.get('/Annots',[]):
               link=item.get_object().get('/A')
               if link and link.get('/URI'):seen.add(str(link['/URI']))
           return seen
         for key in ('saheeh','hilali-khan'):
           meta=next(s for s in cfg['sources'] if s['id']==key)
           assert normalize(f"{meta['publisher']} · QuranEnc.com · v{meta['version']}") in printable
         approved_print_links={bukhari_meta['url'],bukhari_meta['licenseUrl']}
         assert approved_print_links<=pdf_links(pdf)<=required_urls
         print(f'✓ Mixed-script 5:32–33 exact source, verse and notes, native clipboard/TXT, mandatory inline credits and actual tagged {len(pdf.pages)}-page Chromium PDF',flush=True)
         extent=ET.fromstring(subprocess.run(['pdftotext','-bbox',str(path),'-'],capture_output=True,check=True).stdout)
         sheets=extent.findall('.//{*}page')
         assert len(sheets)==len(pdf.pages)
         for sheet in sheets:
           words=sheet.findall('.//{*}word')
           assert words and min(float(w.get('xMin')) for w in words)>20
           assert min(float(w.get('yMin')) for w in words)>=0
           assert max(float(w.get('xMax')) for w in words)<float(sheet.get('width'))-20
           assert max(float(w.get('yMax')) for w in words)<=float(sheet.get('height'))
        for key in ['saheeh','hilali-khan']+[s['id'] for s in cfg['sources'] if s['kind']!='translation' and s['id']!='ibn-qutaybah']:
          if el('#select-'+key).is_checked(): el('#select-'+key).uncheck()
        el('#export-arabic').uncheck()
        el('#first').fill('31');el('#last').fill('31');el('#prepare').click()
        expect(el('#status')).to_contain_text('لا نص للآيات المختارة')
        assert el('#download-text').is_disabled()
        el('#select-ibn-qutaybah').uncheck()
        if has_zamanin:
           el('#select-'+zamanin).check()
           for n in (36,39,40):
             el('#last').fill(str(n));el('#first').fill(str(n));el('#prepare').click()
             expect(el('#status')).to_contain_text('لا نص للآيات المختارة')
             assert el('#download-text').is_disabled()
             assert el('#preview').is_hidden()
           el('#select-'+zamanin).uncheck()
           print('✓ Ibn Abī Zamanīn: one exact edition; 5:32–33 text and printed locators; no fabricated 5:36, 39 or 40',flush=True)
        for key,holes in new_sources.items():
           if key not in known:continue
           el('#select-'+key).check()
           for n in holes:
              el('#first').fill(str(n));el('#last').fill(str(n));el('#prepare').click()
              expect(el('#status')).to_contain_text('لا نص للآيات المختارة')
              assert el('#download-text').is_disabled()
           el('#select-'+key).uncheck()
           print('✓ '+key+' exact verse text, printed locators and omission of ambiguous or unfinished material',flush=True)
        page.reload(wait_until='networkidle')
        for source_id in (source['id'] for source in cfg['sources']): el('#select-'+source_id).uncheck()
        # Published by al-Nasāʾī as ONE joint entry, and not limited to
        # the interior verses requested. Do not reassign or repeat his words.
        el('#select-nasai').check();el('#first').fill('91');el('#last').fill('92');el('#prepare').click()
        expect(el('#status')).to_have_text('الملف جاهز.',timeout=25_000)
        joint=next(r for r in source(root,cfg,'nasai',5) if r[:2]==[90,93])
        assert el('#preview [data-source=nasai] .text-block').all_text_contents()==[joint[2]]
        assert el('#preview [data-source=nasai] h5.source-locator bdi').all_text_contents()==['5:90–93']
        el('#copy-text').click();expect(el('#copy-feedback')).to_have_text('نُسخ النص.')
        joint_txt=page.evaluate('navigator.clipboard.readText()')
        assert joint_txt.count('#### [5:90–93]')==joint_txt.count(joint[2])==1
        assert 'الموضع: '+joint[3] in joint_txt and '#### [5:91]' not in joint_txt and '#### [5:92]' not in joint_txt
        with page.expect_download() as wait:el('#download-text').click()
        joint_file=Path(wait.value.path()).read_bytes()
        assert joint_file==joint_txt.encode('utf-8')
        if proof:(proof/'Al-Maidah_91-92.txt').write_bytes(joint_file)
        el('#print').click();expect(el('html')).to_have_attribute('data-print-called','1')
        assert el('#print-document [data-source=nasai] h4.source-locator bdi').all_text_contents()==['5:90–93']
        assert el('#print-document [data-source=nasai] .text-block').all_text_contents()==[joint[2]]
        print('✓ Interior 5:91–92 retains the joint 5:90–93 commentary once, its edition locator and full text in preview, clipboard, TXT and print DOM',flush=True)
        # Re-open to bypass the successful example in the in-memory cache.
        page.reload(wait_until='networkidle')
        for source_id in (source['id'] for source in cfg['sources']): el('#select-'+source_id).uncheck()
        el('#select-nasai').check();el('#first').fill('32');el('#last').fill('33')
        server.damage=cfg['assets']['nasai']['parts'][0]['path']
        el('#prepare').click()
        expect(el('#status')).to_contain_text('لم تُطابق')
        assert el('#download-text').is_disabled()
        # The interrupted request must not install a mismatched or stale result.
        server.damage=None
        el('#select-nasai').uncheck();el('#select-samani').check()
        server.delay=cfg['assets']['samani']['parts'][0]['path']
        # A new chapter while loading invalidates the old preview.
        el('#prepare').click();el('#last').fill('32')
        expect(el('#status')).to_contain_text('تغيّر الاختيار')
        server.delay=None
        expect(el('#prepare')).to_be_enabled()
        el('#prepare').click();expect(el('#status')).to_have_text('الملف جاهز.',timeout=25_000)
        assert '5:33' not in [q.text_content() for q in el('#preview bdi.passage-no').all()]
        expect(el('#download-text')).to_be_enabled()
        assert not errors,errors
        assert not blocked,blocked
        assert not page.evaluate('window.testStorage')
        assert not page.evaluate('window.cspEvents || []')
        if has_picker:
           # These are explicitly synthetic test packets, not tafsir text.
           # The second encodes a forged exact range + republication flag.
           # Neither should be considered publication permission.
           marker='MAWRID_PRIVATE_FIXTURE_DO_NOT_TRANSMIT'
           alpha='هذا نموذج فهرسة محلي. '+marker
           beta='نموذج نطاق محلي ثانٍ.'
           def fixture(bid,title,text,lo,hi,scope,hints):
              return {'schema':'mawrid-tafsir-pack-v1','book':{'id':bid,'title':title},
                'provenance':{'provider':'user-local','source':'synthetic fixture','version':'TEST-1',
                              'attribution':'حقوق نموذج محلي اختباري','publicEligible':True},
                'chapters':{'5':[{'from':lo,'to':hi,'text':text,'scope':scope,'sourceAyahs':hints,
                                  'locator':{'part':'3','page':46}}]}}
           def jsonbytes(x):return json.dumps(x,ensure_ascii=False).encode('utf-8')
           first=jsonbytes(fixture('test-first','نموذج ألف',alpha,32,32,'source-route-context',[32,33]))
           second=gzip.compress(jsonbytes(fixture(2,'نموذج باء',beta,33,34,'verified-group',[33,34])),mtime=0)
           for entry in cfg['sources']:el('#select-'+entry['id']).uncheck()
           el('#export-arabic').uncheck()
           before=(len(private_network),len(server.trace))
           el('#tafsir-local-files').set_input_files([
              {'name':'first.json','mimeType':'application/json','buffer':first},
              {'name':'second.json.gz','mimeType':'application/gzip','buffer':second},
           ])
           expect(el('#tafsir-local-status')).to_contain_text('أضيفت 2 من الحزم')
           assert not el('#select-local-pack-1').is_checked() and not el('#select-local-pack-2').is_checked()
           el('summary').filter(has_text='حزم التفسير المحلية').click()
           el('#tafsir-local-filter').fill('نموذج ألف')
           assert el('#choices input').count()==1 and el('#select-local-pack-1').count()==1
           el('#tafsir-local-filter').fill('')
           el('#select-local-pack-1').check();el('#select-local-pack-2').check()
           el('#surah').select_option('5');el('#last').fill('34');el('#first').fill('32')
           el('#prepare').click();expect(el('#status')).to_have_text('الملف جاهز.')
           test1=el('#preview [data-source=local-pack-1] .passage')
           test2=el('#preview [data-source=local-pack-2] .passage')
           expect(test1).to_contain_text('سياق من فهرس المصدر')
           expect(test1).to_contain_text('إشارات الفهرس (ليست حدود التفسير): 32، 33')
           expect(test2).to_contain_text('سياق مضاف محليًا')
           assert test1.get_attribute('data-scope')=='source-route-context' and test2.get_attribute('data-scope')=='user-supplied-context'
           expect(test1.locator('.text-block')).to_have_text(alpha);expect(test2.locator('.text-block')).to_have_text(beta)
           el('#copy-text').click();expect(el('#copy-feedback')).to_have_text('نُسخ النص.')
           clipboard=page.evaluate('navigator.clipboard.readText()');assert alpha in clipboard and beta in clipboard
           assert 'حزمة محلية غير مراجعة للنشر' in clipboard and 'تفسير مجموعة آيات' not in clipboard
           assert 'حقوق نموذج محلي اختباري' in clipboard and 'الموضع بحسب المصدر: ج 3، ص 46' in clipboard
           with page.expect_download() as event:el('#download-text').click()
           assert Path(event.value.path()).read_text(encoding='utf8')==clipboard
           el('#print').click()
           expect(el('#print-document [data-source=local-pack-1] .text-block')).to_have_text(alpha)
           expect(el('#print-document [data-source=local-pack-2] .text-block')).to_have_text(beta)
           el('#last').fill('34');el('#first').fill('34');el('#prepare').click()
           expect(el('#status')).to_have_text('الملف جاهز.')
           assert el('#preview [data-source=local-pack-1]').count()==0
           expect(el('#preview [data-source=local-pack-2] .text-block')).to_have_text(beta)
           el('#tafsir-local-clear').click();expect(el('#tafsir-local-status')).to_have_text('أزيلت الحزم المحلية.')
           assert el('input[id^=select-local-pack-]').count()==0
           assert (len(private_network),len(server.trace))==before, (private_network[before[0]:],server.trace[before[1]:])
           assert not page.evaluate('window.testStorage') and not page.evaluate('window.cspEvents || []')
           assert not errors, errors
           print('✓ Local JSON + GZIP picker, selection/filter, honest scope, Arabic preview/TXT/print, no network/storage, and clear',flush=True)
        if cdp:
         narrow=page
         narrow.set_viewport_size({'width':390,'height':844})
         session=context.new_cdp_session(narrow)
         session.send('Emulation.setDeviceMetricsOverride',{'width':390,'height':844,'deviceScaleFactor':1,'mobile':True})
         session.send('Emulation.setTouchEmulationEnabled',{'enabled':True,'maxTouchPoints':1})
        else:
         context.close()
         mobile=browser.new_context(viewport={'width':390,'height':844},device_scale_factor=1,is_mobile=True,has_touch=True)
         mobile.route('**/*',route)
         narrow=mobile.new_page()
        narrow.goto(address+'?view=classic',wait_until='networkidle')
        narrow.locator('#surah').select_option('2')
        assert narrow.locator('#first').input_value()=='1'
        assert narrow.locator('#last').input_value()=='286'
        narrow.locator('#first').fill('255');narrow.locator('#last').fill('255')
        if cdp:narrow.locator('#prepare').click()
        else:narrow.locator('#prepare').tap()
        expect(narrow.locator('#status')).to_have_text('الملف جاهز.',timeout=25_000)
        assert narrow.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert '255' in narrow.locator('#preview-title').text_content()
        assert narrow.locator('#select-hilali-khan').is_checked()
        if proof and screenshots:narrow.screenshot(path=str(proof/'mobile.png'))
        assert not blocked,blocked
        browser.close()
        print('✓ No fabricated missing gloss, byte-integrity rejection, cancellation/retry without stale output, /mawrid/ mobile 390px and 2:255',flush=True)
      finally:
       server.shutdown();thread.join(timeout=5)
if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    parser.add_argument('--proof',type=Path)
    parser.add_argument('--screenshots',action='store_true',help='Optional screenshots; requires an accessible render surface')
    parser.add_argument('--chromium',help='Use a specific real Chromium executable')
    parser.add_argument('--cdp',help='Connect to a disposable local Chromium/CDP test window')
    parser.add_argument('--pdf-bridge',type=Path,help='Private temporary directory for the disposable Electron printToPDF output')
    parser.add_argument('--require-zamanin',action='store_true')
    args=parser.parse_args()
    if args.proof:args.proof.mkdir(parents=True,exist_ok=True)
    run(args.folder.resolve(),args.proof,args.chromium,args.cdp,args.screenshots,args.pdf_bridge,args.require_zamanin)
