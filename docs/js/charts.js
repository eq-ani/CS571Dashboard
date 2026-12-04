const markets = {
  AR:'Argentina',BY:'Belarus',KZ:'Kazakhstan',PA:'Panama',VE:'Venezuela',AU:'Australia',AT:'Austria',BE:'Belgium',BO:'Bolivia',BR:'Brazil',BG:'Bulgaria',CA:'Canada',CL:'Chile',CO:'Colombia',CR:'Costa Rica',CY:'Cyprus',CZ:'Czechia',DK:'Denmark',DO:'Dominican Republic',EC:'Ecuador',EE:'Estonia',EG:'Egypt',SV:'El Salvador',FI:'Finland',FR:'France',DE:'Germany',GR:'Greece',GT:'Guatemala',HN:'Honduras',HK:'Hong Kong',HU:'Hungary',IS:'Iceland',IN:'India',ID:'Indonesia',IE:'Ireland',IL:'Israel',IT:'Italy',JP:'Japan',LV:'Latvia',LT:'Lithuania',LU:'Luxembourg',MY:'Malaysia',MT:'Malta',MX:'Mexico',MA:'Morocco',NL:'Netherlands',NZ:'New Zealand',NI:'Nicaragua',NG:'Nigeria',NO:'Norway',PY:'Paraguay',PE:'Peru',PH:'Philippines',PL:'Poland',PT:'Portugal',RO:'Romania',SA:'Saudi Arabia',SG:'Singapore',SK:'Slovakia',ZA:'South Africa',KR:'South Korea',ES:'Spain',SE:'Sweden',CH:'Switzerland',TW:'Taiwan',TH:'Thailand',TR:'Türkiye',UA:'Ukraine',AE:'United Arab Emirates',GB:'United Kingdom',US:'United States',UY:'Uruguay',VN:'Vietnam',PK:'Pakistan'
};
const countryPalette = ['#235cbd','#14755b','#a13468','#d17a22','#6a4c93','#168aad','#c23b22','#557a95','#8b6d31','#4b8f29','#9c3f84','#327a81'];
const colors = {US: countryPalette[0], BR: countryPalette[1], JP: countryPalette[2]};
const countryColor = code => colors[code] ?? countryPalette[(Object.keys(markets).indexOf(code) % countryPalette.length)];
const featured = ['7so0lgd0zP2Sbgs2d7a1SZ', '2RkZ5LkEzeHGRsmDqKwmaJ',
  '4wJ5Qq0jBN4ajy7ouZIV1c', '3huSUfmhUr4entz2S0G31O', '3M4HJl7D77l86gL1QXGJHG'];
let monthInfo = {id: 'may-2025', label: 'May 2025', year: 2025, month: 5, days: 31};
const day = d => d3.utcDay.offset(new Date(Date.UTC(monthInfo.year, monthInfo.month - 1, 1)), d);
const dateLabel = d3.utcFormat('%b %d');
const isoDate = d3.utcFormat('%Y-%m-%d');
const $ = selector => document.querySelector(selector);
const pageSize = 5;
const plotSize = {w: 958, h: 210, left: 52, right: 32, top: 24, bottom: 30};
let tracks = [], selected, pinned, page = 0, loading = true;
let coverage = new Map(), quality = {}, selectedGenre = null;
const genreColors = d3.scaleOrdinal([...countryPalette, '#5c477e', '#007a78', '#9b3a58', '#8a6500', '#40632b', '#3d5480', '#9a4f19', '#615b45']);
const chartRank = (track, market, i) => track.ranks[market]?.[i] ?? null;
const completeChart = (market, i) => coverage.get(market)?.[i] === true;
const unavailableLabel = (market, i) => quality[market]?.[i] === 'ambiguous' ? 'Chart ambiguous' : quality[market]?.[i] === 'incomplete' ? 'Chart incomplete' : 'Chart unavailable';
const periodLabel = days => day(days[0]).getUTCFullYear() === day(days.at(-1)).getUTCFullYear() ? `${dateLabel(day(days[0]))}–${dateLabel(day(days.at(-1)))} ${day(days.at(-1)).getUTCFullYear()}` : `${dateLabel(day(days[0]))} ${day(days[0]).getUTCFullYear()}–${dateLabel(day(days.at(-1)))} ${day(days.at(-1)).getUTCFullYear()}`;

