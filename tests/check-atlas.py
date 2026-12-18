import argparse
import json
import os
from pathlib import Path
import re
from playwright.sync_api import sync_playwright, expect

ROOT='https://github.com/Taim-7/mawrid'
HOME=ROOT+'/releases'
ENDPOINT='https://api.github.com/repos/Taim-7/mawrid/releases/latest'
HTTP=re.compile(r'^https?://')
TITLE='Mawrid / مورد'
VERSION='v1.5.0'
CLEAN=re.compile(r'translation ID|last update|\bAI\b|Atlas|أطلس|english_hilali_khan|إحالات|لا نص متاح|التفسير العربي|source.website',re.I)


def check(path,real=False,proof=None,hilali=None):
    report=[]
    with sync_playwright() as p:
        opts={'headless':True,'args':['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disk-cache-size=1']}
        if os.environ.get('ATLAS_CHROMIUM'):opts['executable_path']=os.environ['ATLAS_CHROMIUM']
        b=p.chromium.launch(**opts)
        c=b.new_context(offline=True,accept_downloads=True,viewport={'width':1320,'height':900},permissions=['clipboard-read','clipboard-write'])
        pg=c.new_page();errors=[];requests=[]
        c.route(HTTP,lambda r:r.abort())
        pg.on('pageerror',lambda e:errors.append(str(e)));pg.on('request',lambda r:requests.append(r.url) if HTTP.search(r.url) else None)
        pg.add_init_script("window.print=()=>{window.__printTitle=document.title;};")
        pg.goto(path.as_uri(),timeout=45000)
        loc=pg.locator
        expected_title=TITLE if real else 'TEST FIXTURE · '+TITLE
        expect(pg).to_have_title(expected_title)
        expect(loc('#prepare')).to_be_enabled()
        expect(loc('#translation-choice input')).to_have_count(2)
        expect(loc('#translation-choice')).to_contain_text('Saheeh International')
        expect(loc('#translation-choice')).to_contain_text('Al-Hilali & Muhsin Khan')
        expect(loc('#choices')).to_contain_text('غريب القرآن لابن قتيبة')
        expect(loc('#update-auto')).to_be_checked()
        expect(loc('#export-arabic')).not_to_be_checked()
        assert loc('#report-details,#reference-details,#other').count()==0
        assert pg.evaluate("document.getElementById('translation-choice').compareDocumentPosition(document.getElementById('tafsir-tab'))&4")
        assert not loc('#form').locator('#import-details').count()
        assert not errors and not requests
        if proof:pg.screenshot(path=str(proof/'desktop.png'),animations='disabled')
        report.append('Cold launch: correct name, translations before one Tafsir group, no link-only sources or advanced import in the main flow; no request while offline.')

        def choose(s,a,z,keys):
            loc('#surah').select_option(str(s));loc('#first').fill(str(a));loc('#last').fill(str(z))
            loc('#tafsir-tab').evaluate('(e)=>e.open=true')
            loc('#clear').click()
            for idx in ['saheeh','hilali-khan']:
                loc('#select-'+idx).uncheck()
            for key in keys:loc('#select-'+key).check()

        def download(selector):
            with pg.expect_download() as ev:loc(selector).click()
            f=ev.value
            return f.suggested_filename,Path(f.path()).read_text()

        def draft(filename=None,wait=45000):
            loc('#prepare').click();expect(loc('#download-text')).to_be_enabled(timeout=wait)
            name,text=download('#download-text')
            if filename:assert name==filename,(name,filename)
            assert text.startswith('سورة ') and not CLEAN.search(text),text[:450]
            return text

        choose(5,20,40,['saheeh','hilali-khan','ibn-qutaybah']+(['baghawi','bukhari-tafsir'] if real else []))
        t=draft('Al-Maidah_20-40.txt')
        assert t.index('ترجمات معاني الآيات')<t.index('Saheeh International')<t.index('Al-Hilali & Muhsin Khan')<t.index('\nالتفسير\n')<t.index('غريب القرآن لابن قتيبة')
        assert 'نص الآيات' not in t and 'tanzil.net' not in t and '[5:32]' in t
        assert 'سعيد بن منصور' not in t and 'البراك' not in t and 'https://quranenc.com' not in t
        expect(loc('#range-summary bdi[dir=ltr]')).to_have_text('20–40')
        loc('#preview nav a[href="#preview-commentary"]').click()
        expect(loc('#preview-commentary h3').first).to_be_focused()
        loc('#copy-text').click()
        expect(loc('#copy-feedback')).to_contain_text('نُسخ النص')
        assert pg.evaluate("async()=>await navigator.clipboard.readText()").replace('\r\n','\n')==t
        loc('#settings-jump').click();loc('#licensing summary').first.click()
        name,m=download('#download-manifest')
        assert name=='Al-Maidah_20-40_Sources.txt' and 'quranpedia.net/book/341' in m and 'سعيد بن منصور' not in m
        assert 'https://quranpedia.net/book/341' not in t
        if real:
            # One source heading, no routed neighboring pages or omitted-book notices.
            q=t[t.index('غريب القرآن لابن قتيبة'):].split('نسبة النصوص',1)[0]
            assert [int(i) for i in re.findall(r'^\[5:(\d+)\]',q,re.M)]==[21,26,27,29,30,32,35,38]
            expect(loc('#preview-commentary [data-source=bukhari-tafsir] .passage')).to_have_count(4)
            assert 'حديث 4610' in t and 'CC BY-SA 4.0' in t and 'ص 125' in q
            if hilali:
                for a,_,wording,note in json.loads(hilali.read_bytes())['5'][19:40]:
                    assert '[5:'+str(a)+'] '+wording.replace('\r\n','\n') in t
                    if note:assert note.replace('\r\n','\n') in t
        else:assert 'SIMULATED TRANSLATION FOR TESTS' in t
        report.append('Actual TXT filename and content, native clipboard, readable order, detailed licensing isolated under Settings, exact Joint Hilali–Khan wording and notes where supplied.')

        for n in (31,33,40):
            choose(5,n,n,['ibn-qutaybah'])
            loc('#prepare').click()
            expect(loc('#status')).to_contain_text('لا نص')
            for button in ['#download-text','#copy-text','#print','#download-manifest']:
                expect(loc(button)).to_be_disabled()
            expect(loc('#preview')).to_be_hidden()

        if real:
            choose(5,33,33,['saheeh','ibn-qutaybah','bukhari-tafsir'])
            t=draft('Al-Maidah_33.txt')
            assert 'غريب القرآن' not in t and 'حديث 4610' in t and 'مفسر في كتاب' not in t
            expect(loc('#preview [data-source=ibn-qutaybah]')).to_have_count(0)
            choose(5,32,33,['saheeh','hilali-khan','bukhari-tafsir','ibn-qutaybah'])
            loc('#export-arabic').check()
            txt=draft('Al-Maidah_32-33.txt')
            assert txt.index('ترجمات معاني الآيات')<txt.index('نص الآيات')<txt.index('\nالتفسير\n') and 'Tanzil Quran Text' in txt
            loc('#export-arabic').uncheck();expect(loc('#print')).to_be_disabled()
            txt=draft('Al-Maidah_32-33.txt')
            loc('#print').click();pg.wait_for_function("()=>window.__printTitle==='Al-Maidah_32-33'")
            assert not CLEAN.search(loc('#print-document').inner_text())
            assert loc('#print-commentary [data-source=ibn-qutaybah] .passage').count()==1
            assert loc('#print-document a[href*=islamweb]').count()==0
            if proof:pg.pdf(path=str(proof/'Al-Maidah_32-33.pdf'),tagged=True,prefer_css_page_size=True,print_background=True)
            pg.evaluate("dispatchEvent(new Event('afterprint'))");expect(pg).to_have_title(TITLE)
            if proof:loc('#preview-section').scroll_into_view_if_needed();pg.screenshot(path=str(proof/'preview.png'),animations='disabled')
            for sur,a,z,needle in [(2,255,255,'النّعاس'),(1,6,7,'النصارى'),(114,4,5,'إبليس يوسوس'),(21,27,27,'يَسْبِقُونَهُ')]:
                choose(sur,a,z,['ibn-qutaybah']);t=draft();assert needle in t,(sur,a,t[:450])
            choose(5,45,45,['ibn-qutaybah']);t=draft()
            assert 'تَصَدَّقَ' in t and 'مُهَيْمِناً' not in t
            choose(5,48,48,['ibn-qutaybah']);t=draft()
            assert 'مُهَيْمِناً' in t and 'تَصَدَّقَ' not in t
            choose(42,11,12,['saheeh','bukhari-tafsir','nasai'])
            t=draft();assert 'البخاري' not in t
            choose(5,20,40,['saheeh','hilali-khan','ath-thawri','ibn-mundhir','nasai','tabari','saadi','baghawi','ibn-kathir','samani','mujahid','mukhtasar','ibn-qutaybah'])
            t=draft();assert 'ص 135 (ترقيم النسخة الرقمية)' in t and 'ص 107 (ترقيم النسخة الرقمية)' in t and 'تفسير ابن المنذر' not in t
        report.append('No export when the only source has no matching text. Other sources omit absent headings. Actual Qutaybah verses, nearby false matches, corrected printed numbering, other sūrahs, and tagged PDF verified.')

        loc('#settings-jump').click();loc('#import-details summary').click()
        loc('#import-source').select_option('hilali-khan')
        loc('#import-file').set_input_files({'name':'local-fixture.json','mimeType':'application/json','buffer':json.dumps(
            {'schema':'quran-translation/1','source_id':'hilali-khan','title':'Synthetic local edition','edition':'Fixture only','source_url':'https://example.invalid/edition','verses':[{'surah':5,'verse':32,'text':'EXACT LOCAL TEST.'}]}).encode()})
        loc('#import-now').click();expect(loc('#import-status')).to_contain_text('أضيف 1')
        choose(5,32,33,['saheeh','hilali-khan'])
        t=draft();assert 'EXACT LOCAL TEST.' in t and 'https://example.invalid/edition' not in t and 'Fixture only' not in t
        _,raw=download('#export-backup');prefs=json.loads(raw)['preferences']
        def old_record(key,label):
            return [key,[{'name':key+'.json','size':350,'document':{'schema':'quran-translation/1','source_id':key,
                'title':'Old Local Text','edition':'Old edition retained','verses':[{'surah':5,'verse':32,'text':label}]}}]]
        legacy={'schema':'tafsir-atlas-backup/1','preferences':{**prefs,'selected':['saheeh','third-translation','abdel-haleem','al-barrak','saeed-mansur'],'updateAuto':False},
          'packages':[old_record('third-translation','LEGACY HIDDEN THREE'),old_record('abdel-haleem','LEGACY HIDDEN ABDEL')]}
        loc('#backup-file').set_input_files({'name':'legacy.json','mimeType':'application/json','buffer':json.dumps(legacy).encode()})
        loc('#restore-backup').click();expect(loc('#storage-status')).to_contain_text('استُعيدت النسخة')
        expect(loc('#legacy-translation-notice')).to_be_visible();expect(loc('#update-auto')).not_to_be_checked()
        expect(loc('#select-hilali-khan')).to_be_checked();expect(loc('#translation-choice input')).to_have_count(2)
        t=draft()
        assert 'LEGACY HIDDEN' not in t and 'EXACT LOCAL TEST.' in t and 'البراك' not in t and 'سعيد بن منصور' not in t
        assert loc('#select-al-barrak,#select-saeed-mansur').count()==0
        _,raw=download('#export-backup');assert {k for k,_ in json.loads(raw)['packages']}=={'third-translation','abdel-haleem','hilali-khan'}
        pg.reload();expect(loc('#prepare')).to_be_enabled()
        expect(loc('#first')).to_have_value('32')
        assert 'EXACT LOCAL TEST.' in draft() and not errors and not requests,(errors,requests)
        c.close()
        report.append('Prior backups preserve local editions, retired translations and update opt-out, without re-enabling reference-only books.')

        mob=b.new_context(offline=True,viewport={'width':390,'height':840},is_mobile=True,has_touch=True)
        pg=mob.new_page();pg.goto(path.as_uri(),timeout=45000);loc=pg.locator
        expect(loc('#prepare')).to_be_enabled()
        assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
        if proof:pg.screenshot(path=str(proof/'narrow.png'),full_page=True,animations='disabled')
        loc('#add-local-tafsir').tap();expect(loc('#local-editor')).to_be_visible()
        assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
        loc('#cancel-local').tap();loc('#prepare').tap()
        expect(loc('#preview')).to_be_visible(timeout=45000)
        assert pg.evaluate("document.documentElement.scrollWidth===innerWidth")
        report.append('Narrow RTL touch layout: no overflow in chooser, editor or preview.')
        mob.close()

        c=b.new_context();mode={'status':404,'body':{},'fail':False};sent=[];errs=[]
        def respond(r):
            assert r.request.url==ENDPOINT
            sent.append((r.request.method, r.request.all_headers(), r.request.post_data))
            if mode['fail']:r.abort()
            else:r.fulfill(status=mode['status'],json=mode['body'],headers={'access-control-allow-origin':'*'})
        c.route(HTTP,respond)
        pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.goto(path.as_uri());loc=pg.locator
        expect(loc('#prepare')).to_be_enabled()
        expect(loc('#update-status')).to_contain_text('خاصًا')
        expect(loc('#update-auto')).to_be_checked();assert len(sent)==1
        expect(loc('#update-banner')).to_be_hidden()
        assert loc('#update-status a').get_attribute('href')==HOME
        loc('#settings-jump').click()
        def release(n):
            name='Mawrid_'+n+'.zip'
            return {'tag_name':n,'draft':False,'prerelease':False,'html_url':HOME+'/tag/'+n,'assets':[
                {'name':name,'state':'uploaded','size':300,'browser_download_url':HOME+'/download/'+n+'/'+name,'digest':'sha256:'+'e'*64}]}
        mode.update(status=200,body=release(VERSION));loc('#update-check').click();expect(loc('#update-status')).to_contain_text('أحدث إصدار')
        mode['body']=release('v1.5.1');loc('#update-check').click();expect(loc('#update-banner')).to_be_visible()
        assert loc('#update-banner a').get_attribute('href')==HOME+'/tag/v1.5.1'
        expect(loc('#update-status')).to_contain_text('SHA-256')
        mode['body']['assets'][0]['name']='Tafsir_Atlas_v1.5.1.zip';loc('#update-check').click()
        expect(loc('#update-status')).to_contain_text('لا توجد حزمة');expect(loc('#update-banner')).to_be_hidden()
        mode['body']=release('v1.5.1');mode['body']['assets'].append(dict(mode['body']['assets'][0]))
        loc('#update-check').click();expect(loc('#update-status')).to_contain_text('لا توجد حزمة')
        mode['body']['html_url']=HOME.replace('/mawrid/','/tafsir-atlas/')+'/tag/v1.5.1'
        loc('#update-check').click();expect(loc('#update-status')).to_contain_text('لا يطابق')
        mode['fail']=True;loc('#update-check').click();expect(loc('#update-status')).to_contain_text('دون اتصال')
        mode.update(fail=False,body=release('v2.0.0'));before=len(sent)
        pg.reload();expect(loc('#update-banner')).to_be_visible()
        assert len(sent)==before+1 and all(q=='GET' and not body and 'authorization' not in h and 'cookie' not in h for q,h,body in sent)
        loc('#settings-jump').click();loc('#update-auto').uncheck();before=len(sent)
        pg.reload();expect(loc('#prepare')).to_be_enabled();assert len(sent)==before
        assert not errs,errs
        report.append('Online launch defaults to one GET of the canonical public endpoint; verifies exact stable asset, blocks mismatch and duplicates, handles private/offline, preserves opt-out.')
        b.close()
    return report


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('entrypoint',type=Path);p.add_argument('--real',action='store_true');p.add_argument('--proof',type=Path);p.add_argument('--hilali',type=Path)
    q=p.parse_args()
    if q.proof:q.proof.mkdir(parents=True,exist_ok=True)
    print(json.dumps(check(q.entrypoint.resolve(),q.real,q.proof,q.hilali),ensure_ascii=False,indent=2))
