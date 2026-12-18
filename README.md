# Mawrid | مورد

Collect translations of the meanings of Qur’an verses, tafsir, and related reports in one document. Mawrid runs in your browser and preserves the wording of the sources. Built with help from AI.

## Open and use

[Open Mawrid online](https://taim-7.github.io/mawrid/). Choose a sūrah, verse range and sources. The web edition needs no account, download or local files. You can copy the result or export it as TXT or PDF. The page serves only the sources cleared for this edition; [source credits and notices](https://taim-7.github.io/mawrid/source-notes.md) list those editions.

## Standalone edition

The earlier standalone edition also works without internet access after setup. To use it, extract **Mawrid_v1.5.0.zip** and open **Mawrid.html** in a current Edge, Chrome, or Firefox. Choose a sūrah and range, select the sources, then choose **اعرض المعاينة**. Copy the text, download TXT, or choose PDF and save it from your browser’s print dialog. Preview shows an excerpt; the file includes all available text for your range. An export contains only passages found for the selection; a title does not appear when its text is absent.

Saheeh International and the joint al-Hilali and Muhsin Khan translation are both included and selectable, with their original footnotes. Translations are kept apart from tafsir. Choose **أدرج نصّ الآيات بالعربية أيضًا** if you also want the Arabic verses. It is off initially. The TXT and PDF contain the text, verse numbers, useful locators, and brief required credits. Optional edition details and permissions are under **الإعدادات والتحديثات → المصادر والتراخيص**, not in the reading flow. See [Source notes](docs/sources.md).

## Add your own passages

Use **نصّ تفسير +** to paste a passage, or **تفريغ تسجيل +** to open an SRT, VTT, or TXT file or paste a transcript. The active range is prefilled and editable. If the written passage only partly overlaps the selection, the app retains the whole passage and marks the overlap. Choose a name under **اسم المجموعة** to keep separate projects for the same verses. You can edit, exclude, or remove a saved passage.

Original caption timing is retained and can link to the optional YouTube video in the PDF. An automatic caption is not an authoritative written source. The app does not download videos, upload recordings, or contact a transcription service. For a lawful local transcription workflow and caption availability, see [Recordings](docs/recordings.md).

If you already have a permitted local edition, use **الإعدادات والتحديثات → ملفات محلية متقدمة**. The sample format is built into those import controls. Only import and share material you have permission to use.

## Updating and preserving your files

If you are moving from **Tafsir Atlas**, export a backup in the old version first. Open **Mawrid.html**, choose **الإعدادات**, and restore that backup. Local files are stored by your browser and may not follow a rename, folder move, or browser change without a backup. The two retired translation slots remain in restored backups if present, but are not displayed or exported. A backup can contain private notes and licensed text; do not share it indiscriminately.

The app checks the public [Mawrid releases](https://github.com/Taim-7/mawrid/releases) endpoint when launched online, unless you turn off update checks in **Settings**. It sends no books, notes, account credentials, or location. If a verified release has a Mawrid download, the app links you to the release page; it does not download or install it. A private or unavailable release page, bad response, or offline network does not stop the app from working.

## Develop and test

The repository holds the application code, catalogue, notices and tests. `pages/` is the verified public website bundle, with only reviewed source payloads. The standalone source excludes local imports, user data and the assembled offline HTML. Build test fixtures with `python tools/build.py --fixture --out /path/to/mawrid-fixture.html`. The real build uses separately obtained licensed inputs, verified with `src/data-lock.json`; see [Source notes](docs/sources.md) for exact preparation. `SOURCE-MANIFEST.sha256` verifies this source snapshot. Build requires Python 3.11+ and Node.js. Preparing additions requires lxml. Browser tests require Python Playwright and Chromium.