function range() {
  const startValue = $('#start').value, endValue = $('#end').value;
  const parse = value => /^\d{4}-\d{2}-\d{2}$/.test(value) ? d3.utcParse('%Y-%m-%d')(value) : null;
  const startDate = parse(startValue), endDate = parse(endValue);
  if (!startDate || !endDate || isoDate(startDate) !== startValue || isoDate(endDate) !== endValue) return [];
  const start = d3.utcDay.count(day(0), startDate), end = d3.utcDay.count(day(0), endDate);
  return start >= 0 && end < monthInfo.days && start <= end ? d3.range(start, end + 1) : [];
}

function chartCoverage(data, days, statuses = null) {
  const charts = new Map();
  for (const track of data) {
    for (const [market, ranks] of Object.entries(track.ranks)) {
      if (!charts.has(market)) charts.set(market, Array.from({length: days}, () => []));
      ranks.forEach((rank, i) => {
        if (rank !== null && i < days) charts.get(market)[i].push(rank);
      });
    }
  }
  return new Map([...charts].map(([market, charts]) => [market, charts.map((ranks, i) =>
    (!statuses || statuses[market]?.[i] === 'complete') && ranks.length === 50 && new Set(ranks).size === 50 && ranks.every(rank => Number.isInteger(rank) && rank >= 1 && rank <= 50))]));
}

function mergeMonths(months, datasets) {
  const start = new Date(Date.UTC(months[0].year, months[0].month - 1, 1));
  const last = months.at(-1);
  const days = d3.utcDay.count(start, new Date(Date.UTC(last.year, last.month - 1, last.days))) + 1;
  const merged = new Map();
  datasets.forEach((data, index) => {
    const segment = months[index];
    const offset = d3.utcDay.count(start, new Date(Date.UTC(segment.year, segment.month - 1, 1)));
    for (const track of data) {
      if (!merged.has(track.id)) merged.set(track.id, {...track, ranks: {}});
      const target = merged.get(track.id);
      if (track.genres && track.genreSource) {
        target.genres = track.genres;
        target.genreSource = track.genreSource;
      }
      for (const [market, ranks] of Object.entries(track.ranks)) {
        target.ranks[market] ??= Array(days).fill(null);
        ranks.forEach((rank, i) => { target.ranks[market][offset + i] = rank; });
      }
    }
  });
  return {tracks: [...merged.values()], days};
}

function periodChoices(months) {
  const choices = [...months];
  for (const [year, segments] of d3.groups(months, month => month.year)) {
    if (segments.length < 2) continue;
    const fullYear = segments.length === 12 && segments.every((month, i) => month.month === i + 1);
    choices.push({id: `year-${year}`, label: fullYear ? `${year} — Full year` : `${year} — Available months`,
      year, month: segments[0].month, segments, combined: true});
  }
  if (months.length > 1) {
    const first = months[0], last = months.at(-1);
    choices.push({id: 'all-months', label: `${first.label}–${last.label}`, year: first.year, month: first.month, segments: months, combined: true});
  }
  return choices;
}

function mergeQuality(months, source, days) {
  const start = new Date(Date.UTC(months[0].year, months[0].month - 1, 1));
  const result = {};
  for (const month of months) {
    const offset = d3.utcDay.count(start, new Date(Date.UTC(month.year, month.month - 1, 1)));
    for (const [country, statuses] of Object.entries(source[month.id] || {})) {
      result[country] ??= Array(days).fill('missing');
      statuses.forEach((status, i) => { result[country][offset + i] = status; });
    }
  }
  return result;
}

