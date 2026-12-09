// Streaming Calculator (broadcast page): RTMP / SRT / HLS bandwidth, audience size and what the origin needs.
// Planning estimates from typical bitrates, not a measured network.
(function () {
  var root = document.getElementById('stream-calc');
  if (!root) return;
  var EN = document.documentElement.lang === 'en';
  var WA = '96170368646';

  // Video bitrate (kbps) for H.264 at each format. HEVC is ~40% lighter at the same quality.
  var FMT = {
    '720p30': { v: 3500, label: '720p30' },
    '1080p30': { v: 6000, label: '1080p30' },
    '1080p50': { v: 9000, label: '1080p50' },
    '2160p30': { v: 20000, label: '2160p30 (4K)' }
  };
  var AUDIO = 128;                                   // kbps AAC
  var OVERHEAD = { rtmp: 0.08, srt: 0.15, hls: 0.10 };
  var LADDER = [1, 0.58, 0.25, 0.13];                // 1080 / 720 / 480 / 360 relative to the top rendition
  var AVG_ABR = 0.6;                                 // average viewer rendition when an ABR ladder is offered
  var LAT = { rtmp: '2 – 5 s', srt: '0.3 – 2 s', hls: '8 – 30 s' };

  var T = EN ? {
    proto: 'Protocol', fmt: 'Video format', codec: 'Codec', dest: 'Destinations / receivers', view: 'Viewers',
    where: 'Audience', wInt: 'Over the internet', wLan: 'Local network (LAN)', deliv: 'Delivery', dDir: 'Direct from my server', dCdn: 'Via CDN / platform',
    abr: 'Quality ladder (ABR)', abrOn: 'Yes (1080/720/480/360)', abrOff: 'No, single quality',
    up: 'My internet upload (Mbps)', rtt: 'Round-trip time (ms)', margin: 'Safety margin 30%',
    r1: 'One stream', r2: 'Studio upload', r3: 'Viewer traffic', r4: 'Max viewers', r5: 'Data per hour', r6: 'Typical delay',
    perViewer: 'per viewer', ingest: 'to the platform / server', total: 'from the serving point', needLine: 'line needed with margin',
    maxDirect: 'on my upload, direct', maxLan: 'on a 1G link, unicast', cdnOut: 'served by the CDN', gbh: 'GB / hour at the CDN',
    srtLat: 'SRT latency setting', min: 'min.',
    wa: 'Send me this streaming plan on WhatsApp', mail: 'Email me this plan', pdf: 'Save / print as PDF', mailSub: 'Streaming plan',
    msg: 'Hi, I used the Streaming Calculator on closedcircuiteng.com.\n',
    note: 'Planning estimate from typical bitrates (H.264, 128 kbps audio) plus protocol overhead. Real networks, encoders and platforms vary: test before going live.',
    over: function (a, b) { return 'Your upload (' + a + ' Mbps) cannot carry this: ' + b + ' needed with margin. Reduce viewers, quality, or use a CDN.'; },
    arch: 'What the service needs',
    none: 'None'
  } : {
    proto: 'البروتوكول', fmt: 'صيغة الصورة', codec: 'الكودك', dest: 'عدد الوجهات / المستقبلين', view: 'عدد المشاهدين',
    where: 'الجمهور', wInt: 'عبر الإنترنت', wLan: 'شبكة محلية (LAN)', deliv: 'طريقة التوزيع', dDir: 'مباشرة من السيرفر تبعي', dCdn: 'عبر CDN / منصة',
    abr: 'سلّم الجودات (ABR)', abrOn: 'نعم (1080/720/480/360)', abrOff: 'لا، جودة وحدة',
    up: 'سرعة الـ upload عندي (Mbps)', rtt: 'زمن الرحلة RTT (ms)', margin: 'هامش أمان 30%',
    r1: 'ستريم واحد', r2: 'Upload الاستوديو', r3: 'حركة المشاهدين', r4: 'أقصى عدد مشاهدين', r5: 'داتا بالساعة', r6: 'التأخير المعتاد',
    perViewer: 'لكل مشاهد', ingest: 'للمنصة / السيرفر', total: 'من نقطة التوزيع', needLine: 'خط مطلوب مع الهامش',
    maxDirect: 'على الـ upload تبعي، مباشرة', maxLan: 'على وصلة 1G، unicast', cdnOut: 'بيوزّعها الـ CDN', gbh: 'GB بالساعة عند الـ CDN',
    srtLat: 'إعداد latency للـ SRT', min: 'أدنى',
    wa: 'ابعتلي خطة الستريمينغ عالواتساب', mail: 'ابعتلي الخطة بالإيميل', pdf: 'حفظ / طباعة PDF', mailSub: 'خطة ستريمينغ',
    msg: 'مرحبا، استعملت حاسبة الستريمينغ على closedcircuiteng.com.\n',
    note: 'تقدير تخطيطي من بت ريتات معتادة (H.264 وصوت 128 kbps) مع overhead البروتوكول. الشبكات والـ encoders والمنصات بتختلف: جرّب قبل البث الحقيقي.',
    over: function (a, b) { return 'الـ upload عندك (' + a + ' Mbps) ما بيكفي: بدّك ' + b + ' مع الهامش. قلّل المشاهدين أو الجودة، أو استعمل CDN.'; },
    arch: 'شو بيحتاج مزوّد الخدمة',
    none: 'بدون'
  };

  function sel(id, label, items, def) {
    return '<label><span>' + label + '</span><select id="' + id + '">' + items.map(function (i) {
      return '<option value="' + i[0] + '"' + (i[0] === def ? ' selected' : '') + '>' + i[1] + '</option>';
    }).join('') + '</select></label>';
  }
  function num(id, label, v, max) {
    return '<label><span>' + label + '</span><input type="number" id="' + id + '" min="0" max="' + max + '" value="' + v + '"></label>';
  }
  function stat(id, label) { return '<div class="calc-stat"><small id="' + id + '-l">' + label + '</small><b id="' + id + '"></b><em id="' + id + '-n"></em></div>'; }
  function $(id) { return document.getElementById(id); }
  function nv(id, max) { var v = parseFloat($(id).value); return isNaN(v) || v < 0 ? 0 : Math.min(v, max); }
  function fx(x) { return (Math.round(x * 10) / 10).toLocaleString('en'); }
  function bw(m) { return m >= 1000 ? fx(m / 1000) + ' Gbps' : fx(m) + ' Mbps'; }
  function mb(kbps) { return kbps / 1000; }

  root.innerHTML =
    '<div class="sp-in st-in">' +
    sel('st-p', T.proto, [['rtmp', 'RTMP / RTMPS'], ['srt', 'SRT'], ['hls', 'HLS']], 'rtmp') +
    sel('st-f', T.fmt, Object.keys(FMT).map(function (k) { return [k, FMT[k].label]; }), '1080p30') +
    sel('st-c', T.codec, [['h264', 'H.264'], ['hevc', 'HEVC (H.265)']], 'h264') +
    num('st-d', T.dest, 1, 20) + num('st-v', T.view, 100, 1000000) +
    sel('st-w', T.where, [['net', T.wInt], ['lan', T.wLan]], 'net') +
    sel('st-m', T.deliv, [['dir', T.dDir], ['cdn', T.dCdn]], 'dir') +
    sel('st-a', T.abr, [['off', T.abrOff], ['on', T.abrOn]], 'off') +
    num('st-u', T.up, 100, 100000) + num('st-r', T.rtt, 50, 1000) +
    '</div>' +
    '<div class="sp-res st-res">' +
    stat('s1', T.r1) + stat('s2', T.r2) + stat('s3', T.r3) + stat('s4', T.r4) + stat('s5', T.r5) + stat('s6', T.r6) +
    '<p class="calc-warn" id="st-warn"></p>' +
    '<div class="sp-info st-arch" id="st-arch" aria-live="polite"></div>' +
    '<p class="calc-note">' + T.note + '</p>' +
    '<div class="sp-act"><a class="btn btn-primary" id="st-wa" target="_blank" rel="noopener">' + T.wa + '</a>' +
    '<a class="btn btn-ghost" id="st-mail">' + T.mail + '</a><button type="button" class="btn btn-ghost" id="st-pdf">' + T.pdf + '</button></div></div>';

  var used = false;
  function track() { if (!used && typeof gtag === 'function') { used = true; gtag('event', 'stream_calc_used', { page: location.pathname }); } }

  function calc() {
    var p = $('st-p').value, f = FMT[$('st-f').value], hevc = $('st-c').value === 'hevc';
    var dest = Math.max(1, nv('st-d', 20)), view = nv('st-v', 1000000), up = nv('st-u', 100000), rtt = nv('st-r', 1000);
    var net = $('st-w').value === 'net', cdn = $('st-m').value === 'cdn', abr = $('st-a').value === 'on';
    // RTMP / SRT carry one quality; ABR only makes sense for HLS
    if (p !== 'hls') { $('st-a').value = 'off'; abr = false; }
    $('st-a').disabled = p !== 'hls';
    // RTMP and SRT cannot be played in a browser: a CDN/platform converts them to HLS for the audience
    var ov = OVERHEAD[p];
    var topKbps = (f.v * (hevc ? 0.6 : 1) + AUDIO) * (1 + ov);        // one rendition on the wire
    var ladderSum = LADDER.reduce(function (a, b) { return a + b; }, 0);
    var oneStream = mb(topKbps);                                      // Mbps, top quality

    // Traffic model
    var perViewer = oneStream * (p === 'hls' && abr ? AVG_ABR : 1);   // what one viewer pulls
    var viewers = view * perViewer;                                   // total audience traffic
    var gbh = viewers * 3600 / 8000;
    var ingest = p === 'hls' ? oneStream * (abr ? ladderSum : 1) : oneStream * dest;   // studio -> CDN / platform
    var lanOnly = !net;
    var upload = lanOnly ? 0 : cdn ? ingest : viewers;                // what leaves the building
    var need = upload * 1.3;

    var maxDirect = Math.floor(up / 1.3 / perViewer);
    var maxLan = Math.floor(1000 * 0.9 / perViewer);

    // Delay
    var lat = LAT[p];
    var srtMin = Math.round(Math.max(120, 4 * rtt));

    var r = {};
    r.s1 = [T.r1, fx(oneStream) + ' Mbps', (p === 'hls' && abr ? '× ' + fx(ladderSum) + ' = ' + fx(oneStream * ladderSum) + ' Mbps · ' : '') + f.label + ' ' + (hevc ? 'HEVC' : 'H.264') + ' · +' + Math.round(ov * 100) + '% ' + (EN ? 'overhead' : 'overhead')];
    r.s2 = [T.r2, lanOnly ? '0 Mbps' : bw(upload), lanOnly ? (EN ? 'stays inside the building' : 'بيضل داخل المبنى') : (cdn ? T.ingest + (dest > 1 && p !== 'hls' ? ' · ' + dest + ' × ' + fx(oneStream) : '') : T.total) + ' · ' + T.needLine + ': ' + bw(need)];
    r.s3 = [T.r3, bw(viewers), view.toLocaleString('en') + ' × ' + fx(perViewer) + ' Mbps ' + T.perViewer + (cdn && net ? ' · ' + T.cdnOut : '')];
    r.s4 = [T.r4, cdn && net ? '∞' : (lanOnly ? maxLan : maxDirect).toLocaleString('en'), cdn && net ? (EN ? 'limited by the CDN plan, not your line' : 'بيتحدد بباقة الـ CDN، مش بخطك') : lanOnly ? T.maxLan : T.maxDirect];
    r.s5 = [T.r5, fx(gbh) + ' GB', cdn ? T.gbh : (EN ? 'total data delivered' : 'إجمالي الداتا الموزّعة')];
    r.s6 = [T.r6, lat, p === 'srt' ? T.srtLat + ': ' + srtMin + ' ms ' + T.min : p === 'hls' ? (EN ? 'LL-HLS: 2 – 5 s' : 'LL-HLS: 2 – 5 ث') : (EN ? 'ingest only' : 'للإدخال فقط')];
    Object.keys(r).forEach(function (k) { $(k + '-l').textContent = r[k][0]; $(k).textContent = r[k][1]; $(k + '-n').textContent = r[k][2]; });

    // Warning when a direct audience does not fit the line
    var w = '';
    if (net && need > up) w = T.over(up, bw(need));
    $('st-warn').style.display = w ? 'block' : 'none'; $('st-warn').textContent = w;

    $('st-arch').innerHTML = '<b>' + T.arch + ':</b> ' + arch(p, view, net, cdn, abr);

    var text = T.msg + T.proto + ': ' + p.toUpperCase() + ' | ' + T.fmt + ': ' + f.label + ' ' + (hevc ? 'HEVC' : 'H.264') + '\n' +
      T.view + ': ' + view + ' (' + (net ? T.wInt : T.wLan) + ') | ' + T.deliv + ': ' + (cdn ? T.dCdn : T.dDir) + '\n' +
      Object.keys(r).map(function (k) { return r[k][0] + ': ' + r[k][1] + ' (' + r[k][2] + ')'; }).join('\n');
    $('st-wa').href = 'https://wa.me/' + WA + '?text=' + encodeURIComponent(text);
    $('st-mail').href = 'mailto:?subject=' + encodeURIComponent(T.mailSub + ' | Closed Circuit') + '&body=' + encodeURIComponent(text + '\nhttps://closedcircuiteng.com/' + (EN ? 'en/' : '') + 'broadcast.html#streaming');
  }

  // What the party offering the service must have, by protocol and audience size
  function arch(p, v, net, cdn, abr) {
    var big = v > 500, mid = v > 50;
    if (!net) {
      return EN
        ? (p === 'hls' ? 'A packager and a web server on the LAN. One 1G link carries a few hundred viewers; use 10G or several servers beyond that.'
          : 'On a LAN, unicast ' + (p === 'srt' ? 'SRT' : 'RTMP') + ' multiplies by every viewer. For many screens use multicast (UDP/ST 2110/NDI) or convert to HLS on a local server.')
        : (p === 'hls' ? 'Packager وweb server عالشبكة المحلية. وصلة 1G بتشيل كم مية مشاهد؛ فوق هيك 10G أو أكتر من سيرفر.'
          : 'عالـ LAN، الـ ' + (p === 'srt' ? 'SRT' : 'RTMP') + ' unicast بيتضاعف بعدد المشاهدين. للشاشات الكتيرة استعمل multicast (UDP/ST 2110/NDI) أو حوّل لـ HLS عسيرفر محلي.');
    }
    var t = [];
    if (p === 'rtmp') t.push(EN ? 'RTMP is for sending the stream in, not for the audience: browsers cannot play it. Send it to a media server or platform that repackages it as HLS.' : 'الـ RTMP لإدخال الستريم، مش للجمهور: المتصفحات ما بتشغّله. ابعته لـ media server أو منصة بتحوّله لـ HLS.');
    if (p === 'srt') t.push(EN ? 'SRT is point to point: each receiver is a separate connection from your encoder. For more than a handful of receivers, use an SRT relay/gateway or convert to HLS at a server.' : 'الـ SRT نقطة لنقطة: كل مستقبل اتصال لحاله من الـ encoder. لأكتر من كم مستقبل استعمل SRT relay/gateway أو حوّل لـ HLS عسيرفر.');
    if (p === 'hls') t.push(EN ? 'HLS travels over normal HTTP, so a CDN can cache it: your upload stays the same whether 50 or 50,000 people watch.' : 'الـ HLS بيمشي على HTTP عادي، فالـ CDN بيعمله cache: الـ upload تبعك بيضل نفسه سواء 50 أو 50,000 مشاهد.');
    if (!cdn && big) t.push(EN ? 'Over 500 viewers directly from one site needs a 1 Gbps or larger dedicated line and several servers. A CDN is far cheaper and safer.' : 'فوق 500 مشاهد مباشرة من مكان واحد بدّو خط مخصّص 1 Gbps أو أكتر وكم سيرفر. الـ CDN أرخص وأأمن بكتير.');
    else if (!cdn && mid) t.push(EN ? 'Direct delivery works for dozens of viewers; plan a CDN as the audience grows.' : 'التوزيع المباشر بينفع لعشرات المشاهدين؛ خطّط لـ CDN مع كبر الجمهور.');
    if (cdn) t.push(EN ? 'With a CDN the provider needs: origin server or platform ingest, a packager (HLS/DASH), redundant ingest (primary + backup), and monitoring. Egress is billed per GB.' : 'مع الـ CDN مزوّد الخدمة بيحتاج: origin أو platform ingest، packager (HLS/DASH)، إدخال احتياطي (أساسي + باك أب)، ومراقبة. والخروج بيتحاسب بالـ GB.');
    if (p === 'hls' && abr) t.push(EN ? 'The ladder is encoded on site: the upload is the sum of all qualities. A cloud transcoder lets you send only one.' : 'السلّم بيتعمل عندك: الـ upload هو مجموع كل الجودات. الـ transcoder بالـ cloud بيخليك تبعت جودة وحدة.');
    return t.join(' ');
  }

  root.addEventListener('input', function () { calc(); track(); });
  root.addEventListener('change', function () { calc(); track(); });
  root.addEventListener('click', function (e) {
    if (e.target.closest('#st-pdf')) {
      document.body.classList.add('pr-on'); root.classList.add('pr-target');
      var done = function () { document.body.classList.remove('pr-on'); root.classList.remove('pr-target'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done); window.print(); track();
    }
  });
  calc();
})();
