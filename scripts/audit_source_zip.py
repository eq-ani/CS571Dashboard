"""Profile a source ZIP and reconcile every bundled chart observation without extracting it."""
import argparse
import calendar
import csv
import hashlib
import io
import json
import math
import sqlite3
import tempfile
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from zipfile import ZipFile


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for block in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def intervals(days):
    runs = []
    for value in sorted(days):
        current = date.fromisoformat(value)
        if runs and current == date.fromisoformat(runs[-1]['through']) + timedelta(days=1):
            runs[-1]['through'] = value
            runs[-1]['days'] += 1
        else:
            runs.append({'from': value, 'through': value, 'days': 1})
    return runs


def sample_query(database, sql, parameters=()):
    rows = database.execute(sql, parameters).fetchall()
    return {'count': len(rows), 'examples': [dict(row) for row in rows[:10]]}


def audit(archive, root, database):
    database.row_factory = sqlite3.Row
    database.executescript('''
        PRAGMA journal_mode=OFF;
        PRAGMA synchronous=OFF;
        CREATE TABLE source (line INTEGER PRIMARY KEY, day TEXT, country TEXT,
                             track TEXT, rank INTEGER, name TEXT, artist TEXT, digest BLOB);
        CREATE TABLE expected (file TEXT, day TEXT, country TEXT, track TEXT, rank INTEGER);
        CREATE TABLE labels (file TEXT, track TEXT, name TEXT, artist TEXT);
    ''')
    manifest = json.loads((root / 'docs/data/manifest.json').read_text())
    bundles = []
    expected_issues = []
    for month in manifest['months']:
        name = month.get('file', month['id'] + '.json')
        path = root / 'docs/data' / name
        tracks = json.loads(path.read_text())
        seen = set()
        observations = []
        for track in tracks:
            if track['id'] in seen:
                expected_issues.append({'file': name, 'issue': 'duplicate_track_id', 'track': track['id']})
            seen.add(track['id'])
            database.execute('INSERT INTO labels VALUES (?,?,?,?)', (name, track['id'], track['name'], track['artist']))
            for country, ranks in track['ranks'].items():
                if len(ranks) != month['days'] or country not in manifest['markets']:
                    expected_issues.append({'file': name, 'issue': 'array_length_or_country', 'track': track['id'], 'country': country})
                for index, rank in enumerate(ranks):
                    if rank is None:
                        continue
                    if not isinstance(rank, int) or not 1 <= rank <= 50 or index >= month['days']:
                        expected_issues.append({'file': name, 'issue': 'invalid_rank_or_day', 'track': track['id'], 'country': country})
                        continue
                    day = date(month['year'], month['month'], index + 1).isoformat()
                    observations.append((name, day, country, track['id'], rank))
        database.executemany('INSERT INTO expected VALUES (?,?,?,?,?)', observations)
        bundles.append({'file': name, 'from': date(month['year'], month['month'], 1).isoformat(),
                        'through': date(month['year'], month['month'], month['days']).isoformat(),
                        'tracks': len(tracks), 'observations': len(observations), 'sha256': sha256(path)})
    numeric_names = {'daily_rank', 'daily_movement', 'weekly_movement', 'popularity', 'duration_ms',
                     'danceability', 'energy', 'key', 'loudness', 'mode', 'speechiness',
                     'acousticness', 'instrumentalness', 'liveness', 'valence', 'tempo', 'time_signature'}
    missing = Counter()
    numeric = {}
    invalid = Counter()
    observed_dates = set()
    batch = []
    total = 0
    with ZipFile(archive) as zipped:
        members = [item for item in zipped.infolist() if not item.is_dir()]
        csv_members = [item for item in members if item.filename.lower().endswith('.csv')]
        if len(csv_members) != 1:
            raise ValueError('Expected exactly one CSV member; inspect the archive before selecting a source')
        info = csv_members[0]
        with zipped.open(info) as member:
            reader = csv.DictReader(io.TextIOWrapper(member, encoding='utf-8-sig', newline=''))
            fields = reader.fieldnames
            for total, row in enumerate(reader, 1):
                if None in row or any(value is None for value in row.values()):
                    invalid['malformed_csv_rows'] += 1
                for field in fields:
                    value = row.get(field) or ''
                    if not value.strip():
                        missing[field] += 1
                    elif field in numeric_names:
                        try:
                            value = float(value)
                            if not math.isfinite(value):
                                invalid[field + '_not_finite'] += 1
                                continue
                            stats = numeric.setdefault(field, {'min': value, 'max': value, 'nonempty': 0})
                            stats['min'] = min(stats['min'], value)
                            stats['max'] = max(stats['max'], value)
                            stats['nonempty'] += 1
                        except ValueError:
                            invalid[field + '_not_numeric'] += 1
                day = row.get('snapshot_date') or ''
                try:
                    if date.fromisoformat(day).isoformat() != day:
                        raise ValueError(day)
                    observed_dates.add(day)
                except ValueError:
                    invalid['snapshot_date'] += 1
                try:
                    rank = int(row['daily_rank'])
                    if not 1 <= rank <= 50:
                        invalid['rank_outside_top_50'] += 1
                except (ValueError, KeyError):
                    rank = None
                    invalid['rank_not_integer'] += 1
                if not row.get('spotify_id'):
                    invalid['empty_track_id'] += 1
                fingerprint = hashlib.blake2b(json.dumps([row.get(field) for field in fields], ensure_ascii=False).encode(), digest_size=16).digest()
                batch.append((total + 1, day, row.get('country') or '', row.get('spotify_id') or '', rank,
                              row.get('name') or '', row.get('artists') or '', fingerprint))
                if len(batch) == 10000:
                    database.executemany('INSERT INTO source VALUES (?,?,?,?,?,?,?,?)', batch)
                    batch.clear()
                if total % 250000 == 0:
                    print(f'Scanned {total:,} source rows', flush=True)
            database.executemany('INSERT INTO source VALUES (?,?,?,?,?,?,?,?)', batch)
        # Reading to EOF checks the ZIP member CRC through ZipExtFile.
        archive_members = [{'name': item.filename, 'bytes': item.file_size,
                            'compressed_bytes': item.compress_size, 'crc32': f'{item.CRC:08x}'} for item in members]
    database.commit()
    print('Source scan complete; reconciling records and chart coverage', flush=True)
    database.executescript('''
        CREATE INDEX source_observation ON source(day,country,track,rank);
        CREATE INDEX source_chart ON source(day,country,rank);
        CREATE INDEX source_track ON source(track,day);
        CREATE INDEX expected_observation ON expected(day,country,track,rank);
        CREATE INDEX expected_file ON expected(file);
        CREATE TABLE charts AS SELECT day,country,COUNT(*) AS rows,COUNT(DISTINCT track) AS tracks,
            COUNT(DISTINCT rank) AS ranks,MIN(rank) AS min_rank,MAX(rank) AS max_rank FROM source GROUP BY day,country;
        CREATE INDEX charts_country ON charts(country,day);
    ''')
    duplicates = {}
    for label, columns in [('exact_rows', 'digest'), ('repeated_observations', 'day,country,track,rank'),
                           ('track_day_keys', 'day,country,track'), ('rank_slots', 'day,country,rank')]:
        result = database.execute(f'SELECT COUNT(*) AS groups,SUM(n-1) AS extra_rows FROM (SELECT COUNT(*) AS n FROM source GROUP BY {columns} HAVING n>1)').fetchone()
        duplicates[label] = {key: result[key] or 0 for key in result.keys()}
    conflicts = {
        'track_with_multiple_ranks': sample_query(database, 'SELECT day,country,track,COUNT(DISTINCT rank) AS ranks FROM source GROUP BY day,country,track HAVING COUNT(DISTINCT rank)>1'),
        'rank_with_multiple_tracks': sample_query(database, 'SELECT day,country,rank,COUNT(DISTINCT track) AS tracks FROM source GROUP BY day,country,rank HAVING COUNT(DISTINCT track)>1')
    }
    countries = [row[0] for row in database.execute('SELECT DISTINCT country FROM source ORDER BY country')]
    source_years = [dict(row) for row in database.execute('SELECT SUBSTR(day,1,4) AS year,COUNT(*) AS rows,COUNT(DISTINCT track) AS tracks,COUNT(DISTINCT day) AS dates FROM source GROUP BY year ORDER BY year')]
    source_markets = [dict(row) for row in database.execute('SELECT country,COUNT(*) AS rows,COUNT(DISTINCT track) AS tracks,MIN(day) AS first_date,MAX(day) AS last_date FROM source GROUP BY country ORDER BY country')]
    mismatches = []
    preserved_conflicts = [dict(row) for row in database.execute('''SELECT file,day,country,rank,
        'duplicate_rank_slot' AS issue,COUNT(*) AS rows FROM expected GROUP BY file,day,country,rank HAVING COUNT(*)>1''')]
    for bundle in bundles:
        name = bundle['file']
        bundle['expected_not_in_source'] = sample_query(database, '''SELECT e.* FROM expected e WHERE e.file=? AND NOT EXISTS
            (SELECT 1 FROM source s WHERE s.day=e.day AND s.country=e.country AND s.track=e.track AND s.rank=e.rank)''', (name,))
        bundle['source_not_in_expected'] = sample_query(database, '''SELECT s.line,s.day,s.country,s.track,s.rank FROM source s
            WHERE s.day BETWEEN ? AND ? AND s.country IN (SELECT value FROM json_each(?)) AND NOT EXISTS
            (SELECT 1 FROM expected e WHERE e.file=? AND e.day=s.day AND e.country=s.country AND e.track=s.track AND e.rank=s.rank)''',
            (bundle['from'], bundle['through'], json.dumps(manifest['markets']), name))
        bundle['labels_without_source_match'] = sample_query(database, '''SELECT l.* FROM labels l WHERE l.file=? AND NOT EXISTS
            (SELECT 1 FROM source s WHERE s.track=l.track AND s.day BETWEEN ? AND ? AND s.name=l.name AND s.artist=l.artist)''',
            (name, bundle['from'], bundle['through']))
        for key in ('expected_not_in_source', 'source_not_in_expected', 'labels_without_source_match'):
            if bundle[key]['count']:
                mismatches.append({'file': name, 'type': key, 'count': bundle[key]['count']})
        bundle['source_rows'] = database.execute('SELECT COUNT(*) FROM source WHERE day BETWEEN ? AND ? AND country IN (SELECT value FROM json_each(?))',
                                                (bundle['from'], bundle['through'], json.dumps(manifest['markets']))).fetchone()[0]
        bundle['ambiguous_source_charts'] = [dict(row) for row in database.execute('''SELECT c.*,
            (SELECT COUNT(*) FROM expected e WHERE e.file=? AND e.day=c.day AND e.country=c.country) AS bundled_rows,
            (SELECT COUNT(DISTINCT rank) FROM expected e WHERE e.file=? AND e.day=c.day AND e.country=c.country) AS bundled_unique_ranks
            FROM charts c WHERE c.day BETWEEN ? AND ? AND c.country IN (SELECT value FROM json_each(?))
            AND (c.rows<>c.ranks OR c.rows<>c.tracks) ORDER BY c.day,c.country''',
            (name, name, bundle['from'], bundle['through'], json.dumps(manifest['markets'])))]
        bundle['ambiguous_charts_appearing_complete_in_bundle'] = [chart for chart in bundle['ambiguous_source_charts']
            if chart['bundled_rows'] == chart['bundled_unique_ranks'] == 50]
        bundle['omitted_source_record_details'] = [dict(row) for row in database.execute('''SELECT s.line,s.day,s.country,s.track,s.rank,s.name,s.artist,
            e.track AS retained_track,l.name AS retained_name,l.artist AS retained_artist FROM source s
            LEFT JOIN expected e ON e.file=? AND e.day=s.day AND e.country=s.country AND e.rank=s.rank
            LEFT JOIN labels l ON l.file=e.file AND l.track=e.track
            WHERE s.day BETWEEN ? AND ? AND s.country IN (SELECT value FROM json_each(?)) AND NOT EXISTS
            (SELECT 1 FROM expected matched WHERE matched.file=? AND matched.day=s.day AND matched.country=s.country
            AND matched.track=s.track AND matched.rank=s.rank) ORDER BY s.day,s.country,s.rank''',
            (name,bundle['from'],bundle['through'],json.dumps(manifest['markets']),name))]
    quality_issues = []
    if manifest.get('qualityFile'):
        quality = json.loads((root / 'docs/data' / manifest['qualityFile']).read_text())
        source_charts = {(row['country'], row['day']): row for row in database.execute('SELECT * FROM charts')}
        for month in manifest['months']:
            for country in manifest['markets']:
                statuses = quality.get(month['id'], {}).get(country, [])
                if len(statuses) != month['days']:
                    quality_issues.append({'month': month['id'], 'country': country, 'issue': 'quality_array_length'})
                    continue
                for index, status in enumerate(statuses):
                    day = date(month['year'], month['month'], index + 1).isoformat()
                    chart = source_charts.get((country, day))
                    expected = ('missing' if not chart else 'ambiguous' if chart['rows'] != chart['ranks'] or chart['rows'] != chart['tracks']
                                else 'complete' if chart['rows'] == 50 and chart['min_rank'] == 1 and chart['max_rank'] == 50 else 'incomplete')
                    if status != expected:
                        quality_issues.append({'month': month['id'], 'country': country, 'day': day, 'actual': status, 'expected': expected})
    scope_rows = sum(bundle['source_rows'] for bundle in bundles)
    scope = {'source_rows': total, 'exported_observations': sum(bundle['observations'] for bundle in bundles),
             'source_observations_in_requested_scope': scope_rows,
             'excluded_blank_country_rows': missing['country'],
             'excluded_nonblank_rows_outside_requested_scope': total - missing['country'] - scope_rows}
    year = 2024
    year_days = {(date(year, 1, 1) + timedelta(days=i)).isoformat() for i in range(366 if calendar.isleap(year) else 365)}
    coverage_2024 = []
    for country in countries:
        charts = [dict(row) for row in database.execute('SELECT * FROM charts WHERE country=? AND day BETWEEN ? AND ? ORDER BY day',
                                                       (country, '2024-01-01', '2024-12-31'))]
        complete = [row for row in charts if row['rows'] == row['tracks'] == row['ranks'] == 50 and row['min_rank'] == 1 and row['max_rank'] == 50]
        absent = year_days - {row['day'] for row in charts}
        coverage_2024.append({'country': country, 'calendar_days': len(year_days), 'days_with_rows': len(charts),
                              'complete_charts': len(complete), 'incomplete_or_ambiguous_charts': len(charts) - len(complete),
                              'absent_days': len(absent), 'absent_intervals': intervals(absent),
                              'incomplete_chart_examples': [row for row in charts if row not in complete][:5]})
    incomplete = sample_query(database, 'SELECT * FROM charts WHERE rows<>50 OR tracks<>50 OR ranks<>50 OR min_rank<>1 OR max_rank<>50 ORDER BY day,country')
    report = {
        'archive': {'name': archive.name, 'sha256': sha256(archive), 'bytes': archive.stat().st_size,
                    'members': archive_members, 'csv_crc_verified': True,
                    'dataset_version': 'Not recorded in this ZIP; publisher version cannot be inferred from its filename.'},
        'source': {'rows': total, 'columns': fields, 'first_date': min(observed_dates), 'last_date': max(observed_dates),
                   'unique_dates': len(observed_dates), 'distinct_tracks': database.execute('SELECT COUNT(DISTINCT track) FROM source').fetchone()[0],
                   'nonblank_country_codes': [country for country in countries if country],
                   'blank_country_rows': missing['country'], 'blank_country_meaning': 'Unlabeled in the CSV; not assigned to a country by this audit.',
                   'missing_values': {field: missing[field] for field in fields}, 'numeric_ranges': numeric,
                   'invalid_values': dict(invalid), 'years': source_years, 'markets': source_markets,
                   'duplicate_summary': duplicates, 'conflicts': conflicts,
                   'incomplete_or_ambiguous_charts': incomplete,
                   'dates_with_no_rows_any_market_2024': intervals(year_days - observed_dates),
                   'coverage_2024': coverage_2024,
                   'genre_fields': [field for field in fields if 'genre' in field.lower()]},
        'reconciliation': {'key': ['snapshot_date', 'country', 'spotify_id', 'daily_rank'],
                           'scope_accounting': scope, 'quality_discrepancies': quality_issues, 'bundled_structure_issues': expected_issues, 'preserved_rank_conflicts': preserved_conflicts, 'months': bundles, 'discrepancies': mismatches,
                           'genre_note': 'Bundled genres and genreSource are external catalog enrichment, not fields supplied by this CSV.'}
    }
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--output', type=Path, default=Path('validation/source-zip-audit.json'))
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='cs571-source-audit-') as directory:
        with sqlite3.connect(str(Path(directory) / 'audit.sqlite')) as database:
            report = audit(args.archive, args.root, database)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({'report': str(args.output), 'source_rows': report['source']['rows'],
                      'date_range': [report['source']['first_date'], report['source']['last_date']],
                      'discrepancies': report['reconciliation']['discrepancies']}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