function timePlot(panel, days, domain, ticks, label, format) {
  const {h, left, right, top, bottom} = plotSize;
  const w = Math.max(640, Math.min(plotSize.w, panel.node().clientWidth));
  const svg = panel.append('div').attr('class', 'chart-scroll').attr('tabindex', 0)
    .attr('role', 'region').attr('aria-label', `${label}. Scroll horizontally on small screens.`)
    .append('svg').attr('viewBox', [0, 0, w, h]).attr('role', 'img').attr('aria-label', label);
  const x = d3.scaleUtc([day(days[0]), day(days.at(-1))], [left, w - right]);
  const y = d3.scaleLinear(domain, [top, h - bottom]);
  const axis = d3.axisLeft(y).tickValues(ticks).tickSize(-(w - left - right));
  if (format) axis.tickFormat(format);
  svg.append('g').attr('transform', `translate(${left},0)`).call(axis)
    .call(g => g.select('.domain').remove()).call(g => g.selectAll('line').attr('stroke', '#dbe7e4'));
  const step = Math.max(1, Math.ceil((days.length - 1) / 6));
  const dates = days.filter((_, i) => i % step === 0 || i === days.length - 1);
  // Keep the final label from overlapping the previous regular tick.
  if (dates.length > 2 && dates.at(-1) - dates.at(-2) < step / 2) dates.splice(-2, 1);
  svg.append('g').attr('transform', `translate(0,${h - bottom})`)
    .call(d3.axisBottom(x).tickValues(dates.map(day)).tickFormat(dateLabel));
  return {svg, x, y};
}

function dailyValues(panel, headers, rows, caption = 'Daily values for the displayed chart') {
  const details = panel.append('details').attr('class', 'chart-values');
  details.append('summary').text('View daily values');
  details.on('toggle', function() {
    if (!this.open || this.querySelector('table')) return;
    const table = details.append('div').attr('class', 'table-wrap').attr('tabindex', 0)
      .attr('role', 'region').attr('aria-label', 'Daily values. Scroll horizontally for more columns.').append('table');
    table.append('caption').attr('class', 'sr-only').text(caption);
    table.append('thead').append('tr').selectAll('th').data(headers).join('th').attr('scope', 'col').text(d => d);
    table.append('tbody').selectAll('tr').data(rows).join('tr').each(function(row) {
      d3.select(this).append('th').attr('scope', 'row').text(row[0]);
      d3.select(this).selectAll('td').data(row.slice(1)).join('td').text(d => d);
    });
  });
}

function focusComparison(track, focus, countries, days) {
  if (countries.length < 2 || !countries.includes(focus) || !days.length) return null;
  const count = country => d3.sum(days, i => Number(chartRank(track, country, i) !== null));
  const focusDays = count(focus);
  const otherAverage = d3.mean(countries.filter(country => country !== focus), count);
  return {focusDays, otherAverage, score: focusDays - otherAverage};
}

function rankMovements(track, countries, days, isComplete) {
  const result = {rise: null, fall: null, pairs: 0};
  for (const country of countries) {
    if (!track.ranks[country]) continue;
    for (let index = 1; index < days.length; index++) {
      const fromDay = days[index - 1], toDay = days[index];
      if (toDay !== fromDay + 1 || !isComplete(country, fromDay) || !isComplete(country, toDay)) continue;
      const fromRank = chartRank(track, country, fromDay), toRank = chartRank(track, country, toDay);
      if (fromRank === null || toRank === null) continue;
      result.pairs++;
      const delta = fromRank - toRank;
      if (!delta) continue;
      const direction = delta > 0 ? 'rise' : 'fall';
      const change = Math.abs(delta);
      if (!result[direction] || change > result[direction].change) result[direction] = {country, fromDay, toDay, fromRank, toRank, change};
    }
  }
  return result;
}

function movementLabel(movement) {
  return `${markets[movement.country] || movement.country} · ${dateLabel(day(movement.fromDay))} #${movement.fromRank} → ${dateLabel(day(movement.toDay))} #${movement.toRank}`;
}

