/*
 * Videohub XY panel - Home Assistant custom Lovelace card.
 * Works with the select entities published by videohub_bridge.py
 * (friendly name "Out NN <label>", options "NN - <input label>").
 *
 *   type: custom:videohub-xy-card
 *   title: Videohub
 *   take_mode: true              # true = stage routes then press TAKE, false = route on click
 *   protected: [1, 2, 3, 4, 40]  # output numbers that need UNLOCK + confirmation
 *   protected_names: [FINAL]     # ...or any output whose label contains one of these
 *   outputs: [1, 2, 12, 40]      # optional: only show these outputs
 *   inputs: [1, 2, 3]            # optional: only show these inputs
 *
 * Second card, same file: hardware-style panel (like Videohub Smart Control Pro):
 *   type: custom:videohub-panel-card   (same options; pick DESTINATION, then SOURCE, then TAKE)
 *   preview: camera.my_camera          # optional small live thumbnail inside the panel
 *   sources_first: true   # SOURCES row above DESTINATIONS (default); false = destinations first
 *   preview_width: 200                 # thumbnail width in px (default 200)
 *   preview_view: live                 # live | auto
 */
const VH_VERSION = '1.14.1';

const VH_LOCK =
  '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12 1a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2h-1V6a5 5 0 0 0-5-5zm-3 8V6a3 3 0 1 1 6 0v3z"/></svg>';

const pad = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

class VideohubXYCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._pending = new Map(); // output number -> input number
    this._unlocked = false;
    this._unlockTimer = null;
    this._q = '';
    this._sig = '';
    this._built = false;
  }

  setConfig(config) {
    this._config = Object.assign(
      { title: 'Videohub', take_mode: true, protected: [], protected_names: [],
        outputs: null, inputs: null, cell: 26, header_height: 150, label_width: 210,
        height: '70vh', relock_seconds: 60, zoom: 1.25 },
      config || {}
    );
    this._takeMode = this._config.take_mode !== false;
    this._zoom = this._loadZoom();
    this._pending.clear();
    this._built = false;
    this._sig = '';
    if (this._hass) this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  _loadZoom() {
    let z = NaN;
    try { z = parseFloat(window.localStorage.getItem('videohub-xy-zoom')); } catch (e) { /* ignore */ }
    if (!(z > 0)) z = parseFloat(this._config.zoom) || 1;
    return Math.min(2.5, Math.max(0.7, z));
  }

  _setZoom(z) {
    this._zoom = Math.min(2.5, Math.max(0.7, Math.round(z * 100) / 100));
    try { window.localStorage.setItem('videohub-xy-zoom', String(this._zoom)); } catch (e) { /* ignore */ }
    this.shadowRoot.querySelector('ha-card').style.setProperty('--z', this._zoom);
  }

  getCardSize() { return 12; }
  static getStubConfig() { return { title: 'Videohub' }; }

  // ---- data -------------------------------------------------------------
  _collect() {
    const outs = [];
    for (const [id, st] of Object.entries(this._hass.states || {})) {
      if (!id.startsWith('select.')) continue;
      const m = /(?:^|\s)Out (\d+) (.+)$/.exec(st.attributes.friendly_name || '');
      const opts = st.attributes.options;
      if (!m || !Array.isArray(opts) || !opts.length || !/^\d+ - /.test(opts[0])) continue;
      const cur = /^(\d+) - /.exec(st.state || '');
      outs.push({ id, n: +m[1], name: m[2], opts, cur: cur ? +cur[1] : null,
                  avail: st.state !== 'unavailable' && st.state !== 'unknown' });
    }
    outs.sort((a, b) => a.n - b.n);
    const ins = [];
    if (outs.length) {
      for (const o of outs[0].opts) {
        const m = /^(\d+) - (.*)$/.exec(o);
        if (m) ins.push({ n: +m[1], name: m[2] });
      }
    }
    return { outs, ins };
  }

  _isProtected(o) {
    const c = this._config;
    const ov = this._locks()[o.n];
    if (ov === true || ov === false) return ov;
    return c.protected.includes(o.n) ||
      c.protected_names.some((s) => o.name.toLowerCase().includes(String(s).toLowerCase()));
  }

  _locks() {
    try { return JSON.parse(window.localStorage.getItem('videohub-locks')) || {}; } catch (e) { return {}; }
  }

  _toggleOutLock(o) {
    const m = this._locks();
    m[o.n] = !this._isProtected(o);
    try { window.localStorage.setItem('videohub-locks', JSON.stringify(m)); } catch (e) { /* ignore */ }
    this._toast(`OUT ${pad(o.n)} ${m[o.n] ? 'locked' : 'unlocked'}`);
    this._sig = '';
    this._update();
  }

  _visible(data) {
    const c = this._config, q = this._q.trim().toLowerCase();
    let outs = data.outs, ins = data.ins;
    if (Array.isArray(c.outputs)) outs = outs.filter((o) => c.outputs.includes(o.n));
    if (Array.isArray(c.inputs)) ins = ins.filter((i) => c.inputs.includes(i.n));
    if (q) {
      const fo = outs.filter((o) => (pad(o.n) + ' ' + o.name).toLowerCase().includes(q));
      const fi = ins.filter((i) => (pad(i.n) + ' ' + i.name).toLowerCase().includes(q));
      if (fo.length) outs = fo;
      if (fi.length) ins = fi;
    }
    return { outs, ins };
  }

  // ---- lifecycle --------------------------------------------------------
  _update() {
    if (!this._config || !this._hass) return;
    const data = this._collect();
    const sig = JSON.stringify([
      data.outs.map((o) => [o.n, o.name, o.cur, o.avail]), data.ins.map((i) => [i.n, i.name]),
      [...this._pending], this._unlocked, this._takeMode, this._q, this._sel, this._lockEdit, JSON.stringify(this._locks()),
    ]);
    if (this._built && sig === this._sig) return;
    this._sig = sig;
    this._data = data;
    if (!this._built) this._build();
    this._render();
  }

  _build() {
    const c = this._config;
    this.shadowRoot.innerHTML = `
<style>
  :host { display:block; }
  ha-card { display:block; overflow:hidden; --vh-bg: var(--card-background-color, #1c1c1c);
    --vh-fg: var(--primary-text-color, #e6e6e6); --vh-dim: var(--secondary-text-color, #8a8f98);
    --vh-grid: color-mix(in srgb, var(--vh-fg) 11%, transparent);
    --vh-grid2: color-mix(in srgb, var(--vh-fg) 28%, transparent);
    --vh-hl: color-mix(in srgb, var(--primary-color, #3b82f6) 16%, transparent);
    --vh-hls: color-mix(in srgb, var(--primary-color, #3b82f6) 16%, var(--vh-bg));
    --vh-on: #22c55e; --vh-pend: #f59e0b; --vh-warn: #ef4444;
    --z:1; --lw:calc(${c.label_width}px * var(--z)); --hh:calc(${c.header_height}px * var(--z)); --cs:calc(${c.cell}px * var(--z)); }
  .bar { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:12px 14px;
    border-bottom:1px solid var(--vh-grid); }
  .title { font-size:16px; font-weight:600; letter-spacing:.3px; margin-right:6px; }
  .stat { display:flex; align-items:center; gap:7px; font:12px ui-monospace,Consolas,monospace; color:var(--vh-dim); }
  .dot { width:9px; height:9px; border-radius:50%; background:var(--vh-dim); }
  .dot.ok { background:var(--vh-on); box-shadow:0 0 6px var(--vh-on); }
  .dot.bad { background:var(--vh-warn); box-shadow:0 0 6px var(--vh-warn); }
  .sp { flex:1; }
  input.q { background:transparent; color:var(--vh-fg); border:1px solid var(--vh-grid2); border-radius:8px;
    padding:6px 10px; font:13px inherit; width:150px; outline:none; }
  input.q:focus { border-color: var(--primary-color,#3b82f6); }
  button { font:600 12px ui-monospace,Consolas,monospace; letter-spacing:.6px; color:var(--vh-fg);
    background:transparent; border:1px solid var(--vh-grid2); border-radius:8px; padding:7px 12px; cursor:pointer; }
  button:hover { background:var(--vh-hl); }
  button.on { background:var(--vh-pend); border-color:var(--vh-pend); color:#111; }
  button.take { background:var(--vh-on); border-color:var(--vh-on); color:#06220f; }
  button.take[disabled], button.clr[disabled] { opacity:.35; cursor:default; background:transparent; color:var(--vh-fg); border-color:var(--vh-grid2); }
  button.lock.unl { background:var(--vh-warn); border-color:var(--vh-warn); color:#fff; }
  .seg { display:inline-flex; } .seg button { border-radius:0; } .seg button:first-child { border-radius:8px 0 0 8px; }
  .seg button:last-child { border-radius:0 8px 8px 0; border-left:0; }
  .seg button.sel { background:var(--primary-color,#3b82f6); border-color:var(--primary-color,#3b82f6); color:#fff; }
  .pend { padding:8px 14px; border-bottom:1px solid var(--vh-grid); display:flex; flex-wrap:wrap; gap:6px;
    font:12px ui-monospace,Consolas,monospace; }
  .pend:empty { display:none; }
  .chip { border:1px solid var(--vh-pend); color:var(--vh-pend); border-radius:6px; padding:3px 8px; }
  .chip.p { border-color:var(--vh-warn); color:var(--vh-warn); }
  .toast { font:12px ui-monospace,Consolas,monospace; color:var(--vh-warn); }
  .scroll { overflow:auto; max-height:${esc(c.height)}; }
  .mx { display:grid; width:max-content; position:relative; }
  .corner, .ih, .oh { background:var(--vh-bg); }
  .corner { display:flex; align-items:flex-end; padding:0 10px 8px; font:10px ui-monospace,Consolas,monospace;
    letter-spacing:1px; color:var(--vh-dim); position:sticky; top:0; left:0; z-index:4; border-right:1px solid var(--vh-grid2);
    border-bottom:1px solid var(--vh-grid2); }
  .ih { position:sticky; top:0; z-index:2; border-bottom:1px solid var(--vh-grid2); border-right:1px solid var(--vh-grid);
    display:flex; align-items:flex-end; justify-content:center; padding-bottom:6px; }
  .ih span { writing-mode:vertical-rl; transform:rotate(180deg); white-space:nowrap;
    font:calc(11px * var(--z)) ui-monospace,Consolas,monospace; color:var(--vh-fg); max-height:calc(var(--hh) - 12px); overflow:hidden; text-overflow:ellipsis; }
  .oh { position:sticky; left:0; z-index:1; display:flex; align-items:center; gap:6px; padding:0 8px;
    border-right:1px solid var(--vh-grid2); border-bottom:1px solid var(--vh-grid);
    font:calc(11px * var(--z)) ui-monospace,Consolas,monospace; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .oh b { color:var(--vh-dim); font-weight:600; }
  .oh .lk { color:var(--vh-warn); display:inline-flex; }
  .oh.off { opacity:.35; }
  .x { position:relative; cursor:pointer; border-right:1px solid var(--vh-grid); border-bottom:1px solid var(--vh-grid); }
  .x.g8 { border-right-color:var(--vh-grid2); } .x.r8, .oh.r8 { border-bottom-color:var(--vh-grid2); }
  .x::after { content:''; position:absolute; inset:calc(var(--cs) * .27); border-radius:50%; background:transparent;
    transition:background .12s, transform .12s; }
  .x:hover::after { background:color-mix(in srgb, var(--vh-fg) 30%, transparent); }
  .x.on::after { background:var(--vh-on); box-shadow:0 0 7px var(--vh-on); }
  .x.pd::after { background:var(--vh-pend); box-shadow:0 0 7px var(--vh-pend); animation:pulse 1s infinite; }
  .x.off { cursor:not-allowed; opacity:.3; }
  /* 3D crosspoint keys with bright LEDs */
  .x::before { content:''; position:absolute; inset:2px; border-radius:6px; pointer-events:none;
    background:linear-gradient(#2c3037,#1b1e23);
    box-shadow:inset 0 1px 0 rgba(255,255,255,.18), inset 0 -3px 0 rgba(0,0,0,.45), 0 1px 2px rgba(0,0,0,.6); }
  .x:hover::before { background:linear-gradient(#3a4049,#252a31); }
  .x:active::before { box-shadow:inset 0 2px 5px rgba(0,0,0,.7); }
  .x::after { inset:calc(var(--cs) * .3) !important; z-index:1; background:radial-gradient(circle at 35% 30%, #4b525c, #23272d) !important;
    box-shadow:inset 0 1px 1px rgba(255,255,255,.15), inset 0 -1px 2px rgba(0,0,0,.6) !important; }
  .x:hover::after { background:radial-gradient(circle at 35% 30%, #7b8594, #3a414b) !important; }
  .x.on::before { background:linear-gradient(#1c6b3a,#0c3a1e); box-shadow:inset 0 1px 0 rgba(255,255,255,.35), inset 0 -3px 0 rgba(0,0,0,.45), 0 0 14px #22c55e99; }
  .x.on::after { background:radial-gradient(circle at 35% 30%, #eafff1, #4ade80 45%, #16a34a) !important;
    box-shadow:0 0 6px #86efac, 0 0 14px #22c55e, 0 0 26px #22c55eaa !important; }
  .x.pd::before { background:linear-gradient(#8a5a0c,#4b2f05); box-shadow:inset 0 1px 0 rgba(255,255,255,.35), inset 0 -3px 0 rgba(0,0,0,.45), 0 0 14px #f59e0bbb; }
  .x.pd::after { background:radial-gradient(circle at 35% 30%, #fff7e0, #fbbf24 45%, #d97706) !important;
    box-shadow:0 0 6px #fde68a, 0 0 14px #f59e0b, 0 0 26px #f59e0bcc !important; }
  .x.off::before { opacity:.5; }
  .oh, .ih span { font-weight:600; }
  .oh b { color:#fbbf24; } 
  .ih span { color:#bcd4ff; }
  .oh { color:#ffe8b8; }
  /* 3D toolbar keys + LCD bezels (panel card) */
  .bar button { position:relative; border-radius:8px; border:1px solid rgba(255,255,255,.18); color:#fff; text-shadow:0 1px 1px #0008;
    background:linear-gradient(#5b616b,#3a3e45); filter:drop-shadow(0 3px 2px #000a); transition:transform .05s; }
  .bar button::after::after { content:''; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
    background:linear-gradient(rgba(255,255,255,.2), rgba(255,255,255,0) 48%, rgba(0,0,0,.2));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.4), inset 0 -4px 0 rgba(0,0,0,.4), inset 1px 0 0 rgba(255,255,255,.1), inset -1px 0 0 rgba(0,0,0,.25); }
  .bar button:hover:hover { filter:drop-shadow(0 3px 2px #000a) brightness(1.2); }
  .bar button:active:active { transform:translateY(3px); filter:drop-shadow(0 0 1px #000a); }
  .bar button:active::after:active::after { box-shadow:inset 0 2px 5px rgba(0,0,0,.6); }
  #zOut, #zIn { background:linear-gradient(#6b7280,#3f444d); }
  #mTake, #mAuto { background:linear-gradient(#4b5563,#2b303a); }
  .seg button.sel { background:linear-gradient(#3b82f6,#1d4ed8) !important; border-color:#93c5fd !important; box-shadow:0 0 10px #3b82f688; }
  #lkEdit { background:linear-gradient(#d97706,#92400e); border-color:#fbbf24; }
  #lock { background:linear-gradient(#b91c1c,#7f1d1d); border-color:#f87171; }
  button.lock.unl { background:linear-gradient(#22c55e,#15803d) !important; border-color:#86efac !important; color:#04210f; }
  #lkEdit.unl { background:linear-gradient(#fde047,#ca8a04) !important; border-color:#fef08a !important; color:#2a1d00; }
  #clr { background:linear-gradient(#ea580c,#9a3412); border-color:#fdba74; }
  #take { background:linear-gradient(#22c55e,#15803d); border-color:#86efac; color:#04210f; text-shadow:none; }
  .bar button { background:linear-gradient(#8b5cf6,#5b21b6); border-color:#c4b5fd; }
  .bar button[disabled] { filter:grayscale(.8) brightness(.7) drop-shadow(0 2px 1px #000a); cursor:default; transform:none; }
  /* 3D name tiles: destinations (rows, amber) and sources (columns, blue) */
  .oh::before, .ih::before { content:''; position:absolute; inset:2px; border-radius:7px; z-index:-1; pointer-events:none; }
  .oh::before { background:linear-gradient(#6b4a10,#3a2708); border:1px solid #f59e0b;
    box-shadow:inset 0 1px 0 rgba(255,255,255,.3), inset 0 -3px 0 rgba(0,0,0,.45), 0 2px 3px rgba(0,0,0,.6); }
  .ih::before { background:linear-gradient(#1d4f9a,#0f2a55); border:1px solid #3b82f6;
    box-shadow:inset 0 1px 0 rgba(255,255,255,.3), inset 0 -3px 0 rgba(0,0,0,.45), 0 2px 3px rgba(0,0,0,.6); }
  .oh { color:#e9dcc2 !important; padding-left:12px; text-shadow:none; font-weight:500; }
  .oh b { color:#e8c97a !important; }
  .ih span { color:#c9d8ee !important; text-shadow:none; position:relative; font-weight:500; }
  .oh:hover::before { filter:brightness(1.25); } .ih:hover::before { filter:brightness(1.25); }
  /* softer text: no pure white */
  .key .nm { color:#d3d8e0 !important; font-weight:600; }
  .lcd .lc:first-child b { color:#eadcb8 !important; } .lcd .lc:nth-child(2) b { color:#c3d6ee !important; }
  .bar button { color:#e1e5eb; text-shadow:none; }
  .seg button.sel { color:#eef3ff !important; }
  .key.air, .key.pvw { color:#e6ebf2 !important; }
  .key.air .nm, .key.pvw .nm { color:#f1e6e6 !important; }
  @keyframes pulse { 50% { transform:scale(.6); } }
  .legend { display:flex; gap:16px; padding:9px 14px; border-top:1px solid var(--vh-grid);
    font:11px ui-monospace,Consolas,monospace; color:var(--vh-dim); }
  .legend i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
  .empty { padding:30px; text-align:center; color:var(--vh-dim); }
</style>
<ha-card>
  <div class="bar">
    <span class="title">${esc(c.title)}</span>
    <span class="stat"><i class="dot" id="dot"></i><span id="stat"></span></span>
    <span class="toast" id="toast"></span>
    <span class="sp"></span>
    <input class="q" id="q" type="search" placeholder="Filter..." />
    <span class="seg"><button id="zOut" title="Smaller">A-</button><button id="zIn" title="Larger">A+</button></span>
    <span class="seg"><button id="mTake">TAKE</button><button id="mAuto">AUTO</button></span>
    <button class="lock" id="lock"></button>
    <button class="clr" id="clr">CLEAR</button>
    <button class="take" id="take">TAKE</button>
  </div>
  <div class="pend" id="pend"></div>
  <div class="scroll"><div class="mx" id="mx"></div></div>
  <div class="legend"><span><i style="background:var(--vh-on)"></i>routed</span>
    <span><i style="background:var(--vh-pend)"></i>pending</span>
    <span style="color:var(--vh-warn)">${VH_LOCK} protected output</span></div>
  <style id="hl"></style>
</ha-card>`;
    const $ = (id) => this.shadowRoot.getElementById(id);
    this._el = { dot: $('dot'), stat: $('stat'), toast: $('toast'), q: $('q'), mTake: $('mTake'),
      mAuto: $('mAuto'), lock: $('lock'), clr: $('clr'), take: $('take'), pend: $('pend'),
      mx: $('mx'), hl: $('hl') };
    $('zOut').addEventListener('click', () => this._setZoom(this._zoom - 0.1));
    $('zIn').addEventListener('click', () => this._setZoom(this._zoom + 0.1));
    this._el.q.addEventListener('input', () => { this._q = this._el.q.value; this._update(); });
    this._el.mTake.addEventListener('click', () => { this._takeMode = true; this._update(); });
    this._el.mAuto.addEventListener('click', () => { this._takeMode = false; this._pending.clear(); this._update(); });
    this._el.lock.addEventListener('click', () => this._toggleLock());
    this._el.clr.addEventListener('click', () => { this._pending.clear(); this._update(); });
    this._el.take.addEventListener('click', () => this._take());
    const mx = this._el.mx;
    mx.addEventListener('click', (e) => { const x = e.target.closest('.x'); if (x) this._cell(+x.dataset.r, +x.dataset.c); });
    mx.addEventListener('mouseover', (e) => {
      const t = e.target.closest('.x');
      this._el.hl.textContent = t
        ? `.x[data-r="${t.dataset.r}"],.x[data-c="${t.dataset.c}"]{background:var(--vh-hl)}.oh[data-r="${t.dataset.r}"],.ih[data-c="${t.dataset.c}"]{background:var(--vh-hls)}`
        : '';
    });
    mx.addEventListener('mouseleave', () => { this._el.hl.textContent = ''; });
    this._setZoom(this._zoom);
    this._built = true;
  }

  // Router outputs (by number) that feed an ATEM input currently on air.
  // config: atem_externals: { "EXT 1": 1, "EXT 2": 25 }  (ATEM source label -> router output)
  _airOuts(pvw) {
    const ext = this._config.atem_externals, res = new Map();
    if (!ext || !this._hass) return res;
    const lab = new Map(Object.keys(ext).map((k) => [k.toLowerCase(), k]));
    const on = new Set(), keyers = {}, pv = new Set();
    for (const [id, st] of Object.entries(this._hass.states || {})) {
      const name = (st.attributes && st.attributes.friendly_name) || '';
      const dom = id.split('.')[0];
      let m;
      if (dom === 'select' && /(?:^|\s)ME\d+ Program$/.test(name)) on.add(String(st.state).toLowerCase());
      else if (dom === 'select' && /(?:^|\s)ME\d+ Preview$/.test(name)) pv.add(String(st.state).toLowerCase());
      else if (dom === 'select' && (m = /(?:^|\s)(ME\d+ Key\d+|DSK\d+) (Fill|Key)$/.exec(name))) {
        (keyers[m[1]] = keyers[m[1]] || []).push(String(st.state).toLowerCase());
      } else if (dom === 'switch' && (m = /(?:^|\s)(ME\d+ Key\d+|DSK\d+) On Air$/.exec(name)) && st.state === 'on') {
        (keyers[m[1]] = keyers[m[1]] || []).on = true;
      }
    }
    Object.keys(keyers).forEach((k) => { if (keyers[k].on) keyers[k].forEach((x) => on.add(x)); });
    if (pvw) { pv.forEach((x) => { if (lab.has(x) && !on.has(x)) res.set(+ext[lab.get(x)], lab.get(x)); }); return res; }
    on.forEach((x) => { if (lab.has(x)) res.set(+ext[lab.get(x)], lab.get(x)); });
    return res;
  }

  _render() {
    const { outs, ins } = this._visible(this._data);
    const all = this._data.outs;
    const off = all.filter((o) => !o.avail).length;
    const el = this._el;
    el.dot.className = 'dot ' + (!all.length || off === all.length ? 'bad' : 'ok');
    el.stat.textContent = !all.length
      ? 'NO VIDEOHUB ENTITIES'
      : off === all.length ? 'BRIDGE OFFLINE'
      : `${all.length} OUT \u00b7 ${this._data.ins.length} IN` + (off ? ` \u00b7 ${off} OFFLINE` : '');
    el.mTake.classList.toggle('sel', this._takeMode);
    el.mAuto.classList.toggle('sel', !this._takeMode);
    el.lock.className = 'lock' + (this._unlocked ? ' unl' : '');
    el.lock.innerHTML = (this._unlocked ? 'UNLOCKED' : 'LOCKED') + ' ' + VH_LOCK;
    el.take.style.display = el.clr.style.display = this._takeMode ? '' : 'none';
    el.take.disabled = el.clr.disabled = !this._pending.size;
    el.take.textContent = this._pending.size ? `TAKE (${this._pending.size})` : 'TAKE';

    el.pend.innerHTML = [...this._pending].map(([o, i]) => {
      const out = all.find((x) => x.n === o), inp = this._data.ins.find((x) => x.n === i);
      return `<span class="chip${out && this._isProtected(out) ? ' p' : ''}">OUT ${pad(o)} ${esc(out ? out.name : '')} \u2190 IN ${pad(i)} ${esc(inp ? inp.name : '')}</span>`;
    }).join('');

    if (!outs.length || !ins.length) {
      el.mx.style.gridTemplateColumns = '1fr';
      el.mx.innerHTML = '<div class="empty">No Videohub outputs found. Is the bridge running?</div>';
      return;
    }
    el.mx.style.gridTemplateColumns = `var(--lw) repeat(${ins.length}, var(--cs))`;
    el.mx.style.gridTemplateRows = `var(--hh) repeat(${outs.length}, var(--cs))`;
    let h = '<div class="corner">OUTPUT \u2193 &nbsp;/&nbsp; INPUT \u2192</div>';
    ins.forEach((i) => { h += `<div class="ih" data-c="${i.n}" title="IN ${pad(i.n)} ${esc(i.name)}"><span>${pad(i.n)} ${esc(i.name)}</span></div>`; });
    outs.forEach((o) => {
      const r8 = o.n % 8 === 0 ? ' r8' : '';
      h += `<div class="oh${o.avail ? '' : ' off'}${r8}" data-r="${o.n}" title="OUT ${pad(o.n)} ${esc(o.name)}">` +
        (this._isProtected(o) ? `<span class="lk">${VH_LOCK}</span>` : '') + `<b>${pad(o.n)}</b>${esc(o.name)}</div>`;
      ins.forEach((i) => {
        const cls = 'x' + (o.cur === i.n ? ' on' : '') + (this._pending.get(o.n) === i.n ? ' pd' : '') +
          (o.avail ? '' : ' off') + (i.n % 8 === 0 ? ' g8' : '') + r8;
        h += `<div class="${cls}" data-r="${o.n}" data-c="${i.n}" title="OUT ${pad(o.n)} ${esc(o.name)} \u2190 IN ${pad(i.n)} ${esc(i.name)}"></div>`;
      });
    });
    el.mx.innerHTML = h;
  }

  // ---- actions ----------------------------------------------------------
  _toast(msg) {
    this._el.toast.textContent = msg;
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => { this._el.toast.textContent = ''; }, 3500);
  }

  _toggleLock() {
    this._unlocked = !this._unlocked;
    clearTimeout(this._unlockTimer);
    if (this._unlocked) {
      this._unlockTimer = setTimeout(() => { this._unlocked = false; this._update(); }, this._config.relock_seconds * 1000);
    }
    this._update();
  }

  _cell(r, c) {
    const out = this._data.outs.find((o) => o.n === r);
    if (!out || !out.avail) return;
    if (this._isProtected(out) && !this._unlocked) {
      this._toast(`OUT ${pad(r)} is protected - press LOCKED to unlock`);
      return;
    }
    if (!this._takeMode) { this._apply([{ o: out, i: c }], true); return; }
    if (out.cur === c && !this._pending.has(r)) return;
    if (this._pending.get(r) === c || out.cur === c) this._pending.delete(r);
    else this._pending.set(r, c);
    this._update();
  }

  _take() {
    const list = [...this._pending].map(([o, i]) => ({ o: this._data.outs.find((x) => x.n === o), i })).filter((x) => x.o);
    if (list.length) this._apply(list, true);
  }

  async _apply(list, confirmProtected) {
    const prot = list.filter((x) => this._isProtected(x.o));
    if (confirmProtected && prot.length) {
      const names = prot.map((x) => `OUT ${pad(x.o.n)} ${x.o.name}`).join('\n');
      if (!window.confirm(`These protected outputs will change:\n\n${names}\n\nContinue?`)) return;
    }
    for (const { o, i } of list) {
      const option = o.opts.find((s) => parseInt(s, 10) === i);
      if (!option) continue;
      await this._hass.callService('select', 'select_option', { entity_id: o.id, option });
    }
    this._pending.clear();
    this._update();
  }
}


