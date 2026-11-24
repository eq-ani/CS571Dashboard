const markets = {US: 'United States', BR: 'Brazil', JP: 'Japan'};
const colors = {US: '#235cbd', BR: '#14755b', JP: '#a13468'};
const featured = ['7so0lgd0zP2Sbgs2d7a1SZ', '2RkZ5LkEzeHGRsmDqKwmaJ',
  '4wJ5Qq0jBN4ajy7ouZIV1c', '3huSUfmhUr4entz2S0G31O', '3M4HJl7D77l86gL1QXGJHG'];
let monthInfo = {id: 'may-2025', label: 'May 2025', year: 2025, month: 5, days: 31};
const day = d => new Date(Date.UTC(monthInfo.year, monthInfo.month - 1, d + 1));
const dateLabel = d3.utcFormat('%b %d');
const $ = selector => document.querySelector(selector);
const pageSize = 5;
let tracks, selected, pinned, page = 0;
const chartRank = (track, market, i) => track.ranks[market]?.[i] ?? null;

function range() {
  const start = Number($('#start').value.slice(-2)) - 1;
  const end = Number($('#end').value.slice(-2)) - 1;
  return start >= 0 && end < monthInfo.days && start <= end ? d3.range(start, end + 1) : [];
}

function render() {
  const days = range();
  const countries = [...document.querySelectorAll('.filters input:checked')].map(el => el.value);
  const error = $('#error');
  error.hidden = Boolean(days.length && countries.length);
  error.textContent = !days.length ? `Choose a valid date range in ${monthInfo.label}.` : 'Select at least one country.';
  $('#overview').hidden = !error.hidden;
  $('#detail').hidden = true;
  if (!error.hidden) return;

  const count = (track, country) => d3.sum(days, i => Number(chartRank(track, country, i) !== null));
  const query = $('#search').value.trim().toLowerCase();
  const rows = tracks.map(track => {
    const counts = countries.map(country => count(track, country));
    return {track, counts, total: d3.sum(counts), reach: counts.filter(Boolean).length};
  }).filter(d => d.reach && `${d.track.name} ${d.track.artist}`.toLowerCase().includes(query));
  const featuredOrder = row => featured.includes(row.track.id) ? featured.indexOf(row.track.id) : Infinity;
  const sort = $('#sort').value;
  rows.sort((a, b) => (sort === 'examples' ? featuredOrder(a) - featuredOrder(b) :
    sort === 'reach' ? b.reach - a.reach : b.total - a.total) ||
    b.total - a.total || d3.ascending(a.track.name, b.track.name));
  page = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
  const fill = d3.scaleSequential([0, days.length], d3.interpolateBuGn);
  d3.select('#heatmap thead').selectAll('tr').data([null]).join('tr').selectAll('th')
    .data(['Song / artist', ...countries.map(c => markets[c])]).join('th').attr('scope', 'col').text(d => d);
  const tr = d3.select('#heatmap tbody').selectAll('tr').data(visible, d => d.track.id).join('tr');
  const buttons = tr.selectAll('th').data(d => [d.track]).join('th').attr('scope', 'row')
    .selectAll('button').data(d => [d]).join('button').attr('class', 'song')
    .attr('aria-pressed', d => String(selected === d.id))
    .on('click', (_, d) => { selected = d.id; if (pinned === selected) pinned = null; render(); });
  buttons.selectAll('span').data(d => [d.name]).join('span').text(d => d);
  buttons.selectAll('small').data(d => [d.artist]).join('small').text(d => d);
  tr.selectAll('td').data(d => d.counts).join('td')
    .style('background', fill).style('color', d => d / days.length > .62 ? 'white' : '#152826')
    .text(d => d);
  $('#match-count').textContent = rows.length ? `${page * pageSize + 1}–${page * pageSize + visible.length} of ${rows.length} songs` : 'No matching songs';
  $('#prev').disabled = page === 0;
  $('#next').disabled = (page + 1) * pageSize >= rows.length;
  const legend = d3.select('#legend');
  legend.selectAll('*').remove();
  legend.append('span').text('Days in top 50 · 0');
  legend.selectAll('.swatch').data(d3.range(6)).join('span').attr('class', 'swatch')
    .attr('aria-hidden', 'true').style('background', d => fill(days.length * d / 5));
  legend.append('span').text(days.length);

  if (selected) renderDetail(days, countries, count);
  renderGenre(days, countries);
}

function genreNames(track) {
  if (Array.isArray(track.genres)) return track.genres.filter(Boolean);
  if (typeof track.genre === 'string' && track.genre) return [track.genre];
  return [];
}