function render() {
  if (loading) return;
  const days = range();
  const countries = [...$('#countries').selectedOptions].map(el => el.value);
  const valid = Boolean(days.length && countries.length);
  $('#error').hidden = valid;
  $('#error').textContent = !days.length ? `Choose a valid date range in ${monthInfo.label}.` : 'Select at least one country.';
  $('#overview').hidden = !valid;
  $('#detail').hidden = true;
  $('#genre').hidden = !valid;
  $('#coverage').hidden = !valid;
  if (!valid) return;

  const countryDays = new Map(countries.map(country => [country, days.filter(i => completeChart(country, i))]));
  const completeDays = country => countryDays.get(country);
  const count = (track, country) => !track.ranks[country] ? 0 : d3.sum(completeDays(country), i => Number(chartRank(track, country, i) !== null));
  const completeCount = d3.sum(countries, country => completeDays(country).length);
  $('#coverage').textContent = `${periodLabel(days)} · ${countries.length} countries · ${completeCount}/${days.length * countries.length} complete country-day charts. Counts exclude missing, incomplete, or ambiguous charts; — means no complete charts.`;
  const sort = $('#sort').value;
  const previousFocus = $('#focus-country').value;
  d3.select('#focus-country').selectAll('option').data(countries, d => d).join('option')
    .attr('value', d => d).text(d => markets[d] || d);
  const focus = countries.includes(previousFocus) ? previousFocus : countries[0];
  $('#focus-country').value = focus;
  $('#focus-country').disabled = countries.length < 2;
  $('#focus-control').hidden = sort !== 'focus';
  const comparableDays = days.filter(i => countries.every(country => completeChart(country, i)));
  const canCompare = countries.length >= 2 && comparableDays.length > 0;
  const notes = {
    examples: 'Featured examples first, then total chart days across the selected countries.',
    reach: 'Countries charted counts selected countries where a song appeared on at least one complete chart in this date range.',
    days: 'Total chart days adds appearances across selected countries. A song appearing in two countries on the same day counts twice, so the total can exceed the date range.',
    focus: canCompare ? `${markets[focus] || focus} chart days minus the average in the other selected countries, using ${comparableDays.length} dates complete in every selected country. Positive values mean greater persistence in the focus country. Heatmap cells still show all available complete chart days.` :
      `${countries.length < 2 ? 'Select at least two countries to compare country-specific hits.' : 'No dates have complete charts in every selected country. Choose fewer countries or another date range.'} Comparison scores are unavailable; songs are ordered by total chart days.`,
    rise: 'Largest daily rise across selected countries: a lower rank number is better. Only consecutive dates with complete charts and observed ranks on both days are compared. Songs without a comparable pair appear last.',
    fall: 'Largest daily fall across selected countries: a higher rank number is worse. Only consecutive dates with complete charts and observed ranks on both days are compared. Songs without a comparable pair appear last.'
  };
  $('#sort-note').textContent = notes[sort];
  const query = $('#search').value.trim().toLowerCase();
  const rows = tracks.map(track => {
    const counts = countries.map(country => completeDays(country).length ? count(track, country) : null);
    return {track, counts, total: d3.sum(counts), reach: counts.filter(d => d > 0).length,
      focus: sort === 'focus' && canCompare ? focusComparison(track, focus, countries, comparableDays) : null,
      movements: sort === 'rise' || sort === 'fall' ? rankMovements(track, countries, days, completeChart) : null};
  }).filter(d => d.reach && `${d.track.name} ${d.track.artist}`.toLowerCase().includes(query));
  const featuredOrder = row => featured.includes(row.track.id) ? featured.indexOf(row.track.id) : Infinity;
  const movementScore = row => row.movements.pairs ? row.movements[sort]?.change || 0 : -Infinity;
  rows.sort((a, b) => (sort === 'examples' ? featuredOrder(a) - featuredOrder(b) :
    sort === 'reach' ? b.reach - a.reach : sort === 'focus' && canCompare ? b.focus.score - a.focus.score :
    sort === 'rise' || sort === 'fall' ? movementScore(b) - movementScore(a) : b.total - a.total) ||
    b.total - a.total || d3.ascending(a.track.name, b.track.name));
  if (!selected && rows.length) selected = rows[0].track.id;
  page = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
  const fill = d3.scaleSequential([0, days.length], d3.interpolateBuGn);
  const discovery = ['focus', 'rise', 'fall'].includes(sort);
  const metric = row => {
    if (sort === 'focus') return {text: row.focus ? `${d3.format('+.1f')(row.focus.score)} days` : 'Unavailable',
      note: row.focus ? `${row.focus.focusDays} focus-country days − ${d3.format('.1f')(row.focus.otherAverage)} average days elsewhere, over ${comparableDays.length} comparable dates.` : notes.focus};
    const movement = row.movements[sort];
    return {text: !row.movements.pairs ? 'No comparable pair' : movement ? `${movement.change} places` : !row.movements.rise && !row.movements.fall ? 'No rank change' : `No ${sort}`,
      note: movement ? movementLabel(movement) : !row.movements.pairs ? 'No consecutive ranked observations in complete charts.' : 'No observed movement in this direction.'};
  };
  d3.select('#heatmap thead').selectAll('tr').data([null]).join('tr').selectAll('th')
    .data(['Song / artist', ...countries.map(c => markets[c] || c), ...(discovery ? [sort === 'focus' ? 'Focus advantage' : sort === 'rise' ? 'Largest daily rise' : 'Largest daily fall'] : [])]).join('th').attr('scope', 'col').text(d => d);
  const tr = d3.select('#heatmap tbody').selectAll('tr').data(visible, d => d.track.id).join('tr');
  const buttons = tr.selectAll('th').data(d => [d.track]).join('th').attr('scope', 'row')
    .selectAll('button').data(d => [d]).join('button').attr('class', 'song')
    .attr('aria-pressed', d => String(selected === d.id))
    .on('click', (_, d) => { selected = d.id; if (pinned === selected) pinned = null; render(); });
  buttons.selectAll('span').data(d => [d.name]).join('span').text(d => d);
  buttons.selectAll('small').data(d => [d.artist]).join('small').text(d => d);
  tr.selectAll('td').data(d => [...d.counts.map(value => ({value})), ...(discovery ? [{metric: metric(d)}] : [])]).join('td')
    .attr('class', d => d.metric ? 'discovery-value' : null)
    .attr('title', d => d.metric?.note || null)
    .style('background', d => d.metric || d.value === null ? '#f0f5f4' : fill(d.value))
    .style('color', d => !d.metric && d.value / days.length > .62 ? 'white' : '#152826')
    .text(d => d.metric ? d.metric.text : d.value === null ? '—' : d.value);
  $('#match-count').textContent = rows.length ? `${page * pageSize + 1}–${page * pageSize + visible.length} of ${rows.length} songs` : 'No matching songs';
  $('#prev').disabled = page === 0;
  $('#next').disabled = (page + 1) * pageSize >= rows.length;
  const legend = d3.select('#legend');
  legend.selectAll('*').remove();
  legend.append('span').text('Days in top 50 · 0');
  legend.selectAll('.swatch').data(d3.range(6)).join('span').attr('class', 'swatch')
    .attr('aria-hidden', 'true').style('background', d => fill(days.length * d / 5));
  legend.append('span').text(days.length);
  if (selected) renderDetail(days, countries, count, completeDays, {focus, days: comparableDays, enabled: sort === 'focus'});
  renderGenre(days, countries);
}

