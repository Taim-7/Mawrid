#!/usr/bin/env python3
"""Build static GitHub Pages files from an exact approved Mawrid 1.5 artifact.

The source release stays unchanged. Only explicitly allowlisted, hash-matching
payloads enter the Pages directory. The build makes no network requests.
"""
import argparse
import base64
import hashlib
import html
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POLICY = ROOT / "hosting" / "hosted-policy.json"
PAYLOAD = re.compile(rb'<script type="text/plain" id="data-([a-z0-9-]+)">([A-Za-z0-9+/=]+)</script>')
TAG_CONFIG = re.compile(rb'<script type="application/json" id="config">([^<]+)</script>')
FONT = re.compile(r"data:font/ttf;base64,([A-Za-z0-9+/=]+)")
NOTICE_NAMES = ["Brotli-decoder-LICENSE.txt", "Noto-font-notice.txt", "Tanzil-notice.txt"]
APPROVED_SOURCE_SHA256 = "a7cdbdef8246da686afe9dc9e3287622836afc5dddaea5a4b376a09f24e38625"
SOURCE_MEMBERS = ("src/data-lock.json", "src/index.template.html", "src/brotli-decoder.min.js",
                  *(f"notices/{name}" for name in NOTICE_NAMES))
PID = re.compile(r"[a-z0-9][a-z0-9-]{0,48}")
SHA = re.compile(r"[0-9a-f]{64}")

def digest(value):
    return hashlib.sha256(value).hexdigest()

def replace(s, pattern, value):
    s2, count = re.subn(pattern, lambda _: value, s, flags=re.S)
    if count != 1:
        raise ValueError(f"Unexpected approved HTML template around {pattern!r} ({count} matches)")
    return s2

def node_zlib(script, data):
    return subprocess.run(["node","-e","const z=require('node:zlib'),fs=require('node:fs'),b=fs.readFileSync(0);"+script],
                          input=data, capture_output=True, check=True).stdout

def policy_check(policy):
    recipes = policy["payloads"]
    if "quran" not in recipes or set(policy.get("withheld",{})) & set(recipes):
        raise ValueError("The allowlist requires the Qur’an and cannot overlap the withheld sources.")
    if not 80000 <= policy["maxPartBytes"] <= 240000:
        raise ValueError("Change the deployment limit explicitly before building larger parts.")
    for name, meta in recipes.items():
        if not PID.fullmatch(name) or not SHA.fullmatch(meta["sha256"]) or not 0 < meta["bytes"] <= 12_000_000:
            raise ValueError(f"Bad published recipe: {name}")
        for key in ["source","terms"]:
            if not isinstance(meta[key], str) or not meta[key].startswith("https://"):
                raise ValueError(f"Missing exact source licence: {name}")
        if not meta["version"] or not meta["basis"]:
            raise ValueError(f"Missing provenance: {name}")

def source_config(raw):
    match = TAG_CONFIG.findall(raw)
    if len(match) != 1:
        raise ValueError("Missing a unique pinned catalogue.")
    approved = json.loads(match[0])
    if approved.get("test_fixture") or approved.get("releaseVersion") != "v1.5.0":
        raise ValueError("Cannot host a test fixture or a different release.")
    if len(approved["surahs"]) != 114 or sum(q["count"] for q in approved["surahs"]) != 6236:
        raise ValueError("Invalid canonical verse index.")
    return approved

def source_note(policy):
    lines = ["# Mawrid web edition: sources and notices", "",
             "Only the following reviewed text payloads are served. The publisher edition, attribution, exact main text and retained translation notes were not changed by web packaging. The source names describe these exact digital witnesses, not other editions.", ""]
    for name, meta in policy["payloads"].items():
        lines.extend([f"- **{name}**: [{meta['version']}]({meta['source']}); [terms]({meta['terms']}). {meta['basis']}"])
    for note in policy.get("releaseNotes", []):
        lines.extend(["", "## Review note", "", note["summary"], "",
                      f"Admitted verses: {note['accepted']:,}. Includes {', '.join(note['checked'])}; omits {', '.join(note['omitted'])}. {note['reason']}",
                      note["verification"]])
    lines.extend(["", "Data packaging: unchanging Brotli-compressed payloads split into same-origin transport parts. Sequential concatenation produces the original approved compressed bytes. The Qur’an full Tanzil notice, Noto font and decoder notices accompany the site. Wikisource contributions are not relicensed under the application’s terms.", ""])
    return "\n".join(lines)

