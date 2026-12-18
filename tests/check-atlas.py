import argparse
import json
import os
from pathlib import Path
import re
from playwright.sync_api import sync_playwright, expect

ENDPOINT = 'https://api.github.com/repos/Taim-7/tafsir-atlas/releases/latest'
HOME = 'https://github.com/Taim-7/tafsir-atlas/releases'
HTTP = re.compile(r'^https?://')
V = 'v1.4.0'
CLEAN = re.compile(r'translation ID|last update|\bAI\b|Atlas|أطلس|english_hilali_khan', re.I)


def check(path, real=False, proof=None, hilali=None):
    report = []
    with sync_playwright() as p:
        options = {'headless':True,'args':['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disk-cache-size=1']}
        if os.environ.get('ATLAS_CHROMIUM'):
            options['executable_path'] = os.environ['ATLAS_CHROMIUM']
        b = p.chromium.launch(**options)
        c = b.new_context(offline=True,accept_downloads=True,viewport={'width':1320,'height':900})
        pg = c.new_page()
        errors, requests = [], []
        c.route(HTTP,lambda r:r.abort())
        pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.on('request',lambda r:requests.append(r.url) if HTTP.search(r.url) else None)
        pg.add_init_script("""window.print=()=>{window.__printedTitle=document.title;};Object.defineProperty(navigator,'clipboard',{value:{writeText:async(t)=>{window.__clipboard=t;}}});""")
        pg.goto(path.as_uri(),timeout=45000)
        loc = pg.locator
        expect(loc('#prepare')).to_be_enabled()
        expect(loc('#translation-choice input')).to_have_count(2)
        expect(loc('#translation-choice')).to_contain_text('Saheeh International')
        expect(loc('#translation-choice')).to_contain_text('Al-Hilali & Muhsin Khan')
        expect(loc('#update-auto')).not_to_be_checked()
        expect(loc('#export-arabic')).not_to_be_checked()
        assert not errors and not requests and pg.title() == ('مورد | Mawrid' if real else 'TEST FIXTURE · مورد | Mawrid')
        report.append('cold file:// launch; two correct translation choices; no web request')
        if proof:
            pg.screenshot(path=str(proof/'desktop.png'), animations='disabled')
        def choose(s,a,z,keys):
            loc('#surah').select_option(str(s))
            loc('#first').fill(str(a));loc('#last').fill(str(z));loc('#clear').click()
            for k in keys:
                box=loc('#select-'+k)
                box.evaluate("(e)=>{const d=e.closest('details');if(d)d.open=true;}")
                box.check()
        def save(selector):
            with pg.expect_download() as evt:
                loc(selector).click()
            d=evt.value
            return d.suggested_filename, Path(d.path()).read_text()
        def draft(filename=None):
            loc('#prepare').click()
            expect(loc('#download-text')).to_be_enabled(timeout=45000)
            name, txt=save('#download-text')
            if filename: assert filename==name,(name,filename)
            assert txt.startswith('سورة ') and not CLEAN.search(txt)
            return txt
        sources=['saheeh','hilali-khan','baghawi']
        if real:sources+=['nasai','wadi-asbab','hikmat-masbur','al-barrak','bukhari-tafsir','saeed-mansur']
        choose(5,20,40,sources)
        txt=draft('Al-Maidah_20-40.txt')
        assert txt.index('ترجمات معاني الآيات') < txt.index('Saheeh International') < txt.index('Al-Hilali & Muhsin Khan') < txt.index('التفسير العربي') < txt.index('تفسير البغوي')
        assert 'نص الآيات' not in txt and 'tanzil.net' not in txt
        assert '[5:32]' in txt and '[5:33]' in txt and 'https://quranenc.com' not in txt
        expect(loc('#preview-verses .translation-source')).to_have_count(2)
        expect(loc('#preview-commentary')).not_to_contain_text('Saheeh International')
        expect(loc('#range-summary bdi[dir=ltr]')).to_have_text('20–40')
        loc('#preview nav[aria-label="أقسام المعاينة"] a[href="#preview-commentary"]').click()
        expect(loc('#preview-commentary h3').first).to_be_focused()
        loc('#copy-text').click()
        expect(loc('#copy-feedback')).to_contain_text('نُسخ النص')
        assert pg.evaluate('window.__clipboard')==txt
        loc('.details-export summary').click()
        name, m=save('#download-manifest')
        assert name=='Al-Maidah_20-40_Sources.txt'
        if real:
            assert 'https://www.islamweb.net/ar/library/content/1004/703/' in m and '21928' in m
            assert 'english_hilali_khan' in m and 'v1.1.3' in m and 'https://quranenc.com' in m
            assert 'islamweb.net' not in txt and 'oldid=' not in txt and 'quranpedia.net/tafsir/' not in txt
            expect(loc('#preview-reports [data-source=bukhari-tafsir] .passage')).to_have_count(4)
            expect(loc('#preview-reports [data-source=saeed-mansur] .passage')).to_have_count(0)
            assert 'ج 4، ص 1454، يبدأ بالأثر 728' in txt and 'ج 4، ص 1455 إلى 1460' in txt
            assert 'حديث 4610' in txt and 'CC BY-SA 4.0' in txt
            if hilali:
                expected=json.loads(hilali.read_bytes())['5'][19:40]
                for a,_,q,n in expected:
                    assert '['+f'5:{a}'+'] '+q.replace('\r\n','\n') in txt, a
                    if n: assert n.replace('\r\n','\n') in txt, a
        else:
            assert 'SIMULATED TRANSLATION FOR TESTS' in txt
        report.append('clean actual TXT filename/body, clean clipboard, separate source manifest; two editions and exact test verses')
        if real:
            choose(5,32,33,['bukhari-tafsir','saeed-mansur','saheeh','hilali-khan','baghawi'])
            loc('#export-arabic').check()
            txt=draft('Al-Maidah_32-33.txt')
            assert 'نص الآيات' in txt and 'Tanzil Quran Text' in txt
            loc('#export-arabic').uncheck()
            assert loc('#print').is_disabled()
            txt=draft('Al-Maidah_32-33.txt')
            loc('#print').click()
            pg.wait_for_function("()=>window.__printedTitle==='Al-Maidah_32-33'")
            assert not CLEAN.search(loc('#print-document').inner_text())
            assert loc('#print-reports a[href$="/703/"]').count()==1
            if proof:pg.pdf(path=str(proof/'Al-Maidah_32-33.pdf'),tagged=True,prefer_css_page_size=True,print_background=True)
            pg.evaluate("dispatchEvent(new Event('afterprint'))")
            assert pg.title()=='مورد | Mawrid'
            if proof:
                loc('#preview-section').scroll_into_view_if_needed()
                pg.screenshot(path=str(proof/'preview.png'),animations='disabled')
            choose(2,125,125,['bukhari-tafsir','saeed-mansur'])
            t=draft();assert '449' not in t and '4483' in t and 'لا توجد إحالة' in t
            choose(2,255,255,['bukhari-tafsir','saeed-mansur'])
            t=draft();assert '955' in t and '427' in t and 'لا نص متاح' in t and 'حديث 4610' not in t
            choose(42,11,12,['bukhari-tafsir','saeed-mansur','hilali-khan','nasai','ibn-mundhir','al-barrak','hikmat-masbur'])
            t=draft();assert '948' not in t and 'لا توجد إحالة' in t
            choose(5,20,40,['saheeh','hilali-khan','ath-thawri','ibn-mundhir','nasai','tabari','saadi','baghawi','ibn-kathir','samani','mujahid','mukhtasar'])
            t=draft();assert 'ص 135 (ترقيم النسخة الرقمية)' in t and 'ص 107 (ترقيم النسخة الرقمية)' in t
            report.append('real sample 5:20–40, 2:125, 2:255, unrelated 42:11–12, explicit gaps, optional Arabic rights; actual PDF-ready tree and title')
        loc('#import-details summary').click()
        loc('#import-source').select_option('hilali-khan')
        loc('#import-file').set_input_files({'name':'local-fixture.json','mimeType':'application/json','buffer':json.dumps(
            {'schema':'quran-translation/1','source_id':'hilali-khan','title':'Synthetic local edition','edition':'Fixture only','source_url':'https://example.invalid/edition','verses':[{'surah':5,'verse':32,'text':'EXACT LOCAL TEST.'}]}).encode()})
        loc('#import-now').click()
        expect(loc('#import-status')).to_contain_text('أضيف 1')
        choose(5,32,33,['saheeh','hilali-khan'])
        assert 'EXACT LOCAL TEST.' in draft()
        assert 'https://example.invalid/edition' not in draft()
        loc('#settings-jump').click()
        _, raw=save('#export-backup')
        format_backup=json.loads(raw)
        assert format_backup['schema']=='tafsir-atlas-backup/2' and len(format_backup['packages'])==1
        def old_record(key, label):
            return [key,[{'name':key+'.json','size':350,'document':{'schema':'quran-translation/1','source_id':key,
                'title':'Old Local Text','edition':'Old edition retained','verses':[{'surah':5,'verse':32,'text':label}]}}]]
        legacy={'schema':'tafsir-atlas-backup/1','preferences':{**format_backup['preferences'],'selected':['saheeh','third-translation','abdel-haleem'],'updateAuto':True},
          'packages':[old_record('third-translation','LEGACY HIDDEN THREE'),old_record('abdel-haleem','LEGACY HIDDEN ABDEL')]}
        loc('#backup-file').set_input_files({'name':'legacy.json','mimeType':'application/json','buffer':json.dumps(legacy).encode()})
        loc('#restore-backup').click()
        expect(loc('#storage-status')).to_contain_text('استُعيدت النسخة')
        expect(loc('#legacy-translation-notice')).to_be_visible()
        expect(loc('#update-auto')).not_to_be_checked()
        expect(loc('#select-hilali-khan')).to_be_checked()
        expect(loc('#translation-choice input')).to_have_count(2)
        assert 'LEGACY HIDDEN' not in draft() and 'EXACT LOCAL TEST.' in draft()
        _, raw=save('#export-backup')
        assert {key for key,_ in json.loads(raw)['packages']}=={'third-translation','abdel-haleem','hilali-khan'}
        pg.reload();expect(loc('#prepare')).to_be_enabled()
        expect(loc('#first')).to_have_value('32')
        assert 'LEGACY HIDDEN' not in draft() and 'EXACT LOCAL TEST.' in draft()
        assert not errors and not requests,(errors,requests)
        c.close()
        report.append('local approved-edition import, old backup migration, both legacy texts retained but not re-enabled, no implicit traffic')

        mobile=b.new_context(offline=True,viewport={'width':390,'height':840},is_mobile=True,has_touch=True)
        pg=mobile.new_page()
        pg.goto(path.as_uri(),timeout=45000)
        expect(pg.locator('#prepare')).to_be_enabled()
        assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
        if proof:pg.screenshot(path=str(proof/'narrow.png'),animations='disabled',full_page=True)
        pg.locator('#add-local-tafsir').tap()
        expect(pg.locator('#local-editor')).to_be_visible()
        assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
        pg.locator('#cancel-local').tap()
        pg.locator('#prepare').tap()
        expect(pg.locator('#preview')).to_be_visible(timeout=45000)
        assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
        assert pg.locator('#copy-text').is_enabled()
        report.append('narrow RTL touch layout; no page overflow in editor or preview; file controls work')
        mobile.close()

        c=b.new_context();mode={'status':404,'body':{},'fail':False};sent=[];errs=[]
        def respond(r):
            assert r.request.url==ENDPOINT
            sent.append((r.request.method,r.request.all_headers(),r.request.post_data))
            if mode['fail']:r.abort()
            else:r.fulfill(status=mode['status'],json=mode['body'],headers={'access-control-allow-origin':'*'})
        c.route(HTTP,respond)
        pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.goto(path.as_uri());loc=pg.locator
        expect(loc('#prepare')).to_be_enabled()
        assert len(sent)==0
        loc('#settings-jump').click();loc('#update-check').click()
        expect(loc('#update-status')).to_contain_text('خاصًا')
        assert loc('#update-status a').get_attribute('href')==HOME and len(sent)==1
        def release(n,legacy=False):
            name=('Tafsir_Atlas_' if legacy else 'Mawrid_')+n+'.zip'
            return {'tag_name':n,'draft':False,'prerelease':False,'html_url':HOME+'/tag/'+n,'assets':[
                {'name':name,'state':'uploaded','size':300,'browser_download_url':HOME+'/download/'+n+'/'+name,'digest':'sha256:'+'e'*64}]}
        mode.update(status=200,body=release(V,True));loc('#update-check').click();expect(loc('#update-status')).to_contain_text('ليس أحدث')
        mode['body']=release('v1.4.1');loc('#update-check').click();expect(loc('#update-banner')).to_be_visible()
        assert loc('#update-banner a').get_attribute('href')==HOME+'/tag/v1.4.1'
        expect(loc('#update-status')).to_contain_text('SHA-256')
        mode['body']['html_url']='https://example.invalid/not-authorized'
        loc('#update-check').click();expect(loc('#update-status')).to_contain_text('لا يطابق')
        mode['fail']=True;loc('#update-check').click();expect(loc('#update-status')).to_contain_text('دون اتصال')
        mode.update(fail=False,body=release('v2.0.0'));loc('#update-auto').check()
        before=len(sent)
        pg.reload();expect(loc('#update-banner')).to_be_visible()
        assert len(sent)==before+1 and all(method=='GET' and not body and 'authorization' not in h and 'cookie' not in h for method,h,body in sent)
        loc('#settings-jump').click();loc('#update-auto').uncheck();before=len(sent)
        pg.reload();expect(loc('#prepare')).to_be_enabled()
        assert len(sent)==before and not errs,errs
        report.append('private/failing/mismatched/current/new update paths; opt-in and disable; no credentials sent')
        b.close()
    return report


if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('entrypoint',type=Path);a.add_argument('--real',action='store_true');a.add_argument('--proof',type=Path);a.add_argument('--hilali',type=Path)
    q=a.parse_args()
    if q.proof:q.proof.mkdir(parents=True,exist_ok=True)
    print(json.dumps(check(q.entrypoint.resolve(),q.real,q.proof,q.hilali),ensure_ascii=False,indent=2))
