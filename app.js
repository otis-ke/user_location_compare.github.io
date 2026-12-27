import { createGlobe, stars, roads, clock, photosNear, still, picture, brush, send } from './globe.js';

const $ = (id) => document.getElementById(id);
const wide = () => innerWidth > 760;
const PURPLE = '#633eb9', ORANGE = '#d96f00';
const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
// Halfway on the map, so the line, the dot and the camera all follow the same path.
const toMap = (lat) => Math.asinh(Math.tan((lat * Math.PI) / 180)), toLat = (y) => (Math.atan(Math.sinh(y)) * 180) / Math.PI;
const wrap = (d) => ((d + 540) % 360) - 180;
let gps = null;      // set when the first box holds the GPS position
let trip = null, pins = [], busyNow = false, flying = false;

const exploring = () => document.body.classList.contains('explore');
const sky = stars($('stars'));
const globe = createGlobe('map', {
  colour: PURPLE, start: [30, 5], onMove: sky,
  room: () => (exploring() ? {} : trip ? { bottom: wide() ? 120 : innerHeight * 0.24, top: 60 } : wide() ? { left: innerWidth * 0.5, top: 60 } : { bottom: innerHeight * 0.6, top: 50 }),
});
sky(); globe.spin();
window.globe = globe;

/* Scrolling flies the camera from the first place to the second. */
function drawTrip() {
  if (!trip || exploring()) return;
  const box = $('journey').getBoundingClientRect();
  const raw = clamp(-box.top / (box.height - innerHeight));
  if (box.bottom < -50) return;
  const { a, b, metres, high, turn, lon } = trip;
  const t = globe.calm ? raw : smooth(clamp((raw - 0.12) / 0.7)), up = Math.sin(t * Math.PI) ** 0.75;
  const at = { lat: toLat(mix(toMap(a.lat), toMap(b.lat), t)), lon: a.lon + lon * t };
  const close = metres < 400 ? 17.6 : 16.8;
  globe.aim({ ...at, zoom: mix(close, Math.min(high, close), up), pitch: 55 * (1 - up), bearing: turn * (1 - up) }, 0.16);
  globe.line('done', t > 0.004 ? [a, at] : null, { colour: PURPLE, width: 7 });
  trip.dot.move(at);
  $('metres').textContent = distance(metres * t);
  const [k, name] = t < 0.06 ? ['First place', trip.nameA] : t > 0.94 ? ['Second place', trip.nameB] : ['', ''];
  $('stop').firstElementChild.textContent = k; $('stop').lastElementChild.textContent = name;
}
let queued = false;
addEventListener('scroll', () => {
  if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; document.body.classList.toggle('down', scrollY > innerHeight * 0.2); if (!flying) drawTrip(); }); }
}, { passive: true });

const part = (p, ...keys) => keys.map((k) => p.address?.[k]).find(Boolean) || '';
const levels = (p) => ({
  Street: part(p, 'road', 'pedestrian', 'footway'),
  Neighbourhood: part(p, 'neighbourhood', 'suburb', 'quarter', 'city_district'),
  Town: part(p, 'city', 'town', 'municipality', 'village'),
  County: part(p, 'county', 'state', 'region'),
  Country: part(p, 'country'),
});
const short = (p) => p.display_name.split(',').slice(0, 2).join(',');
const first = (p) => p.title || p.display_name.split(',')[0];
const row = (label, x, y, same) => {
  const tr = make('tr', { className: same ? 'same' : '' }, make('th', { scope: 'row', textContent: label }));
  [x, y].forEach((v) => tr.append(make('td', { textContent: v || 'Not listed' })));
  return tr;
};

