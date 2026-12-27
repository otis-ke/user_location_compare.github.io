const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let gps = null;      // set when the first box holds the GPS position
let map, layer, trip;

/* The line between the two places is drawn by scrolling. */
function drawTrip() {
  if (!trip) return;
  const box = $('journey').getBoundingClientRect();
  const raw = calm ? 1 : Math.min(1, Math.max(0, -box.top / (box.height - innerHeight)));
  const t = Math.min(1, raw / 0.85);
  const { a, b, metres, line, dot } = trip;
  const p = [a.lat + (b.lat - a.lat) * t, a.lon + (b.lon - a.lon) * t];
  line.setLatLngs([[a.lat, a.lon], p]);
  dot.setLatLng(p);
  $('metres').textContent = distance(metres * t);
}
let queued = false;
addEventListener('scroll', () => {
  if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; drawTrip(); }); }
}, { passive: true });

const part = (p, ...keys) => keys.map((k) => p.address?.[k]).find(Boolean) || '';
const levels = (p) => ({
  Street: part(p, 'road', 'pedestrian', 'footway'),
  Neighbourhood: part(p, 'neighbourhood', 'suburb', 'quarter', 'city_district'),
  Town: part(p, 'city', 'town', 'municipality', 'village'),
  County: part(p, 'county', 'state', 'region'),
  Country: part(p, 'country'),
});
const row = (label, x, y, same) => {
  const tr = document.createElement('tr'), th = document.createElement('th');
  if (same) tr.className = 'same';
  th.scope = 'row'; th.textContent = label; tr.append(th);
  [x, y].forEach((v) => { const td = document.createElement('td'); td.textContent = v || 'Not listed'; tr.append(td); });
  return tr;
};

function show(a, b) {
  const metres = metresBetween(a, b);
  const way = direction(a, b);
  const limit = Number($('limit').value);
  const A = levels(a), B = levels(b);
  const shared = Object.keys(A).filter((k) => A[k] && A[k] === B[k]);
  const slack = a.accuracy || 0;
  const sure = metres <= limit, maybe = !sure && metres <= limit + slack;

  $('answer').textContent = sure ? 'Yes, they match.' : maybe ? 'Possibly. Your GPS is not sure enough.' : `No. They are ${distance(metres)} apart.`;
  $('verdict').style.setProperty('--tone', sure ? '#1f8a3b' : maybe ? '#ff9900' : '#c02626');
  $('why').textContent = [
    sure ? `The two places are ${distance(metres)} apart, inside your ${distance(limit)} limit.` : `Your limit is ${distance(limit)}. The second place is to the ${way.name} of the first.`,
    shared.length ? `Both are in ${A[shared[0]]}${shared[0] === 'Country' ? '' : `, the same ${shared[0].toLowerCase()}`}.` : 'They are not even in the same country.',
    slack ? `Your GPS was accurate to ${distance(slack)}.` : '',
    metres > 300 && metres < 60000 ? `In a straight line that is about ${metres < 7200 ? `${Math.round(metres / 80)} minutes` : `${(metres / 4800).toFixed(1)} hours`} on foot.` : '',
  ].filter(Boolean).join(' ');
  $('rows').replaceChildren(
    ...Object.keys(A).map((k) => row(k, A[k], B[k], A[k] && A[k] === B[k])),
    row('Coordinates', plain(a), plain(b)),
  );
  $('heading').textContent = metres < 1 ? 'the same spot' : `${way.name}, bearing ${Math.round(way.deg)}°`;
  const link = `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lon}&destination=${b.lat},${b.lon}`;
  const text = `${a.display_name}\nand\n${b.display_name}\n${$('answer').textContent} Distance: ${distance(metres)}.\n${link}`;
  $('route').href = link;
  $('whatsapp').href = `https://wa.me/?text=${encodeURIComponent(text)}`;
  $('copy').onclick = (e) => copy(text, e.target);

  $('journey').hidden = $('verdict').hidden = false;
  if (!map) { map = baseMap('map', { scrollWheelZoom: false, dragging: innerWidth > 760, center: [0, 37], zoom: 5 }); layer = L.layerGroup().addTo(map); }
  map.invalidateSize();
  layer.clearLayers();
  L.marker([a.lat, a.lon], { icon: pin('#633eb9'), alt: 'First place' }).addTo(layer);
  L.marker([b.lat, b.lon], { icon: pin('#d96f00'), alt: 'Second place' }).addTo(layer);
  L.circle([a.lat, a.lon], { radius: limit, color: '#633eb9', weight: 1, fillOpacity: 0.1 }).addTo(layer);
  L.polyline([[a.lat, a.lon], [b.lat, b.lon]], { color: '#633eb9', weight: 3, dashArray: '2 9', opacity: 0.6 }).addTo(layer);
  const line = L.polyline([], { color: '#633eb9', weight: 8 }).addTo(layer);
  const dot = L.circleMarker([a.lat, a.lon], { radius: 10, color: '#1f1140', weight: 3, fillColor: '#ffff00', fillOpacity: 1 }).addTo(layer);
  map.fitBounds([[a.lat, a.lon], [b.lat, b.lon]], { paddingTopLeft: [50, 90], paddingBottomRight: [50, innerHeight * 0.36], maxZoom: 17, animate: false });
  trip = { a, b, metres, line, dot };
  drawTrip();
  $('journey').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
}

