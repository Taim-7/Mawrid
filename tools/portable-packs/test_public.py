#!/usr/bin/env python3
"""Safety regression for a hash-approved synthetic public pack and a forged one."""
import base64, hashlib, json, re, shutil, subprocess, sys, tempfile
from pathlib import Path
from overlay import TAG
BASE=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else Path(__file__).resolve().parent/'upstream/pages'

HERE=Path(__file__).resolve().parent
def sha(x):return hashlib.sha256(x).hexdigest()
with tempfile.TemporaryDirectory(prefix='mawrid-review-test-') as d:
    p=Path(d)
    for n in ('overlay.py','patch_app.py','pack-adapter.js','picker.js','public-pack.cjs','approved-public-packs.json'):
        shutil.copyfile(HERE/n,p/n)
    cfg=json.loads(TAG.search((BASE/'index.html').read_bytes())[1])
    args=[sys.executable,str(p/'overlay.py'),str(BASE)]
    fixture=json.loads((HERE/'fixture.json').read_bytes())
    fixture['provenance']['publicEligible']=True
    fixture['chapters']['5'][0]['scope']='verified-group'
    fixture['chapters']['5'][0]['to']=33
    raw=json.dumps(fixture,ensure_ascii=False).encode(); source=p/'synthetic-pack.json';source.write_bytes(raw)
    def build(folder,pack):
        return subprocess.run(args+[str(p/folder),'--approved-pack',str(pack)],capture_output=True,text=True)
    denied=build('denied',source)
    assert denied.returncode and 'no independent review' in denied.stderr and not (p/'denied').exists()
    lock=dict(id='reviewed-synthetic',title=fixture['book']['title'],sha256=sha(raw),version='test-only',
      citation='https://example.invalid/synthetic',licenseUrl='https://example.invalid/terms',
      attribution='Synthetic test fixture, not for release',edition='Fake proof only',scopes=['verified-group'],
      auditSummary='Synthetic regression test only.',evidence='Test assertion in isolated temporary build.')
    result=json.loads(subprocess.run(['node',str(p/'public-pack.cjs')],check=True,capture_output=True,
      input=json.dumps(dict(counts=[[q['number'],q['count']] for q in cfg['surahs']],utf8=raw.decode(),approval=lock)).encode()).stdout)
    lock['payloadSha256']=sha(base64.b64decode(result['packed']))
    (p/'approved-public-packs.json').write_text(json.dumps({'packs':{sha(raw):lock}}))
    good=build('approved',source)
    assert good.returncode==0,good.stderr
    c=json.loads(TAG.search((p/'approved/index.html').read_bytes())[1]);asset=c['assets']['reviewed-synthetic'];meta=c['sources'][-1]
    assert meta['credit']==lock['attribution'] and meta['packOptIn'] and not meta['packLocal']
    packet=b''.join((p/'approved'/i['path']).read_bytes() for i in asset['parts'])
    assert sha(packet)==lock['payloadSha256']
    decoded=json.loads(subprocess.run(['node','-e','process.stdout.write(require("node:zlib").brotliDecompressSync(require("node:fs").readFileSync(0)))'],input=packet,check=True,capture_output=True).stdout)
    assert decoded['5'][0][4]=='verified-group'
    source.write_bytes(raw+b' ')
    changed=build('changed',source)
    assert changed.returncode and not (p/'changed').exists()
print('Public gate: forged eligibility denied; exact separately approved fixture allowed with locked attribution, hash and scope; any byte change denied.')
