// Shared helpers: finding you, naming places and formatting coordinates.
const GEO_ERRORS = {
  1: 'Location is blocked. Allow it in your browser settings, or search for a place instead.',
  2: 'Your device could not work out where it is. Try again near a window, or search instead.',
  3: 'Finding you took too long. Try again, or search for a place instead.',
};
function locate() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This browser cannot share its location. Search for a place instead.'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy }),
      (e) => reject(new Error(GEO_ERRORS[e.code] || GEO_ERRORS[2])),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
    );
  });
}
// OpenStreetMap's address service allows one request a second, so requests queue here.
let lastCall = 0;
async function nominatim(path, params) {
  const wait = Math.max(0, lastCall + 1100 - Date.now());
  lastCall = Date.now() + wait;
  if (wait) await new Promise((r) => { setTimeout(r, wait); });
  const res = await fetch(`https://nominatim.openstreetmap.org/${path}?${new URLSearchParams({ format: 'jsonv2', addressdetails: 1, 'accept-language': 'en', ...params })}`);
  if (!res.ok) throw new Error('The address service is busy. Wait a moment and try again.');
  const data = await res.json();
  [data].flat().forEach((r) => { if (r?.display_name) r.display_name = r.display_name.replace(/,(\s*,)+/g, ','); }); // some entries hold empty parts
  return data;
}
async function addressAt(lat, lon) {
  const r = await nominatim('reverse', { lat, lon });
  if (r.error) throw new Error('There is no street address on record for this spot.');
  return r;
}
async function findPlace(q) {
  const [r] = await nominatim('search', { q, limit: 1 });
  if (!r) throw new Error(`No place found for "${q}". Add a town or country and try again.`);
  return { ...r, lat: Number(r.lat), lon: Number(r.lon) };
}
const plain = ({ lat, lon }) => `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
function dms({ lat, lon }) {
  const one = (v, pos, neg) => {
    const total = Math.round(Math.abs(v) * 36000) / 10;
    return `${Math.floor(total / 3600)}° ${Math.floor((total % 3600) / 60)}' ${(total % 60).toFixed(1)}" ${v < 0 ? neg : pos}`;
  };
  return `${one(lat, 'N', 'S')}, ${one(lon, 'E', 'W')}`;
}
function metresBetween(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742017.6 * Math.asin(Math.sqrt(h));
}
const distance = (m) => (m >= 1e6 ? `${Math.round(m / 1000).toLocaleString('en-GB')} km` : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 2 : m < 100000 ? 1 : 0)} km`);
function direction(a, b) {
  const r = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  const deg = (Math.atan2(y, x) / r + 360) % 360;
  return { deg, name: ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8] };
}
const store = {
  read(key) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch { return []; } },
  write(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
async function copy(text, button) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = 'Copied'; } catch { button.textContent = 'Could not copy'; }
  setTimeout(() => { button.textContent = label; }, 1600);
}
// Ready to use links for other apps.
const spotLink = ({ lat, lon }) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;
const wayLink = (a, b, mode = 'driving') => `https://www.google.com/maps/dir/?api=1&travelmode=${mode}${a ? `&origin=${a.lat.toFixed(6)},${a.lon.toFixed(6)}` : ''}&destination=${b.lat.toFixed(6)},${b.lon.toFixed(6)}`;
const make = (tag, props = {}, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
