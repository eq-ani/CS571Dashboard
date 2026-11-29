import importlib.util
import json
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


if __name__ == '__main__':
    unittest.main()