async function show(a, b) {
  const metres = metresBetween(a, b), way = direction(a, b), limit = Number($('limit').value);
  const A = levels(a), B = levels(b), shared = Object.keys(A).filter((k) => A[k] && A[k] === B[k]), slack = a.accuracy || 0;
  const sure = metres <= limit, maybe = !sure && metres <= limit + slack;

  $('answer').textContent = sure ? 'Yes, they match.' : maybe ? 'Possibly. Your GPS is not sure enough.' : `No. They are ${distance(metres)} apart.`;
  $('verdict').style.setProperty('--tone', sure ? '#1f8a3b' : maybe ? '#ff9900' : '#c02626');
  $('why').textContent = [
    sure ? `The two places are ${distance(metres)} apart, inside your ${distance(limit)} limit.` : `Your limit is ${distance(limit)}. The second place is to the ${way.name} of the first.`,
    shared.length ? `Both are in ${A[shared[0]]}${shared[0] === 'Country' ? '' : `, the same ${shared[0].toLowerCase()}`}.` : 'They are not even in the same country.',
    slack ? `Your GPS was accurate to ${distance(slack)}.` : '',
  ].filter(Boolean).join(' ');
  $('rows').replaceChildren(...Object.keys(A).map((k) => row(k, A[k], B[k], A[k] && A[k] === B[k])), row('Coordinates', plain(a), plain(b)));
  $('heading').textContent = metres < 1 ? 'the same spot' : `${way.name}, bearing ${Math.round(way.deg)}°`;

  pins.forEach((p) => p.remove());
  $('journey').hidden = $('verdict').hidden = $('road').hidden = false;
  trip = { a, b, metres, nameA: first(a), nameB: first(b), turn: metres > 30 ? wrap(way.deg) * 0.35 : -20, lon: wrap(b.lon - a.lon) };
  globe.pad();
  trip.high = globe.fit([a, b])?.zoom ?? 5;
  if (Math.abs(trip.lon) > 90) trip.high = Math.min(trip.high, 1.4);
  trip.dot = globe.pin(a, { colour: '#1f1140' });
  pins = [trip.dot, globe.pin(a, { letter: 'A' }), globe.pin(b, { colour: ORANGE, letter: 'B' })];
  globe.ring('limit', a, limit); globe.line('done', null);
  globe.line('all', Math.abs(trip.lon) > 90 ? null : [a, b], { colour: '#fff', width: 3, dash: [1, 2.5] });
  $('send').disabled = true; $('send-status').textContent = '';
  sides(a, b); findWay('car');

  // Land on the first place, then hand the camera to the scroll.
  flying = true;
  $('journey').scrollIntoView({ behavior: globe.calm ? 'auto' : 'smooth' });
  $('metres').textContent = distance(0); $('stop').firstElementChild.textContent = 'First place'; $('stop').lastElementChild.textContent = trip.nameA;
  const mine = trip;
  await globe.land(a, { zoom: metres < 400 ? 17.6 : 16.8, pitch: 55, bearing: trip.turn });
  if (trip === mine) { flying = false; if (scrollY > $('journey').offsetTop + 40) drawTrip(); }
}

/* Both places from above, with photographs people have taken there */
let pairRun = 0;
function sides(a, b) {
  const mine = ++pairRun;
  $('pair').replaceChildren(...[[a, 'A', 'First place'], [b, 'B', 'Second place']].map(([p, letter, label]) => {
    const v = still([p], 900, 640, { least: 320 }), box = make('figure'), strip = make('ul');
    const shot = make('div', { className: 'shot' }, make('img', { src: v.src, alt: `${first(p)} from above`, width: 900, height: 640, loading: 'lazy' }), make('b', { textContent: letter }));
    shot.style.setProperty('--c', letter === 'A' ? PURPLE : ORANGE);
    const go = make('a', { href: wayLink(null, p), target: '_blank', rel: 'noopener', textContent: 'Directions to here' });
    box.append(shot, make('figcaption', {}, make('span', { textContent: label }), make('strong', { textContent: first(p) }), make('span', { textContent: p.display_name }), go), strip);
    photosNear(p, 4).then(({ list }) => {
      if (mine !== pairRun) return;
      strip.replaceChildren(...list.map((x) => make('li', {}, make('a', { href: x.page, target: '_blank', rel: 'noopener', title: `${x.title}. Photo: ${x.by}, ${x.licence}` }, make('img', { src: x.src, alt: x.title, loading: 'lazy' })))));
      if (list.length) box.append(make('small', { textContent: `Photos nearby: ${[...new Set(list.map((x) => `${x.by} (${x.licence})`))].join(', ')}, Wikimedia Commons` }));
    }).catch(() => { /* the view from above is enough */ });
    return box;
  }));
}

