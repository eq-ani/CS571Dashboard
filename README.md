# Spotify Chart Explorer

[Open the published dashboard](https://eq-ani.github.io/CS571Dashboard/) · [Data and limitations](https://eq-ani.github.io/CS571Dashboard/limitations.html)

Run the interactive dashboard from the project root:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765). The dashboard opens on May 2025 for the United States, Brazil, and Japan. Search or sort the country-comparison heatmap, select a song to see its daily rank history, and pin a reference track to compare both on the same scale. The third view shows daily genre chart share. Country, period, and date filters apply to all three views; song search and selection affect the song views. Select a genre legend label to highlight its series. Both timeline views include expandable daily-value tables for keyboard and touch access.

Use **Country-specific hits** and choose a focus country to rank songs by their chart days there minus the average chart days in the other selected countries. This comparison uses only dates with complete charts in every selected country. The added column shows the difference in days; selecting a song explains the contributing counts. Heatmap cells continue to show appearances on all complete dates in the selected window. With fewer than two countries or no shared complete dates, scores are unavailable and the table falls back to total chart days with an explanation.

Use **Largest daily rank rise** or **Largest daily rank fall** to find the largest movements across the selected countries. Comparisons require consecutive calendar dates with complete charts and observed ranks on both days; they never bridge a missing chart or an outside-top-50 gap. Song details show the country, dates, and before/after ranks for the largest rise and fall, including the reference track. Unchanged ranks are distinguished from having no comparable observations. A rank change measures chart positions rather than listening volume.

## Project structure

| Path | Purpose |
| --- | --- |
| `docs/index.html` | Dashboard page and controls |
| `docs/js/charts.js` | D3 views and shared interactions |
| `docs/css/style.css` | Layout and visual styling |
| `docs/data/manifest.json` | Available countries and monthly extracts |
| `docs/data/*-2024.json`, `*-2025.json` | Monthly chart observations loaded in the browser |
| `docs/data/chart-quality.json` | Source chart-day status: complete, missing, incomplete, or ambiguous |
| `docs/limitations.html` | Detailed data and interpretation limitations |
| `docs/data/genre-cache.json` | Cached genre lookup results and matched catalog records |
| `docs/vendor/` | Bundled D3 and its license |
| `scripts/prepare_data.py` | Rebuilds one or more monthly extracts from the original CSV |

## Data

