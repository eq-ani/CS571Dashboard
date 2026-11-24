# Spotify Chart Explorer

Run the interactive dashboard from the project root:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory docs
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765). The first view shows days in the top 50 by song and country. Search or sort the table, select a song to see its daily rank history, and pin a reference track to compare both on the same scale. A second view plots weighted genre popularity by day for the selected countries. Country, month, and date filters apply to the dashboard.

## Project structure

| Path | Purpose |
| --- | --- |
| `docs/index.html` | Dashboard page and controls |
| `docs/js/charts.js` | D3 views and shared interactions |
| `docs/css/style.css` | Layout and visual styling |
| `docs/data/may-2025.json` | Compact data extract loaded in the browser |
| `docs/vendor/` | Bundled D3 and its license |
| `scripts/prepare_data.py` | Rebuilds one or more monthly extracts from the original CSV |

## Data

The bundled extract covers the United States, Brazil, and Japan from May 1 through May 31, 2025. It comes from [Asaniczka, Top Spotify Songs in 73 Countries](https://www.kaggle.com/datasets/asaniczka/top-spotify-songs-in-73-countries-daily-updated), version 608. Rebuild it with `python3 scripts/prepare_data.py /path/to/universal_top_spotify_songs.csv --month 2025-05`. Add `--month` for other months and `--markets US BR JP` to change the countries. A null rank in this extract means outside the top 50; the script checks that all 93 country-day charts are complete before exporting. The raw Kaggle CSV is not included and is not needed to run the dashboard. If downloaded later, keep it in the ignored `data/kaggle/` folder.

## Contribution workflow

Use the Bug, Enhancement, or Feature issue template in `.github/ISSUE_TEMPLATE/`. Issue titles use `Bug: ...`, `Enhancement: ...`, or `Feature: ...`.

For ticketed changes, name the branch `<issue-number>-<Type>` (for example, `3-Feature`) and use `<issue-number>-<Type> <action>` for commit and pull request titles. Start the pull request body with `Closes #<issue-number>`, followed by `## Summary` and `## Validation` sections describing the change and checks performed. Use the closing keyword when the pull request fully resolves the issue.

Review changes before merging into `main`, using a merge commit to preserve the branch history. The initial repository commit is the bootstrap exception and does not reference an issue. These conventions follow `eq-ani/callAIAgentCheck`.

## Future GitHub hosting

Use one shared repository. Review changes on branches and merge working updates into `main`. When the team is ready to publish, choose **Deploy from a branch** in [GitHub Pages settings](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) and select `main` and `/docs`. The site uses relative asset paths and includes D3 locally, so no build step or backend is needed.

## Requirements

Python 3 and a modern browser. No pip packages, npm install, API keys, or live Spotify connection are required. Serve the folder over HTTP; opening the HTML directly will not load the JSON reliably. Stop the local server with Ctrl+C.

## First upload

Extract the ZIP and use the contents of `spotify-chart-explorer/` as the repository root. Include the hidden `.gitignore` file. No Git history, credentials, raw CSV, report, or screenshots are packaged.