/* By road */
let roadRun = 0;
async function findWay(how) {
  const mine = ++roadRun, { a, b } = trip;
  document.querySelectorAll('[data-how]').forEach((x) => x.setAttribute('aria-pressed', x.dataset.how === how));
  $('steps').replaceChildren(); $('road-time').textContent = $('road-far').textContent = ''; $('road-status').textContent = 'Finding the road';
  $('route').href = wayLink(a, b, { car: 'driving', bike: 'bicycling', foot: 'walking' }[how]);
  trip.road = null;
  let line = [a, b];
  try {
    const r = await roads(a, b, how);
    if (mine !== roadRun) return;
    trip.road = { ...r, how }; line = r.points;
    $('road-time').textContent = clock(r.seconds);
    const extra = r.metres - trip.metres;
    $('road-far').textContent = `${distance(r.metres)} ${{ car: 'by road', bike: 'by bicycle', foot: 'on foot' }[how]}${extra > 100 ? `, ${distance(extra)} more than a straight line` : ''}.`;
    $('road-status').textContent = '';
    $('steps').replaceChildren(...r.steps.map((s) => make('li', {}, make('span', { textContent: s.text }), make('b', { textContent: s.metres ? distance(s.metres) : '' }))));
  } catch (e) { if (mine !== roadRun) return; $('road-status').textContent = e instanceof TypeError ? 'You seem to be offline.' : e.message; }
  try {
    const v = still(line, 1200, 1200, { margin: 1.35 }), img = await picture(v.src);
    if (mine !== roadRun) return;
    const c = brush(1200, 1200); c.cover(img, 0, 0, 1200, 1200);
    if (trip.road) c.path(line.map(v.at), PURPLE, 12); else c.path([v.at(a), v.at(b)], PURPLE, 8, [6, 26]);
    c.pin(...v.at(a), PURPLE, 'A', 2.2); c.pin(...v.at(b), ORANGE, 'B', 2.2);
    $('road-map').getContext('2d').drawImage(c.canvas, 0, 0);
  } catch { /* the words are enough */ }
  if (mine === roadRun) prepare();
}
$('how').addEventListener('click', (e) => { const b = e.target.closest('[data-how]'); if (b && trip) findWay(b.dataset.how); });

