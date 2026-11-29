"""Extract complete monthly Spotify charts for the dashboard."""
import argparse
import calendar
import csv
import json
import re
import ssl
import unicodedata
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import time


def normalized(value):
    value = unicodedata.normalize('NFKD', value.casefold())
    return ' '.join(re.sub(r'[^\w\s]', ' ', ''.join(c for c in value if not unicodedata.combining(c))).split())


def matched_genre(track, results):
    title = normalized(track['name'])
    artist = normalized(track['artist'].split(',')[0])
    matches = [result for result in results
               if title and artist and normalized(result.get('trackName', '')) == title
               and artist in [normalized(result.get('artistName', '')),
                              *[normalized(name) for name in re.split(r' & | feat\. | featuring |, ', result.get('artistName', ''))]]
               and result.get('primaryGenreName') and result.get('trackId')]
    if not matches or len({result['primaryGenreName'] for result in matches}) != 1:
        return None
    result = matches[0]
    return {'genre': result['primaryGenreName'], 'source': 'iTunes',
            'match': 'exact-title-primary-artist', 'trackId': result['trackId'],
            'trackName': result['trackName'], 'artistName': result['artistName']}


def lookup_genre(track):
    term = f"{track['name']} {track['artist'].split(',')[0]}"
    query = urlencode({'term': term, 'entity': 'song', 'limit': 5})
    request = Request(f'https://itunes.apple.com/search?{query}', headers={'User-Agent': 'CS571Dashboard/1.0'})
    context = ssl.create_default_context()
    if Path('/etc/ssl/cert.pem').exists():
        context.load_verify_locations('/etc/ssl/cert.pem')
    with urlopen(request, timeout=20, context=context) as response:
        return matched_genre(track, json.load(response).get('results', []))


def enrich_track_genres(tracks, cache_file):
    cache = json.loads(cache_file.read_text(encoding='utf-8')) if cache_file.exists() else {}
    rate_limited = False
    for track in tracks:
        if track.get('genres') and track.get('genreSource', {}).get('source') == 'CSV':
            continue
        cache_key = f"{track['name']}\n{track['artist']}".casefold()
        if not isinstance(cache.get(cache_key), dict):
            if rate_limited:
                continue
            try:
                cache[cache_key] = lookup_genre(track)
            except HTTPError as error:
                print(f"Genre lookup unavailable for {track['name']}: {error}")
                if error.code == 429:
                    print('Stopping enrichment because the catalog rate limit was reached. Rerun later to retry missing labels.')
                    rate_limited = True
                continue
            except (OSError, ValueError) as error:
                print(f"Genre lookup unavailable for {track['name']}: {error}")
                continue
            time.sleep(3.1)
        record = cache[cache_key]
        if record:
            track['genres'] = [record['genre']]
            track['genreSource'] = record
        if len(cache) % 20 == 0:
            cache_file.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True), encoding='utf-8')
    cache_file.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True), encoding='utf-8')


def main():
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
                if not 1 <= rank <= 50:
                    raise ValueError(f'Invalid top-50 rank {rank} in {market} on {date}')
                if rank in chart or key in chart.values():
                    raise ValueError(f'Duplicate rank or track in {market} on {date}')
                chart[rank] = key
                track = tracks.setdefault(key, {'id': key, 'name': row['name'], 'artist': row['artists'], 'ranks': {}})
                track['ranks'].setdefault(market, [None] * month_days)[day] = rank
                if genre_column:
                    raw_genres = row.get(genre_column, '')
                    genres = [value.strip() for value in raw_genres.replace(';', '|').replace(',', '|').split('|') if value.strip()]
                    if genres:
                        track['genres'] = list(dict.fromkeys(track.get('genres', []) + genres))
                        track['genreSource'] = {'source': 'CSV', 'field': genre_column}

            if not charts:
                raise ValueError(f'No chart rows found for {month_key}')
            # Incomplete country-days remain available for inspection; the dashboard
            # excludes them from counts and shows a gap rather than claiming absence.
            month_name = calendar.month_name[month]
            file_id = f'{month_name.lower()}-{year}'
            if args.enrich_genres:
                enrich_track_genres(list(tracks.values()), data_dir / 'genre-cache.json')
            output = data_dir / f'{file_id}.json'
            output.write_text(json.dumps(list(tracks.values()), ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
            months.append({'id': file_id, 'label': f'{month_name} {year}', 'year': year, 'month': month,
                           'days': month_days, 'file': f'{file_id}.json'})

    (data_dir / 'manifest.json').write_text(json.dumps({'markets': list(markets), 'months': months}, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
