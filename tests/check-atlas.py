import argparse,json,os,re,time
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
ENDPOINT='https://api.github.com/repos/Taim-7/tafsir-atlas/releases/latest'
HOME='https://github.com/Taim-7/tafsir-atlas/releases'
V='v1.3.0'
HTTP=re.compile(r'^https?://')
def check(path, *, real=False, pdf=None):
    report=[]
    with sync_playwright() as p:
        options={'headless':True,'args':['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disk-cache-size=1']}
        if os.environ.get('ATLAS_CHROMIUM'):options['executable_path']=os.environ['ATLAS_CHROMIUM']
        b=p.chromium.launch(**options)
        offline=b.new_context(offline=True,accept_downloads=True)
        offline.route(HTTP,lambda route:route.abort())
        pg=offline.new_page();errors=[];requests=[]
        pg.on('pageerror',lambda e:errors.append(str(e)))
        pg.on('request',lambda r:requests.append(r.url) if r.url.startswith(('https://','http://')) else None)
        pg.add_init_script("window.print=()=>{window.__openedPrint=true;};")
        pg.goto(path.as_uri(),timeout=45000)
        loc=pg.locator
        expect(loc('#prepare')).to_be_enabled()
        expect(loc('#translation-choice input')).to_have_count(2)
        expect(loc('#translation-choice')).to_contain_text('Saheeh International')
        expect(loc('#translation-choice')).to_contain_text('M. A. S. Abdel Haleem')
        expect(loc('#update-auto')).not_to_be_checked()
        assert not errors and not requests, (errors,requests)
        report.append('first launch: two translation slots, opt-in off, no HTTP traffic')
        def choose(s,a,z,keys):
            loc('#surah').select_option(str(s));loc('#first').fill(str(a));loc('#last').fill(str(z));loc('#clear').click()
            for k in keys:loc('#select-'+k).check()
        def draft():
            loc('#prepare').click()
            expect(loc('#download-text')).to_be_enabled(timeout=35000)
            with pg.expect_download() as event:loc('#download-text').click()
            dl=event.value
            assert dl.suggested_filename.startswith('tafsir-atlas-')
            return Path(dl.path()).read_text()
        sources=['saheeh','abdel-haleem','baghawi']
        if real:sources+=['nasai','wadi-asbab','hikmat-masbur','al-barrak']
        choose(5,32,33,sources)
        txt=draft()
        assert txt.index('نص الآيات') < txt.index('ترجمات معاني الآيات | Qur’an verse translations') < txt.index('Saheeh International') < txt.index('M. A. S. Abdel Haleem') < txt.index('التفسير العربي | Arabic tafsir') < txt.index('تفسير البغوي')
        assert '[5:32]' in txt and '[5:33]' in txt
        expect(loc('#preview-verses .translation-source')).to_have_count(2)
        expect(loc('#preview-commentary')).not_to_contain_text('Saheeh International')
        if real:
            assert 'https://quranpedia.net/tafsir/al-maida/32/book-305' in txt
            assert 'https://shamela.ws/book/11547/79' in txt
            assert 'ص 107 (ترقيم النسخة الرقمية)' in txt
            assert 'QuranEnc' in txt and 'https://tanzil.net' in txt
            assert 'no English verse' not in txt
        else:assert 'SIMULATED TRANSLATION FOR TESTS' in txt
        report.append('TXT/preview separate Qur’an, translations and Arabic tafsir with selected verse numbers')
        loc('#import-details summary').click()
        loc('#import-source').select_option('abdel-haleem')
        loc('#import-file').set_input_files({'name':'haleem-fixture.json','mimeType':'application/json',
          'buffer':json.dumps({'schema':'quran-translation/1','source_id':'abdel-haleem','title':'A synthetic local edition',
          'edition':'Fixture only: this is not Abdel Haleem’s wording','source_url':'https://example.invalid/edition',
          'verses':[{'surah':5,'verse':32,'text':'EXACT LOCAL TRANSLATION TEST.'}]}).encode()})
        loc('#import-now').click()
        expect(loc('#import-status')).to_contain_text('أضيف 1')
        expect(loc('#translation-choice input')).to_have_count(2)
        txt=draft()
        assert txt.count('EXACT LOCAL TRANSLATION TEST.')==1
        assert txt.index('EXACT LOCAL TRANSLATION TEST.') < txt.index('التفسير العربي |')
        assert 'https://example.invalid/edition' in txt
        assert len(requests)==0
        loc('#settings-jump').click()
        with pg.expect_download() as event:loc('#export-backup').click()
        current=Path(event.value.path()).read_bytes()
        saved=json.loads(current)
        assert saved['schema']=='tafsir-atlas-backup/2' and len(saved['packages'])==1
        legacy={'schema':'tafsir-atlas-backup/1','preferences':{**saved['preferences'],'selected':['saheeh','third-translation','abdel-haleem']},
          'packages':[['third-translation',[{'name':'old.json','size':350,'document':{'schema':'quran-translation/1','source_id':'third-translation',
          'title':'My Old Renderer','edition':'Local 1.2 data only','verses':[{'surah':5,'verse':32,'text':'OLD THIRD TRANSLATION TEST.'}]}}]]]}
        loc('#backup-file').set_input_files({'name':'legacy.json','mimeType':'application/json','buffer':json.dumps(legacy).encode()})
        loc('#restore-backup').click()
        expect(loc('#storage-status')).to_contain_text('استُعيدت النسخة')
        expect(loc('#legacy-translation-notice')).to_be_visible()
        expect(loc('#translation-choice input')).to_have_count(2)
        assert 'OLD THIRD TRANSLATION TEST.' not in draft()
        with pg.expect_download() as event:loc('#export-backup').click()
        backup=Path(event.value.path()).read_bytes()
        assert any(x[0]=='third-translation' for x in json.loads(backup)['packages'])
        loc('#import-source').select_option('abdel-haleem')
        loc('#translation-edition').fill('Edition')
        loc('#import-file').set_input_files({'name':'bad.tsv','mimeType':'text/plain','buffer':b'5:33\tFirst\n5:33\tDifferent\n'})
        loc('#import-now').click()
        expect(loc('#import-status')).to_contain_text('رقم مكرّر')
        pg.reload()
        expect(loc('#prepare')).to_be_enabled()
        expect(loc('#translation-choice input')).to_have_count(2)
        assert loc('#first').input_value()=='32' and loc('#last').input_value()=='33'
        txt=draft();assert 'EXACT LOCAL TRANSLATION TEST.' in txt and 'OLD THIRD TRANSLATION TEST.' not in txt
        report.append('precise local verse imports, old third-slot retention without selection/export, same-file reload')
        offline2=b.new_context(offline=True)
        pg2=offline2.new_page()
        pg2.goto(path.as_uri())
        expect(pg2.locator('#prepare')).to_be_enabled()
        pg2.locator('#settings-jump').click()
        pg2.locator('#backup-file').set_input_files({'name':'atlas-backup.json','mimeType':'application/json','buffer':backup})
        pg2.locator('#restore-backup').click()
        expect(pg2.locator('#storage-status')).to_contain_text('استُعيدت النسخة')
        expect(pg2.locator('#legacy-translation-notice')).to_be_visible()
        expect(pg2.locator('#translation-choice input')).to_have_count(2)
        expect(pg2.locator('#update-auto')).not_to_be_checked()
        offline2.close()
        report.append('backup restored into an independent browser context without enabling outbound checks')
        if real:
            choose(5,20,40,['ath-thawri','ibn-mundhir','saheeh','nasai','tabari','saadi','baghawi','ibn-kathir','samani','mujahid','mukhtasar'])
            x=draft()
            assert 'ص 135 (ترقيم النسخة الرقمية)' in x and 'الموجود في هذه النسخة من البقرة وآل عمران والنساء فقط' in x
            assert 'ص 106 (ترقيم النسخة الرقمية)' in x and 'ص 107 (ترقيم النسخة الرقمية)' in x
            choose(2,272,273,['ibn-mundhir','saheeh']);x=draft()
            assert 'تفسير ابن المنذر' in x and 'المتن من النسخة الرقمية' in x
            choose(42,11,12,['hikmat-masbur','al-barrak','nasai']);x=draft()
            assert 'https://quranpedia.net/tafsir/ash-shura/12/book-305' in x
            choose(5,32,33,['saheeh','abdel-haleem','nasai','hikmat-masbur','wadi-asbab'])
            x=draft()
            loc('#print').click()
            expect(loc('#print-document')).to_have_class(re.compile('ready'))
            pg.wait_for_function("window.__openedPrint===true")
            assert loc('#print-verses').count()==1 and loc('#print-commentary').count()==1
            if pdf:pg.pdf(path=pdf,tagged=True,prefer_css_page_size=True,print_background=True)
            report.append('real offline 5:20–40, 5:32–33, unrelated 2:272–73 / 42:11–12 and tagged print path')
        assert not requests and not errors,(requests,errors)
        offline.close()
        c=b.new_context()
        mode={'status':404,'body':{},'fail':False};sent=[];errs=[]
        def reply(r):
            if r.request.url!=ENDPOINT:raise AssertionError(r.request.url)
            sent.append((r.request.method, r.request.all_headers(),r.request.post_data))
            if mode['fail']:r.abort()
            else:r.fulfill(status=mode['status'],json=mode['body'],headers={'access-control-allow-origin':'*'})
        c.route(HTTP,reply)
        pg=c.new_page();pg.on('pageerror',lambda e:errs.append(str(e)));pg.goto(path.as_uri())
        loc=pg.locator
        expect(loc('#prepare')).to_be_enabled()
        assert len(sent)==0
        loc('#settings-jump').click()
        loc('#update-check').click()
        expect(loc('#update-status')).to_contain_text('خاصًا')
        assert loc('#update-status a').get_attribute('href')==HOME
        assert len(sent)==1
        def release(n):
            name='Tafsir_Atlas_'+n+'.zip'
            return {'tag_name':n,'draft':False,'prerelease':False,'html_url':HOME+'/tag/'+n,'assets':[
              {'name':name,'state':'uploaded','size':300,'browser_download_url':HOME+'/download/'+n+'/'+name,'digest':'sha256:'+'e'*64}]}
        mode.update(status=200,body=release(V))
        loc('#update-check').click()
        expect(loc('#update-status')).to_contain_text('ليس أحدث')
        mode.update(body=release('v1.3.1'))
        loc('#update-check').click()
        expect(loc('#update-banner')).to_be_visible()
        assert loc('#update-banner a').get_attribute('href')==HOME+'/tag/v1.3.1'
        expect(loc('#update-status')).to_contain_text('SHA-256')
        mode['body']['html_url']='https://example.invalid/not-authorized'
        loc('#update-check').click()
        expect(loc('#update-status')).to_contain_text('لا يطابق')
        assert loc('#update-status a').count()==0
        mode['fail']=True
        loc('#update-check').click()
        expect(loc('#update-status')).to_contain_text('دون اتصال')
        mode.update(fail=False,body=release('v2.0.0'))
        loc('#update-auto').check()
        before=len(sent)
        pg.reload()
        expect(loc('#update-banner')).to_be_visible()
        assert len(sent)==before+1
        assert all(m=='GET' and not data and 'authorization' not in h and 'cookie' not in h for m,h,data in sent)
        loc('#settings-jump').click();loc('#update-auto').uncheck();before=len(sent)
        pg.reload();expect(loc('#prepare')).to_be_enabled();assert len(sent)==before
        assert not errs,errs
        report.append('no contact before opt-in; manual private/current/stable/malicious/offline responses; starts and stops automatic lookup')
        c.close();b.close()
    return report
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('entrypoint',type=Path);a.add_argument('--real',action='store_true');a.add_argument('--pdf')
    q=a.parse_args()
    print(json.dumps(check(q.entrypoint.resolve(),real=q.real,pdf=q.pdf),ensure_ascii=False,indent=2))
