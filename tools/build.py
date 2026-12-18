#!/usr/bin/env python3
"""Assemble a single offline HTML from reviewed, local inputs. No network calls."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import subprocess
import zipfile

ROOT=Path(__file__).resolve().parent.parent
SRC=ROOT/'src'
LOCK=json.loads((SRC/'data-lock.json').read_text()) if (SRC/'data-lock.json').exists() else None
RE_DATA=re.compile(r'<script type="text/plain" id="data-([a-z0-9-]+)">([A-Za-z0-9+/=]+)</script>')
SAFE_SCRIPT='</script'
OLD_HTML='Tafsir Source Pack.html'
NAMES=['config','data','decoder','store','translators','updates','local','app','local_ui']
def script(body):
    if SAFE_SCRIPT in body.lower(): raise ValueError('Unsafe inline-script boundary.')
    return '<script>\n'+body+'\n</script>'
def sha(data):
    return hashlib.sha256(data).hexdigest()
def compress(plain):
    return subprocess.run(['node','-e',"""const fs=require('node:fs'), z=require('node:zlib');
const b=fs.readFileSync(0);process.stdout.write(z.brotliCompressSync(b,{params:{[z.constants.BROTLI_PARAM_QUALITY]:10,[z.constants.BROTLI_PARAM_MODE]:z.constants.BROTLI_MODE_TEXT}}));"""],
      input=plain,capture_output=True,check=True).stdout
def real_payloads(base, extra):
    if not LOCK: raise ValueError('Missing reviewed corpus lock.')
    with base.open('rb') as f:
        if hashlib.file_digest(f,'sha256').hexdigest()!=LOCK['base_archive_sha256']: raise ValueError('Base ZIP does not match the approved distribution.')
    with zipfile.ZipFile(base) as z:
        html=z.read(OLD_HTML).decode('utf-8')
    found=RE_DATA.findall(html)
    if len(found)!=len(LOCK['previous_payloads']) or {k for k,v in found}!=set(LOCK['previous_payloads']): raise ValueError('Base corpus set differs.')
    data=dict(found)
    for key,expected in LOCK['previous_payloads'].items():
        if sha(base64.b64decode(data[key],validate=True))!=expected: raise ValueError(f'Base payload altered: {key}.')
    for key, expected in LOCK['new_payloads'].items():
        if not extra: raise ValueError('Provide the matching, locally reviewed supplements directory.')
        path=extra/(key+'.json')
        plain=path.read_bytes()
        if sha(plain)!=expected: raise ValueError(f'Supplement differs from the reviewed input: {key}.')
        new=compress(plain)
        data[key]=base64.b64encode(new).decode('ascii')
    return data
def fixture_payloads():
    # Synthetic strings only, not Qur’an or a commentator's text.
    return {k:base64.b64encode(compress(json.dumps(v,separators=(',',':')).encode())).decode('ascii') for k,v in {
      'quran':{'5':['SIMULATED-VERSE-'+str(i) for i in range(1,121)]},
      'saheeh':{'5':[[32,32,'SIMULATED TRANSLATION FOR TESTS',''],[33,33,'SIMULATED SECOND VERSE','']]},
      'hilali-khan':{'5':[[32,32,'TEST HILALI PLACEHOLDER ONLY','']], '2':[[125,125,'ANOTHER SYNTHETIC TEXT','']]},
      'ibn-qutaybah':{'5':[[32,32,'TEST LEXICAL PLACEHOLDER ONLY','TEST PAGE']]},
      'baghawi':{'5':[[32,33,'SIMULATED ARABIC-SOURCE MARKER','FIXTURE']]}}.items()}
def build(data, out, testing=False):
    cfg=json.loads((SRC/'catalog.json').read_text())
    if testing:
        cfg['test_fixture']=True
    html=(SRC/'index.template.html').read_text()
    replacements={
        'config':'<script type="application/json" id="config">'+json.dumps(cfg,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c')+'</script>',
        'data':'\n'.join(f'<script type="text/plain" id="data-{k}">{p}</script>' for k,p in data.items()),
        'decoder':script((SRC/'brotli-decoder.min.js').read_text()),
        'store':script((SRC/'storage.js').read_text()), 'translators':script((SRC/'translators.js').read_text()),
        'updates':script((SRC/'updates.js').read_text()), 'local':script((SRC/'local-additions.js').read_text()),
        'app':script((SRC/'app.js').read_text()), 'local_ui':script((SRC/'local-ui.js').read_text())
    }
    for kind in NAMES:
        marker='<!-- ATLAS_'+('CFG' if kind=='config' else kind.upper())+' -->'
        if html.count(marker)!=1: raise ValueError('Missing source marker '+marker)
        html=html.replace(marker,replacements[kind],1)
    if testing:
        html=html.replace('<body>','<body><p style="background:#ffffa8" lang="en" dir="ltr">TEST FIXTURE — all verse and tafsir text is synthetic.</p>',1)
        html=html.replace('<title>','<title>TEST FIXTURE · ',1)
    out.write_text(html,encoding='utf8')
def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,required=True)
    mode=p.add_mutually_exclusive_group(required=True)
    mode.add_argument('--fixture',action='store_true')
    mode.add_argument('--from-licensed-base',type=Path)
    p.add_argument('--supplements',type=Path)
    a=p.parse_args()
    if a.out.exists(): raise SystemExit('Output already exists; choose a fresh filename.')
    build(fixture_payloads() if a.fixture else real_payloads(a.from_licensed_base,a.supplements),a.out,a.fixture)
if __name__=='__main__':main()
