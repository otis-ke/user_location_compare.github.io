// The globe: satellite pictures of the whole earth, a camera that spins, turns and lands,
// roads for directions, photographs nearby and the picture used for sharing.
// Get Location and Compare Location use the same file.
import { Map as GlMap, Marker, LngLatBounds } from './vendor/maplibre-gl.mjs';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';
const CREDIT = 'Satellite: Esri, Maxar, Earthstar Geographics';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const mix = (a, b, t) => a + (b - a) * t;
const wrap = (d) => ((d + 540) % 360) - 180;

const SPACE = {
  version: 8,
  projection: { type: 'globe' },
  sky: { 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 0.9, 5, 0.9, 7, 0] },
  light: { anchor: 'map', position: [1.5, 90, 80] },
  sources: { satellite: { type: 'raster', tiles: [`${ESRI}/tile/{z}/{y}/{x}`], tileSize: 256, maxzoom: 18, attribution: CREDIT } },
  layers: [{ id: 'under', type: 'background', paint: { 'background-color': '#1c3a4a' } }, { id: 'satellite', type: 'raster', source: 'satellite', paint: { 'raster-fade-duration': 200 } }],
};
const LIGHT = { 'text-color': '#fff', 'text-halo-color': 'rgba(12,4,28,.85)', 'text-halo-width': 1.6, 'text-halo-blur': 0.4 };

export const pinShape = (colour, letter = '') => `<svg viewBox="0 0 38 48" width="38" height="48" aria-hidden="true"><path d="M19 1.500A17 17 0 0 0 2 18.500C2 31 19 46 19 46s17-15 17-27.500a17 17 0 0 0-17-17z" fill="${colour}" stroke="#fff" stroke-width="2.500"/>${letter ? `<text x="19" y="24.500" text-anchor="middle" font-size="17" font-weight="800" fill="#fff" font-family="Figtree,sans-serif">${letter}</text>` : '<circle cx="19" cy="18.500" r="6" fill="#fff"/>'}</svg>`;

// Streets and place names arrive after the globe is already turning. Without them the satellite pictures still work.
async function addStreets(map, ready) {
  const streets = await (await fetch('https://tiles.openfreemap.org/styles/liberty')).json();
  await ready;
  map.setGlyphs(streets.glyphs); map.setSprite(streets.sprite);
  Object.entries(streets.sources).forEach(([k, v]) => map.addSource(k, v));
  const own = map.getStyle().layers.find((l) => /^(route|path|sure|limit|done|all)-/.test(l.id))?.id;
  streets.layers.forEach((l) => {
    const label = l.type === 'symbol' && !/one_way|shield|poi/.test(l.id);
    map.addLayer({
      ...l, ...(l.type === 'symbol' ? { minzoom: Math.max(l.minzoom || 0, 2.6) } : {}),
      metadata: { only: label ? null : 'streets', dark: l.paint },
      layout: { ...l.layout, visibility: label ? 'visible' : 'none' },
      paint: label ? { ...l.paint, ...LIGHT } : l.paint || {},
    }, l.type === 'symbol' ? own : 'under');
  });
}

