# Mawrid local tafsir pack reader
Build from the exact Pages tree at Mawrid main commit
`a902faae453ecea15436e3193cdcf8b2abc75de9` (manifest SHA-256
`64d04442851504d8b02e9e0d96c7608ccfd2baef27f42129e2c6e4bb9621c207`).
The overlay verifies every baseline byte, and never modifies the checkout.

```sh
python overlay.py /path/to/mawrid/pages /path/to/new/preview
python -m http.server 8000 --directory /path/to/new/preview
```

Open http://localhost:8000 and expand **حزم التفسير المحلية** above the tafsir
choices. Pick one or more generated `.json` or `.json.gz` pack files. The browser
reads each file in memory; it never uploads or persists pack bytes. Check the
new choices, choose a surah and range, and use the same preview, copy, TXT or
print actions. Searching filters displayed tafsir names without changing
selected sources. **إزالة الحزم المحلية** clears imported material; reloading
also clears it. Choose the actual book pack, not the build-wide index. Up to
eight packs, 96 MiB expanded per pack, 176 MiB expanded total. A browser without
native GZIP support must use the uncompressed builder output.

A route and upstream cross-reference are not independently verified verse
boundaries. Context, supplied print locators, headings/cross-reference flags,
and provenance travel with the excerpt. Arbitrary local input cannot claim
audited verse-exact or group status. Old sources, defaults, notices, Arabic
text, translations and exports remain in place.

## Optional maintainer-only public input
The local picker never feeds this workflow. The tracked
`approved-public-packs.json` starts empty. To review a new exact pack, audit
source identity, edition, rights, retirement status, groups, Arabic and coverage
separately; record your evidence and independently fix the attribution and
public payload hash in the reviewed source policy. The field keys enforced by
the script are input SHA-256 key, `id` (reviewed-...),
`title`, `citation`, `licenseUrl`, `attribution`, optional edition and
authorized exact `scopes`, `version`, `evidence`, `auditSummary`, and
`payloadSha256`. A missing or wrong hash fails closed even with a real input;
the build can report a computed hash after all other checks for maintainer
comparison. Commercial and source notices are not inferred from input flags.
Public input is uncompressed canonical JSON, passed explicitly by
`--approved-pack path/to/reviewed.json`; Node 24.24.0 pins Brotli reproducibility.
Generated assets are same-origin hashed chunks, with added sources off by
default. Do not publish without review and a real Chromium check.

## Regression tests
```sh
node smoke.cjs /path/to/new/preview /path/to/generated-baghawi.json.gz
python test_public.py /path/to/mawrid/pages
```
The first test executes the exact built JS with an isolated DOM fixture and
checks local file input, bounds, draft output and no fetch from local imports.
The second tests rejection and acceptance with an independently locked synthetic
fixture in a temporary directory; it does not grant standing approval.