// ---------------------------------------------------------------------------
// Hardware-style panel: destination keys on top, source keys below, LCD strip.
// ---------------------------------------------------------------------------
class VideohubPanelCard extends VideohubXYCard {
  static getStubConfig() { return { title: 'Videohub Panel' }; }

  setConfig(config) { super.setConfig(Object.assign({ title: 'Videohub Panel' }, config || {})); }

  set hass(h) {
    super.hass = h;
    if (this._pv) this._pv.hass = h;
  }

  _mountPreview() {
    const c = this._config;
    const host = this.shadowRoot.getElementById('pv');
    if (!c.preview || !host) return;
    const make = (helpers) => {
      const el = helpers.createCardElement({ type: 'picture-entity', entity: c.preview,
        camera_view: c.preview_view || 'live', show_state: false, show_name: false,
        aspect_ratio: c.preview_aspect || '16:9' });
      el.hass = this._hass;
      host.appendChild(el);
      this._pv = el;
    };
    if (window.loadCardHelpers) {
      window.loadCardHelpers().then(make).catch(() => { host.textContent = 'preview unavailable'; });
    } else {
      host.textContent = 'preview unavailable';
    }
  }

  _build() {
    const c = this._config;
    this._pv = null;
    this.shadowRoot.innerHTML = `
<style>
  :host { display:block; }
  ha-card { display:block; overflow:hidden; --vh-bg: var(--card-background-color, #1c1c1c);
    --vh-fg: var(--primary-text-color, #e6e6e6); --vh-dim: var(--secondary-text-color, #8a8f98);
    --vh-grid: color-mix(in srgb, var(--vh-fg) 11%, transparent);
    --vh-grid2: color-mix(in srgb, var(--vh-fg) 28%, transparent);
    --vh-hl: color-mix(in srgb, var(--primary-color, #3b82f6) 16%, transparent);
    --vh-on: #22c55e; --vh-pend: #f59e0b; --vh-warn: #ef4444; --z:1; }
  .bar { display:flex; flex-wrap:wrap; align-items:center; gap:10px; padding:12px 14px; border-bottom:1px solid var(--vh-grid); }
  .title { font-size:16px; font-weight:600; letter-spacing:.3px; margin-right:6px; }
  .stat { display:flex; align-items:center; gap:7px; font:12px ui-monospace,Consolas,monospace; color:var(--vh-dim); }
  .dot { width:9px; height:9px; border-radius:50%; background:var(--vh-dim); }
  .dot.ok { background:var(--vh-on); box-shadow:0 0 6px var(--vh-on); }
  .dot.bad { background:var(--vh-warn); box-shadow:0 0 6px var(--vh-warn); }
  .sp { flex:1; }
  button { font:600 12px ui-monospace,Consolas,monospace; letter-spacing:.6px; color:var(--vh-fg); background:transparent;
    border:1px solid var(--vh-grid2); border-radius:8px; padding:7px 12px; cursor:pointer; }
  button:hover { background:var(--vh-hl); }
  button.take { background:var(--vh-on); border-color:var(--vh-on); color:#06220f; }
  button.take[disabled], button.clr[disabled] { opacity:.35; cursor:default; background:transparent; color:var(--vh-fg); border-color:var(--vh-grid2); }
  button.lock.unl { background:var(--vh-warn); border-color:var(--vh-warn); color:#fff; }
  .seg { display:inline-flex; } .seg button { border-radius:0; } .seg button:first-child { border-radius:8px 0 0 8px; }
  .seg button:last-child { border-radius:0 8px 8px 0; border-left:0; }
  .seg button.sel { background:var(--primary-color,#3b82f6); border-color:var(--primary-color,#3b82f6); color:#fff; }
  .toast { font:12px ui-monospace,Consolas,monospace; color:var(--vh-warn); }
  .lcd { display:flex; align-items:stretch; gap:12px; padding:12px 14px; border-bottom:1px solid var(--vh-grid); }
  .lc { flex:1; min-width:0; background:#0b1d33; border:1px solid #1f4a7a; border-radius:8px; padding:8px 12px;
    box-shadow:inset 0 0 14px #00000088; }
  .lc small { display:block; font:calc(10px * var(--z)) ui-monospace,Consolas,monospace; letter-spacing:1.2px; color:#6ea8e0; }
  .lc b { display:block; font:600 calc(20px * var(--z)) ui-monospace,Consolas,monospace; color:#dcecff; white-space:nowrap;
    overflow:hidden; text-overflow:ellipsis; margin-top:2px; }
  .lc.pd b { color:var(--vh-pend); }
  .knob { display:flex; flex-direction:column; gap:6px; justify-content:center; }
  .knob button { padding:5px 14px; }
  .pv { flex:none; width:${Number(c.preview_width) || 200}px; border-radius:8px; overflow:hidden; background:#000; display:flex;
    align-items:center; justify-content:center; color:var(--vh-dim); font:11px ui-monospace,Consolas,monospace;
    --ha-card-box-shadow:none; --ha-card-border-radius:0; --ha-card-border-width:0; }
  .pv > * { flex:1; min-width:0; }
  .sec { padding:10px 14px 4px; font:11px ui-monospace,Consolas,monospace; letter-spacing:1.4px; color:var(--vh-dim); }
  .frm { position:relative; margin:18px 14px 6px; padding:16px 0 4px; border:2px solid var(--vh-grid2); border-radius:12px; }
  .frm .keys { padding:6px 12px 10px; }
  .frl { position:absolute; top:-11px; left:16px; padding:0 10px; background:var(--vh-bg); font:700 13px ui-monospace,Consolas,monospace; letter-spacing:2px; }
  .frm.fd { border-color:#f59e0b; box-shadow:0 0 12px #f59e0b44, inset 0 0 12px #f59e0b14; } .fd .frl { color:#f59e0b; }
  .frm.fs { border-color:#3b82f6; box-shadow:0 0 12px #3b82f644, inset 0 0 12px #3b82f614; } .fs .frl { color:#60a5fa; }
  .keys { display:grid; gap:calc(6px * var(--z)); padding:6px 14px 10px;
    grid-template-columns:repeat(auto-fill, minmax(calc(84px * var(--z)), 1fr)); }
  .key { position:relative; min-height:calc(54px * var(--z)); padding:calc(6px * var(--z)) calc(7px * var(--z)) calc(9px * var(--z));
    border:1px solid var(--vh-grid2); border-radius:7px; cursor:pointer; user-select:none; overflow:hidden;
    background:linear-gradient(#2a2d33, #1d1f24); color:#e8eaee; }
  .key::after { content:''; position:absolute; left:0; right:0; bottom:0; height:3px; background:transparent; }
  .key:hover { filter:brightness(1.25); }
  .key small { display:flex; justify-content:space-between; font:calc(9px * var(--z)) ui-monospace,Consolas,monospace; color:#9aa0aa; }
  .key .nm { font:600 calc(12px * var(--z)) ui-monospace,Consolas,monospace; line-height:1.15; margin-top:2px;
    word-break:break-word; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .key em { display:block; font:normal calc(9px * var(--z)) ui-monospace,Consolas,monospace; color:#7f8590; margin-top:3px;
    white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .key .lk { color:var(--vh-warn); display:inline-flex; }
  .key.d.sel { background:linear-gradient(#5a4310, #3b2b08); border-color:var(--vh-pend); }
  .key.d.sel::after { background:var(--vh-pend); box-shadow:0 0 8px var(--vh-pend); }
  .key.s.cur { background:linear-gradient(#14532d, #0d3a20); border-color:var(--vh-on); }
  .key.s.cur::after { background:var(--vh-on); box-shadow:0 0 8px var(--vh-on); }
  .key.pd { border-color:var(--vh-pend); animation:blink 1s infinite; }
  .key.pd::after { background:var(--vh-pend); }
  .key.d.has em { color:var(--vh-pend); }
  .key.air, .key.d.air { background:linear-gradient(#b91c1c, #7f1212) !important; border-color:#ef4444 !important; color:#fff; }
  .key.air::after { background:#ef4444 !important; box-shadow:0 0 8px #ef4444; }
  .key.air em, .key.air small { color:#fecaca !important; }
  .key.pvw, .key.d.pvw { background:linear-gradient(#0891b2, #064e63) !important; border-color:#22f0ff !important; color:#fff; }
  .key.pvw::after { background:#22f0ff !important; box-shadow:0 0 10px #22f0ff; }
  .key.pvw em, .key.pvw small { color:#a5f9ff !important; }
  .key.off { opacity:.3; cursor:not-allowed; }
  /* 3D hardware-style keys */
  .key { filter:drop-shadow(0 3px 2px #000a); transition:transform .05s; border-radius:9px; }
  .key::before { content:''; position:absolute; inset:0; border-radius:inherit; pointer-events:none; z-index:1;
    background:linear-gradient(rgba(255,255,255,.18), rgba(255,255,255,0) 48%, rgba(0,0,0,.2));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.38), inset 0 -4px 0 rgba(0,0,0,.4), inset 1px 0 0 rgba(255,255,255,.1), inset -1px 0 0 rgba(0,0,0,.25); }
  .key:hover { filter:drop-shadow(0 3px 2px #000a) brightness(1.2); }
  .key:active { transform:translateY(3px); filter:drop-shadow(0 0 1px #000a); }
  .key:active::before { box-shadow:inset 0 2px 5px rgba(0,0,0,.6); }
  /* 3D toolbar keys + LCD bezels (panel card) */
  .bar button, .knob button { position:relative; border-radius:8px; border:1px solid rgba(255,255,255,.18); color:#fff; text-shadow:0 1px 1px #0008;
    background:linear-gradient(#5b616b,#3a3e45); filter:drop-shadow(0 3px 2px #000a); transition:transform .05s; }
  .bar button::after, .knob button::after { content:''; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
    background:linear-gradient(rgba(255,255,255,.2), rgba(255,255,255,0) 48%, rgba(0,0,0,.2));
    box-shadow:inset 0 1px 0 rgba(255,255,255,.4), inset 0 -4px 0 rgba(0,0,0,.4), inset 1px 0 0 rgba(255,255,255,.1), inset -1px 0 0 rgba(0,0,0,.25); }
  .bar button:hover, .knob button:hover { filter:drop-shadow(0 3px 2px #000a) brightness(1.2); }
  .bar button:active, .knob button:active { transform:translateY(3px); filter:drop-shadow(0 0 1px #000a); }
  .bar button:active::after, .knob button:active::after { box-shadow:inset 0 2px 5px rgba(0,0,0,.6); }
  #zOut, #zIn { background:linear-gradient(#6b7280,#3f444d); }
  #mTake, #mAuto { background:linear-gradient(#4b5563,#2b303a); }
  .seg button.sel { background:linear-gradient(#3b82f6,#1d4ed8) !important; border-color:#93c5fd !important; box-shadow:0 0 10px #3b82f688; }
  #lkEdit { background:linear-gradient(#d97706,#92400e); border-color:#fbbf24; }
  #lock { background:linear-gradient(#b91c1c,#7f1d1d); border-color:#f87171; }
  button.lock.unl { background:linear-gradient(#22c55e,#15803d) !important; border-color:#86efac !important; color:#04210f; }
  #lkEdit.unl { background:linear-gradient(#fde047,#ca8a04) !important; border-color:#fef08a !important; color:#2a1d00; }
  #clr { background:linear-gradient(#ea580c,#9a3412); border-color:#fdba74; }
  #take { background:linear-gradient(#22c55e,#15803d); border-color:#86efac; color:#04210f; text-shadow:none; }
  .knob button { background:linear-gradient(#8b5cf6,#5b21b6); border-color:#c4b5fd; }
  .bar button[disabled] { filter:grayscale(.8) brightness(.7) drop-shadow(0 2px 1px #000a); cursor:default; transform:none; }
  .lc { position:relative; border-radius:12px; border:2px solid; padding:10px 14px; filter:drop-shadow(0 4px 3px #000a);
    background:linear-gradient(#0e2a4a,#06121f);
    box-shadow:inset 0 2px 0 rgba(255,255,255,.22), inset 0 -4px 0 rgba(0,0,0,.45), inset 0 0 22px #000c; }
  .lc::after { content:''; position:absolute; left:6px; right:6px; top:4px; height:38%; border-radius:8px; pointer-events:none;
    background:linear-gradient(rgba(255,255,255,.12), rgba(255,255,255,0)); }
  .lcd .lc:first-child { border-color:#f59e0b; box-shadow:0 0 14px #f59e0b55, inset 0 2px 0 rgba(255,255,255,.22), inset 0 -4px 0 rgba(0,0,0,.45), inset 0 0 22px #000c; }
  .lcd .lc:first-child small { color:#fbbf24; font-weight:700; letter-spacing:2px; }
  .lcd .lc:first-child b { color:#ffe2a8; }
  .lcd .lc:nth-child(2) { border-color:#3b82f6; box-shadow:0 0 14px #3b82f655, inset 0 2px 0 rgba(255,255,255,.22), inset 0 -4px 0 rgba(0,0,0,.45), inset 0 0 22px #000c; }
  .lcd .lc:nth-child(2) small { color:#60a5fa; font-weight:700; letter-spacing:2px; }
  .lcd .lc:nth-child(2) b { color:#cfe4ff; }
  /* calmer numbers: plain, slightly larger, no badges */
  .key small { font:700 calc(11px * var(--z)) ui-monospace,Consolas,monospace !important; color:#b6bcc6 !important; letter-spacing:.5px; text-shadow:none; }
  .key.d small span:first-child { color:#fbbf24 !important; }
  .key.s small span:first-child { color:#7db3ff !important; }
  .key .nm { font-size:calc(13px * var(--z)) !important; }
  .key em { font:600 calc(10px * var(--z)) ui-monospace,Consolas,monospace !important; color:#9aa3b0 !important; margin-top:3px; }
  .key.d.has em { color:#fbbf24 !important; }
  /* softer frames and key depth */
  .frm { border-width:1px !important; box-shadow:none !important; }
  .frm.fd { border-color:#8a6a1f !important; } .frm.fs { border-color:#2f5fae !important; }
  .key { filter:drop-shadow(0 2px 1px #0008) !important; }
  .key::before { box-shadow:inset 0 1px 0 rgba(255,255,255,.22), inset 0 -3px 0 rgba(0,0,0,.3) !important;
    background:linear-gradient(rgba(255,255,255,.08), rgba(255,255,255,0) 50%, rgba(0,0,0,.12)) !important; }
  /* softer text: no pure white */
  .key .nm { color:#d3d8e0 !important; font-weight:600; }
  .lcd .lc:first-child b { color:#eadcb8 !important; } .lcd .lc:nth-child(2) b { color:#c3d6ee !important; }
  .bar button { color:#e1e5eb; text-shadow:none; }
  .seg button.sel { color:#eef3ff !important; }
  .key.air, .key.pvw { color:#e6ebf2 !important; }
  .key.air .nm, .key.pvw .nm { color:#f1e6e6 !important; }
  /* panel: calmer, less glaring text */
  .key .nm { color:#b4bcc8 !important; font-weight:500 !important; }
  .key.d .nm { color:#d9c9a5 !important; }
  .key.s .nm { color:#b9cbe6 !important; }
  .key small { color:#8d96a3 !important; font-weight:600 !important; }
  .key.d small span:first-child { color:#d8ad4e !important; } .key.s small span:first-child { color:#7fa6dc !important; }
  .key em { color:#7f8896 !important; font-weight:500 !important; }
  .key.d.has em { color:#d8ad4e !important; }
  .key.s.cur .nm { color:#c6e8d2 !important; } .key.d.sel .nm { color:#f0dfb0 !important; }
  .key.air .nm, .key.pvw .nm { color:#f0e6e6 !important; }
  .lc small { color:#7f9cc4 !important; font-weight:600 !important; }
  .lcd .lc:first-child b { color:#dccfae !important; } .lcd .lc:nth-child(2) b { color:#b4c8e2 !important; }
  .bar button { color:#cfd5de !important; }
  @keyframes blink { 50% { filter:brightness(1.6); } }
  .legend { display:flex; gap:16px; padding:9px 14px; border-top:1px solid var(--vh-grid);
    font:11px ui-monospace,Consolas,monospace; color:var(--vh-dim); }
  .legend i { display:inline-block; width:8px; height:8px; border-radius:50%; margin-right:6px; }
  .empty { padding:30px; text-align:center; color:var(--vh-dim); }
</style>
<ha-card>
  <div class="bar">
    <span class="title">${esc(c.title)}</span>
    <span class="stat"><i class="dot" id="dot"></i><span id="stat"></span></span>
    <span class="toast" id="toast"></span>
    <span class="sp"></span>
    <span class="seg"><button id="zOut" title="Smaller">A-</button><button id="zIn" title="Larger">A+</button></span>
    <span class="seg"><button id="mTake">TAKE</button><button id="mAuto">AUTO</button></span>
    <button class="lock" id="lkEdit" title="Click, then click outputs to lock/unlock them">SET LOCKS</button>
    <button class="lock" id="lock"></button>
    <button class="clr" id="clr">CLEAR</button>
    <button class="take" id="take">TAKE</button>
  </div>
  <div class="lcd" id="lcd">
    <div class="lc"><small>DESTINATION</small><b id="ld"></b></div>
    <div class="lc" id="lcs"><small id="lsl">SOURCE</small><b id="ls"></b></div>
    <div class="knob"><button id="sPrev" title="Previous source">\u25c0</button><button id="sNext" title="Next source">\u25b6</button></div>
    ${c.preview ? '<div class="pv" id="pv"></div>' : ''}
  </div>
  ${c.sources_first === false ? '<div class="frm fd"><div class="frl">DESTINATIONS</div><div class="keys" id="dk"></div></div><div class="frm fs"><div class="frl">SOURCES</div><div class="keys" id="sk"></div></div>' : '<div class="frm fs"><div class="frl">SOURCES</div><div class="keys" id="sk"></div></div><div class="frm fd"><div class="frl">DESTINATIONS</div><div class="keys" id="dk"></div></div>'}
  <div class="legend"><span><i style="background:var(--vh-pend)"></i>selected / pending</span>
    <span><i style="background:var(--vh-on)"></i>current source</span>
    <span style="color:var(--vh-warn)">${VH_LOCK} protected output</span></div>
</ha-card>`;
    const $ = (id) => this.shadowRoot.getElementById(id);
    this._el = { dot: $('dot'), stat: $('stat'), toast: $('toast'), mTake: $('mTake'), mAuto: $('mAuto'),
      lkEdit: $('lkEdit'), lock: $('lock'), clr: $('clr'), take: $('take'), ld: $('ld'), ls: $('ls'), lsl: $('lsl'), lcs: $('lcs'),
      dk: $('dk'), sk: $('sk') };
    $('zOut').addEventListener('click', () => this._setZoom(this._zoom - 0.1));
    $('zIn').addEventListener('click', () => this._setZoom(this._zoom + 0.1));
    this._el.mTake.addEventListener('click', () => { this._takeMode = true; this._update(); });
    this._el.mAuto.addEventListener('click', () => { this._takeMode = false; this._pending.clear(); this._update(); });
    this._el.lock.addEventListener('click', () => this._toggleLock());
    this._el.clr.addEventListener('click', () => { this._pending.clear(); this._update(); });
    this._el.take.addEventListener('click', () => this._take());
    this._el.lkEdit.addEventListener('click', () => { this._lockEdit = !this._lockEdit; this._update(); });
    this._el.dk.addEventListener('click', (e) => {
      const k = e.target.closest('.key');
      if (k && this._lockEdit) {
        const o = this._data.outs.find((x) => x.n === +k.dataset.d);
        if (o) this._toggleOutLock(o);
        return;
      }
      if (k && !k.classList.contains('off')) { this._sel = +k.dataset.d; this._update(); }
    });
    this._el.sk.addEventListener('click', (e) => {
      const k = e.target.closest('.key');
      if (k && this._sel) this._cell(this._sel, +k.dataset.s);
    });
    $('sPrev').addEventListener('click', () => this._step(-1));
    $('sNext').addEventListener('click', () => this._step(1));
    $('lcd').addEventListener('wheel', (e) => { e.preventDefault(); this._step(e.deltaY > 0 ? 1 : -1); }, { passive: false });
    this._setZoom(this._zoom);
    this._mountPreview();
    this._built = true;
  }

