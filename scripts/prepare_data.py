"""Extract complete monthly Spotify charts for the dashboard."""
import argparse
import calendar
import csv
import json
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
import time


def enrich_track_genres(tracks, cache_file):
    cache = json.loads(cache_file.read_text(encoding='utf-8')) if cache_file.exists() else {}
    for track in tracks:
        if track.get('genres'):
            continue
        cache_key = f"{track['name']}\n{track['artist']}".casefold()
        if cache_key not in cache:
            term = f"{track['name']} {track['artist'].split(',')[0]}"
            query = urlencode({'term': term, 'entity': 'song', 'limit': 5})
            request = Request(f'https://itunes.apple.com/search?{query}', headers={'User-Agent': 'CS571Dashboard/1.0'})
            try:
                with urlopen(request, timeout=10) as response:
                    results = json.load(response).get('results', [])
                genre = next((result.get('primaryGenreName') for result in results
                              if result.get('primaryGenreName')), None)
                cache[cache_key] = genre
            except Exception:
                cache[cache_key] = None
            time.sleep(0.08)
        if cache[cache_key]:
            track['genres'] = [cache[cache_key]]
        if len(cache) % 20 == 0:
            cache_file.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True), encoding='utf-8')
    cache_file.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True), encoding='utf-8')


parser = argparse.ArgumentParser()
parser.add_argument('csv_file')
parser.add_argument('--markets', nargs='+', default=None)
parser.add_argument('--month', action='append', help='Month to extract, e.g. 2025-05. Repeatable.')
parser.add_argument('--enrich-genres', action='store_true', help='Look up missing song genres from the public iTunes catalog.')
args = parser.parse_args()

requested = args.month or ['2025-05']
data_dir = Path(__file__).resolve().parents[1] / 'docs' / 'data'
months = []

with open(args.csv_file, encoding='utf-8', newline='') as source:
    reader = csv.DictReader(source)
    if args.markets:
        markets = tuple(args.markets)
    else:
        markets = tuple(sorted({row['country'] for row in reader if row.get('country')}))
        source.seek(0)
        reader = csv.DictReader(source)
    genre_column = next((name for name in ('genre', 'genres', 'artist_genre', 'artist_genres', 'track_genre')
                         if name in (reader.fieldnames or [])), None)
    for month_key in requested:
        year, month = map(int, month_key.split('-'))
        month_days = calendar.monthrange(year, month)[1]
        start = f'{year}-{month:02d}-01'
        end = f'{year}-{month:02d}-{month_days:02d}'
        tracks = {}
        charts = defaultdict(dict)
        source.seek(0)
        reader.fieldnames = None
        reader = csv.DictReader(source)
        for row in reader:
            market, date = row['country'], row['snapshot_date']
            if market not in markets or not start <= date <= end:
                continue
            day = int(date[-2:]) - 1
            rank = int(row['daily_rank'])
            key = row['spotify_id']
            chart = charts[market, day]
            if rank in chart or key in chart.values():
                continue
            chart[rank] = key
            track = tracks.setdefault(key, {'id': key, 'name': row['name'], 'artist': row['artists'], 'ranks': {}})
            track['ranks'].setdefault(market, [None] * month_days)[day] = rank
            if genre_column:
                raw_genres = row.get(genre_column, '')
                genres = [value.strip() for value in raw_genres.replace(';', '|').replace(',', '|').split('|') if value.strip()]
                if genres:
                    track['genres'] = sorted(set(track.get('genres', []) + genres))

        if not charts:
            raise ValueError(f'No chart rows found for {month_key}')
        # Some source snapshots contain corrections or partial chart revisions;
        # keep valid ranked entries rather than discarding an entire country-month.
        month_name = calendar.month_name[month]
        file_id = f'{month_name.lower()}-{year}'
        if args.enrich_genres:
            enrich_track_genres(list(tracks.values()), data_dir / 'genre-cache.json')
        output = data_dir / f'{file_id}.json'
        output.write_text(json.dumps(list(tracks.values()), ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        months.append({'id': file_id, 'label': f'{month_name} {year}', 'year': year, 'month': month,
                       'days': month_days, 'file': f'{file_id}.json'})

(data_dir / 'manifest.json').write_text(json.dumps({'markets': list(markets), 'months': months}, separators=(',', ':')) + '\n', encoding='utf-8')
