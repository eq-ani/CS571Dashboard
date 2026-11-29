const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');

const root = path.resolve(__dirname, '..');
const inputs = {start: {value: '2025-05-01'}, end: {value: '2025-05-31'}};
const context = vm.createContext({console, setTimeout, clearTimeout,
  document: {querySelector: selector => inputs[selector.slice(1)]}});
vm.runInContext(fs.readFileSync(path.join(root, 'docs/vendor/d3.min.js'), 'utf8'), context);
const source = fs.readFileSync(path.join(root, 'docs/js/charts.js'), 'utf8').split("\nd3.json('./data/manifest.json')")[0];
vm.runInContext(source + '\nglobalThis.api = {mergeMonths, chartCoverage, genreData, genreNames, range};', context);
const {mergeMonths, chartCoverage, genreData, genreNames, range} = context.api;

test('combined periods preserve missing months and country-specific calendar offsets', () => {
  const months = [{year: 2025, month: 1, days: 31}, {year: 2025, month: 3, days: 31}];
  const january = [{id: 'a', ranks: {US: Array(31).fill(10)}}];
  const march = [{id: 'a', ranks: {JP: Array(31).fill(3)}}, {id: 'b', ranks: {US: Array(31).fill(7)}}];
  const merged = mergeMonths(months, [january, march]);
  assert.equal(merged.days, 90);
  const a = merged.tracks.find(t => t.id === 'a'), b = merged.tracks.find(t => t.id === 'b');
  assert.equal(a.ranks.US.length, 90);
  assert.equal(a.ranks.US[31], null);
  assert.equal(a.ranks.JP[58], null);
  assert.equal(a.ranks.JP[59], 3);
  assert.equal(b.ranks.US[0], null);
  assert.equal(b.ranks.US[59], 7);
});

test('only unique, valid top-50 country-day charts are complete', () => {
  const tracks = Array.from({length: 50}, (_, i) => ({ranks: {US: [i + 1, i + 1]}}));
  assert.equal(chartCoverage(tracks, 2).get('US')[0], true);
  tracks[49].ranks.US[1] = 49;
  assert.equal(chartCoverage(tracks, 2).get('US')[1], false);
  tracks[49].ranks.US[1] = null;
  assert.equal(chartCoverage(tracks, 2).get('US')[1], false);
  tracks[49].ranks.US[1] = 51;
  assert.equal(chartCoverage(tracks, 2).get('US')[1], false);
});

test('genre share pools chart entries and retains unclassified entries in its denominator', () => {
  const tracks = Array.from({length: 50}, (_, i) => ({ranks: {US: [i + 1], JP: [50 - i]}}));
  tracks[0].genres = ['Rock', 'Pop'];
  tracks[0].genreSource = {source: 'CSV', field: 'genres'};
  tracks[1].genres = ['Pop']; // Legacy unverified labels cannot enter the metric.
  const [daily] = genreData(tracks, [0], ['US', 'JP'], () => true);
  assert.equal(daily.total, 100);
  assert.equal(daily.classified, 2);
  assert.equal(daily.counts.get('Rock') / daily.total, .02);
  assert.equal(daily.counts.has('Pop'), false);
});

test('genre comparisons mark a date unavailable when any selected chart is incomplete', () => {
  const [daily] = genreData([{ranks: {US: [1]}}], [0], ['US', 'JP'], country => country === 'US');
  assert.equal(daily.counts, null);
  assert.equal(daily.total, 0);
});

test('unverified genre metadata is excluded', () => {
  assert.equal(genreNames({genres: ['Pop']}).length, 0);
  assert.equal(genreNames({genres: ['Pop'], genreSource: {source: 'iTunes'}}).length, 0);
  assert.equal(genreNames({genres: ['Pop'], genreSource: {source: 'iTunes', match: 'exact-title-primary-artist', trackId: 123}})[0], 'Pop');
});

test('country genre shares remain distinct and missing countries do not erase another country', () => {
  const tracks = ['US', 'BR'].flatMap(country => Array.from({length: 50}, (_, i) => ({
    ranks: {[country]: [i + 1, country === 'US' ? i + 1 : null]},
    ...(i < (country === 'US' ? 20 : 10) ? {genres: ['Pop'], genreSource: {source: 'CSV', field: 'genre'}} : {})
  })));
  const complete = (country, i) => country === 'US' || i === 0;
  const us = genreData(tracks, [0, 1], ['US'], complete);
  const br = genreData(tracks, [0, 1], ['BR'], complete);
  assert.equal(us[0].counts.get('Pop') / us[0].total, .4);
  assert.equal(br[0].counts.get('Pop') / br[0].total, .2);
  assert.equal(us[1].counts.get('Pop') / us[1].total, .4);
  assert.equal(br[1].counts, null);
});

test('date validation rejects unsupported months and accepts a single supported day', () => {
  assert.equal(range().length, 31);
  inputs.start.value = '2025-06-01'; inputs.end.value = '2025-06-02';
  assert.equal(range().length, 0);
  inputs.start.value = '2025-05-31'; inputs.end.value = '2025-05-01';
  assert.equal(range().length, 0);
  inputs.start.value = '';
  assert.equal(range().length, 0);
  inputs.start.value = '2025-05-16'; inputs.end.value = '2025-05-16';
  assert.equal(range().length, 1);
});

test('bundled May charts retain the handoff reference counts', () => {
  const tracks = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/may-2025.json')));
  const coverage = chartCoverage(tracks, 31);
  for (const country of ['US', 'BR', 'JP']) assert.equal(coverage.get(country).filter(Boolean).length, 31);
  const examples = [
    ['7so0lgd0zP2Sbgs2d7a1SZ', [31, 31, 0]],
    ['2RkZ5LkEzeHGRsmDqKwmaJ', [31, 15, 0]],
    ['4wJ5Qq0jBN4ajy7ouZIV1c', [14, 0, 31]]
  ];
  for (const [id, expected] of examples) {
    const track = tracks.find(t => t.id === id);
    assert.deepEqual(['US', 'BR', 'JP'].map(c => (track.ranks[c] || []).filter(r => r !== null).length), expected);
  }
});
