import importlib.util
import json
import csv
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location('prepare_data', Path(__file__).resolve().parents[1] / 'scripts/prepare_data.py')
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)


class GenreMatchingTests(unittest.TestCase):
    track = {'name': 'APT.', 'artist': 'ROSÉ, Bruno Mars'}
    result = {'trackName': 'APT.', 'artistName': 'ROSÉ & Bruno Mars',
              'primaryGenreName': 'Pop', 'trackId': 123}

    def test_matching_catalog_record_retains_provenance(self):
        match = prepare.matched_genre(self.track, [self.result])
        self.assertEqual(match['genre'], 'Pop')
        self.assertEqual(match['trackId'], 123)
        self.assertEqual(match['artistName'], 'ROSÉ & Bruno Mars')

    def test_wrong_artist_and_alternate_recording_are_rejected(self):
        self.assertIsNone(prepare.matched_genre(self.track, [{**self.result, 'artistName': 'Cover Band'}]))
        self.assertIsNone(prepare.matched_genre(self.track, [{**self.result, 'trackName': 'APT. (Live)'}]))

    def test_ambiguous_genres_are_rejected(self):
        self.assertIsNone(prepare.matched_genre(self.track, [self.result, {**self.result, 'primaryGenreName': 'Rock'}]))

    def test_legacy_cache_string_is_revalidated(self):
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory) / 'cache.json'
            cache.write_text(json.dumps({'apt.\nrosé, bruno mars': 'Rock'}))
            track = dict(self.track)
            with patch.object(prepare, 'lookup_genre', return_value=prepare.matched_genre(track, [self.result])) as lookup, patch.object(prepare.time, 'sleep'):
                prepare.enrich_track_genres([track], cache)
            lookup.assert_called_once()
            self.assertEqual(track['genres'], ['Pop'])
            self.assertEqual(track['genreSource']['trackId'], 123)

    def test_rate_limit_stops_requests_but_preserves_later_cached_matches(self):
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory) / 'cache.json'
            cache.write_text(json.dumps({'apt.\nrosé, bruno mars': prepare.matched_genre(self.track, [self.result])}))
            tracks = [{'name': 'Uncached', 'artist': 'Artist'}, dict(self.track), {'name': 'Another', 'artist': 'Artist'}]
            with patch.object(prepare, 'lookup_genre', side_effect=HTTPError('https://itunes.apple.com/search', 429, 'Rate limited', {}, None)) as lookup, contextlib.redirect_stdout(io.StringIO()):
                prepare.enrich_track_genres(tracks, cache)
            self.assertEqual(lookup.call_count, 1)
            self.assertEqual(tracks[1]['genres'], ['Pop'])
            self.assertNotIn('genres', tracks[2])


class ExtractionTests(unittest.TestCase):
    def rows(self, records):
        text = io.StringIO()
        writer = csv.writer(text)
        writer.writerow(['spotify_id', 'name', 'artists', 'country', 'snapshot_date', 'daily_rank'])
        writer.writerows(records)
        text.seek(0)
        return csv.DictReader(text)

    def test_leap_day_gaps_and_competing_ranks_are_preserved(self):
        records = [[str(i), f'Song {i}', 'Artist', 'US', '2024-02-29', i + 1] for i in range(50)]
        records += [['other', 'Other', 'Artist', 'US', '2024-02-29', 1],
                    ['march', 'March', 'Artist', 'US', '2024-03-02', 2],
                    ['unlabeled', 'Unlabeled', 'Artist', '', '2024-03-02', 1]]
        months, markets, quality = prepare.extract_months(self.rows(records), ['2024-02', '2024-03'])
        self.assertEqual(markets, ['US'])
        self.assertEqual(months['2024-02']['days'], 29)
        self.assertEqual(len(months['2024-02']['tracks']), 51)
        self.assertEqual(quality['2024-02']['US'][28], 'ambiguous')
        self.assertEqual(quality['2024-02']['US'][27], 'missing')
        self.assertEqual(months['2024-03']['tracks']['march']['ranks']['US'][:3], [None, 2, None])
        self.assertEqual(quality['2024-03']['US'][1], 'incomplete')

    def test_repeated_track_is_an_explicit_error_instead_of_silent_data_loss(self):
        records = [['a', 'Song', 'Artist', 'US', '2024-02-29', 1],
                   ['a', 'Song', 'Artist', 'US', '2024-02-29', 2]]
        with self.assertRaisesRegex(ValueError, 'Repeated track'):
            prepare.extract_months(self.rows(records), ['2024-02'])

    def test_bounded_enrichment_resumes_past_unmatched_cache_entries(self):
        with tempfile.TemporaryDirectory() as directory:
            cache = Path(directory) / 'cache.json'
            cache.write_text(json.dumps({'checked\nartist': None}))
            tracks = [{'name': name, 'artist': 'Artist'} for name in ['Checked', 'New', 'Later']]
            with patch.object(prepare, 'lookup_genre', return_value=None) as lookup, patch.object(prepare.time, 'sleep'):
                prepare.enrich_track_genres(tracks, cache, limit=1)
            self.assertEqual(lookup.call_count, 1)
            self.assertEqual(lookup.call_args.args[0]['name'], 'New')
            saved = json.loads(cache.read_text())
            self.assertIn('new\nartist', saved)
            self.assertNotIn('later\nartist', saved)


if __name__ == '__main__':
    unittest.main()