const slim = ({ lat, lon, display_name, address, accuracy }) => ({ lat, lon, display_name, address, accuracy });
async function busy(message, work) {
  const go = document.querySelector('.go');
  go.disabled = $('gps').disabled = true; $('status').textContent = message;
  try { await work(); $('status').textContent = ''; } catch (e) { $('status').textContent = e instanceof TypeError ? 'You seem to be offline. Check your connection and try again.' : e.message; }
  go.disabled = $('gps').disabled = false;
}
$('gps').addEventListener('click', () => busy('Finding you', async () => {
  const p = await locate();
  gps = { ...(await addressAt(p.lat, p.lon)), ...p };
  $('a').value = gps.display_name;
}));
$('swap').addEventListener('click', () => { [$('a').value, $('b').value] = [$('b').value, $('a').value]; });
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  busy('Comparing', async () => {
    const get = (v) => (gps && v === gps.display_name ? gps : findPlace(v));
    const a = await get($('a').value.trim());
    const b = await get($('b').value.trim());
    show(a, b);
    past = [{ a: slim(a), b: slim(b), at: Date.now() }, ...past].slice(0, 8);
    drawPast();
  });
});

/* Earlier checks stay on this device */
let past = store.read('compare-location');
function drawPast() {
  store.write('compare-location', past);
  const short = (p) => p.display_name.split(',').slice(0, 2).join(',');
  $('list').replaceChildren(...past.map((c) => {
    const li = document.createElement('li'), btn = document.createElement('button'), n = document.createElement('b'), d = document.createElement('span');
    btn.type = 'button'; n.textContent = `${short(c.a)} and ${short(c.b)}`; d.textContent = distance(metresBetween(c.a, c.b));
    btn.append(n, d); btn.onclick = () => show(c.a, c.b); li.append(btn); return li;
  }));
  if (!past.length) { const li = document.createElement('li'); li.style.padding = '.9rem 0'; li.textContent = 'Your checks will be listed here, on this device only.'; $('list').append(li); }
  $('clear').hidden = !past.length;
}
$('clear').addEventListener('click', () => { past = []; drawPast(); });
drawPast();

const night = localStorage.getItem('compare-night');
$('dark').checked = night ? night === '1' : matchMedia('(prefers-color-scheme: dark)').matches;
const paint = () => document.body.classList.toggle('night', $('dark').checked);
$('dark').addEventListener('change', () => { paint(); localStorage.setItem('compare-night', $('dark').checked ? '1' : '0'); });
paint();
