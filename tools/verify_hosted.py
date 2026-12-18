#!/usr/bin/env python3
"""Offline publishing gate. Never fetches licences, books, or release metadata."""
import argparse
import hashlib
import json
import re
from pathlib import Path

HERE=Path(__file__).resolve().parent.parent
SAFE=re.compile(r"(?:index\.html|BUILD-MANIFEST\.json|data-sources\.json|source-notes\.md|"
                r"notices/(?:Brotli-decoder-LICENSE|Noto-font-notice|Tanzil-notice)\.txt|"
                r"assets/(?:(?:app|decoder|decode-worker)\.[0-9a-f]{12}\.js|style\.[0-9a-f]{12}\.css|"
                r"arabic-font-[12]\.[0-9a-f]{12}\.ttf|data-[a-z0-9-]+\.[0-9a-f]{12}\.[0-9]{3}\.bin))")
def require(ok, what):
    if not ok:
        raise SystemExit(f"Refusing to publish: {what}")
def sha(data):
    return hashlib.sha256(data).hexdigest()
# The only permitted dynamic file control is the reviewed, memory-only picker.
# Pin its exact block independently; changes require privacy review and new CI.
PORTABLE_PICKER_SHA256 = '470e4b1dcf1053629936e92d4e565d701031669df2528aa208446ead7dc58ba5'

def verify_private_picker(index,script):
    require(not re.search(r'<input[^>]+type=["\']?file\b',index,re.I),
            "no static file fields may be published")
    require("form-action 'none'" in index, "form submission not blocked by CSP")
    require(not re.search(r"\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon|FormData|showOpenFilePicker|requestSubmit)\b",script),
            "unexpected outbound or unscoped local-file API")
    # Public data is loaded by one checked, same-origin static GET only.
    require(re.findall(r'\bfetch\s*\(([^\n]*)\)',script)==[
        "url,{signal,mode:'same-origin',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer'}"],
        "unexpected network use by reader")
    if 'tafsir-local-files' in script:
        picker=re.findall(r'(const portableLocal=new Map\(\);\n.*?)(?=\nconst surahs=new Map)',script,re.S)
        require(len(picker)==1 and sha(picker[0].encode())==PORTABLE_PICKER_SHA256,
                "local picker block differs from its independent privacy review")
        require(script.count(".type='file'")==1 and "'form').before(area)" in picker[0],
                "more than one file input or a file input inside the range form")
        require("pick.multiple=true" in picker[0] and "pick.accept='.json,.json.gz,application/json,application/gzip'" in picker[0] and
                "pick.autocomplete='off'" in picker[0] and not re.search(r"\bpick\.(?:name|form)\b",picker[0]),
                "unexpected private picker attributes")
    else:
        require(not re.search(r"\.type\s*=\s*['\"]file['\"]",script),"unscoped dynamic file picker")

def verify(root,policy):
    require(root.is_dir() and not root.is_symlink(),"missing or redirected static directory")
    items=list(root.rglob("*"))
    require(all(not file.is_symlink() for file in items),"symbolic link in static files")
    require({f.relative_to(root).as_posix() for f in items if f.is_dir()}=={"assets","notices"},"unexpected folder")
    actual={i.relative_to(root).as_posix():i for i in items if i.is_file()}
    require(all(SAFE.fullmatch(n) for n in actual),"files outside the public build contract")
    expected=json.loads(actual["BUILD-MANIFEST.json"].read_bytes())["files"]
    require(set(expected)==set(actual)-{"BUILD-MANIFEST.json"},"static manifest missing or extra files")
    for n,entry in expected.items():
        b=actual[n].read_bytes()
        require(hashlib.sha256(b).hexdigest()==entry["sha256"] and len(b)==entry["size"],f"wrong bytes: {n}")
        if n.startswith("assets/") and not n.endswith(".bin"):
            require(sha(b).startswith(n.split(".")[-2]),f"immutable filename disagrees: {n}")
    index=actual["index.html"].read_text(encoding="utf-8")
    require(not re.search(r'/releases/latest|id="(?:local-editor|import-source|update-check|backup-file)"',index,re.I),"private/old release UI")
    require('connect-src \'self\'' in index and "script-src 'self'" in index,"missing same-origin policy")
    match=re.findall(r'<script type="application/json" id="config">([^<]+)</script>',index)
    require(len(match)==1,"no unique served catalogue")
    cfg=json.loads(match[0])
    worker=cfg.get("decoderWorker")
    require(worker in actual and bool(re.fullmatch(r"assets/decode-worker\.[0-9a-f]{12}\.js",worker)),
            "no verified decoder worker")
    require("worker-src 'self'" in index,"missing same-origin worker restriction")
    worker_code=actual[worker].read_text()
    imports=re.findall(r"importScripts\('\./(decoder\.[0-9a-f]{12}\.js)'\);",worker_code)
    require(len(imports)==1 and "assets/"+imports[0] in actual,"bad pinned worker decoder import")
    declared=policy["payloads"]
    listed=json.loads(actual["data-sources.json"].read_bytes())
    require(listed["payloads"]==declared and listed.get("review",[])==policy.get("releaseNotes",[]),"missing provenance for public bytes")
    require(set(cfg["assets"])==set(declared) and
            {x["id"] for x in cfg["sources"]}==set(declared)-{"quran"} and
            not set(policy["withheld"])&set(declared),"wrong public source allowlist")
    served_parts=set()
    for key,meta in cfg["assets"].items():
        lock=declared[key]
        m=hashlib.sha256(); size=0
        require(meta["sha256"]==lock["sha256"] and meta["size"]==lock["bytes"],f"changed metadata for {key}")
        require(bool(meta["parts"]),f"no bytes for {key}")
        for n,part in enumerate(meta["parts"]):
            path=f"assets/data-{key}.{lock['sha256'][:12]}.{n:03}.bin"
            require(part["path"]==path and path in actual and path not in served_parts,f"unsafe or missing shard: {path}")
            data=actual[path].read_bytes(); m.update(data); size+=len(data)
            require(0 < len(data) <= policy["maxPartBytes"] and len(data)==part["size"] and sha(data)==part["sha256"],f"altered shard: {path}")
            served_parts.add(path)
        require(size==lock["bytes"] and m.hexdigest()==lock["sha256"],f"combined payload is not the reviewed text: {key}")
    require({n for n in actual if n.endswith(".bin")}==served_parts,"unreferenced corpus shard")
    for name in ["Tanzil-notice","Noto-font-notice","Brotli-decoder-LICENSE"]:
        require(f"notices/{name}.txt" in actual and f"notices/{name}.txt" in index,f"missing attribution: {name}")
    script=next(actual[n] for n in actual if re.fullmatch(r"assets/app\.[0-9a-f]{12}\.js",n)).read_text()
    require(not re.search(r"\b(localStorage|sessionStorage|indexedDB|AtlasStore|serviceWorker|FileReader)\b|api\.github\.com",script),"unexpected private storage, file import or release checking in hosted code")
    verify_private_picker(index,script)
    total=sum(f.stat().st_size for f in actual.values())
    print(f"Verified {len(actual)} static files ({total:,} bytes), {len(declared)} reviewed payloads, {len(served_parts)} safe shards.")
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder",type=Path)
    p.add_argument("--policy",type=Path,default=HERE/"hosting/hosted-policy.json")
    args=p.parse_args()
    verify(args.folder,json.loads(args.policy.read_text(encoding="utf-8")))
