"""Extract source observations and chart quality for the dashboard."""
import argparse
import calendar
import csv
import json
import io
from contextlib import contextmanager
from zipfile import ZipFile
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


def enrich_track_genres(tracks, cache_file, limit=100, retry_unmatched=False):
    cache = json.loads(cache_file.read_text(encoding='utf-8')) if cache_file.exists() else {}
    rate_limited = False
    requests = 0
    for track in tracks:
        if track.get('genres') and track.get('genreSource', {}).get('source') == 'CSV':
            continue
        cache_key = f"{track['name']}\n{track['artist']}".casefold()
        if not isinstance(cache.get(cache_key), dict):
            if cache_key in cache and cache[cache_key] is None and not retry_unmatched:
                continue
            if rate_limited or requests >= limit:
                continue
            requests += 1
            try:
                cache[cache_key] = lookup_genre(track)
                cache_file.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True), encoding='utf-8')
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


@contextmanager
def source_rows(path):
    """Read the supplied ZIP directly, or an extracted CSV."""
    if path.suffix.lower() == '.zip':
        with ZipFile(path) as archive:
            members = [name for name in archive.namelist() if name.lower().endswith('.csv')]
            if len(members) != 1:
                raise ValueError('Expected exactly one CSV member')
            with archive.open(members[0]) as member:
                yield csv.DictReader(io.TextIOWrapper(member, encoding='utf-8-sig', newline=''))
    else:
        with path.open(encoding='utf-8-sig', newline='') as source:
            yield csv.DictReader(source)


def extract_months(rows, requested, markets=None):
    months = {}
    for key in sorted(set(requested)):
        year, month = map(int, key.split('-'))
        months[key] = {'year': year, 'month': month, 'days': calendar.monthrange(year, month)[1],
                       'tracks': {}, 'charts': defaultdict(list)}
    available = set(markets or [])
    genre_column = next((name for name in ('genre', 'genres', 'artist_genre', 'artist_genres', 'track_genre')
                         if name in (rows.fieldnames or [])), None)
    for row in rows:
        market, date = row['country'], row['snapshot_date']
        month = months.get(date[:7])
        if not month or not market or markets and market not in markets:
            continue
        available.add(market)
        day = int(date[-2:]) - 1
        if not 0 <= day < month['days']:
            raise ValueError(f'Invalid chart date {date}')
        rank, key = int(row['daily_rank']), row['spotify_id']
        if not key or not 1 <= rank <= 50:
            raise ValueError(f'Invalid track or top-50 rank in {market} on {date}')
        track = month['tracks'].setdefault(key, {'id': key, 'name': row['name'], 'artist': row['artists'], 'ranks': {}})
        ranks = track['ranks'].setdefault(market, [None] * month['days'])
        if ranks[day] is not None:
            # A scalar rank cannot represent multiple observations of one track.
            # Fail explicitly rather than silently discarding a source row.
            raise ValueError(f'Repeated track {key} in {market} on {date}')
        ranks[day] = rank
        month['charts'][market, day].append(rank)
        if genre_column:
            genres = [value.strip() for value in row.get(genre_column, '').replace(';', '|').replace(',', '|').split('|') if value.strip()]
            if genres:
                track['genres'] = list(dict.fromkeys(track.get('genres', []) + genres))
                track['genreSource'] = {'source': 'CSV', 'field': genre_column}
    quality = {}
    for key, month in months.items():
        if not month['charts']:
            raise ValueError(f'No chart rows found for {key}')
        statuses = {}
        for market in sorted(available):
            statuses[market] = []
            for day in range(month['days']):
                ranks = month['charts'].get((market, day), [])
                statuses[market].append('missing' if not ranks else 'ambiguous' if len(set(ranks)) != len(ranks)
                                        else 'complete' if len(ranks) == 50 else 'incomplete')
        quality[key] = statuses
    return months, sorted(available), quality


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('csv_file', type=Path, help='Original CSV or the supplied ZIP')
    parser.add_argument('--markets', nargs='+', default=None)
    parser.add_argument('--month', action='append', help='Month to extract, e.g. 2025-05. Repeatable.')
    parser.add_argument('--enrich-genres', action='store_true')
    parser.add_argument('--genre-limit', type=int, default=100, help='Maximum catalog requests per run (default: 100).')
    parser.add_argument('--retry-unmatched', action='store_true', help='Retry previously checked unmatched songs.')
    parser.add_argument('--output-dir', type=Path, default=Path(__file__).resolve().parents[1] / 'docs/data')
    args = parser.parse_args()
    data_dir = args.output_dir
    data_dir.mkdir(parents=True, exist_ok=True)
    with source_rows(args.csv_file) as rows:
        extracted, markets, quality = extract_months(rows, args.month or ['2025-05'], args.markets)
    # Match each song once per run, then reuse the result in every monthly extract.
    songs = {}
    for month in extracted.values():
        for track in month['tracks'].values():
            songs.setdefault((track['name'], track['artist']), track)
    enrich_track_genres(list(songs.values()), data_dir / 'genre-cache.json',
                        limit=max(0, args.genre_limit) if args.enrich_genres else 0,
                        retry_unmatched=args.retry_unmatched)
    months, chart_quality = [], {}
    for key, month in extracted.items():
        name = calendar.month_name[month['month']]
        file_id = f"{name.lower()}-{month['year']}"
        tracks = list(month['tracks'].values())
        for track in tracks:
            song = songs[track['name'], track['artist']]
            if song.get('genreSource'):
                track['genres'], track['genreSource'] = song['genres'], song['genreSource']
        (data_dir / f'{file_id}.json').write_text(json.dumps(tracks, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
        months.append({'id': file_id, 'label': f"{name} {month['year']}", 'year': month['year'],
                       'month': month['month'], 'days': month['days'], 'file': f'{file_id}.json'})
        chart_quality[file_id] = quality[key]
        print(f"{key}: {len(tracks):,} tracks; {sum(len(ranks) for ranks in month['charts'].values()):,} observations", flush=True)
    (data_dir / 'chart-quality.json').write_text(json.dumps(chart_quality, separators=(',', ':')) + '\n')
    (data_dir / 'manifest.json').write_text(json.dumps({'markets': markets, 'months': months, 'qualityFile': 'chart-quality.json'}, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    main()
