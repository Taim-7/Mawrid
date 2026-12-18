const AtlasTranslators = (() => {
  const id = 'quran-translation/1';
  const toASCII = v => v.replace(/[٠-٩]/g, n => String(n.charCodeAt(0)-1632)).replace(/[۰-۹]/g, n => String(n.charCodeAt(0)-1776));
  function sourceURL(v) {
    if (typeof v !== 'string' || !v || v.length > 600) return '';
    try { const u = new URL(v); if (u.protocol === 'https:' && !u.username && !u.password) return u.href; } catch {}
    return '';
  }
  function normalize(document, source, surahs, check) {
    if (!document || document.schema !== id || document.source_id !== source.id ||
        !check(document.title,250) || (source.custom && [source.title,'اسم المترجم'].includes(document.title.trim())) || !check(document.edition,400) ||
        (document.source_url && !sourceURL(document.source_url)) ||
        !Array.isArray(document.verses) || !document.verses.length || document.verses.length > 6236)
      throw new Error('اختر ملف ترجمة لهذا المترجم يذكر الطبعة ورقم كل آية.');
    const groups = {}, seen = new Set();
    for (const verse of document.verses) {
      if (!verse || !Number.isInteger(verse.surah) || !Number.isInteger(verse.verse) ||
          !surahs.has(verse.surah) || verse.verse < 1 || verse.verse > surahs.get(verse.surah).count ||
          !check(verse.text, 20000) || (verse.note !== undefined && !check(verse.note, 8000, false))) {
        throw new Error('في الترجمة آية غير صالحة أو رقم خارج السورة.');
      }
      const key = verse.surah+':'+verse.verse;
      if (seen.has(key)) throw new Error('رقم مكرّر في ملف الترجمة: '+key);
      seen.add(key);
      (groups[verse.surah]??=[]).push([verse.verse,verse.verse,verse.text,verse.note||'']);
    }
    for (const group of Object.values(groups)) group.sort((a,b)=>a[0]-b[0]);
    return {title:document.title,edition:document.edition,sourceUrl:sourceURL(document.source_url),groups};
  }
  function fromLines(plain, source, edition, url, customName) {
    const verses = [], lines = plain.replace(/^\uFEFF/,'').split(/\r?\n/u);
    for (const [i,line] of lines.entries()) {
      if (!line.trim() || line.startsWith('#')) continue;
      const m = /^(\d{1,3})[|:](\d{1,3})(?:\t|\|)(.+)$/u.exec(toASCII(line.slice(0,8))+line.slice(8));
      if (!m) throw new Error('لم يُقرأ السطر '+(i+1)+'. استخدم سورة:آية ثم مسافة TAB ثم النص، أو سورة|آية|نص.');
      // Use the original line for text, so even the leading digits of the translation do not change.
      const offset = m[0].length - m[3].length;
      verses.push({surah:Number(m[1]),verse:Number(m[2]),text:line.slice(offset)});
    }
    return {schema:id, source_id:source.id,title:source.custom?customName:source.translator||source.title,edition,source_url:url,verses};
  }
  return {id, normalize, fromLines, sourceURL};
})();