def build(payload_html, source, output, policy, supplements):
    policy_check(policy)
    if digest(payload_html) != policy["approvedHtml"]:
        raise ValueError("The input is not the exact approved Mawrid HTML.")
    if output.exists():
        raise ValueError("Build in a fresh output directory.")
    cfg = source_config(payload_html)
    raw_catalog = {s["id"]:s for s in cfg["sources"] if not s.get("legacy") and not s.get("placeholder")}
    raw_data = dict(PAYLOAD.findall(payload_html))
    if len(raw_data) != 16:
        raise ValueError("Incomplete input artifact.")
    lock = json.loads(source["src/data-lock.json"])
    files, assets, metadata = {}, {}, {}
    for name, rule in policy["payloads"].items():
        key = name.encode("ascii")
        if key in raw_data:
            data = base64.b64decode(raw_data[key], validate=True)
            if name in lock["previous_payloads"] and digest(data) != lock["previous_payloads"][name]:
                raise ValueError(f"{name} differs from the original pinned base")
            if name in lock["new_payloads"] and digest(node_zlib("process.stdout.write(z.brotliDecompressSync(b));",data)) != lock["new_payloads"][name]:
                raise ValueError(f"{name} differs from the original approved text")
        else:
            # A new pack is impossible to publish accidentally: require both the
            # policy's explicit checked witnesses and the reviewed local inputs.
            if not supplements or not rule.get("preparedJsonSha256") or not rule.get("catalogueSha256"):
                raise ValueError(f"{name} is not from the approved input/explicit added evidence.")
            plain = (supplements/f"{name}.json").read_bytes()
            info = (supplements/f"{name}.catalog.json").read_bytes()
            if digest(plain) != rule["preparedJsonSha256"] or digest(info) != rule["catalogueSha256"]:
                raise ValueError(f"{name} local prepared files differ from public review.")
            metadata[name] = json.loads(info)
            if metadata[name]["id"] != name or metadata[name].get("url") != rule["source"]:
                raise ValueError(f"Bad approved metadata for {name}.")
            data = node_zlib("process.stdout.write(z.brotliCompressSync(b,{params:{[z.constants.BROTLI_PARAM_QUALITY]:10,[z.constants.BROTLI_PARAM_MODE]:z.constants.BROTLI_MODE_TEXT}}));",plain)
        if len(data) != rule["bytes"] or digest(data) != rule["sha256"]:
            raise ValueError(f"{name} differs from the publication allowlist.")
        parts=[]
        for n,start in enumerate(range(0,len(data),policy["maxPartBytes"])):
            chunk=data[start:start+policy["maxPartBytes"]]
            path=f"assets/data-{name}.{rule['sha256'][:12]}.{n:03}.bin"
            files[path]=chunk
            parts.append({"path":path,"size":len(chunk),"sha256":digest(chunk)})
        assets[name]={"size":len(data),"sha256":rule["sha256"],"parts":parts}

    def immutable(prefix,ext,data):
        path=f"assets/{prefix}.{digest(data)[:12]}.{ext}"
        files[path]=data
        return path

    template=source["src/index.template.html"].decode("utf-8")
    styles=re.search(r"<style>(.*?)</style>",template,re.S)
    if not styles:
        raise ValueError("Missing stylesheet in approved template.")
    font_count=0
    def store_font(match):
        nonlocal font_count
        font_count+=1
        path=immutable("arabic-font-"+str(font_count),"ttf",base64.b64decode(match[1],validate=True))
        return "./"+path.split("/")[-1]
    css=FONT.sub(store_font,styles[1])
    if font_count != 2:
        raise ValueError("Unexpected font count in approved template.")
    css += "\n#range-help{margin-top:.36rem}.clipboard-helper{position:fixed;inset-block-start:0;opacity:0;pointer-events:none}\n#site-notices{padding-block:.4rem}.app-foot a{margin-inline:.4rem}\n"
    css += '\n#settings{max-inline-size:min(42rem,calc(100vw - 2rem));max-block-size:min(85vh,50rem);overflow:auto;color:var(--ink,#192522);background:var(--paper,#fffdf7);border:1px solid var(--line,#cabfa9);border-radius:1rem;padding:clamp(1rem,3vw,2rem)}\n#settings::backdrop{background:#0f241ec0}.license-header{display:flex;align-items:center;justify-content:space-between;gap:1rem}.license-header h2{margin:0}.source-publication{margin:0 0 .65rem}.source-publication a{color:inherit}\n@media print{#settings{display:none!important}}\n'
    css += "\n" + (ROOT/"src/hosted-export.css").read_text(encoding="utf-8")
    style_path=immutable("style","css",css.encode())
    decoder_path=immutable("decoder","js",source["src/brotli-decoder.min.js"])
    worker=(ROOT/"src/hosted-decode-worker.js").read_bytes()
    assert worker.count(b"__MAWRID_DECODER__")==1
    worker_path=immutable("decode-worker","js",worker.replace(b"__MAWRID_DECODER__",decoder_path.split("/")[-1].encode()))
    app_path=immutable("app","js",(ROOT/"src/hosted-app.js").read_bytes())

    # Construct only the served catalogue: legacy, user-defined, and withheld
    # source payloads never enter the HTML/JSON or deployment tree.
    displayed = [q for q in cfg["sources"] if q["id"] in assets and q["id"] in raw_catalog and q["id"] not in metadata]
    displayed.extend(metadata.values())
    if len(displayed)!=len(assets)-1 or {x["id"] for x in displayed} != set(assets)-{"quran"}:
        raise ValueError("Public source choice lacks matching reviewed metadata")
    held = [{"title":raw_catalog[n]["title"],"url":raw_catalog[n].get("url","")} for n in policy["withheld"]]
    view={"surahs":cfg["surahs"],"sources":displayed,"releaseVersion":cfg["releaseVersion"],
          "quranNotice":cfg["quranNotice"],"assets":assets,"withheld":held,"decoderWorker":worker_path}
    config=json.dumps(view,ensure_ascii=False,separators=(",",":")).replace("<","\\u003c")
    template=replace(template,r"<style>.*?</style>",f'<link rel="stylesheet" href="{style_path}">')
    template=replace(template,r'<meta http-equiv="Content-Security-Policy"[^>]*>',
      """<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">""")
    template=template.replace("يعمل دون اتصال","نسخة الويب")
    template=template.replace('id="settings-jump">الإعدادات','id="settings-jump">المصادر والتراخيص')
    template=template.replace('aria-label="تجهيز الملف وإضافة نصوصك"','aria-label="تجهيز الملف"')
    template=replace(template,r'<p id="update-banner".*?</p>',"")
    template=replace(template,r'<section id="local-attachments".*?</aside>',"</aside>")
    template=replace(template,r'<div class="secondary">.*?<footer class="app-foot',
      """<dialog id="settings" aria-labelledby="license-title">
 <div class="license-header"><h2 id="license-title">المصادر والتراخيص</h2>
 <button id="close-settings" type="button" autofocus>إغلاق</button></div>
 <p id="site-notices" class="small"><a href="notices/Tanzil-notice.txt">نصّ الآيات</a> · <a href="notices/Noto-font-notice.txt">الخطوط</a> · <a href="notices/Brotli-decoder-LICENSE.txt">قارئ البيانات</a></p>
 <p class="small"><a href="source-notes.md">تفاصيل النسخ ومراجعتها</a> · <a href="data-sources.json">بيانات النسخ</a></p>
 <div id="permission-known"></div>
</dialog>
<footer class="app-foot""")
    template=template.replace("النصوص المحلية تبقى على جهازك.","نسخ النص والحفظ يتمّان في متصفحك.")
    template=re.sub(r' style="[^"]*"', "", template)
    template=replace(template,r'<!-- ATLAS_CFG -->.*?<!-- ATLAS_LOCAL_UI -->',
       '<script type="application/json" id="config">'+config+'</script>\n'+
       f'<script src="{app_path}" defer></script>')
    template=template.replace("<main class=\"wrap app\">","<main class=\"wrap app\">\n<noscript><p>فعّل JavaScript لعرض الآيات واختيار المصادر.</p></noscript>")
    template=template.replace("</title>","</title>\n"+'<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%2064%2064%22%3E%3Crect%20width%3D%2264%22%20height%3D%2264%22%20rx%3D%2213%22%20fill%3D%22%23193f32%22%2F%3E%3Cpath%20d%3D%22M10%2017q13-4%2022%204%209-8%2022-4v31q-13-3-22%204-9-7-22-4zM32%2021v31%22%20stroke%3D%22%23f8efd8%22%20stroke-width%3D%223%22%20fill%3D%22none%22%20stroke-linejoin%3D%22round%22%2F%3E%3C%2Fsvg%3E">')
    files["index.html"]=template.encode("utf-8")
    for name in NOTICE_NAMES:
        files[f"notices/{name}"]=source[f"notices/{name}"]
    files["data-sources.json"]=(json.dumps({"edition":policy["edition"], "payloads":policy["payloads"], "review":policy.get("releaseNotes", [])},
                      ensure_ascii=False,indent=2)+"\n").encode()
    files["source-notes.md"]=source_note(policy).encode()
    coverage={"files":{name:{"size":len(content),"sha256":digest(content)} for name,content in sorted(files.items())}}
    files["BUILD-MANIFEST.json"]=(json.dumps(coverage,indent=2)+"\n").encode()
    output.mkdir(parents=True)
    for name,content in files.items():
        target=output/name;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(content)