function genreNames(track) {
  const source = track.genreSource;
  if (!source || !(source.source === 'CSV' || source.source === 'iTunes' && source.match === 'exact-title-primary-artist' && source.trackId)) return [];
  return Array.isArray(track.genres) ? track.genres.filter(Boolean) : [];
}

function genreData(data, days, countries, isComplete) {
  const daily = days.map(i => ({i, total: 0, classified: 0,
    counts: countries.every(country => isComplete(country, i)) ? new Map() : null}));
  for (const track of data) {
    const genre = genreNames(track)[0];
    for (const country of countries) {
      if (!track.ranks[country]) continue;
      for (const entry of daily) {
        if (!entry.counts || chartRank(track, country, entry.i) === null) continue;
        entry.total++;
        if (genre) { entry.classified++; entry.counts.set(genre, (entry.counts.get(genre) || 0) + 1); }
      }
    }
  }
  return daily;
}

function renderGenre(days, countries) {
  $('#genre-period').textContent = `${periodLabel(days)} · ${countries.length} country panels · Daily chart share (%)`;
  const panels = countries.map(country => ({country, daily: genreData(tracks, days, [country], completeChart)}));
  const totals = d3.rollups(panels.flatMap(panel => panel.daily.flatMap(d => [...(d.counts || [])])),
    values => d3.sum(values, d => d[1]), d => d[0])
    .sort((a, b) => d3.descending(a[1], b[1]) || d3.ascending(a[0], b[0]));
  const genres = totals.slice(0, 8).map(([genre]) => genre);
  for (const panel of panels) {
    panel.series = genres.map(genre => ({genre, values: panel.daily.map(d => ({i: d.i,
      score: d.counts && d.total ? (d.counts.get(genre) || 0) / d.total : null}))}));
  }
  const maximum = d3.max(panels, panel => d3.max(panel.series, series => d3.max(series.values, value => value.score))) || 0;
  const ceiling = Math.max(.1, Math.ceil(maximum * 10) / 10);
  if (!genres.includes(selectedGenre)) selectedGenre = null;
  const key = d3.select('#genre-key').selectAll('button').data(genres, d => d).join('button')
    .attr('type', 'button').attr('class', 'genre-key').attr('aria-pressed', d => String(d === selectedGenre))
    .attr('aria-label', d => `Highlight ${d} in every country`).on('click', (_, d) => { selectedGenre = selectedGenre === d ? null : d; renderGenre(days, countries); });
  key.each(function(d) { d3.select(this).selectAll('i').data([d]).join('i').attr('class', 'key-line').attr('aria-hidden', 'true').style('background', genreColors(d)); });
  key.selectAll('span').data(d => [d]).join('span').text(d => d);
  const plot = d3.select('#genre-plot');
  plot.selectAll('*').remove();
  for (const {country, daily, series} of panels) {
    const name = markets[country] || country;
    const panel = plot.append('div').attr('class', 'genre-panel').attr('data-country', country);
    panel.append('h3').text(name);
    const total = d3.sum(daily, d => d.total), classified = d3.sum(daily, d => d.classified);
    const validDays = daily.filter(d => d.counts).length;
    panel.append('p').attr('class', 'footnote').text(`${validDays}/${days.length} complete chart days · ${classified.toLocaleString()}/${total.toLocaleString()} chart entries classified${total ? ` (${d3.format('.1%')(classified / total)})` : ''}.`);
    if (!validDays || !classified) {
      panel.append('p').attr('class', 'footnote').text(!validDays ? 'No complete charts are available for this country in the selected dates.' : 'No verified genre labels are available for this country in the selected dates.');
      continue;
    }
    const {svg, x, y} = timePlot(panel, days, [ceiling, 0], d3.ticks(0, ceiling, 4), `${name}: genre chart share for ${periodLabel(days)}. Higher percentages are at the top.`, d3.format('.0%'));
    const line = d3.line().defined(d => d.score !== null).x(d => x(day(d.i))).y(d => y(d.score));
    svg.selectAll('.genre-series').data(series, d => d.genre).join('path').attr('class', 'genre-series').attr('fill', 'none')
      .attr('stroke', d => genreColors(d.genre)).attr('stroke-width', 2).attr('opacity', d => !selectedGenre || d.genre === selectedGenre ? 1 : .18).attr('d', d => line(d.values));
    svg.selectAll('circle').data(series.flatMap(d => d.values.filter(v => v.score !== null).map(v => ({...v, genre: d.genre}))))
      .join('circle').attr('cx', d => x(day(d.i))).attr('cy', d => y(d.score)).attr('r', days.length > 90 ? 1 : 2.5)
      .attr('fill', d => genreColors(d.genre)).attr('opacity', d => !selectedGenre || d.genre === selectedGenre ? 1 : .18)
      .append('title').text(d => `${name}, ${d.genre}, ${dateLabel(day(d.i))}: ${d3.format('.1%')(d.score)} of chart entries`);
    dailyValues(panel, ['Date', ...genres, 'Unclassified', 'Classified / all entries'], daily.map((d, index) =>
      [isoDate(day(d.i)), ...series.map(s => s.values[index].score === null ? unavailableLabel(country, d.i) : d3.format('.1%')(s.values[index].score)), d.counts ? d3.format('.1%')((d.total - d.classified) / d.total) : unavailableLabel(country, d.i), d.counts ? `${d.classified} / ${d.total}` : unavailableLabel(country, d.i)]), `${name}: daily genre chart shares`);
  }
}

