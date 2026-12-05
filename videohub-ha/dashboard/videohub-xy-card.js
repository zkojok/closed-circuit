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
 */
const VH_VERSION = '1.0.2';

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
    return c.protected.includes(o.n) ||
      c.protected_names.some((s) => o.name.toLowerCase().includes(String(s).toLowerCase()));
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
      [...this._pending], this._unlocked, this._takeMode, this._q,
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

if (!customElements.get('videohub-xy-card')) customElements.define('videohub-xy-card', VideohubXYCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'videohub-xy-card', name: 'Videohub XY panel',
  description: 'Crosspoint matrix for the Videohub bridge', preview: false });
console.info(`%c VIDEOHUB-XY-CARD %c ${VH_VERSION} `, 'background:#22c55e;color:#000', 'background:#222;color:#fff');