def main():
    arg=argparse.ArgumentParser(description=__doc__)
    src=arg.add_mutually_exclusive_group(required=True)
    src.add_argument("--approved-html", type=Path)
    src.add_argument("--approved-zip", type=Path)
    arg.add_argument("--approved-source-zip", type=Path, required=True,
                     help="Pinned 1.5.0 companion source ZIP; only the template, decoder, lock and notices are read")
    arg.add_argument("--out", type=Path, required=True)
    arg.add_argument("--reviewed-supplements", type=Path)
    opt=arg.parse_args()
    if opt.approved_zip:
        with zipfile.ZipFile(opt.approved_zip) as z:
            member=z.getinfo("Mawrid.html")
            if member.file_size!=25_961_919:
                raise ValueError("Expected the approved Mawrid 1.5 HTML member.")
            payload=z.read(member)
    else:
        if opt.approved_html.stat().st_size!=25_961_919:
            raise ValueError("Expected the approved Mawrid 1.5 HTML bytes.")
        payload=opt.approved_html.read_bytes()
    if not 0 < opt.approved_source_zip.stat().st_size <= 500_000:
        raise ValueError("Expected the approved 1.5 companion source archive.")
    source_bytes = opt.approved_source_zip.read_bytes()
    if digest(source_bytes) != APPROVED_SOURCE_SHA256:
        raise ValueError("The companion source archive differs from the reviewed input.")
    with zipfile.ZipFile(io.BytesIO(source_bytes)) as z:
        source = {name:z.read(name) for name in SOURCE_MEMBERS}
    build(payload,source,opt.out,json.loads(POLICY.read_text(encoding="utf-8")),opt.reviewed_supplements)
if __name__=="__main__":
    main()
