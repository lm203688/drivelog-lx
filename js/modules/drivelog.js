/* DriveLog business module: local-first vehicle maintenance & charging log with a BYOK AI
   service prediction. Flow: log a service / charge / expense (date, odometer, cost) for the
   current vehicle -> cost statistics by vehicle, year and type (per 100 km or per kWh) ->
   service reminder from the odometer + your interval -> AI service prediction (Gemini).
   CSV import/export, up to 3 vehicles and the custom service items library are Pro.
   Soft limits: 15 entries/week (Free) + 3 AI predictions/month (Free). Pro removes both.
   v1 does not include OBD/hardware diagnostics, manufacturer diagnostic advice, dealer network
   or parts purchases, multi-user or family sharing, a mobile native app, a resold subscription
   AI, or finance/loan features.
   Factory module contract: MODULE = { id, title, order, init(ctx), render(el) }. */
import { makeLimit } from './limit.js';

export const MODULE = {
  id: 'drivelog',
  title: 'Log',
  order: 70,
  async init(ctx) {
    const api = makeDrivelog(ctx.config, ctx);
    ctx.drivelog = api;
    return api;
  },
  render(el) { el.__api.render(el); }
};

const TYPES = ['service', 'charge', 'expense'];
const FUEL = ['gas', 'ev', 'hybrid'];
/* Free tier uses these built-in service items; custom items are Pro. */
const BUILTIN_ITEMS = ['Oil change', 'Oil filter', 'Air filter', 'Cabin filter', 'Brake pads', 'Brake fluid', 'Coolant flush', 'Transmission fluid', 'Tire rotation', 'Spark plugs', 'Battery', 'Wiper blades', 'Timing belt', 'Differential fluid', 'AC refrigerant'];
const CUR_KEY = 'drivelog_current_vehicle';

