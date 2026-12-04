# Final dashboard validation

Validated December 3, 2026 against the project deliverables and final rubric. This records implementation checks, not an optional user study.

## Reproduce the walkthrough

Open the dashboard and select May 2025, May 1–31, with US, Brazil, and Japan unless another selection is listed below. Clear the song search between examples. All six tasks passed in Chromium; desktop and narrow-screen layout and keyboard checks are recorded separately.

| Original analytical task | Controls and example | Independently checked result |
| --- | --- | --- |
| Compare shared charting songs | Find **Die With A Smile** in Country comparison. | 31 US chart days, 31 Brazil chart days, 0 Japan chart days. Shared between the US and Brazil in this selection. |
| Compare a song's rank trajectory across countries | Select **Die With A Smile** and expand Daily rank history's daily values. | US May 16: #9; May 17: #31. Country lines and daily values use the same selected dates. |
| Discover country-specific songs | Choose **Country-specific hits**, focus Japan, and find **APT.** | 31 Japan days minus the mean of 14 US and 0 Brazil days = **+24.0 days**, using 31 shared complete dates. |
| Compare reference-song persistence | Select US only; select **APT.** and pin **Die With A Smile**. | APT.: **14/31** complete chart days; Die With A Smile: **31/31**. Two reference panels use matching date/rank scales. |
| Identify substantial rank changes | Restore US/Brazil/Japan; find **Die With A Smile**; sort by largest daily rank fall. | Largest fall: **22 places**, US May 16 #9 → May 17 #31. Largest rise: **17 places**, Brazil May 26 #41 → May 27 #24. |
| Compare geographic reach | Add Canada; sort by Countries charted; find **Die With A Smile**. | US/Brazil/Japan/Canada counts: **31/31/0/31**; charted in **3 of the 4** selected countries. |

Track IDs distinguish different recordings with identical titles/artists:

- Die With A Smile: `7so0lgd0zP2Sbgs2d7a1SZ`.
- APT.: `4wJ5Qq0jBN4ajy7ouZIV1c`.

Expected counts and movements were calculated independently from bundled observations, rather than copied from rendered summaries. The source audit independently reconciles the bundled observations with the supplied ZIP.

## Genre view

- [x] Country/date changes coordinate all three views; song search does not filter genre shares.
- [x] One genre panel appears per selected country; all panels use matching percentage scales.
- [x] US May 1 Pop share is **13 / 50 = 26.0%**. Unclassified entries remain in the denominator.
- [x] The shared legend responds to keyboard activation and highlights the selected genre across panels.
- [x] Genre and rank legends render filled **14 × 14 px squares**. A versioned stylesheet prevents the old dash styles from being reused.
- [x] Per-country classification coverage and the linked limitations page explain partial iTunes labels. Genre shares describe chart entries, not listening volume.

## Calendar, loading, and accessibility

- [x] May 2025 defaults to US/Brazil/Japan with **93/93** complete country-day charts.
- [x] Full-year 2024 spans **366 days**, January 1–December 31, preserving February 29.
- [x] Annual complete days are **345 US, 351 Brazil, 351 Japan**: **1,047/1,098** selected country-days.
- [x] Annual heatmap counts, focus scores, largest rank falls, and leap-day genre percentages match independent calculations.
- [x] March 15, 2024 remains missing: **0/3** complete charts for the default countries, with no invented song appearances.
- [x] April 30, 2025 excludes ambiguous US/Japan charts while retaining Brazil: **1/3** complete charts. Daily values explicitly label ambiguity.
- [x] January–June 2025 and the combined 2024–2025 option remain available; labels identify actual years.
- [x] Invalid date ranges and empty country selections recover after valid inputs are restored.
- [x] Failed requests hide stale plots; retry succeeds. Late annual responses do not overwrite a subsequently selected month.
- [x] Focus comparisons explain unavailable scores for a single country and recover when more countries are selected.
- [x] Desktop **1280 × 900** and narrow-screen **390 × 844** layouts have no page-level horizontal overflow. Tables and timelines scroll within their own regions.
- [x] The country table scrolls with the keyboard; daily values expand on demand.
- [x] No unexpected JavaScript errors occurred during the task walkthrough.

## Source and regression evidence

- [x] `node --test tests/dashboard.test.cjs`: **18 passing tests**.
- [x] `PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_*.py'`: **9 passing tests**.
- [x] All 18 current extract hashes match `source-zip-audit.json`.
- [x] The source audit reconciles **1,811,839** exported observations, with zero observation, chart-quality, or structure discrepancies and zero falsely complete ambiguous charts.
- [x] Excluded source rows are accounted for: **28,908** blank-country rows and **269,569** nonblank rows outside the requested date scope.

## Clean checkout and publication

- [x] A clean `git archive` of the committed dashboard runs with the README's Python HTTP server command. It contains no `.git` directory or original source ZIP; bundled extracts and D3 are sufficient.
- [x] Annual workflows, load recovery, and keyboard scrolling pass against that clean checkout.
- [x] GitHub Pages publishes `main` / `docs`; the public HTTPS dashboard, limitations page, monthly extracts, quality metadata, and annual view load successfully without repository access.

Public URL: https://eq-ani.github.io/CS571Dashboard/. The six-task walkthrough and annual checks passed on this hosted URL without JavaScript errors. All 24 checked public assets, including all 18 monthly extracts, match the validated local files over anonymous HTTPS.

The live presentation is handled separately. No additional visualization or full genre-label coverage is required to reproduce these tasks.

The project repository is public for GitHub Pages on the current account plan. The original source ZIP remains ignored by Git.