export function createGlobe(id, { colour, onHeight = () => {}, onMove = () => {}, room = () => ({}), start = [37, 2] }) {
  const box = document.getElementById(id);
  let map;
  try {
    map = new GlMap({
      container: id, style: SPACE, center: start, zoom: 1.6, maxPitch: 75, minZoom: 0.4, maxZoom: 19.5, attributionControl: { compact: true },
      scrollZoom: false, cooperativeGestures: innerWidth <= 760, dragRotate: true, keyboard: false, fadeDuration: 150,
      locale: { 'CooperativeGesturesHandler.MobileHelpText': 'Use two fingers to move the map' },
    });
  } catch {
    box.append(make('p', { className: 'no-globe', textContent: 'This browser cannot draw the globe. Everything else still works.' }));
    map = null;
  }

  /* One camera. Every move goes through here, and a newer move always replaces an older one. */
  let run = 0, spinning = false, goal = null;
  const now = () => { const c = map.getCenter(); return { lon: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() }; };
  const put = (v) => map.jumpTo({ center: [wrap(v.lon), v.lat], zoom: v.zoom, pitch: v.pitch, bearing: v.bearing });
  const restZoom = () => {
    const r = room(), w = box.clientWidth - (r.left || 0), h = box.clientHeight - (r.top || 0) - (r.bottom || 0);
    return Math.log2((Math.min(w, h) * 0.44 * 2 * Math.PI) / 512);
  };
  const animate = (ms, draw) => {
    const mine = ++run; spinning = false; goal = null;
    return new Promise((done) => {
      const t0 = performance.now();
      const step = (t) => {
        if (mine !== run) return done(false);
        const k = Math.min(1, Math.max(0, (t - t0) / ms));
        draw(k);
        if (k < 1) requestAnimationFrame(step); else done(true);
      };
      requestAnimationFrame(step);
    });
  };
  const pad = () => map?.setPadding({ top: 0, bottom: 0, left: 0, right: 0, ...room() });

  let wanted = 'satellite', drawn = 'satellite';
  const swap = () => {
    if (!map.getSource('openmaptiles')) return;
    const low = map.getZoom() >= 5;
    let next = drawn;
    if (wanted !== 'streets' || !low) next = 'satellite';
    else if (map.isSourceLoaded('openmaptiles')) next = 'streets';
    document.body.classList.toggle('waiting', wanted === 'streets' && low && next !== 'streets');
    if (next === drawn) return;
    drawn = next;
    document.body.classList.toggle('streets', next === 'streets');
    map.getStyle().layers.forEach((l) => {
      if (l.id === 'satellite' || l.id === 'under') map.setLayoutProperty(l.id, 'visibility', next === 'satellite' ? 'visible' : 'none');
      if (!l.metadata || !('only' in l.metadata)) return;
      if (l.metadata.only) map.setLayoutProperty(l.id, 'visibility', next === 'streets' ? 'visible' : 'none');
      else Object.keys(LIGHT).forEach((k) => map.setPaintProperty(l.id, k, next === 'satellite' ? LIGHT[k] : l.metadata.dark?.[k]));
    });
  };

  const globe = {
    map, calm,
    get here() { return map && now(); },
    pad,
    spin() {
      if (!map) return;
      const mine = ++run; spinning = true; goal = null;
      const from = now(); let last = performance.now();
      const t0 = last;
      const step = (t) => {
        if (mine !== run || !spinning) return;
        const k = calm ? 1 : ease(Math.min(1, (t - t0) / 1600)), v = now();
        put({ lon: v.lon + (calm ? 0 : Math.min(60, t - last) * 0.0055), lat: mix(from.lat, 8, k), zoom: mix(from.zoom, restZoom(), k), pitch: mix(from.pitch, 0, k), bearing: mix(from.bearing, 0, k) });
        last = t;
        if (!calm) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    // Fetch the pictures for the way down while the globe is still turning, so the landing is sharp.
    warm({ lat, lon }, to = 18) {
      const r = (lat * Math.PI) / 180;
      for (let z = 4; z <= to; z += 1) {
        const n = 2 ** z, x = ((lon + 180) / 360) * n - 0.5, y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n - 0.5, reach = z > 15 ? 2 : 1;
        for (let i = 0; i <= reach; i += 1) for (let j = 0; j <= reach; j += 1) fetch(`${ESRI}/tile/${z}/${Math.floor(y) + j}/${Math.floor(x) + i}`, { priority: 'low' }).catch(() => {});
      }
    },
    // Turn the whole earth until the place faces you, then come down to it.
    async land(p, { zoom = 17, pitch = 58, bearing = -24 } = {}) {
      if (!map) return true;
      if (calm) { ++run; put({ ...p, zoom, pitch, bearing }); return true; }
      globe.warm(p, Math.min(18, Math.ceil(zoom) + 1));
      const a = now(), high = restZoom();
      if (a.zoom > high + 1.5) {
        if (!await animate(1500, (t) => { const k = ease(t); put({ lon: a.lon, lat: a.lat, zoom: mix(a.zoom, high, k), pitch: mix(a.pitch, 0, k), bearing: a.bearing + wrap(-a.bearing) * k }); })) return false;
      }
      const b = now(), turn = ((p.lon - b.lon) % 360 + 360) % 360 + (((p.lon - b.lon) % 360 + 360) % 360 < 200 ? 360 : 0);
      if (!await animate(2600, (t) => { const k = 1 - (1 - t) ** 3; put({ lon: b.lon + turn * k, lat: mix(b.lat, p.lat, ease(t)), zoom: mix(b.zoom, high + 0.15, ease(t)), pitch: 0, bearing: 0 }); })) return false;
      const c = now();
      const down = await animate(5200, (t) => { const k = ease(t), tilt = ease(Math.max(0, (t - 0.55) / 0.45)); put({ lon: p.lon, lat: p.lat, zoom: mix(c.zoom, zoom, k), pitch: pitch * tilt, bearing: bearing * tilt }); });
      if (down) globe.circle();
      return down;
    },
    // A slow walk around the spot. It stops by itself or when anyone touches the map.
    circle(ms = 24000) {
      if (!map || calm) return;
      const v = now();
      animate(ms, (t) => map.setBearing(v.bearing + 26 * Math.sin((t * Math.PI) / 2)));
    },
    // Glide towards a view. Calling it again on every scroll step moves the goal.
    aim(v, speed = 0.09) {
      if (!map) return;
      if (calm) { ++run; put({ ...now(), ...v }); return; }
      const fresh = !goal;
      goal = { ...now(), ...(goal || {}), ...v };
      if (!fresh) { goal.speed = speed; return; }
      goal.speed = speed;
      const mine = ++run; spinning = false;
      let last = performance.now();
      const step = (t) => {
        if (mine !== run || !goal) return;
        const k = 1 - (1 - goal.speed) ** (Math.min(80, t - last) / 16.7), c = now(); last = t;
        const d = { lon: wrap(goal.lon - c.lon), lat: goal.lat - c.lat, zoom: goal.zoom - c.zoom, pitch: goal.pitch - c.pitch, bearing: wrap(goal.bearing - c.bearing) };
        const near = Math.abs(d.zoom) < 0.004 && Math.abs(d.pitch) < 0.1 && Math.abs(d.bearing) < 0.1 && (Math.abs(d.lon) + Math.abs(d.lat)) * 2 ** c.zoom < 0.4;
        const m = near ? 1 : k;
        put({ lon: c.lon + d.lon * m, lat: c.lat + d.lat * m, zoom: c.zoom + d.zoom * m, pitch: c.pitch + d.pitch * m, bearing: c.bearing + d.bearing * m });
        if (near) goal = null; else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    stop() { ++run; goal = null; spinning = false; },
    fit(points, extra = {}) {
      if (!map || !points.length) return null;
      const b = new LngLatBounds(); points.forEach((p) => b.extend([p.lon, p.lat]));
      const c = map.cameraForBounds(b, { padding: 70, maxZoom: 16.5 });
      return { lon: b.getCenter().lng, lat: b.getCenter().lat, zoom: Math.max(0.6, c?.zoom ?? 10), pitch: 0, bearing: 0, ...extra };
    },
    pin(p, { colour: c = colour, label = '', letter = '', pulse = false, onClick } = {}) {
      if (!map) return { remove() {}, move() {}, drag() {} };
      const el = make(onClick ? 'button' : 'div', { className: `pin${pulse ? ' pulse' : ''}`, innerHTML: pinShape(c, letter) });
      el.style.setProperty('--pin', c);
      if (onClick) { el.type = 'button'; el.onclick = onClick; el.setAttribute('aria-label', label); }
      const m = new Marker({ element: el, anchor: 'bottom', subpixelPositioning: true }).setLngLat([p.lon, p.lat]).addTo(map);
      return {
        remove: () => m.remove(), move: (q) => m.setLngLat([q.lon, q.lat]),
        drag(moved) { el.classList.add('loose'); m.setDraggable(true); m.on('dragstart', () => globe.stop()); m.on('dragend', () => { const q = m.getLngLat(); moved({ lon: wrap(q.lng), lat: q.lat }); }); },
      };
    },
    ready: map ? new Promise((r) => { if (map.isStyleLoaded()) r(); else map.once('style.load', r); }) : Promise.resolve(),
    async shape(name, data, paint) {
      if (!map) return;
      await globe.ready;
      const source = map.getSource(name);
      const json = data || { type: 'FeatureCollection', features: [] };
      if (source) { source.setData(json); return; }
      map.addSource(name, { type: 'geojson', data: json });
      paint.forEach((l, i) => map.addLayer({ id: `${name}-${i}`, source: name, ...l }));
    },
    line(name, points, { colour: c = colour, width = 6, dash } = {}) {
      const data = points?.length > 1 ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map((p) => [p.lon, p.lat]) } } : null;
      const round = { 'line-cap': 'round', 'line-join': 'round' };
      return globe.shape(name, data, dash
        ? [{ type: 'line', layout: round, paint: { 'line-color': c, 'line-width': width, 'line-dasharray': dash } }]
        : [{ type: 'line', layout: round, paint: { 'line-color': '#fff', 'line-width': width + 5 } }, { type: 'line', layout: round, paint: { 'line-color': c, 'line-width': width } }]);
    },
    ring(name, p, metres, c = colour) {
      const points = Array.from({ length: 65 }, (_, i) => {
        const a = (i / 64) * 2 * Math.PI, d = metres / 111320;
        return [p.lon + (d * Math.cos(a)) / Math.cos((p.lat * Math.PI) / 180), p.lat + d * Math.sin(a)];
      });
      return globe.shape(name, { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [points] } }, [
        { type: 'fill', paint: { 'fill-color': c, 'fill-opacity': 0.16 } }, { type: 'line', paint: { 'line-color': '#fff', 'line-width': 2 } }]);
    },
    // Streets go on top of the satellite picture only once they have arrived, so a slow connection never shows an empty map.
    // From space the earth always stays the real one.
    async mode(kind) {
      if (!map) return;
      wanted = kind;
      document.body.classList.toggle('waiting', kind === 'streets');
      await globe.streets;
      if (!map.getSource('openmaptiles')) { document.body.classList.remove('waiting'); return; }
      map.triggerRepaint();
    },
    explore(on) {
      if (!map) return;
      globe.stop();
      if (on) { map.scrollZoom.enable(); map.cooperativeGestures.disable(); } else { map.scrollZoom.disable(); if (innerWidth <= 760) map.cooperativeGestures.enable(); }
      map.resize(); pad();
    },
  };
  if (map) {
    globe.streets = addStreets(map, globe.ready).catch(() => {});
    pad();
    map.jumpTo({ zoom: restZoom() });
    map.on('error', (e) => { if (!e.sourceId && !e.tile) console.warn(e.error?.message); }); // a missing tile is not worth a message
    ['mousedown', 'touchstart', 'wheel'].forEach((e) => map.getCanvas().addEventListener(e, () => globe.stop(), { passive: true }));
    const tell = () => {
      const c = map.getCenter(), h = box.clientHeight, metres = (40075016.7 * Math.cos((c.lat * Math.PI) / 180)) / (512 * 2 ** map.getZoom());
      onHeight(metres * (h / 2 / Math.tan((map.getVerticalFieldOfView() * Math.PI) / 360)) * Math.cos((map.getPitch() * Math.PI) / 180));
      onMove({ bearing: map.getBearing(), lon: c.lng, lat: c.lat, zoom: map.getZoom() });
    };
    map.on('move', tell);
    map.on('render', () => { if (wanted !== drawn || (drawn === 'streets' && map.getZoom() < 5)) swap(); }); // by now the frame knows which tiles it still needs
    addEventListener('resize', () => { pad(); if (spinning) map.jumpTo({ zoom: restZoom() }); });
    tell();
  }
  return globe;
}

/* Stars drift behind the earth as it turns. */
export function stars(canvas) {
  const g = canvas.getContext('2d');
  const all = Array.from({ length: 420 }, () => [Math.random(), Math.random(), Math.random() ** 3 * 1.5 + 0.35, Math.random() * 0.6 + 0.3]);
  let seen = '';
  return ({ lon = 0, zoom = 1 } = {}) => {
    if (zoom > 7 && seen) return;
    const d = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight, key = `${w}${h}${lon.toFixed(1)}`;
    if (key === seen) return; seen = key;
    if (canvas.width !== w * d) { canvas.width = w * d; } if (canvas.height !== h * d) { canvas.height = h * d; }
    g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.fillStyle = '#fff';
    all.forEach(([x, y, r, o]) => { g.globalAlpha = o; g.beginPath(); g.arc((((x - (lon / 360) * (0.3 + r * 0.4)) % 1) + 1) % 1 * w, y * h, r, 0, 7); g.fill(); });
  };
}

/* Real roads, from OpenStreetMap through the public OSRM servers. */
const TURN = { left: 'Turn left', right: 'Turn right', 'slight left': 'Keep left', 'slight right': 'Keep right', 'sharp left': 'Turn sharp left', 'sharp right': 'Turn sharp right', straight: 'Go straight', uturn: 'Make a U-turn' };
function say({ maneuver: m, name }) {
  const on = name ? ` onto ${name}` : '';
  if (m.type === 'depart') return name ? `Start on ${name}` : 'Start here';
  if (m.type === 'arrive') return 'You have arrived';
  if (/roundabout|rotary/.test(m.type)) return m.exit ? `At the roundabout take exit ${m.exit}${on}` : `Leave the roundabout${on}`;
  if (m.type === 'merge') return `Merge${on}`;
  if (m.type === 'new name') return name ? `Carry on along ${name}` : 'Carry on';
  return `${TURN[m.modifier] || 'Carry on'}${on}`;
}
export async function roads(a, b, how = 'car') {
  const res = await fetch(`https://routing.openstreetmap.de/routed-${how}/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson&steps=true`);
  const data = await res.json().catch(() => ({}));
  // The service moves each end to the nearest road it can use. Far from the real place means there is no way by road.
  if (data.waypoints?.some((w) => w.distance > 5000)) throw new Error('No road joins these two places.');
  if (!data.routes?.length) throw new Error(res.ok || res.status === 400 ? 'No road joins these two places.' : 'The directions service is busy. Try again in a minute.');
  const r = data.routes[0];
  return {
    metres: r.distance, seconds: r.duration,
    points: r.geometry.coordinates.map(([lon, lat]) => ({ lon, lat })),
    steps: r.legs[0].steps.reduce((all, s) => {
      // Leaving a roundabout is part of the same instruction.
      if (/^exit /.test(s.maneuver.type) && all.length) all[all.length - 1] = { ...all[all.length - 1], distance: all[all.length - 1].distance + s.distance };
      else all.push(s);
      return all;
    }, []).map((s) => ({ text: say(s), metres: s.distance, lon: s.maneuver.location[0], lat: s.maneuver.location[1], turn: s.maneuver.modifier || s.maneuver.type })),
  };
}
export const clock = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

/* Photographs people have taken around a point and shared on Wikimedia Commons. */
export async function photosNear(p, limit = 9) {
  const text = (html) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();
  for (const radius of [900, 5000, 10000]) {
    const q = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', generator: 'geosearch', ggscoord: `${p.lat}|${p.lon}`, ggsradius: radius, ggsnamespace: 6, ggslimit: 40, prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: 640, iiextmetadatafilter: 'LicenseShortName|Artist' });
    const res = await fetch(`https://commons.wikimedia.org/w/api.php?${q}`);
    if (!res.ok) throw new Error('The photo library is busy. Try again in a minute.');
    const pages = (await res.json()).query?.pages || [];
    const list = pages.sort((x, y) => x.index - y.index).map((x) => ({ x, i: x.imageinfo?.[0] })).filter(({ x, i }) => i?.mime === 'image/jpeg' && i.width > 700 && i.width / i.height < 2.4 && !/map|plan|logo|scan/i.test(x.title))
      .map(({ x, i }) => ({ title: x.title.replace(/^File:|\.\w+$/g, '').replace(/_/g, ' '), src: i.thumburl, w: i.thumbwidth, h: i.thumbheight, page: i.descriptionurl, by: text(i.extmetadata?.Artist?.value).split('\n')[0].slice(0, 60) || 'Unknown', licence: i.extmetadata?.LicenseShortName?.value || '' }));
    if (list.length >= 3 || (list.length && radius === 10000)) return { list: list.slice(0, limit), radius };
  }
  return { list: [], radius: 10000 };
}

/* A satellite still of any spot, with a way to find a point on it. */
const merc = ({ lat, lon }) => [lon * 111319.4908, Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * 6378137];
export function still(points, w, h, { least = 420, margin = 1.35 } = {}) {
  const all = points.map(merc), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = Math.max(least / Math.cos((points[0].lat * Math.PI) / 180) / Math.min(w, h), ((Math.max(...xs) - Math.min(...xs)) * margin) / w, ((Math.max(...ys) - Math.min(...ys)) * margin) / h);
  const box = [cx - (w / 2) * scale, cy - (h / 2) * scale, cx + (w / 2) * scale, cy + (h / 2) * scale];
  return {
    src: `${ESRI}/export?bbox=${box.map((n) => n.toFixed(1)).join(',')}&bboxSR=3857&imageSR=3857&size=${w},${h}&format=jpg&f=image`,
    at: (p) => { const [x, y] = merc(p); return [(x - box[0]) / scale, (box[3] - y) / scale]; },
  };
}
export const picture = (src) => new Promise((done, fail) => {
  const i = new Image(); i.crossOrigin = 'anonymous';
  i.onload = () => done(i); i.onerror = () => fail(new Error('The picture could not load. Check your connection and try again.')); i.src = src;
});

/* Drawing the card that gets shared. */
export function brush(w, h) {
  const canvas = make('canvas', { width: w, height: h }), g = canvas.getContext('2d');
  const pen = {
    canvas, g,
    cover(img, x, y, cw, ch) { const s = Math.max(cw / img.width, ch / img.height), sw = cw / s, sh = ch / s; g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, cw, ch); },
    // Writes text over as many lines as it needs, up to a limit, and returns where the next line goes.
    write(text, x, y, width, size, { weight = 600, colour = '#fff', lines = 2, gap = 1.18 } = {}) {
      g.fillStyle = colour; g.font = `${weight} ${size}px Figtree, sans-serif`; g.textAlign = 'left';
      const out = ['']; let cut = false;
      for (const word of String(text).split(/\s+/)) {
        const next = `${out[out.length - 1]} ${word}`.trim();
        if (g.measureText(next).width <= width || !out[out.length - 1]) out[out.length - 1] = next;
        else if (out.length < lines) out.push(word); else { cut = true; break; }
      }
      if (cut) { let l = out[out.length - 1]; while (g.measureText(`${l}...`).width > width) l = l.slice(0, -1); out[out.length - 1] = `${l.replace(/[ ,]+$/, '')}...`; }
      out.forEach((l, i) => g.fillText(l, x, y + size + i * size * gap));
      return y + size + (out.length - 1) * size * gap + size * 0.35;
    },
    pin(x, y, c, letter, s = 2.4) {
      g.save(); g.translate(x - 19 * s, y - 46 * s); g.scale(s, s); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14; g.shadowOffsetY = 6;
      g.fillStyle = c; g.strokeStyle = '#fff'; g.lineWidth = 2.5; const p = new Path2D('M19 1.500A17 17 0 0 0 2 18.500C2 31 19 46 19 46s17-15 17-27.500a17 17 0 0 0-17-17z'); g.fill(p); g.shadowColor = 'transparent'; g.stroke(p);
      g.fillStyle = '#fff';
      if (letter) { g.font = '800 17px Figtree, sans-serif'; g.textAlign = 'center'; g.fillText(letter, 19, 24.5); } else { g.beginPath(); g.arc(19, 18.5, 6, 0, 7); g.fill(); }
      g.restore();
    },
    path(points, c, width, dash = []) {
      g.save(); g.lineJoin = g.lineCap = 'round'; g.setLineDash(dash);
      [['#fff', width + 8], [c, width]].forEach(([s, l]) => { g.strokeStyle = s; g.lineWidth = l; g.beginPath(); points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); });
      g.restore();
    },
    file: (name) => new Promise((r) => { canvas.toBlob((b) => r(new File([b], name, { type: 'image/jpeg' })), 'image/jpeg', 0.9); }),
  };
  return pen;
}
// Phones open their own share sheet with the picture attached. Elsewhere the picture is saved and WhatsApp opens with the words.
export async function send(file, text) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return 'Shared.'; } catch (e) { if (e.name === 'AbortError') return ''; }
  }
  const a = make('a', { href: URL.createObjectURL(file), download: file.name }); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  return 'The picture is in your downloads. Add it to the WhatsApp message that just opened.';
}
