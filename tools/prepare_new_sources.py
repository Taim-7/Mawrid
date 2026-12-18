#!/usr/bin/env python3
"""Prepare reviewed Mawrid additions from pinned, locally supplied source files.

No download or network activity. Pass the official QuranEnc Hilali–Khan CSV and
the pinned Arabic Wikisource page HTML documented in docs/sources.md.
"""
import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import re

from lxml import html

ROOT = Path(__file__).resolve().parent.parent
HILALI_SHA = '819ba5c14495ebd37c0b12005ed5d145bf9bdbfa0943e9224ac26cf077e3c9f8'
BUKHARI_GROUP_SHA = '0184ab8143899d41ed1607b883a1ae59f8ce8ba965ef498b7319a10fd6e45ad8'


def locked(path, expected):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError(f'{path.name}: differs from the reviewed copy.')
    return raw


def hilali(path):
    content = locked(path, HILALI_SHA).decode('utf-8-sig')
    rows = csv.reader(io.StringIO(content, newline=''))
    header = next(rows)
    if len(header) != 5 or 'english_hilali_khan' not in header[0] or 'v1.1.3-csv.1' not in header[0]:
        raise ValueError('Unknown translation version.')
    if next(rows) != ['id', 'sura', 'aya', 'translation', 'footnotes']:
        raise ValueError('Unexpected columns.')
    cfg = json.loads((ROOT / 'src/catalog.json').read_text())
    keys = [(chapter['number'], a) for chapter in cfg['surahs'] for a in range(1, chapter['count'] + 1)]
    grouped = {}
    for number, ((s, a), row) in enumerate(zip(keys, rows, strict=True), 1):
        if row[:3] != list(map(str, (number, s, a))) or len(row) != 5 or not row[3]:
            raise ValueError(f'Missing, duplicate or unmatched translation record {number}.')
        grouped.setdefault(str(s), []).append([a, a, row[3], row[4]])
    if len(keys) != 6236:
        raise ValueError('The checked verse count changed.')
    return grouped, header[0]


def bukhari(path):
    raw = path.read_bytes()
    doc = html.fromstring(raw)
    if not re.search(rb'"wgRevisionId"\s*:\s*21928\b', raw):
        raise ValueError('Not the pinned Wikisource revision.')
    def get(fragment):
        return doc.get_element_by_id(fragment).text_content()
    def single(text):
        return re.sub(r'\s+', ' ', text).strip()
    def gloss(a):
        match = re.search(r'\{([^}]+)\} /'+str(a)+r'/: ([^.]+\.)', get('mwAdM'))
        if not match:
            raise ValueError(f'No matching gloss for 5:{a}')
        caption, body = match.groups()
        return '{'+caption+'}: '+body
    def hadith(pre, marker, content, ending=''):
        _, sep, transmission = get(pre).partition(marker)
        if not sep:
            raise ValueError('Hadith number missing from pinned source.')
        return single(transmission+' '+get(content)+(' '+get(ending).split('\n[', 1)[0] if ending else ''))
    heading = 'من تعليقات أوّل سورة المائدة'
    return {
        '2': [[125, 125, hadith('mwGg', '4213 - ', 'mwHQ'), 'صحيح البخاري، حديث 4483']],
        '5': [
            [3, 3, hadith('mwAdM', '4330 - ', 'mwAdQ', 'mwAdY'), 'صحيح البخاري، حديث 4606'],
            [6, 6, hadith('mwAdg', '4331/4332 - ', 'mwAdo'), 'صحيح البخاري، حديث 4607'],
            [21, 21, gloss(21), heading],
            [29, 29, gloss(29), heading],
            [32, 32, gloss(32), heading],
            [33, 33, hadith('mwAe8', '4334 - ', 'mwAfA'), 'صحيح البخاري، حديث 4610'],
        ],
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--hilali-csv', type=Path, required=True)
    p.add_argument('--bukhari-html', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    verses, _ = hilali(args.hilali_csv)
    for key, value in {'hilali-khan': verses, 'bukhari-tafsir': bukhari(args.bukhari_html)}.items():
        serialized = json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
        digest = hashlib.sha256(serialized).hexdigest()
        if key == 'bukhari-tafsir' and digest != BUKHARI_GROUP_SHA:
            raise ValueError('Pinned Bukhari witnesses were not extracted exactly.')
        (args.out / (key+'.json')).write_bytes(serialized)
        print(key, sum(map(len, value.values())), digest)


if __name__ == '__main__':
    main()