/* Sharing */
let ownPhoto = null, card = null, cardRun = 0;
const pageLink = () => `${location.origin}${location.pathname}?${new URLSearchParams({ a: `${trip.a.lat.toFixed(6)},${trip.a.lon.toFixed(6)}`, b: `${trip.b.lat.toFixed(6)},${trip.b.lon.toFixed(6)}` })}`;
const words = () => {
  const { a, b, metres, road } = trip;
  return `A: ${a.display_name}\nB: ${b.display_name}\n\n${$('answer').textContent} Straight line: ${distance(metres)}.${road ? ` ${{ car: 'By road', bike: 'By bicycle', foot: 'On foot' }[road.how]}: ${distance(road.metres)}, about ${clock(road.seconds)}.` : ''}\n\nFly between them: ${pageLink()}\nDirections: ${wayLink(a, b)}`;
};
async function resultCard() {
  const { a, b, metres, road } = trip, h = ownPhoto ? 400 : 480, c = brush(1080, 1350), { g } = c;
  const va = still([a], 536, h, { least: 260 }), vb = still([b], 536, h, { least: 260 }), line = road?.points || [a, b];
  const vr = still(line, 1080, 480, { margin: 1.5 });
  const [ia, ib, ir] = await Promise.all([picture(va.src), picture(vb.src), ownPhoto || picture(vr.src), document.fonts.load('700 40px Figtree')]);
  g.fillStyle = PURPLE; g.fillRect(0, 0, 1080, 1350);
  c.cover(ia, 0, 0, 536, h); c.cover(ib, 544, 0, 536, h); c.pin(...va.at(a), PURPLE, 'A', 2); c.pin(544 + vb.at(b)[0], vb.at(b)[1], ORANGE, 'B', 2);
  const top = h + 8, rh = 480;
  c.cover(ir, 0, top, 1080, rh);
  if (!ownPhoto) {
    const m = (p) => { const [x, y] = vr.at(p); return [x, y + top]; };
    c.path(line.map(m), PURPLE, 10, road ? [] : [4, 24]); c.pin(...m(a), PURPLE, 'A', 1.5); c.pin(...m(b), ORANGE, 'B', 1.5);
  }
  c.write('Satellite: Esri, Maxar. Roads: OpenStreetMap', 24, h - 40, 900, 20, { lines: 1 });
  let y = c.write(metres < 1 ? 'The same spot' : `${distance(metres)} apart`, 56, top + rh + 20, 968, 96, { weight: 900, lines: 1, colour: '#ffff00' });
  if (road) y = c.write(`${distance(road.metres)} and ${clock(road.seconds)} ${{ car: 'by road', bike: 'by bicycle', foot: 'on foot' }[road.how]}`, 56, y, 968, 38, { lines: 1 });
  y = c.write(`A  ${short(a)}`, 56, y + 6, 968, 34, { lines: 1 }); c.write(`B  ${short(b)}`, 56, y, 968, 34, { lines: 1 });
  return c.file('two-places.jpg');
}
// The picture is ready before the tap, because phones only open the share sheet straight after one.
async function prepare() {
  const mine = ++cardRun, b = $('send');
  b.disabled = true; b.textContent = 'Making the picture';
  try { const f = await resultCard(); if (mine !== cardRun) return; card = f; b.disabled = false; } catch (x) { if (mine !== cardRun) return; $('send-status').textContent = x.message; }
  b.textContent = 'Send picture and directions';
}
$('send').addEventListener('click', async () => { $('send-status').textContent = await send(card, words()); });
$('photo').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { ownPhoto = await picture(URL.createObjectURL(f)); $('photo-label').textContent = 'Your photo is in. Change it'; prepare(); } catch { $('send-status').textContent = 'That photo could not be opened. Try a JPG or PNG.'; }
});
$('whatsapp').addEventListener('click', (e) => { e.currentTarget.href = `https://wa.me/?text=${encodeURIComponent(words())}`; });
$('copy').addEventListener('click', (e) => copy(words(), e.target));
$('copy-link').addEventListener('click', (e) => copy(pageLink(), e.target));

