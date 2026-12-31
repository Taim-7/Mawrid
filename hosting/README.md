# Mawrid on GitHub Pages

The web edition opens at the repository's GitHub Pages project URL. No account, local book, update check, or installer is needed. Select verses directly from the Mushaf, including nonadjacent ayahs and more than one sūrah. Download a single text file with every matching reviewed source. The earlier preview, source-selection and print tools remain at `?view=classic`. For the public-picker tests, run `python tests/mushaf_picker.py` with an installed Chromium (set `CHROMIUM` if necessary). The offline distribution remains a separate artifact.

Only the material in [the publication allowlist](hosted-policy.json) is served. Editions and attribution are preserved in the Sources and licences panel and a source receipt. The full underlying translations stay unchanged; a selected verse range is an excerpt, not an alternative edition. This snapshot does not make other witnesses available until their publication terms are resolved. Only approvals and edition-matched inputs can expand the list.

## Prepare a static deployment

The committed `pages/` directory is the exact payload. The GitHub Actions workflow verifies it before publishing, does not build from outside sources, and runs only on a push to the default branch of this repository. In **Settings → Pages**, select **GitHub Actions** as the publishing source. The artifact URL is reported by the deploy job. No token, build secret, update service or pre-deployed backend is needed.

For maintainers: rebuild from the exact approved 1.5.0 offline archive, its pinned companion source archive and the independently reviewed supplement inputs. These archives are not used for deployment or required by readers.

```sh
python3 tools/build_hosted.py --approved-zip /path/to/Mawrid_v1.5.0.zip \
  --approved-source-zip /path/to/Mawrid_v1.5.0_Source.zip \
  --reviewed-supplements /path/to/reviewed-packs --out /tmp/mawrid-pages
python3 tools/verify_hosted.py /tmp/mawrid-pages
```

`--approved-html` accepts the exact HTML member instead of the offline application ZIP. The supplement directory contains the pinned `ibn-abi-zamanin.json` and `ibn-abi-zamanin.catalog.json` named in the allowlist. The builder reads only named source-archive members (template, data lock, decoder and notices), uses Python and Node's Brotli implementation, and fails if an input does not match. The workflow uses Python standard-library checks on the committed static tree, requiring none of those input files or any build-time network access to text sources. The runtime code contacts only the site's own versioned assets as needed. The hosted interface does not read/write browser storage or accept local manuscripts, backups, books, or captions; those functions remain confined to the offline edition. There is no site service worker, and nothing is read from another project on the same GitHub Pages origin.

Use `tests/hosted_browser.py` with Playwright/Python and an installed Chromium to check the served `/mawrid/` route. It also exercises native-copy/TXT/print document generation and the strict privacy and data-integrity boundary. If using a separately installed Chromium, supply `--chromium /path/to/executable`. Keep test profiles, PDF proofs, screenshots, transcripts, and review-only data outside `pages/`.

Additional reviewed packs are separate work: preserve the exact source and licence, catalogue metadata, prepared JSON and compressed SHA-256, then explicitly update the allowlist and regenerate the static files. The builder refuses unapproved or mismatching bytes.
