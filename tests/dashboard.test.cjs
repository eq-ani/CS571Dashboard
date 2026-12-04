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
vm.runInContext(source + '\nglobalThis.api = {mergeMonths, chartCoverage, genreData, genreNames, range, focusComparison, rankMovements, periodChoices, mergeQuality};', context);
const {mergeMonths, chartCoverage, genreData, genreNames, range, focusComparison, rankMovements, periodChoices, mergeQuality} = context.api;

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

test('focus advantage uses the mean of every other selected country on shared dates', () => {
  const track = {ranks: {US: [1, 2, 3], BR: [4, null, null]}};
  const result = focusComparison(track, 'US', ['US', 'BR', 'JP'], [0, 1, 2]);
  assert.equal(result.focusDays, 3);
  assert.equal(result.otherAverage, .5);
  assert.equal(result.score, 2.5);
  const subset = focusComparison(track, 'US', ['US', 'BR', 'JP'], [0]);
  assert.equal(subset.score, .5);
});

test('focus comparison is unavailable with no shared dates or fewer than two countries', () => {
  const track = {ranks: {US: [1]}};
  assert.equal(focusComparison(track, 'US', ['US'], [0]), null);
  assert.equal(focusComparison(track, 'US', ['US', 'BR'], []), null);
  assert.equal(focusComparison(track, 'JP', ['US', 'BR'], [0]), null);
});

test('rank movement identifies direction and the exact observations across countries', () => {
  const movements = rankMovements({ranks: {US: [9, 31, 2], BR: [50, 1, 3]}}, ['US', 'BR'], [0, 1, 2], () => true);
  assert.equal(movements.pairs, 4);
  assert.equal(movements.rise.change, 49);
  assert.equal(movements.rise.country, 'BR');
  assert.equal(movements.rise.fromRank, 50);
  assert.equal(movements.rise.toRank, 1);
  assert.equal(movements.fall.change, 22);
  assert.equal(movements.fall.fromDay, 0);
  assert.equal(movements.fall.toDay, 1);
});

test('rank movement cannot cross gaps, incomplete charts, or nonconsecutive dates', () => {
  const track = {ranks: {US: [1, null, 50, 1, 50]}};
  const movements = rankMovements(track, ['US'], [0, 1, 2, 3, 4], (_, i) => i !== 3);
  assert.equal(movements.pairs, 0);
  assert.equal(movements.rise, null);
  assert.equal(movements.fall, null);
  assert.equal(rankMovements(track, ['US'], [0, 4], () => true).pairs, 0);
});

test('unchanged ranks are distinguishable from missing comparable pairs', () => {
  const unchanged = rankMovements({ranks: {US: [10, 10]}}, ['US'], [0, 1], () => true);
  assert.equal(unchanged.pairs, 1);
  assert.equal(unchanged.rise, null);
  assert.equal(unchanged.fall, null);
  assert.equal(rankMovements({ranks: {US: [10, null]}}, ['US'], [0, 1], () => true).pairs, 0);
});

test('May reference examples have independently known focus advantages and rank falls', () => {
  const tracks = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/may-2025.json')));
  const countries = ['US', 'BR', 'JP'];
  const track = tracks.find(t => t.id === '7so0lgd0zP2Sbgs2d7a1SZ');
  assert.equal(focusComparison(track, 'US', countries, Array.from({length: 31}, (_, i) => i)).score, 15.5);
  const apt = tracks.find(t => t.id === '4wJ5Qq0jBN4ajy7ouZIV1c');
  assert.equal(focusComparison(apt, 'JP', countries, Array.from({length: 31}, (_, i) => i)).score, 24);
  const movement = rankMovements(track, ['US'], [15, 16], () => true);
  assert.equal(movement.fall.fromRank, 9);
  assert.equal(movement.fall.toRank, 31);
  assert.equal(movement.fall.change, 22);
});


test('year choices and merged quality preserve all 366 days and leap-day positions', () => {
  const months = Array.from({length: 12}, (_, i) => ({id: `m${i}`, year: 2024, month: i + 1,
    days: new Date(Date.UTC(2024, i + 1, 0)).getUTCDate()}));
  const year = periodChoices(months).find(period => period.id === 'year-2024');
  assert.equal(year.label, '2024 — Full year');
  const data = months.map(month => [{id: 'song', ranks: {US: Array(month.days).fill(1)}}]);
  data[1][0].ranks.US[28] = 29;
  data[2][0].ranks.US[0] = 30;
  const merged = mergeMonths(year.segments, data);
  assert.equal(merged.days, 366);
  assert.equal(merged.tracks[0].ranks.US[59], 29);
  assert.equal(merged.tracks[0].ranks.US[60], 30);
  const quality = mergeQuality(months, {m1: {US: Array(29).fill('complete')}, m2: {US: ['ambiguous']}}, 366);
  assert.equal(quality.US[59], 'complete');
  assert.equal(quality.US[60], 'ambiguous');
  assert.equal(quality.US[61], 'missing');
});

test('source quality cannot be overridden by apparently complete processed ranks', () => {
  const tracks = Array.from({length: 50}, (_, i) => ({ranks: {US: [i + 1, i + 1]}}));
  const coverage = chartCoverage(tracks, 2, {US: ['ambiguous', 'complete']});
  assert.equal(coverage.get('US')[0], false);
  assert.equal(coverage.get('US')[1], true);
});

test('April competing observations are retained and all 26 affected charts are excluded', () => {
  const data = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/april-2025.json')));
  const statuses = JSON.parse(fs.readFileSync(path.join(root, 'docs/data/chart-quality.json')))['april-2025'];
  const coverage = chartCoverage(data, 30, statuses);
  assert.equal(Object.values(statuses).filter(days => days[29] === 'ambiguous').length, 26);
  for (const [country, days] of Object.entries(statuses)) {
    if (days[29] === 'ambiguous') assert.equal(coverage.get(country)[29], false);
  }
  assert.equal(data.reduce((total, track) => total + Object.values(track.ranks).reduce((n, ranks) => n + ranks.filter(rank => rank !== null).length, 0), 0), 78161);
});


test('a date window inside a combined period labels its actual year', () => {
  vm.runInContext("monthInfo = {year: 2024, month: 1}; globalThis.label = periodLabel([366, 396]);", context);
  assert.equal(context.label, 'Jan 01–Jan 31 2025');
  vm.runInContext("globalThis.label = periodLabel([365, 366]);", context);
  assert.equal(context.label, 'Dec 31 2024–Jan 01 2025');
  vm.runInContext("monthInfo = {year: 2025, month: 5, days: 31};", context);
});