const slim = ({ lat, lon, display_name, address, accuracy, name }) => ({ lat, lon, display_name, address, accuracy, title: name || undefined });
const again = (p) => ({ ...p });
async function busy(message, work) {
  if (busyNow) return;
  busyNow = true;
  const go = document.querySelector('.go');
  go.disabled = $('gps').disabled = true; $('status').textContent = message;
  try { await work(); $('status').textContent = ''; } catch (e) { $('status').textContent = e instanceof TypeError ? 'You seem to be offline. Check your connection and try again.' : e.message; }
  go.disabled = $('gps').disabled = false; busyNow = false;
}
$('gps').addEventListener('click', () => busy('Finding you', async () => {
  const p = await locate((x) => { $('status').textContent = `Found you to within ${distance(x.accuracy)}. Getting closer`; });
  if (!trip) globe.land(p, { zoom: 16.8 });
  gps = { ...(await addressAt(p.lat, p.lon)), ...p };
  $('a').value = gps.display_name;
  if (trip) return;
  pins.forEach((x) => x.remove()); pins = [globe.pin(p, { letter: 'A', pulse: true })];
  $('hint').hidden = false; $('hint').textContent = `Accurate to ${distance(p.accuracy)}. If the pin is off, drag it to your exact spot.`;
  pins[0].drag((q) => busy('Reading the address', async () => {
    gps = { ...(await addressAt(q.lat, q.lon).catch(() => ({ display_name: plain(q), address: {} }))), ...q };
    $('a').value = gps.display_name; $('hint').textContent = 'Using the spot you picked.';
  }));
}));
$('swap').addEventListener('click', () => { [$('a').value, $('b').value] = [$('b').value, $('a').value]; });
function compare(a, b) {
  past = [{ a: slim(a), b: slim(b), at: Date.now() }, ...past].slice(0, 8);
  drawPast(); show(slim(a), slim(b));
}
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  busy('Comparing', async () => {
    const get = (v) => (gps && v === gps.display_name ? gps : findPlace(v));
    const a = await get($('a').value.trim()), b = await get($('b').value.trim());
    compare(a, b);
  });
});

/* Earlier checks stay on this device */
let past = store.read('compare-location');
function drawPast() {
  store.write('compare-location', past);
  $('list').replaceChildren(...past.map((c) => {
    const btn = make('button', { type: 'button' }, make('b', { textContent: `${short(c.a)} and ${short(c.b)}` }), make('span', { textContent: distance(metresBetween(c.a, c.b)) }));
    btn.onclick = () => show(again(c.a), again(c.b)); return make('li', {}, btn);
  }));
  if (!past.length) $('list').append(make('li', { className: 'none', textContent: 'Your checks will be listed here, on this device only.' }));
  $('clear').hidden = !past.length;
}
$('clear').addEventListener('click', () => { past = []; drawPast(); });
drawPast();

const night = localStorage.getItem('compare-night');
$('dark').checked = night ? night === '1' : matchMedia('(prefers-color-scheme: dark)').matches;
const paint = () => document.body.classList.toggle('night', $('dark').checked);
$('dark').addEventListener('change', () => { paint(); localStorage.setItem('compare-night', $('dark').checked ? '1' : '0'); });
paint();

$('view').addEventListener('click', (e) => { const on = e.target.getAttribute('aria-pressed') !== 'true'; e.target.setAttribute('aria-pressed', on); e.target.textContent = on ? 'Satellite' : 'Streets'; globe.mode(on ? 'streets' : 'satellite'); });
$('explore').addEventListener('click', (e) => {
  const on = document.body.classList.toggle('explore');
  e.target.textContent = on ? 'Close map' : 'Explore map'; e.target.setAttribute('aria-pressed', on);
  globe.explore(on); if (!on) { if (trip) drawTrip(); else if (!pins.length) globe.spin(); }
});

/* Opened from a link someone shared */
const q = new URLSearchParams(location.search), point = (k) => { const [lat, lon] = (q.get(k) || '').split(',').map(Number); return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null; };
if (point('a') && point('b')) {
  $('title').textContent = 'Someone sent you two places.';
  setTimeout(() => busy('Finding both places', async () => {
    const [a, b] = [point('a'), point('b')];
    const name = async (p) => ({ ...(await addressAt(p.lat, p.lon).catch(() => ({ display_name: plain(p), address: {} }))), ...p });
    const A = await name(a), B = await name(b);
    $('a').value = A.display_name; $('b').value = B.display_name; gps = null; compare(A, B);
  }), 600);
}

// A tap that came before this file had loaded still counts.
$('form').onsubmit = null; $('gps').onclick = null;
if ($('gps').dataset.early) $('gps').click();