/* Soft weekly counter (ISO week key, Monday start), localStorage only. */
function makeWeekLimit(prefix, max) {
  function weekKey() {
    const d = new Date();
    const start = new Date(d);
    start.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    start.setHours(0, 0, 0, 0);
    return start.toISOString().slice(0, 10);
  }
  function getUsage() {
    try { return parseInt(window.localStorage.getItem(prefix + weekKey()) || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function remaining() { return Math.max(0, max - getUsage()); }
  function recordUsage(n) { try { window.localStorage.setItem(prefix + weekKey(), String(getUsage() + (n || 1))); } catch (e) {} }
  return { max, weekKey, getUsage, remaining, recordUsage };
}

export function makeDrivelog(config, ctx) {
  const cfg = config || {};
  const week = makeWeekLimit(cfg.weekLimitPrefix || 'drivelog_entries_', cfg.weeklyEntries || 15);
  const maxVehicles = cfg.maxVehicles || 3;
  const freeVehicles = cfg.freeVehicles || 1;
  const aiLimit = (ctx && ctx.limit) || makeLimit({ prefix: 'drivelog_ai_', max: 3 });
  const isPro = () => Boolean(ctx && ctx.pro && ctx.pro.isPro && ctx.pro.isPro());

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function nowIso() { return new Date().toISOString(); }
  function ts(v) { const n = Number(v); return isFinite(n) ? n : (Date.parse(String(v || '')) || 0); }
  function isoDay(d) { const x = d ? new Date(d) : new Date(); return x.toISOString().slice(0, 10); }
  function round1(n) { return Math.round(Number(n) * 10) / 10; }
  function round2(n) { return Math.round(Number(n) * 100) / 100; }
  function money(n) { return '$' + round2(Number(n) || 0).toFixed(2); }

  /* ---------- vehicles ---------- */

  async function listVehicles() {
    return (await ctx.db.getAll('vehicles')).sort((a, b) => String(a.plate || '').localeCompare(String(b.plate || '')));
  }
  function currentVehicleId() {
    try { const v = window.localStorage.getItem(CUR_KEY); const n = v ? parseInt(v, 10) : null; return isFinite(n) ? n : null; }
    catch (e) { return null; }
  }
  async function vehicleById(id) {
    if (id == null) return null;
    const all = await ctx.db.getAll('vehicles');
    return all.find((v) => Number(v.id) === Number(id)) || null;
  }
  function currentVehicleName() {
    return new Promise((res) => vehicleById(currentVehicleId()).then((v) => res(v ? (v.plate || v.model || 'Vehicle') : null)));
  }
  function setCurrentVehicle(id) {
    try { window.localStorage.setItem(CUR_KEY, String(id)); } catch (e) {}
  }
  async function addVehicle(rec) {
    const plate = String(rec.plate || '').trim();
    const model = String(rec.model || '').trim();
    const year = rec.year === undefined || rec.year === null || String(rec.year).trim() === '' ? '' : String(rec.year).trim();
    const type = FUEL.includes(rec.type) ? rec.type : 'gas';
    const interval = Number(rec.serviceIntervalKm) > 0 ? Math.round(Number(rec.serviceIntervalKm)) : '';
    if (!plate && !model) return { ok: false, error: 'Enter a plate or a model.' };
    const count = (await listVehicles()).length;
    const cap = isPro() ? maxVehicles : freeVehicles;
    if (count >= cap) {
      return { ok: false, error: 'Vehicle limit reached (up to ' + cap + ' on this plan).' + (isPro() ? '' : ' More vehicles are available in DriveLog Pro \u2014 coming soon.') };
    }
    const id = await ctx.db.add('vehicles', { plate, model, year, type, serviceIntervalKm: interval, createdAt: nowIso(), updatedAt: nowIso() });
    if (!currentVehicleId()) setCurrentVehicle(id);
    return { ok: true, id, count: count + 1 };
  }
  async function updateVehicle(id, rec) {
    const all = await ctx.db.getAll('vehicles');
    const row = all.find((v) => Number(v.id) === Number(id));
    if (!row) return { ok: false, error: 'Vehicle not found.' };
    const next = Object.assign({}, row, {
      plate: rec.plate !== undefined ? String(rec.plate).trim() : row.plate,
      model: rec.model !== undefined ? String(rec.model).trim() : row.model,
      year: rec.year !== undefined ? String(rec.year).trim() : row.year,
      type: FUEL.includes(rec.type) ? rec.type : row.type,
      serviceIntervalKm: Number(rec.serviceIntervalKm) > 0 ? Math.round(Number(rec.serviceIntervalKm)) : (rec.serviceIntervalKm === '' ? '' : row.serviceIntervalKm),
      updatedAt: nowIso()
    });
    await ctx.db.update('vehicles', Number(id), {
      plate: next.plate, model: next.model, year: next.year, type: next.type, serviceIntervalKm: next.serviceIntervalKm, updatedAt: nowIso()
    });
    return { ok: true, id };
  }
  async function removeVehicle(id) {
    await ctx.db.remove('vehicles', id);
    if (Number(currentVehicleId()) === Number(id)) {
      const rest = await listVehicles();
      if (rest.length) setCurrentVehicle(rest[0].id);
      else { try { window.localStorage.removeItem(CUR_KEY); } catch (e) {} }
    }
  }
  /* First run: create a default profile so the user can log immediately. */
  async function ensureVehicle() {
    if (currentVehicleId() != null) return { ok: true, id: currentVehicleId() };
    const rest = await listVehicles();
    if (rest.length) { setCurrentVehicle(rest[0].id); return { ok: true, id: rest[0].id }; }
    const id = await ctx.db.add('vehicles', { plate: '', model: 'My vehicle', year: String(new Date().getFullYear()), type: 'gas', serviceIntervalKm: 15000, createdAt: nowIso(), updatedAt: nowIso() });
    setCurrentVehicle(id);
    return { ok: true, id, created: true };
  }

  /* ---------- entries ---------- */

  async function listEntries(filter) {
    const f = filter || {};
    const rows = await ctx.db.getAll('entries');
    const out = rows.filter((r) => (f.vehicleId == null || f.vehicleId === undefined || Number(r.vehicleId) === Number(f.vehicleId)) &&
      (!f.year || String(r.date || '').slice(0, 4) === String(f.year)) && (!f.type || r.type === f.type));
    return out.sort((a, b) => ts(b.date) - ts(a.date) || ts(b.updatedAt) - ts(a.updatedAt));
  }

  async function addEntry(rec, opts) {
    const skipLimit = !!(opts && opts.skipLimit);
    const type = TYPES.includes(rec && rec.type) ? rec.type : '';
    const date = String((rec && rec.date) || '').trim();
    const cost = Number((rec && rec.cost) || 0);
    const odRaw = rec && rec.odometer;
    const od = (odRaw === undefined || odRaw === null || String(odRaw).trim() === '') ? NaN : Number(odRaw);
    if (!type) return { ok: false, error: 'Choose an entry type.' };
    if (!date || isNaN(Date.parse(date))) return { ok: false, error: 'Enter a valid date.' };
    if (!isFinite(od) || od < 0) return { ok: false, error: 'Enter the odometer reading.' };
    if (!isFinite(cost) || cost < 0) return { ok: false, error: 'Enter a cost of zero or more.' };
    if (!isPro() && !skipLimit && week.remaining() <= 0) {
      return { ok: false, error: 'Weekly entry limit reached (up to ' + week.max + ' per week). More entries are available in DriveLog Pro \u2014 coming soon.' };
    }
    const vid = (rec.vehicleId != null && rec.vehicleId !== undefined) ? Number(rec.vehicleId) : currentVehicleId();
    if (vid == null) return { ok: false, error: 'Add a vehicle profile first.' };
    const row = {
      type,
      vehicleId: vid,
      date,
      odometer: Math.round(od * 100) / 100,
      cost: round2(cost),
      description: String(rec.description || '').trim(),
      kwh: (rec.kwh === undefined || rec.kwh === null || String(rec.kwh).trim() === '') ? null : round1(Number(rec.kwh)),
      location: String(rec.location || '').trim(),
      createdAt: nowIso(),
      updatedAt: nowIso()
    };
    const id = await ctx.db.add('entries', row);
    if (!isPro() && !skipLimit) week.recordUsage(1);
    return { ok: true, id, vehicleId: vid, remaining: isPro() || skipLimit ? -1 : week.remaining() };
  }

  async function removeEntry(id) { await ctx.db.remove('entries', id); }

  /* ---------- cost statistics ---------- */

  /* Aggregate cost by type for a vehicle/year, plus per 100 km (gas/hybrid) or per kWh (ev). */
  async function costs(opts) {
    const f = opts || {};
    const vid = f.vehicleId != null && f.vehicleId !== undefined ? f.vehicleId : currentVehicleId();
    const v = await vehicleById(vid);
    const rows = await listEntries({ vehicleId: vid, year: f.year || undefined });
    const byType = {};
    const odo = [];
    let kwh = 0, total = 0;
    for (const r of rows) {
      const k = r.type || 'other';
      const c = (byType[k] = byType[k] || { count: 0, total: 0 });
      c.count += 1; c.total += Number(r.cost) || 0;
      total += Number(r.cost) || 0;
      if (isFinite(Number(r.odometer))) odo.push(Number(r.odometer));
      if (r.kwh != null) kwh += Number(r.kwh) || 0;
    }
    const span = odo.length ? Math.max.apply(null, odo) - Math.min.apply(null, odo) : 0;
    const isEv = !v || v.type === 'ev';
    const per100 = span > 0 ? round2(total * 100 / span) : null;
    const perKwh = kwh > 0 ? round2(total / kwh) : null;
    return {
      vehicleId: vid, isEv, rows, byType,
      total: round2(total), entries: rows.length,
      spanKm: Math.round(span), kwh: round1(kwh),
      per100, perKwh,
      unit: isEv ? 'per kWh' : 'per 100 km',
      unitValue: isEv ? perKwh : per100
    };
  }

  /* Monthly cost series for the SVG charts. */
  async function monthlySeries(months, vehicleId) {
    const n = Math.min(36, Math.max(1, Number(months) || 12));
    const f = {};
    if (vehicleId != null && vehicleId !== undefined) f.vehicleId = vehicleId;
    const rows = await listEntries(f);
    const map = {};
    for (const r of rows) {
      const k = String(r.date || '').slice(0, 7);
      if (k && /^\d{6}$/.test(k)) map[k] = round2((map[k] || 0) + (Number(r.cost) || 0));
    }
    const now = new Date();
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
      out.push({ month: k, cost: map[k] || 0 });
    }
    return out;
  }

  /* ---------- service reminder (estimate, not manufacturer spec) ---------- */

  async function nextService() {
    const vid = currentVehicleId();
    const v = await vehicleById(vid);
    if (!v) return { level: 'none', remainingKm: null, text: 'Add a vehicle profile first.' };
    const interval = Number(v.serviceIntervalKm) > 0 ? Number(v.serviceIntervalKm) : null;
    if (!interval) return { level: 'none', remainingKm: null, text: 'Set a service interval (km) in the vehicle profile to get a reminder.' };
    const rows = await listEntries({ vehicleId: vid });
    if (!rows.length) return { level: 'none', remainingKm: null, text: 'Log entries to track the distance since the last service.' };
    const services = rows.filter((r) => r.type === 'service').sort((a, b) => (Number(b.odometer) || 0) - (Number(a.odometer) || 0));
    const last = services[0];
    const latestOdo = Math.max.apply(null, rows.map((r) => Number(r.odometer) || 0));
    const since = Math.max(0, latestOdo - (last ? (Number(last.odometer) || 0) : 0));
    const remainingKm = Math.max(0, Math.round(interval - since));
    const level = remainingKm <= interval * 0.1 ? 'due' : (remainingKm <= interval * 0.3 ? 'soon' : 'ok');
    return {
      level, remainingKm, intervalKm: Math.round(interval), sinceKm: Math.round(since),
      text: 'Next service in about ' + remainingKm.toLocaleString() + ' km (interval ' + Math.round(interval).toLocaleString() + ' km). Estimate from your own data, not a manufacturer specification.'
    };
  }

  /* ---------- AI service prediction (BYOK) ---------- */

  async function recentText(days) {
    const since = new Date(Date.now() - (days || 730) * 864e5).toISOString().slice(0, 10);
    const rows = (await listEntries({ vehicleId: currentVehicleId() })).filter((r) => ts(r.date) >= ts(since));
    if (!rows.length) return 'No recent maintenance history for this vehicle.';
    const lines = rows.map((r) => r.date + ' type=' + r.type + ' odometer=' + (Number(r.odometer) || 0) + ' km cost=' + round2(Number(r.cost) || 0) +
      (r.kwh != null ? ' kwh=' + round1(r.kwh) : '') + (r.description ? ' "' + r.description + '"' : '') + (r.location ? ' at ' + r.location : ''));
    return lines.join('\n');
  }

  async function predictService(opts) {
    if (!isPro() && aiLimit.remaining() <= 0) {
      return { ok: false, error: 'AI service prediction limit reached for this month (up to ' + aiLimit.max + '). Pro removes the limit \u2014 coming soon.' };
    }
    const history = await recentText(730);
    const apiKey = (ctx && ctx.settings && ctx.settings.getKey && ctx.settings.getKey()) || '';
    const r = await ctx.gemini.extract(history, { mock: !!(opts && opts.mock), apiKey, provider: 'gemini' });
    if (!r.ok) return r;
    if (!isPro()) aiLimit.recordUsage();
    return { ok: true, data: r.data };
  }

  /* ---------- CSV (Pro) ---------- */

  const CSV_COLS = ['vehicleId', 'type', 'date', 'odometer', 'cost', 'kwh', 'location', 'description', 'createdAt'];
  function csvEsc(v) { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

  async function csvString() {
    const rows = await listEntries({});
    const lines = [CSV_COLS.join(',')];
    for (const r of rows) lines.push(CSV_COLS.map((c) => csvEsc(r[c])).join(','));
    return lines.join('\r\n');
  }

  function parseCsv(text) {
    const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter((l) => l.trim());
    if (!lines.length) return [];
    const head = lines[0].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const hasHeader = head.includes('type') && head.includes('date');
    const cols = head.map((h) => h.toLowerCase());
    const idx = (name, fallback) => { const i = cols.indexOf(name); return i >= 0 ? i : fallback; };
    const iType = idx('type', 1), iDate = idx('date', 2), iOdo = idx('odometer', 3), iCost = idx('cost', 4),
      iKwh = idx('kwh', 5), iLoc = idx('location', 6), iDesc = idx('description', 7);
    const out = [];
    const start = hasHeader ? 1 : 0;
    for (let i = start; i < lines.length; i++) {
      const raw = lines[i].split(',');
      const cell = (j) => (j >= 0 && j < raw.length ? raw[j].trim().replace(/^"|"$/g, '') : '');
      out.push({ type: cell(iType), date: cell(iDate), odometer: cell(iOdo), cost: cell(iCost), kwh: cell(iKwh), location: cell(iLoc), description: cell(iDesc) });
    }
    return out;
  }

  async function csvImport(text) {
    if (!isPro()) return { ok: false, error: 'CSV import is a Pro feature \u2014 coming soon.' };
    const rows = parseCsv(text);
    if (!rows.length) return { ok: false, error: 'No valid rows found. Expected columns: type, date, odometer, cost, kwh, location, description.' };
    let n = 0;
    for (const r of rows) {
      const res = await addEntry({ type: r.type, date: r.date, odometer: r.odometer, cost: r.cost, kwh: r.kwh, location: r.location, description: r.description }, { skipLimit: true });
      if (res.ok) n++;
    }
    return { ok: true, imported: n };
  }

  async function csvExport() {
    if (!isPro()) return { ok: false, error: 'CSV export is a Pro feature \u2014 coming soon.' };
    const text = await csvString();
    const fileName = 'drivelog_' + new Date().toISOString().slice(0, 7) + '.csv';
    if (typeof Blob === 'undefined' || typeof document === 'undefined') return { ok: true, fileName, csv: text };
    const blob = new Blob([text], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { ok: true, fileName };
  }

  /* ---------- service items library ---------- */

  async function listItems() {
    const custom = (await ctx.db.getAll('items')).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const builtin = BUILTIN_ITEMS.map((name) => ({ name, builtin: true, id: null }));
    return builtin.concat(custom.map((e) => ({ name: e.name, builtin: false, id: e.id })));
  }
  async function addItem(name) {
    if (!isPro()) return { ok: false, error: 'Custom service items are a Pro feature \u2014 coming soon.' };
    const n = String(name || '').trim();
    if (!n) return { ok: false, error: 'Enter a service item name.' };
    const id = await ctx.db.add('items', { name: n, createdAt: nowIso(), updatedAt: nowIso() });
    return { ok: true, id };
  }
  async function removeItem(id) { await ctx.db.remove('items', id); }

  /* ---------- charts ---------- */

  function svgLine(points, w, h) {
    if (!points.length) return '<p class="muted small">No cost data yet.</p>';
    const pad = 6;
    const maxC = Math.max.apply(null, points.map((p) => p.cost)) || 1;
    const coords = points.map((p, i) => {
      const x = pad + (i * (w - pad * 2)) / Math.max(1, points.length - 1);
      const y = h - pad - ((Number(p.cost) || 0) / maxC) * (h - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '"><polyline fill="none" stroke="var(--accent,#0d9488)" stroke-width="2" points="' + coords + '"/>' +
      points.map((p, i) => {
        const x = pad + (i * (w - pad * 2)) / Math.max(1, points.length - 1);
        const y = h - pad - ((Number(p.cost) || 0) / maxC) * (h - pad * 2);
        return '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="2.5" fill="var(--accent,#0d9488)"/>';
      }).join('') + '</svg>';
  }

  function svgBars(points, w, h) {
    if (!points.length) return '<p class="muted small">No cost data yet.</p>';
    const pad = 6;
    const maxC = Math.max.apply(null, points.map((p) => p.cost)) || 1;
    const bw = (w - pad * 2) / points.length;
    return '<svg viewBox="0 0 ' + w + ' ' + h + '" width="100%" height="' + h + '">' +
      points.map((p, i) => {
        const bh = ((Number(p.cost) || 0) / maxC) * (h - pad * 2);
        const x = pad + i * bw + bw * 0.15;
        const y = h - pad - bh;
        return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + Math.max(1, bw * 0.7).toFixed(1) + '" height="' + Math.max(0, bh).toFixed(1) + '" fill="var(--accent,#0d9488)" opacity="0.75"/>';
      }).join('') + '</svg>';
  }

  /* ---------- render ---------- */

  async function render(el) {
    const api = el.__api;
    const pro = isPro();
    const cur = currentVehicleId();
    await ensureVehicle();
    el.innerHTML =
      '<div class="panel">' +
        '<div class="row"><div><h2>Vehicle profile</h2><p class="muted small">Store up to ' + maxVehicles + ' vehicles locally (1 on Free). Records belong to the selected vehicle.</p></div>' +
          '<div class="muted small" data-x="vcount"></div></div>' +
        '<div class="row"><label><span>Current vehicle</span><select data-x="curveh"></select></label></div>' +
        '<div class="row">' +
          '<label><span>Plate</span><input data-x="plate" placeholder="AB-123-CD" /></label>' +
          '<label><span>Model</span><input data-x="model" placeholder="Model X" /></label>' +
          '<label><span>Year</span><input data-x="year" type="number" min="1950" max="2100" /></label>' +
          '<label><span>Fuel type</span><select data-x="ftype"><option value="gas">Gas</option><option value="ev">EV</option><option value="hybrid">Hybrid</option></select></label>' +
          '<label><span>Service interval (km)</span><input data-x="interval" type="number" min="0" step="500" value="15000" /></label>' +
          '<button class="primary" data-x="addveh">Add vehicle</button>' +
        '</div>' +
        '<p class="muted small" data-x="vehstatus"></p>' +
        '<div data-x="vehs"></div>' +
      '</div>' +
      '<div class="panel">' +
        '<div class="row"><div><h2>Quick log</h2><p class="muted small">Record one entry. Data is saved locally (IndexedDB).</p></div>' +
          '<div class="muted small" data-x="weekspan"></div></div>' +
        '<div class="row">' +
          '<label><span>Type</span><select data-x="type"><option value="service">Service</option><option value="charge">Charge</option><option value="expense">Expense</option></select></label>' +
          '<label><span>Date</span><input data-x="date" type="date" /></label>' +
          '<label><span>Odometer (km)</span><input data-x="odo" type="number" min="0" step="1" /></label>' +
          '<label><span>Cost</span><input data-x="cost" type="number" min="0" step="0.01" value="0" /></label>' +
          '<label><span>kWh (charge)</span><input data-x="kwh" type="number" min="0" step="0.1" value="0" /></label>' +
          '<label><span>Location</span><input data-x="location" placeholder="Fast charger, HQ" /></label>' +
          '<label><span>Description</span><input data-x="desc" list="item-list" placeholder="Oil change" /></label>' +
          '<datalist id="item-list" data-x="itemdl"></datalist>' +
          '<button class="primary" data-x="add">Log entry</button>' +
        '</div>' +
        '<p class="muted small" data-x="status"></p>' +
      '</div>' +
      '<div class="panel">' +
        '<h2>Cost statistics</h2>' +
        '<div class="row">' +
          '<label><span>Vehicle</span><select data-x="cveh"><option value="">All vehicles</option></select></label>' +
          '<label><span>Year</span><select data-x="year"></select></label>' +
        '</div>' +
        '<div data-x="csum"></div>' +
        '<p class="muted small">Monthly cost</p>' +
        '<div data-x="line"></div>' +
        '<div data-x="bar"></div>' +
      '</div>' +
      '<div class="panel">' +
        '<h2>Service reminder</h2>' +
        '<p class="muted small" data-x="remind"></p>' +
      '</div>' +
      '<div class="panel">' +
        '<h2>AI service prediction</h2>' +
        '<p class="muted small">Predict the next service items and cost range from your own history with your own Gemini key. A prediction is an estimate, not a manufacturer specification.</p>' +
        '<div class="row"><button class="ghost" data-x="predict">Generate prediction</button><button class="ghost" data-x="predictmock">Demo prediction</button></div>' +
        '<div data-x="predout"></div>' +
      '</div>' +
      '<div class="panel">' +
        '<h2>Data</h2>' +
        '<div class="row">' +
          '<button class="ghost" data-x="exp">Export CSV (Pro)</button>' +
          '<label class="ghost-btn"><input type="file" accept=".csv" data-x="imp" style="display:none" />Import CSV (Pro)</label>' +
        '</div>' +
        '<p class="muted small" data-x="dataStatus"></p>' +
      '</div>' +
      '<div class="panel">' +
        '<h2>Service items</h2>' +
        '<p class="muted small">Built-in items are always available. Add your own items (Pro).</p>' +
        '<div class="row"><input data-x="newitem" placeholder="Brake flush" /><button class="ghost" data-x="additem">Add</button></div>' +
        '<div data-x="itemlist"></div>' +
      '</div>';

    const q = (x) => el.querySelector('[data-x="' + x + '"]');
    const show = (t) => { q('status').textContent = t || ''; };
    const showData = (t) => { q('dataStatus').textContent = t || ''; };
    if (!pro) show('Free: up to ' + week.max + ' entries/week, ' + freeVehicles + ' vehicle, up to ' + aiLimit.max + ' AI predictions/month. ' + (!cfg.buyoutLink ? 'Pro is coming soon.' : 'Upgrade to Pro for no limits.'));
    q('date').value = isoDay();

    async function fillYears() {
      const all = await api.listEntries({});
      const years = [...new Set(all.map((r) => String(r.date || '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort().reverse();
      const sel = q('year');
      const cur = sel.value;
      sel.innerHTML = '<option value="">All years</option>' + years.map((y) => '<option value="' + y + '">' + y + '</option>').join('');
      if (cur) sel.value = cur;
    }

    async function renderVehicles() {
      const list = await api.listVehicles();
      const sel = q('curveh');
      sel.innerHTML = list.map((v) => '<option value="' + v.id + '"' + (Number(v.id) === Number(currentVehicleId()) ? ' selected' : '') + '>' + esc(v.plate || v.model || ('Vehicle ' + v.id)) + '</option>').join('');
      q('cveh').innerHTML = '<option value="">All vehicles</option>' + list.map((v) => '<option value="' + v.id + '">' + esc(v.plate || v.model || ('Vehicle ' + v.id)) + '</option>').join('');
      q('vcount').textContent = 'Vehicles: ' + list.length + ' / ' + (isPro() ? maxVehicles : freeVehicles);
      q('vehs').innerHTML = list.length ? '<div class="row">' + list.map((v) =>
        '<span>' + esc(v.plate || v.model || ('Vehicle ' + v.id)) + ' (' + esc(v.type) + (v.year ? ', ' + esc(v.year) : '') + (v.serviceIntervalKm ? ', every ' + Number(v.serviceIntervalKm).toLocaleString() + ' km' : '') + ')</span>' +
        '<button class="ghost small" data-vdel="' + v.id + '">remove</button>').join('') + '</div>' : '<p class="muted small">No vehicles yet.</p>';
      el.querySelectorAll('[data-vdel]').forEach((b) => b.addEventListener('click', async () => {
        await api.removeVehicle(Number(b.getAttribute('data-vdel')));
        await renderVehicles(); await renderCosts();
      }));
      if (sel.value) setCurrentVehicle(Number(sel.value));
    }

    async function renderItems() {
      const list = await api.listItems();
      q('itemdl').innerHTML = list.map((i) => '<option value="' + esc(i.name) + '"></option>').join('');
      q('itemlist').innerHTML = '<div class="row">' + list.map((i) =>
        '<span>' + esc(i.name) + (i.builtin ? '' : '') + '</span>' +
        (i.builtin ? '' : '<button class="ghost small" data-idel="' + i.id + '">x</button>')).join('') + '</div>';
      el.querySelectorAll('[data-idel]').forEach((b) => b.addEventListener('click', async () => {
        await api.removeItem(Number(b.getAttribute('data-idel')));
        await renderItems();
      }));
    }

    async function renderMeta() {
      const remaining = isPro() ? '\u221e' : week.remaining();
      q('weekspan').textContent = 'Entries left this week: ' + remaining + (isPro() ? ' (Pro)' : '');
      const ns = await api.nextService();
      q('remind').textContent = ns.text;
    }

    async function renderCosts() {
      const vid = q('cveh').value;
      const year = q('year').value;
      const c = await api.costs({ vehicleId: vid === '' ? null : Number(vid), year: year === '' ? null : Number(year) });
      const parts = ['Entries: ' + c.entries, 'Total: ' + money(c.total)];
      if (c.spanKm > 0) parts.push('Distance span: ' + c.spanKm.toLocaleString() + ' km');
      if (c.unitValue != null) parts.push(c.unit + ': ' + money(c.unitValue));
      q('csum').innerHTML = '<p class="muted small">' + parts.join(' \u00b7 ') + '</p>' +
        Object.keys(c.byType).map((k) => '<p class="muted small">\u2022 ' + esc(k) + ': ' + c.byType[k].count + ' entries, ' + money(c.byType[k].total) + '</p>').join('');
      const series = await api.monthlySeries(12, vid === '' ? null : Number(vid));
      q('line').innerHTML = svgLine(series, 640, 130);
      q('bar').innerHTML = '<p class="muted small">Monthly cost (bars)</p>' + svgBars(series, 640, 110);
    }

    function renderPrediction(data) {
      if (!data || !Array.isArray(data.items) || !data.items.length) { q('predout').innerHTML = '<p class="muted small">No prediction returned.</p>'; return; }
      q('predout').innerHTML = '<div class="panel compact">' + data.items.map((i) =>
        '<div class="row"><span>' + esc(i.name || '') + '</span><span class="muted small">' +
        'next at ' + (Number(i.dueMileageKm) || 0).toLocaleString() + ' km \u00b7 ' + money(i.costLow) + ' \u2013 ' + money(i.costHigh) + '</span></div>').join('') +
        (data.notes ? '<p class="muted small">' + esc(data.notes) + '</p>' : '') +
        '</div>';
    }

    q('curveh').addEventListener('change', async () => {
      setCurrentVehicle(Number(q('curveh').value));
      await renderVehicles(); await renderCosts(); await renderMeta();
    });
    q('cveh').addEventListener('change', renderCosts);
    q('year').addEventListener('change', renderCosts);

    q('addveh').addEventListener('click', async () => {
      const r = await api.addVehicle({ plate: q('plate').value, model: q('model').value, year: q('year').value, type: q('ftype').value, serviceIntervalKm: q('interval').value });
      if (r.ok) { q('vehstatus').textContent = 'Added. Vehicles: ' + r.count; }
      else q('vehstatus').textContent = r.error;
      await renderVehicles(); await renderMeta();
    });

    q('add').addEventListener('click', async () => {
      show('Saving\u2026');
      const r = await api.addEntry({
        type: q('type').value, date: q('date').value, odometer: q('odo').value, cost: q('cost').value,
        kwh: q('kwh').value, location: q('location').value, description: q('desc').value, vehicleId: currentVehicleId()
      });
      show(r.ok ? 'Logged.' + (r.remaining >= 0 ? ' ' + r.remaining + ' entries left this week.' : '') : r.error);
      if (r.ok) { q('desc').value = ''; q('kwh').value = '0'; await renderCosts(); await renderMeta(); }
    });

    q('predict').addEventListener('click', async () => {
      q('predout').innerHTML = '<p class="muted small">Generating\u2026</p>';
      const r = await api.predictService({});
      if (r.ok) renderPrediction(r.data);
      else q('predout').innerHTML = '<p class="muted small">' + esc(r.error || 'Prediction failed.') + '</p>';
    });

    q('predictmock').addEventListener('click', async () => {
      const r = await api.predictService({ mock: true });
      if (r.ok) renderPrediction(r.data);
      else q('predout').innerHTML = '<p class="muted small">' + esc(r.error || 'Prediction failed.') + '</p>';
    });

    q('exp').addEventListener('click', async () => {
      const r = await api.csvExport();
      showData(r.ok ? 'Exported ' + (r.fileName || 'CSV') + '.' : r.error);
    });

    q('imp').addEventListener('change', async () => {
      const f = q('imp').files[0];
      if (!f) return;
      const text = await f.text();
      const r = await api.csvImport(text);
      showData(r.ok ? 'Imported ' + r.imported + ' rows.' : r.error);
      await renderCosts(); await renderMeta();
      q('imp').value = '';
    });

    q('additem').addEventListener('click', async () => {
      const r = await api.addItem(q('newitem').value);
      if (r.ok) { q('newitem').value = ''; await renderItems(); }
      else showData(r.error);
    });

    await renderVehicles();
    await renderItems();
    await renderMeta();
    await fillYears();
    await renderCosts();
  }

  return {
    week, listVehicles, currentVehicleId, currentVehicleName, setCurrentVehicle, addVehicle, updateVehicle, removeVehicle, ensureVehicle,
    listEntries, addEntry, removeEntry, costs, monthlySeries, nextService, recentText, predictService,
    csvString, parseCsv, csvImport, csvExport, listItems, addItem, removeItem, render
  };
}
