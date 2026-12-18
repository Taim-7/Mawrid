/* Only this public metadata endpoint is contacted, and only after opt-in or an explicit check. */
const AtlasUpdate = (() => {
  const repo = 'Taim-7/tafsir-atlas';
  const releaseHome = 'https://github.com/'+repo+'/releases';
  const endpoint = 'https://api.github.com/repos/'+repo+'/releases/latest';
  function releaseNumber(tag) {
    if (typeof tag !== 'string' || !/^v(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/u.test(tag)) return null;
    return tag.slice(1).split('.').map(Number);
  }
  function compare(a,b) {
    for (let i=0;i<3;i++) { if (a[i]!==b[i]) return a[i]-b[i]; }
    return 0;
  }
  function validate(record, current) {
    if (!record || record.draft !== false || record.prerelease !== false) return null;
    const version=releaseNumber(record.tag_name), installed=releaseNumber(current);
    const url=releaseHome+'/tag/'+record.tag_name;
    if (!version || !installed || record.html_url !== url) return null;
    const approvedNames=['Mawrid_'+record.tag_name+'.zip','Tafsir_Atlas_'+record.tag_name+'.zip'];
    const assets=Array.isArray(record.assets)?record.assets:[];
    const matches=approvedNames.map(name=>assets.filter(x=>x?.name===name)).find(group=>group.length)||[];
    const asset=matches[0];
    const exact=matches.length===1&&asset.browser_download_url===releaseHome+'/download/'+record.tag_name+'/'+asset.name&&
      asset.state==='uploaded'&&Number.isSafeInteger(asset.size)&&asset.size>0?asset:null;
    return {version:record.tag_name, kind:compare(version,installed)>0?'new':'current', url,
      assetName:exact?.name||null,
      digest:exact && typeof exact.digest==='string'&&/^sha256:[0-9a-f]{64}$/u.test(exact.digest) ? exact.digest.slice(7) : null};
  }
  async function check(current) {
    const ctrl = new AbortController(), timeout=setTimeout(()=>ctrl.abort(),7000);
    try {
      const res=await fetch(endpoint,{method:'GET',mode:'cors',headers:{'Accept':'application/vnd.github+json'},
        credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:ctrl.signal});
      if (res.status===404 || res.status===401 || res.status===403) return {kind:'private-or-unavailable',url:releaseHome};
      if (!res.ok) return {kind:'unavailable',url:releaseHome};
      const meta=await res.json();
      return validate(meta,current)||{kind:'unverified',url:releaseHome};
    } catch {return {kind:'offline',url:releaseHome};}
    finally {clearTimeout(timeout);}
  }
  return {check,validate,endpoint,releaseHome};
})();
