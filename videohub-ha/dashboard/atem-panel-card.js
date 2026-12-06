/* ATEM software-control style panel for the ATEM MQTT bridge (atem/atem_bridge.py).
 *
 *   type: custom:atem-panel-card
 *   title: ATEM 2 M/E
 *   hot_punch: false      # (default off) true = clicking a PROGRAM button cuts straight to it
 *   reverse_me: true      # M/E 2 above M/E 1 like the hardware panel (default); false = M/E 1 first
 *   externals:            # ATEM sources fed by the Videohub: label -> router output number
 *     EXT 1: 1
 *     EXT 2: 25
 *     EXT 3: 10
 *   zoom: 1.2
 *
 * Above each M/E: small buttons KEY 1-4 and DSK 1-2; the chosen keyer shows its FILL and KEY buses (+ ON AIR / AUTO).
 * Changing the source of a keyer that is ON AIR needs hot_punch: true.
 * Click an `externals` source on PREVIEW: a list of all router sources opens; the pick is routed on the Videohub
 * (needs the Videohub bridge entities) and the source goes to PREVIEW. If it is ON AIR you are asked to confirm.
 * Reads the entities created by the bridge (matched by friendly name):
 *   "ME1 Program" / "ME1 Preview" (select), "ME1 CUT" / "ME1 AUTO" (button),
 *   "DSK1 On Air" (switch), "DSK1 AUTO" (button), "Macro 3 Name" (button).
 * Pure ASCII source.
 */
const ATEM_VERSION = '1.11.0';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

class AtemPanelCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._sig = '';
    this._me = null;
  }

  setConfig(c) {
    this._config = Object.assign({ title: 'ATEM', hot_punch: false, zoom: 1.2 }, c || {});
    this._me = this._config.me ? Number(this._config.me) : null;
    this._sig = '';
    this._render();
  }
  getCardSize() { return 8; }

  set hass(h) { this._hass = h; this._render(); }

  // externals: { "EXT 1": 1, "EXT 2": 25 }  ATEM source label -> Videohub output number that feeds it
  _ext(label) {
    const ex = this._config.externals || {};
    for (const k of Object.keys(ex)) if (k.toLowerCase() === String(label).toLowerCase()) return Number(ex[k]);
    return undefined;
  }
  _extSrc(d, label) {
    const n = this._ext(label), v = n != null && d.vh[n];
    if (!v) return '';
    const m = String(v.state).match(/^\d+ - (.*)$/);
    return m ? m[1] : '';
  }

  // router_macros: [{ name: 'PLAYOUT 1', routes: [{ out: 'LOGO KEY', in: 'PLAY OUT 1 KEY' }, ...] }]
  // out / in = router label (case-insensitive) or number. One click sends every route to the Videohub.
  _norm(x) { return String(x).toLowerCase().replace(/[^a-z0-9]/g, ''); }
  _rmRoute(d, r) {
    const outs = Object.keys(d.vh).map((n) => ({ n: Number(n), v: d.vh[n] }));
    let o = typeof r.out === 'number' ? outs.find((x) => x.n === r.out) : outs.find((x) => this._norm(x.v.name) === this._norm(r.out));
    if (!o && typeof r.out === 'string' && /^\d+$/.test(r.out)) o = outs.find((x) => x.n === Number(r.out));
    if (!o) return { err: 'output "' + r.out + '" not found' };
    const opts = o.v.options;
    let opt = typeof r.in === 'number' ? opts.find((x) => Number(x.split(' - ')[0]) === r.in)
      : opts.find((x) => this._norm(x.replace(/^\d+ - /, '')) === this._norm(r.in));
    if (!opt && typeof r.in === 'string' && /^\d+$/.test(r.in)) opt = opts.find((x) => Number(x.split(' - ')[0]) === Number(r.in));
    if (!opt) return { err: 'source "' + r.in + '" not found' };
    return { id: o.v.id, opt, on: o.v.state === opt };
  }

  _collect() {
    const st = (this._hass && this._hass.states) || {};
    const d = { mes: {}, dsks: {}, macros: [], vh: {}, keys: {} };
    for (const id of Object.keys(st)) {
      const o = st[id];
      const name = (o.attributes && o.attributes.friendly_name) || '';
      let m;
      const dom = id.split('.')[0];
      if (dom === 'select' && (m = name.match(/(?:^|\s)ME(\d+) Key(\d+) (Fill|Key)$/))) {
        const me = (d.keys[m[1]] = d.keys[m[1]] || {});
        (me[m[2]] = me[m[2]] || {})[m[3].toLowerCase()] = { id, state: o.state, options: o.attributes.options || [] };
      } else if (dom === 'switch' && (m = name.match(/(?:^|\s)ME(\d+) Key(\d+) On Air$/))) {
        const me = (d.keys[m[1]] = d.keys[m[1]] || {});
        (me[m[2]] = me[m[2]] || {}).onair = { id, on: o.state === 'on' };
      } else if (dom === 'select' && (m = name.match(/(?:^|\s)ME(\d+) (Program|Preview)$/))) {
        const me = (d.mes[m[1]] = d.mes[m[1]] || {});
        me[m[2].toLowerCase()] = { id, state: o.state, options: o.attributes.options || [] };
      } else if (dom === 'button' && (m = name.match(/(?:^|\s)ME(\d+) (CUT|AUTO)$/))) {
        (d.mes[m[1]] = d.mes[m[1]] || {})[m[2].toLowerCase()] = { id };
      } else if (dom === 'select' && (m = name.match(/(?:^|\s)Out (\d+) (.+)$/)) &&
                 (o.attributes.options || []).some((x) => /^\d+ - /.test(x))) {
        d.vh[Number(m[1])] = { id, name: m[2], state: o.state, options: o.attributes.options };
      } else if (dom === 'select' && (m = name.match(/(?:^|\s)DSK(\d+) (Fill|Key)$/))) {
        (d.dsks[m[1]] = d.dsks[m[1]] || {})[m[2].toLowerCase()] = { id, state: o.state, options: o.attributes.options || [] };
      } else if (dom === 'switch' && (m = name.match(/(?:^|\s)DSK(\d+) On Air$/))) {
        (d.dsks[m[1]] = d.dsks[m[1]] || {}).onair = { id, on: o.state === 'on' };
      } else if (dom === 'button' && (m = name.match(/(?:^|\s)DSK(\d+) AUTO$/))) {
        (d.dsks[m[1]] = d.dsks[m[1]] || {}).auto = { id };
      } else if (dom === 'button' && (m = name.match(/(?:^|\s)Macro (\d+) (.+)$/))) {
        d.macros.push({ id, n: Number(m[1]), name: m[2] });
      }
    }
    d.macros.sort((a, b) => a.n - b.n);
    return d;
  }

  _render() {
    if (!this._config || !this._hass) return;
    const d = this._collect();
    const meKeys = Object.keys(d.mes).filter((k) => d.mes[k].program).sort((a, b) => a - b);
    if (!meKeys.length) {
      this.shadowRoot.innerHTML = '<ha-card><div style="padding:16px">No ATEM entities found. Is the ATEM bridge running?</div></ha-card>';
      this._sig = ''; this._built = false;
      return;
    }
    if (!this._me || !d.mes[this._me]) this._me = Number(meKeys[0]);
    const me = d.mes[this._me];
    const sig = JSON.stringify([meKeys, meKeys.map((k) => [d.mes[k].program.state, d.mes[k].preview && d.mes[k].preview.state,
      d.mes[k].program.options]), Object.keys(d.dsks).map((k) => [d.dsks[k].onair && d.dsks[k].onair.on,
        d.dsks[k].fill && d.dsks[k].fill.state, d.dsks[k].key && d.dsks[k].key.state]),
      d.macros.map((x) => x.name), this._config.zoom, Object.keys(d.vh).length, this._picker && [this._picker.opt, this._picker.me, this._picker.ent],
      Object.keys(this._config.externals || {}).map((k) => this._extSrc(d, k)), this._ksel,
      (this._config.router_macros || []).map((m) => (m.routes || []).map((r) => { const x = this._rmRoute(d, r); return x.err || x.on; })),
      Object.keys(d.keys).map((m) => Object.keys(d.keys[m]).map((k) => { const x = d.keys[m][k];
        return [x.onair && x.onair.on, x.fill && x.fill.state, x.key && x.key.state]; }))]);
    if (sig === this._sig) return;
    this._sig = sig;
    this._d = d;
    const btn = (o, cls, act, i, k) => {
      const ext = this._ext(o) != null, cur = ext ? this._extSrc(d, o) : '';
      return `<button class="src ${ext ? 'ext' : ''} ${cls}" data-a="${act}" data-i="${i}" data-me="${k}" title="${esc(o)}${cur ? ' <- ' + esc(cur) : ''}">` +
        `${esc(o)}${ext ? `<small>${esc(cur || '...')}</small>` : ''}</button>`;
    };
    const row = (k, cur, act, cls) => d.mes[k].program.options.map((o, i) => btn(o, o === cur ? cls : '', act, i, k)).join('');
    const meArr = meKeys.map((k) => {
      const m = d.mes[k];
      return `<div class="meb"><div class="mel">PROGRAM / PREVIEW</div><div class="buses">` +
        `<div class="bus"><div class="lbl">PROGRAM</div><div class="grid">${row(k, m.program.state, 'prog', 'prog')}</div></div>` +
        `<div class="bus"><div class="lbl">PREVIEW</div><div class="grid">${row(k, m.preview ? m.preview.state : null, 'prev', 'prev')}</div></div></div>` +
        `<div class="trans"><div class="lbl">TRANSITION</div>` +
        `<button class="ctl cut" data-a="cut" data-me="${k}">CUT</button>` +
        `<button class="ctl auto" data-a="auto" data-me="${k}">AUTO</button></div></div>`;
    });
    // Keyer panel above each M/E: small buttons KEY 1..4 (that M/E) and DSK 1..2; the selected keyer shows its FILL / KEY buses.
    const dskKeys = Object.keys(d.dsks).sort((a, b) => a - b);
    this._ksel = this._ksel || {};
    const kbus = (kind, ent, cur, mk, sel) => ent ?
      `<div class="bus"><div class="lbl">${kind === 'fill' ? 'FILL' : 'KEY'}</div><div class="grid">` +
      ent.options.map((o, i) => {
        const ext = this._ext(o) != null, rs = ext ? this._extSrc(d, o) : '';
        return `<button class="src ${ext ? 'ext' : ''} ${o === cur ? 'prev' : ''}" data-a="k${kind}" data-i="${i}" data-me="${mk}" data-v="${sel}" title="${esc(o)}${rs ? ' <- ' + esc(rs) : ''}">` +
          `${esc(o)}${ext ? `<small>${esc(rs || '...')}</small>` : ''}</button>`;
      }).join('') +
      '</div></div>' : '';
    const rms = this._config.router_macros || [];
    const rmBtns = () => !rms.length ? '' : '<span class="tsp"></span>' + rms.map((m, i) => {
      const rr = (m.routes || []).map((r) => this._rmRoute(d, r));
      const act = rr.length && rr.every((x) => x.on), bad = rr.some((x) => x.err);
      return `<button class="tab rm ${act ? 'act' : ''} ${bad ? 'bad' : ''}" data-a="rmac" data-i="${i}" title="${esc(bad ? rr.find((x) => x.err).err : (m.routes || []).map((r) => r.out + ' <- ' + r.in).join(' | '))}">${esc(m.name || ('MACRO ' + (i + 1)))}</button>`;
    }).join('');
    const kpanel = (mk) => {
      const ups = Object.keys(d.keys[mk] || {}).sort((a, b) => a - b).map((n) => ['k:' + n, 'KEY ' + n, d.keys[mk][n]]);
      const dk = dskKeys.map((n) => ['d:' + n, 'DSK ' + n, d.dsks[n]]);
      const all = ups.concat(dk);
      if (!all.length) return '';
      let sel = this._ksel[mk];
      if (!all.some((x) => x[0] === sel)) sel = all[0][0];
      const cur = all.find((x) => x[0] === sel)[2], isD = sel[0] === 'd';
      const tabs0 = all.map((x) => `<button class="tab ${x[0] === sel ? 'sel' : ''} ${x[2].onair && x[2].onair.on ? 'live' : ''}" data-a="ksel" data-me="${mk}" data-v="${x[0]}">${x[1]}</button>`).join('');
      const tabs = tabs0 + rmBtns();
      const on = cur.onair && cur.onair.on;
      return `<div class="meb kyb"><div class="mel">KEYERS</div>` +
        `<div class="buses"><div class="tabs">${tabs}</div>` +
        kbus('fill', cur.fill, cur.fill && cur.fill.state, mk, sel) + kbus('key', cur.key, cur.key && cur.key.state, mk, sel) + '</div>' +
        `<div class="trans"><div class="lbl">${esc(all.find((x) => x[0] === sel)[1])}</div>` +
        `<button class="ctl ${on ? 'onair' : ''}" data-a="kair" data-me="${mk}" data-v="${sel}">${on ? 'ON AIR' : 'OFF AIR'}</button>` +
        (isD ? `<button class="ctl auto" data-a="kauto" data-me="${mk}" data-v="${sel}">AUTO</button>` : '') + '</div></div>';
    };
    // Layout: like the hardware panel - highest M/E on top; keyers panel above each M/E (reverse_me: false = M/E 1 first)
    const rev = this._config.reverse_me !== false;
    const meOrder = rev ? [...meKeys].reverse() : [...meKeys];
    const stack = meOrder.map((k) => `<div class="mefrm"><div class="mfl">M/E ${k}</div>${kpanel(k)}${meArr[meKeys.indexOf(k)]}</div>`).join('');
    const macros = d.macros.length ? '<div class="mac"><div class="lbl">MACROS</div><div class="mrow">' + d.macros.map((x, i) =>
      `<button class="ctl" data-a="macro" data-i="${i}" title="${esc(x.name)}">${x.n}. ${esc(x.name)}</button>`).join('') + '</div></div>' : '';
    let picker = '';
    if (this._picker && d.vh[this._ext(this._picker.opt)]) {
      const v = d.vh[this._ext(this._picker.opt)], cur = v.state;
      picker = `<div class="ov" data-a="pcancel"><div class="pk" data-a="pstop">` +
        `<div class="pkh"><b>${esc(this._picker.opt)}</b> &nbsp;&larr; route a source (router OUT ${esc(String(this._ext(this._picker.opt)).padStart(2, '0'))} ${esc(v.name)})</div>` +
        `<input class="pq" id="pq" placeholder="Filter..." />` +
        `<div class="pg" id="pg">${v.options.map((o, i) => `<button class="src ${o === cur ? 'prev' : ''}" data-a="ppick" data-i="${i}" title="${esc(o)}">${esc(o.replace(/^\d+ - /, ''))}</button>`).join('')}</div>` +
        `<div class="pf"><button class="ctl" data-a="pkeep">KEEP CURRENT (just preview)</button><button class="ctl" data-a="pcancel">CANCEL</button></div>` +
        `</div></div>`;
    } else { this._picker = null; }
    const z = Number(this._config.zoom) || 1;
    this.shadowRoot.innerHTML = `<style>
      :host{display:block}
      ha-card{display:block;background:#1b1c1e;color:#d8dbe0;padding:14px;font-family:system-ui,Segoe UI,Roboto,sans-serif;--z:${z};font-size:calc(13px * var(--z))}
      .top{display:flex;align-items:center;gap:10px;margin-bottom:10px}
      .title{font-weight:600;letter-spacing:.04em;flex:1}
      .tabs{display:flex;gap:6px}
      .tab{background:#2a2c30;border:1px solid #3a3d43;color:#aeb3bb;padding:4px 10px;border-radius:4px;cursor:pointer;font-size:inherit}
      .tab.sel{background:#3a6df0;border-color:#3a6df0;color:#fff}
      .tab.live{border-color:#e5312b;color:#ff8a85}
      .tab.sel.live{background:#e5312b;border-color:#ff6a65;color:#fff}
      .kyb .tabs{margin-bottom:8px;flex-wrap:wrap}
      .kyb .mel{color:#e0a030}
      .main{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}
      .mes{flex:1 1 560px;min-width:300px;display:flex;flex-direction:column;gap:26px}
      .mefrm{position:relative;display:flex;flex-direction:column;gap:18px;border:2px solid #3a6df0;border-radius:12px;padding:22px 12px 12px;
        box-shadow:0 0 14px #3a6df055, inset 0 0 14px #3a6df01f}
      .mfl{position:absolute;top:-13px;left:18px;background:#1b1c1e;padding:0 10px;font-size:1.1em;font-weight:700;letter-spacing:.18em;color:#6f97ff}
      .meb{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start;border:1px solid #33363b;border-radius:6px;padding:10px;position:relative}
      .mel{position:absolute;top:-9px;left:10px;background:#1b1c1e;padding:0 6px;font-size:.8em;letter-spacing:.12em;color:#3a6df0;font-weight:600}
      .buses{flex:1 1 480px;min-width:260px}
      .bus{margin-bottom:12px}
      .lbl{font-size:.8em;letter-spacing:.12em;color:#8b919a;margin-bottom:4px}
      .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(78px*var(--z)),1fr));gap:5px}
      .src{background:#33363b;border:1px solid #484c53;border-radius:3px;color:#e6e8eb;padding:calc(9px*var(--z)) 4px;
        font-size:inherit;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
      .src:hover{border-color:#8b919a}
      .src.prog{background:#e5312b;border-color:#ff6a65;color:#fff;box-shadow:0 0 10px #e5312b88}
      .dskb .mel{color:#e0a030}
      .src.prev{background:#19b24b;border-color:#5fe48a;color:#fff;box-shadow:0 0 10px #19b24b88}
      .trans{display:flex;flex-direction:column;gap:6px;min-width:calc(110px*var(--z))}
      .ctl{background:#33363b;border:1px solid #484c53;border-radius:3px;color:#e6e8eb;padding:calc(12px*var(--z)) 10px;
        font-size:inherit;font-weight:600;cursor:pointer}
      .ctl:hover{border-color:#8b919a}
      .ctl:active{filter:brightness(1.4)}
      .ctl.cut{background:#7a1f1c;border-color:#c43f3a}
      .ctl.auto{background:#8a5a14;border-color:#e0a030}
      .ctl.onair{background:#e5312b;border-color:#ff6a65;color:#fff}
      .dsks{display:flex;flex-direction:column;gap:8px;min-width:calc(120px*var(--z))}
      .dsk{display:flex;flex-direction:column;gap:5px}
      .tsp{display:inline-block;width:calc(26px*var(--z))}
      .tab.rm{background:#4a3a8a !important;border-color:#8b78e0 !important;color:#e4dcff !important;font-weight:600}
      .tab.rm.act{background:#19b24b !important;border-color:#5fe48a !important;color:#fff !important;box-shadow:0 0 10px #19b24b88}
      .tab.rm.bad{background:#5a2a2a !important;border-color:#a04040 !important;opacity:.8}
      .mac{margin-top:6px;border-top:1px solid #33363b;padding-top:8px}
      .mrow{display:flex;gap:6px;flex-wrap:wrap}
      .toast{color:#e0a030;min-height:1.2em;font-size:.85em}
      .src small{display:block;font-size:.72em;opacity:.8;overflow:hidden;text-overflow:ellipsis}
      .src.ext{border-color:#5b7cc4}
      .ov{position:fixed;inset:0;background:#000a;z-index:20;display:flex;align-items:center;justify-content:center}
      .pk{background:#1b1c1e;border:1px solid #484c53;border-radius:8px;padding:14px;width:min(760px,94vw);max-height:86vh;display:flex;flex-direction:column;gap:10px}
      .pkh{font-size:1.05em}
      .pq{background:#2a2c30;border:1px solid #484c53;color:#e6e8eb;border-radius:4px;padding:6px 8px;font-size:inherit}
      .pg{overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(110px*var(--z)),1fr));gap:5px}
      .pf{display:flex;gap:8px;justify-content:flex-end}
      /* 3D hardware-style keys: gloss + bevel overlay, drop shadow, press-down on click */
      .src,.ctl,.tab{position:relative;border-radius:6px !important;filter:drop-shadow(0 3px 2px #000a);transition:transform .05s}
      .src::after,.ctl::after,.tab::after{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;
        background:linear-gradient(rgba(255,255,255,.2),rgba(255,255,255,0) 48%,rgba(0,0,0,.2));
        box-shadow:inset 0 1px 0 rgba(255,255,255,.4),inset 0 -4px 0 rgba(0,0,0,.4),inset 1px 0 0 rgba(255,255,255,.1),inset -1px 0 0 rgba(0,0,0,.25)}
      .src:hover,.ctl:hover,.tab:hover{filter:drop-shadow(0 3px 2px #000a) brightness(1.15)}
      .src:active,.ctl:active,.tab:active{transform:translateY(3px);filter:drop-shadow(0 0 1px #000a)}
      .src:active::after,.ctl:active::after,.tab:active::after{box-shadow:inset 0 2px 5px rgba(0,0,0,.6)}
    </style>
    <ha-card>
      <div class="top"><span class="title">${esc(this._config.title)}</span>${Object.keys(this._config.externals || {}).length ? `<span class="lbl" title="externals configured: ${Object.keys(d.vh).length} router outputs seen">ROUTER LINK: ${Object.keys(d.vh).length ? 'OK' : 'NOT FOUND'}</span>` : ''}<span class="toast" id="toast"></span></div>
      <div class="main"><div class="mes">${stack}</div>      </div>${macros}${picker}
    </ha-card>`;
    this.shadowRoot.querySelector('ha-card').addEventListener('click', (e) => this._click(e));
  }

  _openPicker(pk) {
    this._picker = pk;
    this._sig = ''; this._render();
    const q = this.shadowRoot.getElementById('pq');
    if (q) q.addEventListener('input', () => {
      const t = q.value.toLowerCase();
      this.shadowRoot.querySelectorAll('#pg button').forEach((x) => { x.style.display = x.textContent.toLowerCase().includes(t) ? '' : 'none'; });
    });
  }

  _onAir(d) {
    const on = new Set();
    Object.keys(d.mes).forEach((k) => { if (d.mes[k].program) on.add(String(d.mes[k].program.state).toLowerCase()); });
    const keyers = Object.keys(d.dsks).map((k) => d.dsks[k]);
    Object.keys(d.keys).forEach((m) => Object.keys(d.keys[m]).forEach((k) => keyers.push(d.keys[m][k])));
    keyers.forEach((x) => {
      if (x.onair && x.onair.on) { if (x.fill) on.add(String(x.fill.state).toLowerCase()); if (x.key) on.add(String(x.key.state).toLowerCase()); }
    });
    return on;
  }

  _finishPick(index) {
    const d = this._d, pk = this._picker;
    if (!pk) return;
    const outN = this._ext(pk.opt), v = d.vh[outN], me = d.mes[pk.me], h = this._hass;
    if (index != null && v) {
      const option = v.options[index];
      if (option !== v.state) {
        if (this._onAir(d).has(String(pk.opt).toLowerCase()) &&
            !window.confirm(pk.opt + ' is ON AIR now.\nRouting a different source to it will change the picture on air.\n\nContinue?')) {
          return;
        }
        h.callService('select', 'select_option', { entity_id: v.id, option });
        this._toast(pk.opt + ' <- ' + option.replace(/^\d+ - /, ''));
      }
    }
    if (pk.ent) h.callService('select', 'select_option', { entity_id: pk.ent, option: pk.opt });
    else if (me && me.preview) h.callService('select', 'select_option', { entity_id: me.preview.id, option: pk.opt });
    this._picker = null; this._sig = ''; this._render();
  }

  _toast(m) {
    const t = this.shadowRoot.getElementById('toast');
    if (t) { t.textContent = m; clearTimeout(this._tt); this._tt = setTimeout(() => { t.textContent = ''; }, 2500); }
  }

  _click(e) {
    if (e.target.classList && e.target.classList.contains('ov')) { this._picker = null; this._sig = ''; this._render(); return; }
    const b = e.target.closest('button[data-a]');
    if (!b || !this._d) return;
    const a = b.dataset.a, d = this._d, me = d.mes[b.dataset.me || this._me], h = this._hass;
    const call = (dom, svc, data) => h.callService(dom, svc, data);
    if (a === 'pstop') return;
    if (a === 'pcancel') { this._picker = null; this._sig = ''; this._render(); return; }
    if (a === 'pkeep' || a === 'ppick') { this._finishPick(a === 'ppick' ? Number(b.dataset.i) : null); return; }
    if (a === 'prev') {
      const o2 = me.program.options[Number(b.dataset.i)], n2 = this._ext(o2);
      if (n2 != null && !d.vh[n2]) {
        this._toast(o2 + ': router output ' + n2 + ' not found (' + Object.keys(d.vh).length + ' Videohub outputs seen). Is the Videohub bridge online?');
      } else if (n2 == null && Object.keys(this._config.externals || {}).length === 0 && /^ext/i.test(o2)) {
        this._toast('No "externals" in the card config - EXT sources are not linked to router outputs');
      }
    }
    if (a === 'prev' && this._ext(me.program.options[Number(b.dataset.i)]) != null &&
        d.vh[this._ext(me.program.options[Number(b.dataset.i)])]) {
      const o3 = me.program.options[Number(b.dataset.i)];
      if (me.preview && me.preview.state === o3) {   // already on preview: 2nd click = change router source
        this._openPicker({ opt: o3, me: b.dataset.me });
        return;
      }
      this._toast(o3 + ' on preview. Click it again to change its router source');
    }
    if (a === 'prev' || a === 'prog') {
      const opt = me.program.options[Number(b.dataset.i)];
      if (a === 'prog' && !this._config.hot_punch) { this._toast('Hot punch is off: set PREVIEW then CUT/AUTO'); return; }
      const ent = a === 'prog' ? me.program : me.preview;
      if (ent) call('select', 'select_option', { entity_id: ent.id, option: opt });
    } else if (a === 'cut' || a === 'auto') {
      if (me[a]) call('button', 'press', { entity_id: me[a].id });
    } else if (a === 'ksel') {
      this._ksel = this._ksel || {}; this._ksel[b.dataset.me] = b.dataset.v; this._sig = ''; this._render();
    } else if (a === 'kfill' || a === 'kkey' || a === 'kair' || a === 'kauto') {
      const [t, n] = b.dataset.v.split(':');
      const x = t === 'k' ? (d.keys[b.dataset.me] || {})[n] : d.dsks[n];
      if (!x) return;
      const live = x.onair && x.onair.on;
      if (a === 'kair') {
        if (x.onair) call('switch', live ? 'turn_off' : 'turn_on', { entity_id: x.onair.id });
      } else if (a === 'kauto') {
        if (x.auto) call('button', 'press', { entity_id: x.auto.id });
      } else {
        if (live && !this._config.hot_punch) { this._toast('This keyer is ON AIR: set hot_punch: true to change its source live'); return; }
        const ent = a === 'kfill' ? x.fill : x.key;
        const opt = ent && ent.options[Number(b.dataset.i)], n2 = opt != null ? this._ext(opt) : undefined;
        if (n2 != null && d.vh[n2]) {
          if (ent.state === opt) { this._openPicker({ opt, me: b.dataset.me, ent: ent.id }); return; }
          this._toast(opt + ' selected. Click it again to change its router source');
        }
        if (n2 != null) this._toast(opt + ': router output ' + n2 + ' not found (' + Object.keys(d.vh).length + ' Videohub outputs seen). Is the Videohub bridge online?');
        if (ent) call('select', 'select_option', { entity_id: ent.id, option: opt });
      }
    } else if (a === 'rmac') {
      const m = (this._config.router_macros || [])[Number(b.dataset.i)]; if (!m) return;
      const rr = (m.routes || []).map((r) => this._rmRoute(d, r)), bad = rr.find((x) => x.err);
      if (bad) { this._toast((m.name || 'Router macro') + ': ' + bad.err + ' (' + Object.keys(d.vh).length + ' Videohub outputs seen)'); return; }
      rr.forEach((x) => { if (!x.on) call('select', 'select_option', { entity_id: x.id, option: x.opt }); });
      this._toast((m.name || 'Router macro') + ' sent');
    } else if (a === 'macro') {
      const x = d.macros[Number(b.dataset.i)]; if (x) { call('button', 'press', { entity_id: x.id }); this._toast('Macro: ' + x.name); }
    }
  }
}

if (!customElements.get('atem-panel-card')) customElements.define('atem-panel-card', AtemPanelCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'atem-panel-card', name: 'ATEM panel',
  description: 'Program/Preview/CUT/AUTO/DSK/macros like ATEM Software Control', preview: false });
console.info('%c ATEM-PANEL-CARD %c ' + ATEM_VERSION + ' ', 'background:#e5312b;color:#fff', 'background:#222;color:#fff');
