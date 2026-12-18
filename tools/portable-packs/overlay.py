#!/usr/bin/env python3
"""Create a new isolated Mawrid Pages preview with a memory-only local pack reader."""
import argparse, base64, hashlib, json, re, subprocess
from pathlib import Path
from patch_app import patch_app

HERE=Path(__file__).resolve().parent
BASELINE='64d04442851504d8b02e9e0d96c7608ccfd2baef27f42129e2c6e4bb9621c207'
TAG=re.compile(rb'<script type="application/json" id="config">([^<]+)</script>')
APP=re.compile(rb'<script src="(assets/app\.[a-f0-9]{12}\.js)" defer></script>')
def sha(b):return hashlib.sha256(b).hexdigest()
def encoded(data):return (json.dumps(data,ensure_ascii=False,indent=2)+'\n').encode('utf8')
def once(regex,html):
    values=regex.findall(html)
    if len(values)!=1:raise ValueError(f'Expected one marker, got {len(values)}: {regex.pattern}')
    return values[0]

def overlay(base,out,public):
    if out.exists() or out.is_relative_to(base):
        raise ValueError('Build destination must be new and outside baseline.')
    b=(base/'BUILD-MANIFEST.json').read_bytes()
    if sha(b)!=BASELINE:raise ValueError('Expected exact rolled-back Mawrid main a902faae baseline Pages manifest.')
    files={}
    for name,meta in json.loads(b)['files'].items():
        p=base/name
        if p.is_symlink() or not p.resolve().is_relative_to(base):raise ValueError(f'Unsafe baseline path {name}')
        data=p.read_bytes()
        if sha(data)!=meta['sha256'] or len(data)!=meta['size']:raise ValueError(f'Baseline integrity error {name}')
        files[name]=data
    html=files['index.html']
    app_old=once(APP,html)
    bundle=patch_app(files.pop(app_old.decode()).decode(),HERE).encode()
    app=f'assets/app.{sha(bundle)[:12]}.js'
    files[app]=bundle
    html=html.replace(app_old,app.encode(),1)
    if public:
        if len(public)>8:raise ValueError('Review at most eight new public packs per build.')
        raw_config=once(TAG,html)
        cfg=json.loads(raw_config)
        info=json.loads(files['data-sources.json'])
        source_notes=files['source-notes.md']
        allow=json.loads((HERE/'approved-public-packs.json').read_bytes())['packs']
        counts=[[q['number'],q['count']] for q in cfg['surahs']]
        for path in sorted(public):
            if not 0<path.stat().st_size<=96*1024*1024:raise ValueError('Public pack exceeds bounded input.')
            raw=path.read_bytes()
            digest=sha(raw)
            if digest not in allow:raise ValueError(f'Public pack has no independent review entry for exact SHA-256 {digest}.')
            reviewed=dict(allow[digest],sha256=digest)
            sid=reviewed['id']
            if not re.fullmatch(r'reviewed-[a-z][a-z0-9-]{0,46}',sid) or sid in cfg['assets']:
                raise ValueError('Duplicate or invalid reviewed project source ID.')
            if not reviewed.get('evidence') or not reviewed.get('version') or not reviewed.get('auditSummary'):
                raise ValueError('Public review evidence, source version and audit summary are required.')
            job=json.dumps(dict(counts=counts,utf8=raw.decode('utf8'),approval=reviewed),ensure_ascii=False).encode()
            result=json.loads(subprocess.run(['node',str(HERE/'public-pack.cjs')],input=job,stdout=subprocess.PIPE,check=True).stdout)
            payload=base64.b64decode(result['packed'],validate=True)
            declared=reviewed.get('payloadSha256')
            if declared!=sha(payload):
                raise ValueError(f'Reviewed normalized Brotli hash required and did not match. Computed {sha(payload)}')
            size=150_000; parts=[]
            for i,start in enumerate(range(0,len(payload),size)):
                chunk=payload[start:start+size]
                dest=f'assets/data-{sid}.{declared[:12]}.{i:03d}.bin'
                files[dest]=chunk
                parts.append(dict(path=dest,size=len(chunk),sha256=sha(chunk)))
            cfg['assets'][sid]=dict(size=len(payload),sha256=declared,parts=parts)
            cfg['sources'].append(result['meta'])
            info['payloads'][sid]=dict(bytes=len(payload),sha256=declared,version=reviewed['version'],
              source=reviewed['citation'],terms=reviewed['licenseUrl'],basis=reviewed['auditSummary'],inputSha256=digest,evidence=reviewed['evidence'])
            source_notes+=(f"\n- **{sid}**: [{reviewed['version']}]({reviewed['citation']}); [terms]({reviewed['licenseUrl']}). {reviewed['auditSummary']}\n").encode()
        repl=json.dumps(cfg,ensure_ascii=False,separators=(',',':')).replace('<','\\u003c').encode()
        html=html.replace(raw_config,repl,1)
        files['data-sources.json']=encoded(info)
        files['source-notes.md']=source_notes
    files['index.html']=html
    files['BUILD-MANIFEST.json']=(json.dumps({'files':{k:dict(size=len(v),sha256=sha(v)) for k,v in sorted(files.items())}},indent=2)+'\n').encode()
    out.mkdir(parents=True)
    for name,contents in files.items():
        p=out/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(contents)
    print(f'Prepared {len(files)} files; manifest SHA-256 {sha(files["BUILD-MANIFEST.json"])}')

if __name__=='__main__':
    args=argparse.ArgumentParser(description=__doc__)
    args.add_argument('baseline',type=Path)
    args.add_argument('out',type=Path)
    args.add_argument('--approved-pack',action='append',type=Path,default=[],help='Optional independently reviewed input; repeat once per pack')
    a=args.parse_args();overlay(a.baseline.resolve(),a.out.resolve(),a.approved_pack)
