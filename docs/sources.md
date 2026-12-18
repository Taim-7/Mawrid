# Source notes

## Included data and references

- Qur’an: [Tanzil Uthmani 1.1](https://tanzil.net/download/), preserved verbatim. Retain the Tanzil notice.
- Saheeh International: [Noor International Center/QuranEnc](https://quranenc.com/en/browse/english_saheeh), CSV v1.1.2. Preserve the original English, its footnotes, attribution, and [conditions](https://quranenc.com/en/home/api/terms). This is a verse translation, not a tafsir.
- M. A. S. Abdel Haleem: [Oxford World's Classics](https://www.oup.com.au/books/general-interest/religious-education/9780199535958), ISBN 9780199535958. Publisher's [permissions contact](https://academic.oup.com/pages/purchasing/rights-and-permissions). This text is not included; Atlas offers only Saheeh International and Abdel Haleem for verse translations.
- Tafsir Center digital editions: [DATA licence](https://github.com/tafsircenter/tafsir-mcp/blob/main/LICENSE-DATA) for Ibn Kathīr, al-Ṭabarī, al-Saʿdī, al-Baghawī, al-Muyassar, and al-Mukhtaṣar.
- Al-Samʿānī, Mujāhid, al-Nasāʾī, Sufyān al-Thawrī, and Ibn al-Mundhir: [Quranpedia data licence and change policy](https://api.quranpedia.net/dumps/LICENSE.md). The licence does not grant rights to use third-party modern works or editing. Catalogue and in-app notices retain edition, digital verse mapping, and provider dates.
- Verified references are offered for al-Barrāk, Ḥikmat Bashīr Yāsīn, and Muqbil al-Wādiʿī, not their texts. For example, Ḥikmat has an indexed [5:32](https://quranpedia.net/tafsir/al-maida/32/book-305) and Muqbil has [5:33, fourth edition, p. 84](https://shamela.ws/book/11547/79). These are not continuous verse-by-verse works.

## Two new offline datasets from existing catalogue entries

| Work | Digital provenance | Bounds in the release |
| --- | --- | --- |
| تفسير سفيان الثوري | [Catalogue 27758](https://quranpedia.net/book/27758), [official gzip](https://api.quranpedia.net/dumps/tafsir-book-27758.json.gz), dump 2026-08-10, manifest and change check 2026-12-16. | 606 passages, 634 verse addresses across 49 sūrahs. Only 5:20 in 5:20–40 (digital p. 135). |
| تفسير ابن المنذر | [Catalogue 295](https://quranpedia.net/book/295), [official gzip](https://api.quranpedia.net/dumps/tafsir-book-295.json.gz), dump 2026-08-10, checked 2026-12-16. Compare [Dār al-Maʾāthir, 1st edition, 1423 AH](https://shamela.ws/book/22549). | 738 page-level passages covering 222 verse addresses in sūrahs 2, 3 and 4. Modern introduction, editorial notes and 53 unconfirmed segments were omitted. No al-Māʾidah text from this edition. |

## Other editions under review

- [ʿAbd al-Razzāq](https://quranpedia.net/surah/1/5/book/288) and [Ibn Abī Zamanīn](https://quranpedia.net/surah/1/5/book/520): al-Māʾidah reading pages, but no separate verified indexed downloads for their editions were found in the checked catalogue.
- [Ibn Abī Ḥātim](https://quranpedia.net/surah/1/5/book/149): the published reading page is broader than the tested machine index, which only mapped 5:40 within 5:20–40. It is unsafe to infer continuity from the book page.
- [Makkī b. Abī Ṭālib](https://quranpedia.net/book/367): 6,226 mapped verse addresses, including 5:32 and 5:33. Editorial notes have not been separated and reviewed, so this is a reference or local-import entry.
- [Al-Shāfiʿī](https://quranpedia.net/book/27767): verified index for 5:33–34 and 5:38 within the sample. It is a compilation with modern editorial work, not a cleared full-text addition.
- [Ibn ʿUthaymīn](https://binothaimeen.net/ar/writings): his publications and transcripts are separate projects; Atlas groups separately imported files under the same author. Check permission for the edition you want to distribute.
- [Dorar's al-Muḥarrar](https://dorar.net/tafseer/5/10) has a direct 5:27–32 reference. The app does not copy its text; consult the [API/permissions form](https://dorar.net/api-services/request) for your proposed use.

Classical editions can be corrected, withdrawn, or re-mapped. The app does not silently swap editions; verify the primary source and change feed before preparing a new offline release.
