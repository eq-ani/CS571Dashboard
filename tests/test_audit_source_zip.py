import contextlib
import csv
import importlib.util
import io
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location('audit_source_zip', Path(__file__).resolve().parents[1] / 'scripts/audit_source_zip.py')
audit_module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit_module)


class SourceZipAuditTests(unittest.TestCase):
    def test_reconciliation_detects_conflicts_hidden_by_a_complete_extract(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data = root / 'docs/data'
            data.mkdir(parents=True)
            manifest = {'markets': ['US'], 'months': [{'id': 'may-2025', 'file': 'may-2025.json', 'year': 2025, 'month': 5, 'days': 31}]}
            manifest['qualityFile'] = 'chart-quality.json'
            (data / 'chart-quality.json').write_text(json.dumps({'may-2025': {'US': ['complete'] * 31}}))
            (data / 'manifest.json').write_text(json.dumps(manifest))
            tracks = [{'id': str(i), 'name': f'Song {i}', 'artist': 'Artist', 'ranks': {'US': [i + 1] + [None] * 30}} for i in range(50)]
            (data / 'may-2025.json').write_text(json.dumps(tracks))
            text = io.StringIO(newline='')
            writer = csv.writer(text)
            writer.writerow(['spotify_id', 'name', 'artists', 'daily_rank', 'country', 'snapshot_date', 'popularity'])
            for day in ['2024-02-29', '2025-05-01']:
                for i in range(50):
                    writer.writerow([str(i), f'Song {i}', 'Artist', i + 1, 'US', day, 80])
            writer.writerow(['competing', 'Competing song', 'Artist', 1, 'US', '2025-05-01', 80])
            for _ in range(2):
                writer.writerow(['0', 'Song 0', 'Artist', 1, 'US', '2025-05-02', 80])
            writer.writerow(['blank-market', 'Unlabeled market', 'Artist', 1, '', '2025-05-01', 80])
            archive = root / 'source.zip'
            with ZipFile(archive, 'w') as zipped:
                zipped.writestr('songs.csv', text.getvalue())
            with sqlite3.connect(':memory:') as database, contextlib.redirect_stdout(io.StringIO()):
                report = audit_module.audit(archive, root, database)
            source = report['source']
            self.assertEqual(source['rows'], 104)
            self.assertEqual(source['blank_country_rows'], 1)
            self.assertEqual(source['duplicate_summary']['exact_rows']['extra_rows'], 1)
            self.assertEqual(source['conflicts']['rank_with_multiple_tracks']['count'], 1)
            month = report['reconciliation']['months'][0]
            self.assertEqual(month['expected_not_in_source']['count'], 0)
            self.assertEqual(month['source_not_in_expected']['count'], 3)
            self.assertEqual(len(month['omitted_source_record_details']), 3)
            self.assertEqual(len(month['ambiguous_charts_appearing_complete_in_bundle']), 1)
            self.assertEqual(month['ambiguous_charts_appearing_complete_in_bundle'][0]['day'], '2025-05-01')
            coverage = next(row for row in source['coverage_2024'] if row['country'] == 'US')
            self.assertEqual(coverage['calendar_days'], 366)
            self.assertEqual(coverage['complete_charts'], 1)
            self.assertEqual(coverage['absent_days'], 365)
            self.assertTrue(report['archive']['csv_crc_verified'])
            self.assertEqual(len(report['reconciliation']['quality_discrepancies']), 31)
            self.assertEqual(report['reconciliation']['quality_discrepancies'][0]['expected'], 'ambiguous')
            scope = report['reconciliation']['scope_accounting']
            self.assertEqual(scope['source_observations_in_requested_scope'], 53)
            self.assertEqual(scope['excluded_nonblank_rows_outside_requested_scope'], 50)
            self.assertEqual(scope['excluded_blank_country_rows'], 1)


if __name__ == '__main__':
    unittest.main()
