"""Exercise public first-open, mobile Mushaf selection, and the real TXT download."""
from pathlib import Path as P
from playwright.sync_api import sync_playwright
import functools,http.server,json,threading,tempfile,hashlib,re,sys
root=P(__file__).resolve().parents[1]/'pages'
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:'+str(server.server_port)
stats={}
try:
 with sync_playwright() as w:
  b=w.chromium.launch(executable_path=__import__('os').environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking'])
  c=b.new_context(viewport={'width':390,'height':844},accept_downloads=True)
  p=c.new_page();p.set_default_timeout(45000);err=[];ext=[];p.on('pageerror',lambda e:err.append(str(e)));p.on('request',lambda req:ext.append(req.url) if not req.url.startswith((url,'blob:','data:')) else None);p.goto(url)
  p.wait_for_selector('#ayah-1');assert p.locator('#prepare').is_hidden() and p.locator('#mushaf-txt').is_disabled();assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  def inp(x):
   p.fill('#mushaf-query',x);p.press('#mushaf-query','Enter')
  inp('٢٦–٢٤');assert 'تحقّق' in p.inner_text('#mushaf-status') and p.locator('#mushaf-txt').is_disabled()
  inp('٢٤،٢٦');assert p.locator('#ayah-24').get_attribute('aria-pressed')=='true';p.click('#mushaf-next');assert p.locator('#ayah-26').get_attribute('aria-pressed')=='true' and p.locator('#ayah-25').get_attribute('aria-pressed')=='false';
  p.select_option('#mushaf-surah','1');p.wait_for_selector('#ayah-7');inp('مالك');p.wait_for_selector('#hit-4');p.click('#hit-4');p.select_option('#mushaf-surah','5');p.wait_for_selector('#ayah-12');p.click('#mushaf-next');assert p.locator('#ayah-24').get_attribute('aria-pressed')=='true'
  with p.expect_download() as e:p.click('#mushaf-txt')
  d=e.value;raw=d.path().read_bytes();txt=raw.decode('utf-8-sig');assert d.suggested_filename.endswith('.txt') and 'سورة الفاتحة | ٤' in txt and 'سورة المائدة | ٢٤، ٢٦' in txt
  assert '[5:24]' in txt and '[5:26]' in txt and '[5:25]' not in txt and '[1:4]' in txt and 'المصادر وحقوق النصوص' in txt;assert len(raw)>2000;stats['mixed_download']={'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest()};d.delete()
  # A known local book is added to future TXT only in the current tab. No private data leaves the device.
  p.click('#settings-jump');p.locator('#tafsir-local-files').locator('xpath=ancestor::details').locator('summary').click()
  pack={'schema':'mawrid-tafsir-pack-v1','book':{'id':'test-private','title':'اختبار محلي'},'provenance':{'provider':'Private fixture','version':'1'},'chapters':{'5':[{'from':24,'to':24,'text':'نص داخلي للاختبار فقط','sourceAyahs':[24],'scope':'user-supplied-context'}]}}
  p.locator('#tafsir-local-files').set_input_files({'name':'local.json','mimeType':'application/json','buffer':json.dumps(pack).encode()});p.wait_for_function("document.getElementById('tafsir-local-status').textContent.includes('أضيفت')");p.click('#close-settings')
  with p.expect_download() as dl:p.click('#mushaf-txt')
  dd=dl.value;assert 'نص داخلي للاختبار فقط' in dd.path().read_bytes().decode('utf-8-sig');dd.delete();stats['local_import_auto_export']=True
  p.click('#mushaf-clear');assert p.locator('#mushaf-txt').is_disabled()
  p.select_option('#mushaf-surah','1');p.wait_for_selector('#ayah-1');p.click('#mushaf-all');assert p.locator('[aria-pressed=true]').count()==7
  p.set_viewport_size({'width':1280,'height':800});assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  p.click('#settings-jump');p.get_by_text('طريقة العرض السابقة').click();p.wait_for_selector('#prepare');assert p.locator('#mushaf').count()==0 and p.locator('#first').is_visible()
  assert not err and not ext,(err,ext);b.close();stats.update(no_script_errors=True,external_requests=ext,checks=['first open','mobile and desktop no horizontal overflow','bad range rejected','24+26 without 25','search for Arabic verse','multi-surah retention','matching TXT','clear','whole surah','classic intact'])
finally:server.shutdown()
print(json.dumps(stats,ensure_ascii=False,indent=2))
