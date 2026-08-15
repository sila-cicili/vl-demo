/* Statik lokalizasyon oynatıcısı.
 *
 * Experience Builder / Dashboards ile iki yönlü konuşur:
 *   - Gömme adresindeki ?frame=N ile açılır (veriye bağlı URL: ?frame={frame})
 *   - Ana pencereden {type:'setFrame', frame:N} postMessage'ı ile kare değiştirir
 *   - Kare değiştiğinde {type:'selection', frame, props} postMessage'ı yayar
 */
(function () {
  'use strict';

  var els = {
    app: document.getElementById('app'),
    loading: document.getElementById('loading'),
    title: document.getElementById('title'),
    summary: document.getElementById('summary'),
    grid: document.querySelector('.grid'),
    queryImg: document.getElementById('queryImg'),
    tileImg: document.getElementById('tileImg'),
    matchLayer: document.getElementById('matchLayer'),
    queryMeta: document.getElementById('queryMeta'),
    tileMeta: document.getElementById('tileMeta'),
    list: document.getElementById('frameList'),
    frameCount: document.getElementById('frameCount'),
    range: document.getElementById('range'),
    playBtn: document.getElementById('playBtn'),
    errVal: document.getElementById('errVal'),
    matchVal: document.getElementById('matchVal'),
    inlierVal: document.getElementById('inlierVal'),
    altVal: document.getElementById('altVal'),
    telemetryLink: document.getElementById('telemetryLink'),
    timeVal: document.getElementById('timeVal'),
    latVal: document.getElementById('latVal'),
    lonVal: document.getElementById('lonVal'),
    speedVal: document.getElementById('speedVal'),
    headingVal: document.getElementById('headingVal'),
    rollVal: document.getElementById('rollVal'),
    pitchVal: document.getElementById('pitchVal'),
    battVal: document.getElementById('battVal')
  };

  var frames = [];
  var current = 0;
  var timer = null;

  function frameFromUrl() {
    var raw = new URLSearchParams(location.search).get('frame');
    if (raw === null) return 0;
    // Dashboards, seçim yokken yer tutucuyu ("{frame}") olduğu gibi bırakabilir
    var n = parseInt(raw, 10);
    return isNaN(n) ? 0 : n;
  }

  function clamp(i) {
    return Math.max(0, Math.min(frames.length - 1, i));
  }

  var DOT_R = 2.2;
  var TAU = Math.PI * 2;

  /* Güven 0.5 (matcher'ın alt sınırı) turuncu, 1.0 camgöbeği. Aynı skala
     styles.css'teki .dash.grad ile eşleşiyor. */
  function matchColour(conf) {
    var t = Math.max(0, Math.min(1, ((conf == null ? 1 : conf) - 0.5) * 2));
    return 'hsla(' + Math.round(25 + t * 145) + ', 90%, 62%, 0.5)';
  }

  /* Görüntünün ızgaraya göre kutusu. max-width/max-height ile küçültülen bir <img>
     elemanının kendi kutusu gösterilen alana eşittir, o yüzden rect doğrudan
     kullanılabilir. Görüntü yüklenmediyse null döner -- çizim atlanır. */
  function imageBox(img, origin) {
    if (!img.complete || !img.clientWidth || img.style.visibility === 'hidden') return null;
    var r = img.getBoundingClientRect();
    return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
  }

  function addDot(ctx, x, y) {
    ctx.moveTo(x + DOT_R, y);
    ctx.arc(x, y, DOT_R, 0, TAU);
  }

  function drawMatches(frame) {
    var canvas = els.matchLayer;
    var origin = els.grid.getBoundingClientRect();
    if (!origin.width || !origin.height) return;

    var dpr = window.devicePixelRatio || 1;
    canvas.style.width = origin.width + 'px';
    canvas.style.height = origin.height + 'px';
    canvas.width = Math.round(origin.width * dpr);
    canvas.height = Math.round(origin.height * dpr);

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, origin.width, origin.height);

    var query = frame && imageBox(els.queryImg, origin);
    if (!query) return;
    var tile = imageBox(els.tileImg, origin);
    var pairs = frame.matches || [];

    // Çizgiler önce: uç noktalar üstte kalsın diye ayrı geçişte çiziliyor.
    if (tile) {
      ctx.lineWidth = 1;
      pairs.forEach(function (p) {
        ctx.strokeStyle = matchColour(p[4]);
        ctx.beginPath();
        ctx.moveTo(query.x + p[0] * query.w, query.y + p[1] * query.h);
        ctx.lineTo(tile.x + p[2] * tile.w, tile.y + p[3] * tile.h);
        ctx.stroke();
      });
    }

    ctx.fillStyle = 'rgba(255, 211, 90, 0.95)';
    ctx.beginPath();
    pairs.forEach(function (p) {
      addDot(ctx, query.x + p[0] * query.w, query.y + p[1] * query.h);
      if (tile) addDot(ctx, tile.x + p[2] * tile.w, tile.y + p[3] * tile.h);
    });
    ctx.fill();
  }

  /* Alt çubuktaki telemetri kalemleri. Her alan tek bir yerde yazılıyor: veri
     yoksa da '—' buradan geliyor, böylece önceki karenin değeri ekranda kalmıyor. */
  var TELEMETRY_FIELDS = [
    ['timeVal', 'timestamp', function (v) { return new Date(v * 1000).toISOString().slice(11, 19); }],
    ['latVal', 'lat', function (v) { return v.toFixed(5); }],
    ['lonVal', 'lon', function (v) { return v.toFixed(5); }],
    ['speedVal', 'speed', function (v) { return v.toFixed(1) + ' m/s'; }],
    ['headingVal', 'heading', function (v) { return v.toFixed(0) + '°'; }],
    ['rollVal', 'roll', function (v) { return v.toFixed(1) + '°'; }],
    ['pitchVal', 'pitch', function (v) { return v.toFixed(1) + '°'; }],
    ['battVal', 'battery', function (v) { return v.toFixed(0) + ' %'; }]
  ];

  function showTelemetry(f) {
    var t = f.telemetry || {};
    TELEMETRY_FIELDS.forEach(function (field) {
      var el = els[field[0]];
      var value = t[field[1]];
      if (el) el.textContent = typeof value === 'number' ? field[2](value) : '—';
    });
    // Yükseklik telemetriden gelirse o tercih edilir; yoksa kareden hesaplanan irtifa.
    var alt = typeof t.altitude === 'number' ? t.altitude : f.altitude;
    els.altVal.textContent = typeof alt === 'number' ? alt.toFixed(1) + ' m' : '—';
    if (els.telemetryLink) els.telemetryLink.href = 'telemetry.html?frame=' + current;
  }

  function show(i) {
    current = clamp(i);
    var f = frames[current];
    if (!f) return;

    els.queryImg.src = f.query;
    if (f.tile_image) {
      els.tileImg.src = f.tile_image;
      els.tileImg.style.visibility = 'visible';
    } else {
      els.tileImg.style.visibility = 'hidden';
    }

    els.queryMeta.textContent = f.photo + '  ·  yaw ' + f.yaw + '°';
    els.tileMeta.textContent = f.tile;
    els.errVal.textContent = f.error_m.toFixed(2) + ' m';
    els.matchVal.textContent = f.num_matches;
    els.inlierVal.textContent = f.num_inliers;
    els.range.value = current;
    showTelemetry(f);

    // Aynı kare tekrar gösterilirse src değişmez ve 'load' tetiklenmez; önbellekten
    // gelen görüntüde de olay gelmeyebilir. Burada çizmek hem o durumu kapatıyor hem
    // de yeni görüntüler yüklenirken eski kareye ait çizgileri siliyor.
    drawMatches(f);

    Array.prototype.forEach.call(els.list.children, function (li, k) {
      var selected = k === current;
      li.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) li.scrollIntoView({ block: 'nearest' });
    });

    try {
      // matches dizisi 50 elemanlı ve dışarıya faydası yok -- sadece özet gönderilir
      var props = {};
      ['name', 'photo', 'error_m', 'num_matches', 'num_inliers', 'tile',
        'yaw', 'altitude', 'gt', 'pred'].forEach(function (k) { props[k] = f[k]; });
      window.parent.postMessage({ type: 'selection', frame: current, props: props }, '*');
    } catch (e) { /* farklı origin -- yok say */ }
  }

  function buildList() {
    var html = frames.map(function (f) {
      return '<li role="option" aria-selected="false">' +
        '<span>' + String(f.idx).padStart(3, '0') + '</span>' +
        '<span class="err">' + f.error_m.toFixed(1) + ' m</span></li>';
    }).join('');
    els.list.innerHTML = html;
    Array.prototype.forEach.call(els.list.children, function (li, k) {
      li.addEventListener('click', function () { stop(); show(k); });
    });
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    els.playBtn.textContent = '▶';
  }

  function togglePlay() {
    if (timer) { stop(); return; }
    els.playBtn.textContent = '⏸';
    timer = setInterval(function () {
      if (current >= frames.length - 1) { stop(); return; }
      show(current + 1);
    }, 900);
  }

  fetch('data.json')
    .then(function (r) { return r.json(); })
    .then(function (data) {
      frames = data.frames || [];
      if (!frames.length) throw new Error('data.json icinde kare yok');

      var m = data.metrics || {};
      els.title.textContent = data.title || els.title.textContent;
      els.summary.innerHTML =
        frames.length + ' kare  ·  ortalama hata <b>' + (m.mae || 0).toFixed(2) +
        ' m</b>  ·  medyan <b>' + (m.median || 0).toFixed(2) +
        ' m</b>  ·  eşleşme oranı <b>' + Math.round((m.match_rate || 0) * 100) + '%</b>';
      els.frameCount.textContent = frames.length;
      els.range.max = frames.length - 1;

      buildList();
      els.loading.hidden = true;
      els.app.hidden = false;
      show(frameFromUrl());
    })
    .catch(function (err) {
      els.loading.textContent = 'veri yuklenemedi: ' + err.message;
      console.error(err);
    });

  els.range.addEventListener('input', function (e) { stop(); show(Number(e.target.value)); });
  els.playBtn.addEventListener('click', togglePlay);
  // İki görüntü bağımsız yükleniyor; hangisi gelirse katman yeniden çizilir.
  function redraw() { drawMatches(frames[current]); }
  els.queryImg.addEventListener('load', redraw);
  els.tileImg.addEventListener('load', redraw);
  window.addEventListener('resize', redraw);

  window.addEventListener('keydown', function (e) {
    // slider odaktayken okları kendisi işliyor; iki kez ilerlemesin
    if (e.target === els.range) return;
    if (e.key === 'ArrowRight') { stop(); show(current + 1); }
    if (e.key === 'ArrowLeft') { stop(); show(current - 1); }
    if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  });

  window.addEventListener('message', function (ev) {
    var d = ev.data;
    if (d && d.type === 'setFrame' && typeof d.frame !== 'undefined') {
      stop();
      show(Number(d.frame));
    }
  });
})();
