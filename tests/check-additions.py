import argparse,json,os,re
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

PASTED='هذَا نَصٌّ مُضَافٌ للتَّجربةِ — لا يُنْسَبُ إلى كتاب.\nجملةٌ ثانيةٌ  فيها  مسافتان.\n ويُترك التشكيل كما هو.'
EDITED=PASTED+'\nوخاتمةٌ محلّيّة.'
CAPTIONS=('WEBVTT\r\n\r\nNOTE test metadata not a supported cue\r\n\r\nfirst\r\n00:00:05.100 --> 00:00:08.700 align:start\r\nهذا تفريغ تسجيل تجريبي.\r\nعبارة ثابتة في السطر الثاني.\r\n\r\n00:00:09.020 --> 00:00:11.000\r\nتتمةٌ غير مدقّقة.\r\n')
SRT=('1\r\n00:01:20,000 --> 00:01:21,500\r\nتفريغ آلي محلي\r\n\r\n2\r\n00:01:22,000 --> 00:01:24,000\r\nوسطره الثاني.\r\n')
VIDEO='5igDDJA7jnM'
def check(path,pdf=None,shot=None):
 report=[]
 with sync_playwright() as p:
  opts={'headless':True,'args':['--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--disk-cache-size=1']}
  if os.environ.get('ATLAS_CHROMIUM'):opts['executable_path']=os.environ['ATLAS_CHROMIUM']
  b=p.chromium.launch(**opts);c=b.new_context(offline=True,viewport={'width':1160,'height':970},accept_downloads=True)
  c.route(re.compile(r'^https?://'),lambda route:route.abort())
  pg=c.new_page();errors=[];calls=[]
  pg.on('pageerror',lambda e:errors.append(str(e)))
  pg.on('request',lambda r:calls.append(r.url) if r.url.startswith(('https://','http://')) else None)
  pg.on('dialog',lambda d:d.accept())
  pg.add_init_script('window.print=()=>{window.__printRequested=true;}')
  pg.goto(path.as_uri(),timeout=45000);loc=pg.locator
  expect(loc('#prepare')).to_be_enabled()
  expect(loc('#translation-choice input')).to_have_count(2)
  def choose(s,a,z,pack):
   loc('#surah').select_option(str(s));loc('#first').fill(str(a));loc('#last').fill(str(z));loc('#pack-settings').evaluate('(e)=>e.open=true');loc('#pack-name').fill(pack)
  def txt():
   loc('#prepare').click();expect(loc('#download-text')).to_be_enabled(timeout=45000)
   with pg.expect_download() as download:loc('#download-text').click()
   return Path(download.value.path()).read_text()
  choose(5,32,33,'بحث المائدة')
  loc('#clear').click();loc('#select-saheeh').check();loc('#select-hilali-khan').check()
  loc('#add-local-tafsir').click();expect(loc('#local-first')).to_have_value('32');expect(loc('#local-last')).to_have_value('33')
  loc('#local-title').fill('مقتطف للدراسة');loc('#local-author').fill('اسم مرجعي محلي');loc('#local-source').fill('الطبعة التجريبية، ص 32')
  loc('#local-body').fill(PASTED)
  loc('#preview-local').click();expect(loc('#local-proof')).to_be_visible();assert PASTED in loc('#local-proof').text_content()
  loc('#save-local').click();expect(loc('#local-status')).to_contain_text('حُفظت الإضافة')
  expect(loc('#local-list li')).to_have_count(1)
  loc('#local-list button[aria-label="عدّل مقتطف للدراسة"]').click();expect(loc('#local-body')).to_have_value(PASTED)
  loc('#local-body').fill(EDITED);loc('#save-local').click();expect(loc('#local-status')).to_contain_text('حُفظت الإضافة')
  # A second distinct project for the same verse must not pick up the first project's text.
  choose(5,32,33,'مشروع آخر')
  expect(loc('#local-list li')).to_have_count(0)
  loc('#add-local-tafsir').click();loc('#local-title').fill('النص الآخر');loc('#local-body').fill('مادة مستقلّة للحزمة الثانية.')
  loc('#save-local').click();expect(loc('#local-status')).to_contain_text('حُفظت الإضافة')
  t=txt();assert 'مادة مستقلّة للحزمة الثانية.' in t and EDITED not in t and 'مشروع آخر' in t
  choose(5,32,33,'بحث المائدة')
  loc('#add-local-recording').click();loc('#local-author').fill('القناة التجريبية')
  loc('#recording-status').select_option('youtube-auto')
  loc('#recording-video').fill('https://www.youtube.com.evil.invalid/watch?v='+VIDEO)
  expect(loc('#recording-watch')).to_be_hidden()
  loc('#recording-video').fill('https://youtu.be/'+VIDEO+'?si=test')
  assert loc('#recording-watch').get_attribute('href')=='https://www.youtube.com/watch?v='+VIDEO
  loc('#recording-file').set_input_files({'name':'captions-ar.vtt','mimeType':'text/vtt','buffer':CAPTIONS.encode('utf-8')})
  expect(loc('#local-status')).to_contain_text('2')
  expect(loc('#recording-format')).to_have_value('vtt')
  loc('#preview-local').click()
  expect(loc('#local-proof')).to_contain_text('قد تخطئ')
  assert loc('#local-proof a.timecode').first.get_attribute('href')=='https://www.youtube.com/watch?v='+VIDEO+'&t=5s'
  assert 'test metadata' not in loc('#local-proof').inner_text()
  loc('#save-local').click();expect(loc('#local-status')).to_contain_text('حُفظت الإضافة')
  expect(loc('#local-list li')).to_have_count(2)
  t=txt()
  assert EDITED in t and 'بحث المائدة' in t and 'تتمةٌ غير مدقّقة.' in t and 'https://www.youtube.com/' not in t and '00:00:05.100' in t
  assert t.index('ترجمات معاني الآيات') < t.index('التفسير العربي') < t.index(EDITED) < t.index('تفريغ تسجيلات أضفتها') < t.index('تتمةٌ غير مدقّقة.')
  assert 'مادة مستقلّة للحزمة الثانية.' not in t
  # SRT including common Windows UTF-16 BOM, and malformed-file rejection.
  loc('#add-local-recording').click()
  loc('#recording-file').set_input_files({'name':'bad.srt','mimeType':'text/plain','buffer':b'garbage'})
  expect(loc('#local-status')).to_contain_text('توقيت')
  loc('#recording-file').set_input_files({'name':'local.srt','mimeType':'text/plain','buffer':SRT.encode('utf-16')})
  expect(loc('#local-status')).to_contain_text('2')
  loc('#recording-status').select_option('local-auto')
  loc('#save-local').click();expect(loc('#local-status')).to_contain_text('حُفظت الإضافة')
  t=txt();assert 'تفريغ آلي من تسجيل محلي' in t and '00:01:20,000' in t
  # Plain transcript paste is accepted; it is not authenticated and need not be timestamped.
  loc('#add-local-recording').click();loc('#local-title').fill('تفريغ مُلصق');loc('#local-body').fill('أُلصق هذا التفريغ أسطرًا.\nهذا هو السطر الثاني.')
  loc('#save-local').click();expect(loc('#local-status')).to_contain_text('حُفظت الإضافة')
  t=txt();assert 'أُلصق هذا التفريغ أسطرًا.\nهذا هو السطر الثاني.' in t
  report.append('range defaults; exact Arabic lines and characters; written/caption export; safe HTTPS and timestamp links; SRT/VTT/TXT')
  choose(5,33,33,'بحث المائدة')
  t=txt();assert EDITED in t and 'أُبقي المقطع كاملًا' in t
  choose(5,40,40,'بحث المائدة')
  t=txt();assert EDITED not in t and 'تفريغ تسجيلات أضفتها' not in t
  choose(5,32,33,'بحث المائدة')
  # An excluded item can stay saved without appearing in exports.
  loc('#local-list input[aria-label="أدرج مقتطف للدراسة في التصدير"]').uncheck()
  expect(loc('#local-status')).to_contain_text('حُفظ الاختيار')
  assert EDITED not in txt()
  loc('#local-list input[aria-label="أدرج مقتطف للدراسة في التصدير"]').check()
  expect(loc('#local-status')).to_contain_text('حُفظ الاختيار')
  pg.reload();expect(loc('#prepare')).to_be_enabled()
  expect(loc('#local-list li')).to_have_count(4)
  assert EDITED in txt()
  loc('#settings-jump').click()
  with pg.expect_download() as backup:loc('#export-backup').click()
  raw=Path(backup.value.path()).read_bytes();backup_json=json.loads(raw)
  assert backup_json['schema']=='tafsir-atlas-backup/2'
  assert any(a['body']==CAPTIONS for a in backup_json['additions'])
  assert any(a['body']==SRT for a in backup_json['additions'])
  assert len(backup_json['additions'])==5
  c2=b.new_context(offline=True,accept_downloads=True);other=c2.new_page();other.goto(path.as_uri());expect(other.locator('#prepare')).to_be_enabled()
  other.locator('#settings-jump').click()
  other.locator('#backup-file').set_input_files({'name':'atlas.json','mimeType':'application/json','buffer':raw});other.locator('#restore-backup').click()
  expect(other.locator('#storage-status')).to_contain_text('استُعيدت النسخة')
  expect(other.locator('#local-list li')).to_have_count(4)
  c2.close()
  loc('#local-list button[aria-label="أزل تفريغ مُلصق"]').click();expect(loc('#local-status')).to_contain_text('أزيلت الإضافة')
  assert 'أُلصق هذا التفريغ' not in txt()
  report.append('named-project and verse overlap fencing; inclusion toggle; reload; exact original CRLF in backup; restore; explicit remove')
  # Focus PDF QA on the new material rather than rendering all source editions again.
  # The full catalogue is exercised by the independent complete-range TXT suite.
  loc('#clear').click()
  loc('#select-saheeh').check()
  loc('#select-hilali-khan').check()
  txt()
  loc('#print').click()
  expect(loc('#print-document')).to_have_class(re.compile('ready'))
  expect(loc('#print-written-additions')).to_have_count(1)
  expect(loc('#print-recording-additions')).to_have_count(1)
  pg.wait_for_function('()=>window.__printRequested===true')
  assert not errors and not calls,(errors,calls)
  assert loc('#print-recording-additions a.timecode').first.get_attribute('href')=='https://www.youtube.com/watch?v='+VIDEO+'&t=5s'
  if pdf:pg.pdf(path=pdf,tagged=True,prefer_css_page_size=True,print_background=True)
  if shot:
   loc('#settings').evaluate('(e)=>e.open=false')
   loc('#local-attachments').scroll_into_view_if_needed();pg.screenshot(path=shot)
  report.append('real tagged print view and no outbound traffic while entering, previewing and exporting')
  c.close();b.close()
 return report

if __name__=='__main__':
 a=argparse.ArgumentParser()
 a.add_argument('entrypoint',type=Path);a.add_argument('--pdf');a.add_argument('--screenshot')
 q=a.parse_args()
 print(json.dumps(check(q.entrypoint.resolve(),q.pdf,q.screenshot),ensure_ascii=False,indent=2))
