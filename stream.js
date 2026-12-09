// Streaming Calculator (broadcast page): RTMP / SRT / HLS bandwidth, audience size and what the origin needs.
// Planning estimates from typical bitrates, not a measured network.
(function () {
  var root = document.getElementById('stream-calc');
  if (!root) return;
  var EN = document.documentElement.lang === 'en';
  var WA = '96170368646';

  // Video bitrate (kbps) for H.264 at each format. HEVC is ~40% lighter at the same quality.
  var FMT = {
    '576i50': { v: 2000, label: 'SD 576i50' },
    '480i60': { v: 2000, label: 'SD 480i60' },
    '480p30': { v: 1500, label: 'SD 480p30' },
    '720p25': { v: 3000, label: 'HD 720p25' },
    '720p30': { v: 3500, label: 'HD 720p30' },
    '720p50': { v: 5000, label: 'HD 720p50' },
    '720p60': { v: 6000, label: 'HD 720p60' },
    '1080i50': { v: 5000, label: 'Full HD 1080i50' },
    '1080i60': { v: 5500, label: 'Full HD 1080i60' },
    '1080p25': { v: 5000, label: 'Full HD 1080p25' },
    '1080p30': { v: 6000, label: 'Full HD 1080p30' },
    '1080p50': { v: 9000, label: 'Full HD 1080p50' },
    '1080p60': { v: 10000, label: 'Full HD 1080p60' },
    '1440p30': { v: 12000, label: 'QHD 1440p30' },
    '1440p60': { v: 18000, label: 'QHD 1440p60' },
    '2160p25': { v: 18000, label: '4K 2160p25' },
    '2160p30': { v: 20000, label: '4K 2160p30' },
    '2160p50': { v: 28000, label: '4K 2160p50' },
    '2160p60': { v: 30000, label: '4K 2160p60' }
  };
  // t: http = cacheable by a CDN, p2p = one unicast copy per receiver, mc = multicast on a LAN (one copy for all)
  var P = {
    rtmp: { n: 'RTMP / RTMPS', t: 'p2p', o: 0.08, lat: '2 – 5 s' },
    rtsp: { n: 'RTSP (RTP)', t: 'p2p', o: 0.06, lat: '0.3 – 2 s' },
    srt: { n: 'SRT', t: 'p2p', o: 0.15, lat: '0.3 – 2 s' },
    rist: { n: 'RIST', t: 'p2p', o: 0.12, lat: '0.2 – 2 s' },
    hls: { n: 'HLS', t: 'http', o: 0.10, lat: '8 – 30 s' },
    llhls: { n: 'LL-HLS', t: 'http', o: 0.10, lat: '2 – 5 s' },
    dash: { n: 'MPEG-DASH', t: 'http', o: 0.10, lat: '6 – 30 s' },
    webrtc: { n: 'WebRTC (WHIP / WHEP)', t: 'p2p', o: 0.12, lat: '< 0.5 s' },
    udp: { n: 'MPEG-TS over UDP / multicast', t: 'mc', o: 0.08, lat: '< 0.3 s' },
    ndihb: { n: 'NDI (High Bandwidth)', t: 'p2p', o: 0.05, lat: '< 0.1 s', ndi: 12 },
    ndihx: { n: 'NDI HX3', t: 'p2p', o: 0.05, lat: '0.1 – 0.3 s', ndi: 8 }
  };
  var AUDIO = 128;                                   // kbps AAC
  var LADDER = [1, 0.58, 0.25, 0.13];                // 1080 / 720 / 480 / 360 relative to the top rendition
  var AVG_ABR = 0.6;                                 // average viewer rendition when an ABR ladder is offered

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
    sel('st-p', T.proto, Object.keys(P).map(function (k) { return [k, P[k].n]; }), 'rtmp') +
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
    var http = P[p].t === 'http', mc = P[p].t === 'mc', ndi = !!P[p].ndi;
    if (!http) { $('st-a').value = 'off'; abr = false; }
    $('st-a').disabled = !http;
    // RTMP and SRT cannot be played in a browser: a CDN/platform converts them to HLS for the audience
    var ov = P[p].o;
    var topKbps = ndi ? f.v * P[p].ndi * (1 + ov) : (f.v * (hevc ? 0.6 : 1) + AUDIO) * (1 + ov);        // one rendition on the wire
    var ladderSum = LADDER.reduce(function (a, b) { return a + b; }, 0);
    var oneStream = mb(topKbps);                                      // Mbps, top quality

    // Traffic model
    var perViewer = oneStream * (http && abr ? AVG_ABR : 1);   // what one viewer pulls
    var viewers = (mc && !net) ? oneStream : view * perViewer;        // multicast: one copy serves every receiver                                   // total audience traffic
    var gbh = viewers * 3600 / 8000;
    var ingest = http ? oneStream * (abr ? ladderSum : 1) : mc ? oneStream : oneStream * dest;   // studio -> CDN / platform
    var lanOnly = !net;
    var upload = lanOnly ? 0 : cdn ? ingest : viewers;                // what leaves the building
    var need = upload * 1.3;

    var maxDirect = Math.floor(up / 1.3 / perViewer);
    var maxLan = mc ? Infinity : Math.floor(1000 * 0.9 / perViewer);

    // Delay
    var lat = P[p].lat;
    var srtMin = Math.round(Math.max(120, 4 * rtt));

    var r = {};
    r.s1 = [T.r1, fx(oneStream) + ' Mbps', (http && abr ? '× ' + fx(ladderSum) + ' = ' + fx(oneStream * ladderSum) + ' Mbps · ' : '') + f.label + ' ' + (hevc ? 'HEVC' : 'H.264') + ' · +' + Math.round(ov * 100) + '% ' + (EN ? 'overhead' : 'overhead')];
    r.s2 = [T.r2, lanOnly ? '0 Mbps' : bw(upload), lanOnly ? (EN ? 'stays inside the building' : 'بيضل داخل المبنى') : (cdn ? T.ingest + (dest > 1 && p !== 'hls' ? ' · ' + dest + ' × ' + fx(oneStream) : '') : T.total) + ' · ' + T.needLine + ': ' + bw(need)];
    r.s3 = [T.r3, bw(viewers), view.toLocaleString('en') + ' × ' + fx(perViewer) + ' Mbps ' + T.perViewer + (cdn && net ? ' · ' + T.cdnOut : '')];
    r.s4 = [T.r4, cdn && net ? '∞' : (lanOnly ? (mc ? '∞' : maxLan.toLocaleString('en')) : maxDirect.toLocaleString('en')), cdn && net ? (EN ? 'limited by the CDN plan, not your line' : 'بيتحدد بباقة الـ CDN، مش بخطك') : lanOnly ? T.maxLan : T.maxDirect];
    r.s5 = [T.r5, fx(gbh) + ' GB', cdn ? T.gbh : (EN ? 'total data delivered' : 'إجمالي الداتا الموزّعة')];
    r.s6 = [T.r6, lat, (p === 'srt' || p === 'rist') ? (EN ? 'latency setting' : 'إعداد latency') + ': ' + srtMin + ' ms ' + T.min : p === 'hls' ? (EN ? 'LL-HLS: 2 – 5 s' : 'LL-HLS: 2 – 5 ث') : p === 'rtmp' ? (EN ? 'ingest only' : 'للإدخال فقط') : ''];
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
    var big = v > 500, mid = v > 50, ty = P[p].t, t = [];
    var L = function (en, ar) { t.push(EN ? en : ar); };
    if (p === 'ndihb' || p === 'ndihx') {
      L('NDI is a LAN protocol: use 1G for HX and 10G for High Bandwidth, managed switches with IGMP snooping and a dedicated VLAN. For the internet, convert with an NDI Bridge or send SRT/HLS instead.',
        'الـ NDI بروتوكول شبكة محلية: 1G لـ HX و10G لـ High Bandwidth، وswitches managed مع IGMP snooping وVLAN مخصّص. للإنترنت حوّله بـ NDI Bridge أو ابعت SRT/HLS.');
      if (net) L('Over the internet NDI is not practical: the numbers above are only for reference.', 'عالإنترنت الـ NDI مش عملي: الأرقام فوق للمرجعية بس.');
      return t.join(' ');
    }
    if (p === 'udp') {
      L('MPEG-TS over UDP works well with multicast on a LAN: one copy serves every screen, so traffic does not grow with viewers. It does not cross the internet; use SRT/RIST for that.',
        'الـ MPEG-TS عبر UDP بيمشي منيح مع multicast عالـ LAN: نسخة وحدة بتخدم كل الشاشات، فالحركة ما بتكبر بعدد المشاهدين. ما بيعبر الإنترنت؛ استعمل SRT/RIST لهيك.');
      if (net) L('Multicast is not routed on the public internet, so each receiver is treated as a separate unicast copy here.', 'الـ multicast ما بيتوجّه عالإنترنت العام، فكل مستقبل محسوب نسخة unicast لحاله هون.');
    }
    if (!net && ty !== 'mc') {
      L(ty === 'http' ? 'A packager and a web server on the LAN. One 1G link carries a few hundred viewers; use 10G or several servers beyond that.'
        : 'On a LAN, unicast ' + P[p].n + ' multiplies by every viewer. For many screens use multicast (UDP/NDI) or convert to HLS on a local server.',
        ty === 'http' ? 'Packager وweb server عالشبكة المحلية. وصلة 1G بتشيل كم مية مشاهد؛ فوق هيك 10G أو أكتر من سيرفر.'
        : 'عالـ LAN، الـ ' + P[p].n + ' unicast بيتضاعف بعدد المشاهدين. للشاشات الكتيرة استعمل multicast (UDP/NDI) أو حوّل لـ HLS عسيرفر محلي.');
      return t.join(' ');
    }
    if (p === 'rtmp') L('RTMP is for sending the stream in, not for the audience: browsers cannot play it. Send it to a media server or platform that repackages it as HLS.', 'الـ RTMP لإدخال الستريم، مش للجمهور: المتصفحات ما بتشغّله. ابعته لـ media server أو منصة بتحوّله لـ HLS.');
    if (p === 'rtsp') L('RTSP is mainly for IP cameras and local players, not browsers. Pull it into a media server (or gateway) that republishes it as HLS or WebRTC for the audience.', 'الـ RTSP أساساً لكاميرات IP والمشغّلات المحلية، مش للمتصفحات. اسحبه لـ media server أو gateway بيعيد نشره HLS أو WebRTC للجمهور.');
    if (p === 'srt') L('SRT is point to point: each receiver is a separate connection from your encoder. For more than a handful of receivers, use an SRT relay/gateway or convert to HLS at a server.', 'الـ SRT نقطة لنقطة: كل مستقبل اتصال لحاله من الـ encoder. لأكتر من كم مستقبل استعمل SRT relay/gateway أو حوّل لـ HLS عسيرفر.');
    if (p === 'rist') L('RIST is an open standard for broadcast contribution, like SRT: point to point, loss recovery, and bonding over several links. Good between studios, teleports and cloud, not for the public audience.', 'الـ RIST معيار مفتوح لوصلات الإرسال بالبث، متل SRT: نقطة لنقطة مع استرجاع الحزم المفقودة ودمج أكتر من وصلة. منيح بين الاستوديوهات والتيليبورت والـ cloud، مش للجمهور العام.');
    if (p === 'webrtc') L('WebRTC gives sub-second delay and plays in any browser, but each viewer is a separate unicast stream through an SFU/media server. Large audiences need a server cluster or a WebRTC-capable CDN.', 'الـ WebRTC بيعطي تأخير أقل من ثانية وبيشتغل بأي متصفح، بس كل مشاهد ستريم unicast لحاله عبر SFU/media server. الجمهور الكبير بدّو cluster سيرفرات أو CDN بيدعم WebRTC.');
    if (p === 'hls') L('HLS travels over normal HTTP, so a CDN can cache it: your upload stays the same whether 50 or 50,000 people watch.', 'الـ HLS بيمشي على HTTP عادي، فالـ CDN بيعمله cache: الـ upload تبعك بيضل نفسه سواء 50 أو 50,000 مشاهد.');
    if (p === 'llhls') L('LL-HLS keeps HLS scalability (CDN caching) with 2 – 5 s delay, but needs a CDN and player that support partial segments.', 'الـ LL-HLS بيحافظ على قابلية HLS للتوسّع (CDN cache) بتأخير 2 – 5 ثواني، بس بدّو CDN ومشغّل بيدعموا الـ partial segments.');
    if (p === 'dash') L('MPEG-DASH scales like HLS through a CDN, but Apple devices do not play it natively: offer HLS as well.', 'الـ MPEG-DASH بيتوسّع متل HLS عبر CDN، بس أجهزة آبل ما بتشغّله طبيعياً: قدّم HLS كمان.');
    if (!cdn && big) L('Over 500 viewers directly from one site needs a 1 Gbps or larger dedicated line and several servers. A CDN is far cheaper and safer.', 'فوق 500 مشاهد مباشرة من مكان واحد بدّو خط مخصّص 1 Gbps أو أكتر وكم سيرفر. الـ CDN أرخص وأأمن بكتير.');
    else if (!cdn && mid) L('Direct delivery works for dozens of viewers; plan a CDN as the audience grows.', 'التوزيع المباشر بينفع لعشرات المشاهدين؛ خطّط لـ CDN مع كبر الجمهور.');
    if (cdn) L('With a CDN the provider needs: origin server or platform ingest, a packager (HLS/DASH), redundant ingest (primary + backup), and monitoring. Egress is billed per GB.', 'مع الـ CDN مزوّد الخدمة بيحتاج: origin أو platform ingest، packager (HLS/DASH)، إدخال احتياطي (أساسي + باك أب)، ومراقبة. والخروج بيتحاسب بالـ GB.');
    if (ty === 'http' && abr) L('The ladder is encoded on site: the upload is the sum of all qualities. A cloud transcoder lets you send only one.', 'السلّم بيتعمل عندك: الـ upload هو مجموع كل الجودات. الـ transcoder بالـ cloud بيخليك تبعت جودة وحدة.');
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