The bundled extracts cover all twelve months of 2024 and January through June 2025 across 72 country codes from [Asaniczka, Top Spotify Songs in 73 Countries](https://www.kaggle.com/datasets/asaniczka/top-spotify-songs-in-73-countries-daily-updated). The supplied ZIP does not record a publisher version; its SHA-256 is recorded in the audit report. Coverage varies by country and date; June ends before the end of the month. The default May US/Brazil/Japan selection retains 93 complete country-day charts. Choose **2024 — Full year** for January 1–December 31, including February 29, or select an individual month. **2025 — Available months** retains January–June coverage, and the combined-period option spans both years. All periods preserve calendar positions rather than shifting observations across missing dates. Annual timelines use smaller markers, and daily-value tables populate when expanded.

A complete country-day chart has exactly one observation at each rank from 1 through 50. The dashboard checks both loaded ranks and exported source quality. Missing, incomplete, and ambiguous charts are excluded from counts, focus comparisons, movements, and genre shares. Every competing rank observation is retained; the 26 affected April 30, 2025 charts now remain unavailable instead of appearing complete after deduplication. Daily values distinguish ambiguous, incomplete, missing charts, and songs outside a complete top 50. Gaps affect only the corresponding country panel. In 2024 the US has 345 complete days, and Brazil and Japan each have 351, out of 366 calendar days.

Genre chart share is `100 × entries assigned to a genre / 50` on a complete chart date, calculated separately for each country. Each selected country has its own panel with matching date and percentage scales and consistent genre colors. Each track uses one primary genre; unclassified entries remain in that country's denominator. The same eight genres with the most entries across the selected countries and dates are displayed in every panel. A shared legend highlights a genre across all panels, and each panel has its own coverage summary and daily-value table. The measure is neither listening volume nor a rank-weighted popularity score.

Genre enrichment uses the [iTunes Search API](https://itunes.apple.com/search). Included matches require normalized title equality and a matching primary artist; their catalog IDs, returned titles, artists, and genre are recorded in each track's `genreSource`. Conflicting genre results are excluded. These are external catalog labels rather than Spotify genre metadata, and matching is conservative rather than proof of recording identity. Existing unverified labels were removed; incomplete metadata coverage is displayed in the dashboard and limits genre comparisons. The site makes no live catalog requests.

Rebuild with `python3 scripts/prepare_data.py "Top Spotify Songs in 73 Countries.zip" --month 2025-05`; an extracted CSV is also accepted. Repeat `--month` for other months and use `--markets US BR JP` to restrict countries. The manifest is replaced with the requested extraction scope. Verified cached genres are reused even without network enrichment. Add `--enrich-genres --genre-limit 100` to look up at most 100 new song identities per run. Each result is saved immediately; reruns skip checked unmatched identities and continue with unattempted ones. Use `--retry-unmatched` to explicitly retry known unmatched songs. Enrichment stops issuing requests on a rate limit while still applying cached matches. Unclassified songs remain unclassified; complete catalog coverage is not assumed. Source CSV genre fields, when present, are recorded separately as CSV metadata. Duplicate ranks are retained and flagged as ambiguous. Repeated track-day observations (which cannot fit a scalar rank array) and invalid ranks fail explicitly instead of being silently discarded. The raw CSV is not included or needed to run the dashboard; keep downloads in the ignored `data/kaggle/` folder.

Run the focused regression checks with `node --test tests/dashboard.test.cjs` and `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_*.py'`.

Audit the supplied archive with `python3 scripts/audit_source_zip.py "Top Spotify Songs in 73 Countries.zip"`. The ZIP is ignored by Git. The audit streams the CSV without extracting it, verifies ZIP integrity, profiles source coverage and missing values, and reconciles every bundled observation. Results are saved to `validation/source-zip-audit.json`, including every preserved rank conflict and checks for omitted source records or falsely complete charts. The current 18 extracts reconcile all 1,811,839 nonblank-market observations in the selected period with no discrepancies; 1,264,729 are from 2024. Blank-country rows and dates outside the extraction scope remain in the source and are explicitly reported separately. Genre enrichment is separate from this source-data reconciliation because the CSV has no genre field.

## Contribution workflow

Use the Bug, Enhancement, or Feature issue template in `.github/ISSUE_TEMPLATE/`. Issue titles use `Bug: ...`, `Enhancement: ...`, or `Feature: ...`.

For ticketed changes, name the branch `<issue-number>-<Type>` (for example, `3-Feature`) and use `<issue-number>-<Type> <action>` for commit and pull request titles. Start the pull request body with `Closes #<issue-number>`, followed by `## Summary` and `## Validation` sections describing the change and checks performed. Use the closing keyword when the pull request fully resolves the issue.

Review changes before merging into `main`, using a merge commit to preserve the branch history. The initial repository commit is the bootstrap exception and does not reference an issue. These conventions follow `eq-ani/callAIAgentCheck`.

## GitHub Pages

The dashboard is published at https://eq-ani.github.io/CS571Dashboard/ from `main` and `/docs`. Merged updates to that folder trigger a Pages deployment. The repository is public, as required for Pages on the current account plan.

Assets use relative paths and D3 is bundled locally; no build step, API key, or backend is required. `docs/.nojekyll` keeps publication static. The original source ZIP remains ignored by Git and is not required to run the site.

## Final validation

See [the task walkthrough and validation checklist](validation/final-dashboard-checklist.md) for reproducible examples of all six analytical tasks, independently checked results, and monthly/annual, accessibility, and clean-checkout checks. Run the JavaScript and Python commands in the Data section to repeat the automated regressions. This is implementation validation, separate from the optional user evaluation.

## Requirements

Python 3 and a modern browser. No pip packages, npm install, API keys, or live Spotify connection are required. Serve the folder over HTTP; opening the HTML directly will not load the JSON reliably. Stop the local server with Ctrl+C.

## Local project package

A repository download contains the source, README, and all chart extracts needed to run locally with the command above. The original source ZIP and genre lookup service are needed only to regenerate or enrich data; they are not needed to view the dashboard. Keep the `docs/data` and `docs/vendor` folders with the HTML, CSS, and JavaScript.