function renderGenre(days, countries) {
  const genreMap = d3.rollups(tracks, tracksForGenre => tracksForGenre, track => genreNames(track)[0])
    .filter(([genre]) => genre);
  const data = genreMap.map(([genre, genreTracks]) => ({
    genre,
    values: days.map(i => ({
      i,
      score: d3.sum(genreTracks, track => d3.sum(countries, country => {
        const rank = chartRank(track, country, i);
        return rank ? (51 - rank) / 50 : 0;
      }))
    }))
  })).sort((a, b) => d3.descending(d3.sum(a.values, d => d.score), d3.sum(b.values, d => d.score))).slice(0, 8);

  const key = d3.select('#genre-key').selectAll('span.genre-key').data(data, d => d.genre).join('span').attr('class', 'genre-key');
  key.each(function(d, i) {
    d3.select(this).selectAll('i').data([d]).join('i').attr('class', 'key-line')
      .style('background', d3.schemeTableau10[i % 10]);
  });
  key.selectAll('span.genre-label').data(d => [d.genre]).join('span').attr('class', 'genre-label').text(d => d);

  const plot = d3.select('#genre-plot');
  plot.selectAll('*').remove();
  if (!genreMap.length) {
    plot.append('p').attr('class', 'footnote').text('Genre metadata is not available in the loaded extract. Rebuild the data from a CSV containing genre or artist-genre fields.');
    return;
  }
  const w = 958, h = 260, left = 52, right = 32, top = 13, bottom = 28;
  const svg = plot.append('svg').attr('viewBox', [0, 0, w, h]).attr('role', 'img')
    .attr('aria-label', `Genre popularity in selected countries during ${monthInfo.label}`);
  const x = d3.scaleUtc([day(days[0]), day(days.at(-1))], [left, w - right]);
  const y = d3.scaleLinear([0, d3.max(data, d => d3.max(d.values, v => v.score)) || 1], [h - bottom, top]).nice();
  svg.append('g').attr('transform', `translate(${left},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(d3.format('.1f')).tickSize(-(w - left - right)))
    .call(g => g.select('.domain').remove()).call(g => g.selectAll('line').attr('stroke', '#dbe7e4'));
  svg.append('text').attr('transform', 'rotate(-90)').attr('x', -(top + (h - bottom - top) / 2)).attr('y', 14)
    .attr('text-anchor', 'middle').attr('class', 'axis-label').text('Weighted popularity');
  svg.append('g').attr('transform', `translate(0,${h - bottom})`).call(d3.axisBottom(x).tickValues(days.length > 10 ? days.filter((_, i) => i % 5 === 0).map(day) : days.map(day)).tickFormat(dateLabel));
  svg.append('text').attr('x', left + (w - left - right) / 2).attr('y', h - 2)
    .attr('text-anchor', 'middle').attr('class', 'axis-label').text('Date');
  const line = d3.line().x(d => x(day(d.i))).y(d => y(d.score));
  svg.selectAll('.genre-series').data(data, d => d.genre).join('path').attr('class', 'genre-series').attr('fill', 'none')
    .attr('stroke', (d, i) => d3.schemeTableau10[i % 10]).attr('stroke-width', 2.2).attr('d', d => line(d.values));
  svg.selectAll('circle').data(data.flatMap((d, i) => d.values.map(v => ({...v, genre: d.genre, color: d3.schemeTableau10[i % 10]}))))
    .join('circle').attr('cx', d => x(day(d.i))).attr('cy', d => y(d.score)).attr('r', 2)
    .attr('fill', d => d.color).append('title').text(d => `${d.genre}, ${dateLabel(day(d.i))}: ${d.score.toFixed(1)} weighted chart score`);
}

function renderDetail(days, countries, count) {
  $('#detail').hidden = false;
  $('#detail-period').textContent = `${dateLabel(day(days[0]))}–${dateLabel(day(days.at(-1)))} 2025 · Daily top 50`;
  const candidates = tracks.filter(t => t.id !== selected).sort((a, b) => d3.ascending(a.name, b.name));
  d3.select('#reference').selectAll('option').data([{id: '', name: 'None'}, ...candidates], d => d.id).join('option')
    .attr('value', d => d.id).text(d => d.artist ? `${d.name} — ${d.artist}` : d.name);
  $('#reference').value = pinned ?? '';
  const key = d3.select('#series-key').selectAll('span.market').data(countries, d => d).join('span').attr('class', 'market').text(c => markets[c]);
  key.insert('i', ':first-child').attr('class', 'key-line').style('background', c => colors[c]);
  const panels = d3.select('#rank-plots').selectAll('.rank-panel')
    .data([selected, pinned].filter(Boolean).map(id => tracks.find(t => t.id === id)), d => d.id)
    .join('div').attr('class', 'rank-panel');
  panels.each(function(track) {
    const panel = d3.select(this);
    panel.selectAll('*').remove();
    panel.append('h3').text(`${track.name} — ${track.artist}`);
    panel.append('p').text(countries.map(c => `${markets[c]}: ${count(track, c)}/${days.length} chart days`).join('   ·   '));
    const w = 958, h = 153, left = 52, right = 32, top = 13, bottom = 27;
    const svg = panel.append('svg').attr('viewBox', [0, 0, w, h]).attr('role', 'img')
      .attr('aria-label', `Daily chart ranks for ${track.name}. Rank 1 is at the top.`);
    const x = d3.scaleUtc([day(days[0]), day(days.at(-1))], [left, w - right]);
    const y = d3.scaleLinear([1, 50], [top, h - bottom]);
    const ranks = [1, 10, 20, 30, 40, 50];
    svg.append('g').attr('transform', `translate(${left},0)`).call(d3.axisLeft(y).tickValues(ranks).tickSize(-(w - left - right)))
      .call(g => g.select('.domain').remove()).call(g => g.selectAll('line').attr('stroke', '#dbe7e4'));
    const ticks = days.length > 9 ? days.filter((_, i) => i % 5 === 0) : days;
    svg.append('g').attr('transform', `translate(0,${h - bottom})`).call(d3.axisBottom(x).tickValues(ticks.map(day)).tickFormat(dateLabel));
    const data = countries.map(c => ({c, values: days.map(i => ({i, rank: chartRank(track, c, i)}))}));
    const line = d3.line().defined(d => d.rank !== null).x(d => x(day(d.i))).y(d => y(d.rank));
    svg.selectAll('.series').data(data).join('path').attr('class', 'series').attr('fill', 'none')
      .attr('stroke', d => colors[d.c]).attr('stroke-width', 2).attr('d', d => line(d.values));
    svg.selectAll('circle').data(data.flatMap(({c, values}) => values.filter(d => d.rank !== null).map(d => ({...d, c}))))
      .join('circle').attr('cx', d => x(day(d.i))).attr('cy', d => y(d.rank)).attr('r', 2.5)
      .attr('fill', d => colors[d.c]).append('title').text(d => `${markets[d.c]}, ${dateLabel(day(d.i))}: #${d.rank}`);
    if (track.id === featured[0] && countries.includes('US') && days.includes(15) && days.includes(16)) {
      svg.append('text').attr('x', x(day(16))).attr('y', y(31) + 14).attr('text-anchor', 'middle')
        .attr('fill', colors.US).attr('font-size', 10).attr('font-weight', 'bold').text('May 16–17: #9 → #31');
    }
  });
}

