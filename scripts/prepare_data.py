"""Extract the verified May 2025 charts from Kaggle dataset version 608."""
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path

markets = ('US', 'BR', 'JP')
tracks = {}
charts = defaultdict(dict)
with open(sys.argv[1], encoding='utf-8', newline='') as source:
    for row in csv.DictReader(source):
        market, date = row['country'], row['snapshot_date']
        if market not in markets or not '2025-05-01' <= date <= '2025-05-31':
            continue
        day, rank, key = int(date[-2:]) - 1, int(row['daily_rank']), row['spotify_id']
        chart = charts[market, day]
        if rank in chart or key in chart.values():
            raise ValueError(f'Duplicate rank or track in {market} on {date}')
        chart[rank] = key
        track = tracks.setdefault(key, {'id': key, 'name': row['name'], 'artist': row['artists'], 'ranks': {}})
        track['ranks'].setdefault(market, [None] * 31)[day] = rank

if len(charts) != 93 or any(set(chart) != set(range(1, 51)) for chart in charts.values()):
    raise ValueError('Expected 31 complete top-50 charts for each of the three markets')
output = Path(__file__).resolve().parents[1] / 'docs' / 'data' / 'may-2025.json'
output.write_text(
    json.dumps(list(tracks.values()), ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