  _step(dir) {
    const { ins } = this._visible(this._data);
    const out = this._data.outs.find((o) => o.n === this._sel);
    if (!out || !ins.length) return;
    const base = this._pending.has(out.n) ? this._pending.get(out.n) : out.cur;
    let idx = ins.findIndex((i) => i.n === base);
    idx = idx < 0 ? (dir > 0 ? 0 : ins.length - 1) : (idx + dir + ins.length) % ins.length;
    this._cell(out.n, ins[idx].n);
  }

  _render() {
    const air = this._airOuts(), pvw = this._airOuts(true);
    const airIn = new Map(), pvIn = new Map();
    this._data.outs.forEach((o) => {
      if (air.has(o.n) && o.cur != null) airIn.set(o.cur, air.get(o.n));
      if (pvw.has(o.n) && o.cur != null && !airIn.has(o.cur)) pvIn.set(o.cur, pvw.get(o.n));
    });
    const { outs, ins } = this._visible(this._data);
    const all = this._data.outs;
    const off = all.filter((o) => !o.avail).length;
    const el = this._el;
    if (!outs.some((o) => o.n === this._sel)) this._sel = outs.length ? outs[0].n : null;
    const sel = outs.find((o) => o.n === this._sel);
    const inName = (n) => { const i = this._data.ins.find((x) => x.n === n); return i ? i.name : ''; };

    el.dot.className = 'dot ' + (!all.length || off === all.length ? 'bad' : 'ok');
    el.stat.textContent = !all.length
      ? 'NO VIDEOHUB ENTITIES'
      : off === all.length ? 'BRIDGE OFFLINE'
      : `${all.length} OUT \xb7 ${this._data.ins.length} IN` + (off ? ` \xb7 ${off} OFFLINE` : '');
    el.mTake.classList.toggle('sel', this._takeMode);
    el.mAuto.classList.toggle('sel', !this._takeMode);
    el.lock.className = 'lock' + (this._unlocked ? ' unl' : '');
    el.lock.innerHTML = (this._unlocked ? 'UNLOCKED' : 'LOCKED') + ' ' + VH_LOCK;
    el.lkEdit.className = 'lock' + (this._lockEdit ? ' unl' : '');
    el.lkEdit.textContent = this._lockEdit ? 'DONE LOCKS' : 'SET LOCKS';
    el.take.style.display = el.clr.style.display = this._takeMode ? '' : 'none';
    el.take.disabled = el.clr.disabled = !this._pending.size;
    el.take.textContent = this._pending.size ? `TAKE (${this._pending.size})` : 'TAKE';

    if (!all.length || !sel) {
      el.ld.textContent = el.ls.textContent = '-';
      el.dk.innerHTML = '<div class="empty">No Videohub outputs found. Is the bridge running?</div>';
      el.sk.innerHTML = '';
      return;
    }
    const pend = this._pending.get(sel.n);
    el.ld.textContent = `${pad(sel.n)} ${sel.name}`;
    el.lcs.classList.toggle('pd', pend != null);
    el.lsl.textContent = pend != null ? 'SOURCE (PENDING - PRESS TAKE)' : 'SOURCE';
    const shown = pend != null ? pend : sel.cur;
    el.ls.textContent = shown != null ? `${pad(shown)} ${inName(shown)}` : '-';

    el.dk.innerHTML = outs.map((o) => {
      const p = this._pending.get(o.n);
      const em = p != null ? `\u2192 ${pad(p)} ${esc(inName(p))}` : (o.cur != null ? `\u2190 ${pad(o.cur)} ${esc(inName(o.cur))}` : '');
      return `<div class="key d${o.n === sel.n ? ' sel' : ''}${p != null ? ' pd has' : ''}${air.has(o.n) ? ' air' : (pvw.has(o.n) ? ' pvw' : '')}${o.avail ? '' : ' off'}" data-d="${o.n}" title="OUT ${pad(o.n)} ${esc(o.name)}">` +
        `<small><span>${pad(o.n)}</span>${this._isProtected(o) ? `<span class="lk">${VH_LOCK}</span>` : ''}</small>` +
        `<span class="nm">${esc(o.name)}</span><em>${air.has(o.n) ? 'ON AIR \xb7 ' : (pvw.has(o.n) ? 'PREVIEW \xb7 ' : '')}${em}</em></div>`;
    }).join('');
    el.sk.innerHTML = ins.map((i) =>
      `<div class="key s${sel.cur === i.n ? ' cur' : ''}${airIn.has(i.n) ? ' air' : (pvIn.has(i.n) ? ' pvw' : '')}${pend === i.n ? ' pd' : ''}${sel.avail ? '' : ' off'}" data-s="${i.n}" title="IN ${pad(i.n)} ${esc(i.name)}">` +
      `<small><span>${pad(i.n)}</span></small><span class="nm">${esc(i.name)}</span>${airIn.has(i.n) ? `<em>ON AIR \xb7 ${esc(airIn.get(i.n))}</em>` : (pvIn.has(i.n) ? `<em>PREVIEW \xb7 ${esc(pvIn.get(i.n))}</em>` : '')}</div>`
    ).join('');
  }
}

if (!customElements.get('videohub-xy-card')) customElements.define('videohub-xy-card', VideohubXYCard);
if (!customElements.get('videohub-panel-card')) customElements.define('videohub-panel-card', VideohubPanelCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'videohub-xy-card', name: 'Videohub XY panel',
  description: 'Crosspoint matrix for the Videohub bridge', preview: false });
window.customCards.push({ type: 'videohub-panel-card', name: 'Videohub hardware panel',
  description: 'Destination / source keys like a Smart Control panel', preview: false });
console.info(`%c VIDEOHUB-XY-CARD %c ${VH_VERSION} `, 'background:#22c55e;color:#000', 'background:#222;color:#fff');