Promise.all([d3.json('./data/manifest.json'), d3.json('./data/may-2025.json')]).then(([manifest, mayData]) => {
  const months = manifest?.months?.length ? manifest.months : [{id:'may-2025', label:'May 2025', year:2025, month:5, days:31}];
  d3.select('#month').selectAll('option').data(months, d => d?.id).join('option').attr('value', d => d.id).text(d => d.label);
  const loaded = new Map([['may-2025', mayData]]);
  const loadMonth = month => {
    monthInfo = month;
    $('#start').min = `${month.year}-${String(month.month).padStart(2, '0')}-01`;
    $('#start').max = `${month.year}-${String(month.month).padStart(2, '0')}-${month.days}`;
    $('#end').min = $('#start').min;
    $('#end').max = $('#start').max;
    $('#start').value = $('#start').min;
    $('#end').value = $('#end').max;
    if (loaded.has(month.id)) { tracks = loaded.get(month.id); selected = null; pinned = null; page = 0; render(); }
    else d3.json(`./data/${month.id}.json`).then(data => { loaded.set(month.id, data); tracks = data; selected = null; pinned = null; page = 0; render(); });
  };
  monthInfo = months[0];
  tracks = mayData;
  for (const selector of ['#search', '#sort', '#start', '#end', '.filters input[type=checkbox]']) {
    d3.selectAll(selector).on(selector === '#search' ? 'input' : 'change', () => { page = 0; render(); });
  }
  d3.select('#month').on('change', event => loadMonth(months.find(m => m.id === event.target.value)));
  d3.select('#reference').on('change', event => { pinned = event.target.value || null; render(); });
  d3.select('#prev').on('click', () => { page--; render(); });
  d3.select('#next').on('click', () => { page++; render(); });
  loadMonth(monthInfo);
}).catch(error => {
  $('#error').hidden = false;
  $('#error').textContent = 'Could not load the chart data. Open this page from a local web server.';
  console.error(error);
});