function renderDetail(days, countries, count, completeDays, comparison) {
  const chosen = [selected, pinned].filter(Boolean).map(id => tracks.find(t => t.id === id)).filter(Boolean);
  if (!chosen.length) return;
  $('#detail').hidden = false;
  $('#detail-period').textContent = `${periodLabel(days)} · Daily top 50`;
  const candidates = tracks.filter(t => t.id !== selected).sort((a, b) => d3.ascending(a.name, b.name));
  d3.select('#reference').selectAll('option').data([{id: '', name: 'None'}, ...candidates], d => d.id).join('option')
    .attr('value', d => d.id).text(d => d.artist ? `${d.name} — ${d.artist}` : d.name);
  $('#reference').value = pinned ?? '';
  const key = d3.select('#series-key').selectAll('span.market').data(countries, d => d).join('span').attr('class', 'market');
  key.each(function(c) {
    const item = d3.select(this);
    item.selectAll('i').data([c]).join('i').attr('class', 'key-line').attr('aria-hidden', 'true').style('background', countryColor(c));
    item.selectAll('span').data([c]).join('span').text(d => markets[d] || d);
  });
  const panels = d3.select('#rank-plots').selectAll('.rank-panel').data(chosen, d => d.id).join('div').attr('class', 'rank-panel');
  panels.each(function(track) {
    const panel = d3.select(this);
    panel.selectAll('*').remove();
    panel.append('h3').text(`${track.name} — ${track.artist}`);
    panel.append('p').text(countries.map(c => `${markets[c] || c}: ${count(track, c)}/${completeDays(c).length} complete chart days`).join('   ·   '));
    if (comparison.enabled) {
      const result = focusComparison(track, comparison.focus, countries, comparison.days);
      panel.append('p').attr('class', 'movement-summary').text(result ?
        `Focus advantage in ${markets[comparison.focus] || comparison.focus}: ${d3.format('+.1f')(result.score)} days = ${result.focusDays} chart days here − ${d3.format('.1f')(result.otherAverage)} average chart days in the other selected countries, over ${comparison.days.length} shared complete dates.` :
        'Focus comparison unavailable: select at least two countries with shared complete chart dates.');
    }
    const movements = rankMovements(track, countries, days, completeChart);
    if (!movements.pairs) {
      panel.append('p').attr('class', 'movement-summary').text('No comparable rank movement: there are no consecutive dates with observed ranks in complete charts.');
    } else if (!movements.rise && !movements.fall) {
      panel.append('p').attr('class', 'movement-summary').text(`No rank change across ${movements.pairs} consecutive ranked observation pairs.`);
    } else {
      for (const direction of ['rise', 'fall']) {
        const movement = movements[direction];
        panel.append('p').attr('class', 'movement-summary').text(movement ?
          `Largest daily ${direction}: ${movement.change} places · ${movementLabel(movement)}` : `No observed daily ${direction} in this selection.`);
      }
    }
    const {svg, x, y} = timePlot(panel, days, [1, 50], [1, 10, 20, 30, 40, 50], `Daily chart ranks for ${track.name}. Rank 1 is at the top.`);
    const data = countries.map(c => ({c, values: days.map(i => ({i, rank: completeChart(c, i) ? chartRank(track, c, i) : null}))}));
    const line = d3.line().defined(d => d.rank !== null).x(d => x(day(d.i))).y(d => y(d.rank));
    svg.selectAll('.series').data(data).join('path').attr('class', 'series').attr('fill', 'none')
      .attr('stroke', d => countryColor(d.c)).attr('stroke-width', 2).attr('d', d => line(d.values));
    svg.selectAll('circle').data(data.flatMap(({c, values}) => values.filter(d => d.rank !== null).map(d => ({...d, c}))))
      .join('circle').attr('cx', d => x(day(d.i))).attr('cy', d => y(d.rank)).attr('r', days.length > 90 ? 1 : 2.5)
      .attr('fill', d => countryColor(d.c)).append('title').text(d => `${markets[d.c] || d.c}, ${dateLabel(day(d.i))}: #${d.rank}`);
    dailyValues(panel, ['Date', ...countries.map(c => markets[c] || c)], days.map(i => [isoDate(day(i)), ...countries.map(c =>
      !completeChart(c, i) ? unavailableLabel(c, i) : chartRank(track, c, i) === null ? 'Outside top 50' : `#${chartRank(track, c, i)}`)]));
  });
}

