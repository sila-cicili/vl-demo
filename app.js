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
    queryImg: document.getElementById('queryImg'),
    tileImg: document.getElementById('tileImg'),
    overlay: document.getElementById('overlay'),
    queryMeta: document.getElementById('queryMeta'),
    tileMeta: document.getElementById('tileMeta'),
    list: document.getElementById('frameList'),
    frameCount: document.getElementById('frameCount'),
    range: document.getElementById('range'),
    playBtn: document.getElementById('playBtn'),
    errVal: document.getElementById('errVal'),
    matchVal: document.getElementById('matchVal'),
    inlierVal: document.getElementById('inlierVal'),
    altVal: document.getElementById('altVal')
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

  function drawCrosses(frame) {
    var img = els.queryImg;
    var canvas = els.overlay;
    var w = img.clientWidth;
    var h = img.clientHeight;
    if (!w || !h) return;

    var dpr = window.devicePixelRatio || 1;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);

    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255, 211, 90, 0.9)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    (frame.crosses || []).forEach(function (l) {
      ctx.moveTo(l[0] * w, l[1] * h);
      ctx.lineTo(l[2] * w, l[3] * h);
    });
    ctx.stroke();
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
    els.altVal.textContent = f.altitude + ' m';
    els.range.value = current;

    // Aynı kare tekrar gösterilirse src değişmez ve 'load' tetiklenmez; önbellekten
    // gelen görüntüde de olay gelmeyebilir. Hazırsa artıları doğrudan çiziyoruz.
    if (els.queryImg.complete) drawCrosses(f);

    Array.prototype.forEach.call(els.list.children, function (li, k) {
      var selected = k === current;
      li.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) li.scrollIntoView({ block: 'nearest' });
    });

    try {
      // crosses dizisi 120 elemanlı ve dışarıya faydası yok -- sadece özet gönderilir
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
  els.queryImg.addEventListener('load', function () { drawCrosses(frames[current]); });
  window.addEventListener('resize', function () { drawCrosses(frames[current]); });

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