d3.json('./data/manifest.json').then(manifest => {
  const months = manifest.months.slice().sort((a, b) => a.year - b.year || a.month - b.month);
  const first = months[0];
  const monthChoices = periodChoices(months);
  const qualityData = manifest.qualityFile ? d3.json(`./data/${manifest.qualityFile}`) : Promise.resolve(null);
  const availableCountries = manifest.markets;
  const defaultCountries = ['US', 'BR', 'JP'];
  const countryOrder = code => defaultCountries.includes(code) ? defaultCountries.indexOf(code) : Infinity;
  d3.select('#countries').selectAll('option').data(availableCountries.slice().sort((a, b) => countryOrder(a) - countryOrder(b) || d3.ascending(markets[a] || a, markets[b] || b))).join('option')
    .attr('value', d => d).property('selected', d => ['US', 'BR', 'JP'].includes(d)).text(d => markets[d] || d);
  d3.select('#month').selectAll('option').data(monthChoices, d => d?.id).join('option').attr('value', d => d.id).text(d => d.label);
  const loaded = new Map();
  const getMonth = async month => {
    if (!loaded.has(month.id)) loaded.set(month.id, await d3.json(`./data/${month.file || `${month.id}.json`}`));
    return loaded.get(month.id);
  };
  let requestId = 0;
  const loadMonth = async month => {
    const request = ++requestId;
    loading = true;
    $('#loading').hidden = false;
    $('#error').hidden = true;
    for (const id of ['overview', 'detail', 'genre', 'coverage']) $(`#${id}`).hidden = true;
    try {
      const statuses = await qualityData;
      const segments = month.segments || [month];
      const data = month.combined ? mergeMonths(segments, await Promise.all(segments.map(getMonth))) : {tracks: await getMonth(month), days: month.days};
      if (request !== requestId) return;
      monthInfo = {...month, days: data.days};
      tracks = data.tracks;
      quality = statuses ? mergeQuality(segments, statuses, monthInfo.days) : {};
      coverage = chartCoverage(tracks, monthInfo.days, statuses ? quality : null);
      const genres = [...new Set([...loaded.values()].flatMap(data => data.flatMap(genreNames)))].sort(d3.ascending);
      // Extend the domain without reassigning colors already visible in this session.
      genreColors.domain([...new Set([...genreColors.domain(), ...genres])]);
      for (const id of ['start', 'end']) {
        $(`#${id}`).min = isoDate(day(0));
        $(`#${id}`).max = isoDate(day(monthInfo.days - 1));
      }
      $('#start').value = $('#start').min;
      $('#end').value = $('#end').max;
      selected = null; pinned = null; selectedGenre = null; page = 0;
      loading = false;
      $('#loading').hidden = true;
      render();
    } catch (error) {
      if (request !== requestId) return;
      loading = true;
      $('#loading').hidden = true;
      $('#error').hidden = false;
      $('#error').textContent = 'Could not load this period. Choose another period or reload to retry.';
      console.error(error);
    }
  };
  for (const selector of ['#search', '#sort', '#focus-country', '#start', '#end', '#countries']) {
    d3.selectAll(selector).on(selector === '#search' ? 'input' : 'change', () => { page = 0; render(); });
  }
  d3.select('#month').on('change', event => loadMonth(monthChoices.find(m => m.id === event.target.value)));
  d3.select('#reference').on('change', event => { pinned = event.target.value || null; render(); });
  d3.select('#prev').on('click', () => { page--; render(); });
  d3.select('#next').on('click', () => { page++; render(); });
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(render, 150);
  });
  const initial = months.find(month => month.id === 'may-2025') || first;
  $('#month').value = initial.id;
  loadMonth(initial);
}).catch(error => {
  $('#loading').hidden = true;
  for (const id of ['overview', 'detail', 'genre', 'coverage']) $(`#${id}`).hidden = true;
  $('#error').hidden = false;
  $('#error').textContent = 'Could not load the chart data. Serve the project over HTTP and reload to retry.';
  console.error(error);
});
