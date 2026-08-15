/* Telemetri tablosu -- index.html ile aynı data.json'u okur.
 *
 * Bağımsız bir sayfa olmasının sebebi: ArcGIS Dashboards / Experience Builder'a
 * "embedded content" olarak ayrı bir widget şeklinde konabilsin. Ana oynatıcıyla
 * aynı iki yönlü sözleşmeyi konuşur:
 *   - ?frame=N ile açılır (Dashboards'ta veriye bağlı adres: ?frame={frame})
 *   - {type:'setFrame', frame:N} postMessage'ı ile kare değiştirir
 *   - kare değişince {type:'selection', frame, props} yayar
 */
(function () {
  'use strict';

  var els = {
    app: document.getElementById('app'),
    loading: document.getElementById('loading'),
    summary: document.getElementById('summary'),
    now: document.getElementById('now'),
    head: document.getElementById('head'),
    rows: document.getElementById('rows'),
    playBtn: document.getElementById('playBtn'),
    exportBtn: document.getElementById('exportCsv'),
    viewerLink: document.getElementById('viewerLink')
  };

  /* Tek kaynak: hem üstteki kartlar, hem tablo başlıkları, hem CSV kolonları
     buradan türüyor -- üçünün sırası kaymasın diye. */
  var COLUMNS = [
    { key: 'photo', label: 'Foto', frame: true, fmt: function (v) { return v; } },
    { key: 'timestamp', label: 'Zaman (UTC)', card: true,
      fmt: function (v) { return new Date(v * 1000).toISOString().slice(11, 19); },
      csv: function (v) { return new Date(v * 1000).toISOString(); } },
    { key: 'lat', label: 'Lat', card: true, digits: 6 },
    { key: 'lon', label: 'Lon', card: true, digits: 6 },
    { key: 'altitude', label: 'İrtifa', card: true, digits: 1, unit: ' m' },
    { key: 'speed', label: 'Hız', card: true, digits: 1, unit: ' m/s' },
    { key: 'heading', label: 'Yön', card: true, digits: 0, unit: '°' },
    { key: 'roll', label: 'Roll', card: true, digits: 1, unit: '°' },
    { key: 'pitch', label: 'Pitch', card: true, digits: 1, unit: '°' },
    { key: 'battery', label: 'Pil', card: true, digits: 0, unit: ' %' },
    { key: 'error_m', label: 'Hata', frame: true, card: true, digits: 2, unit: ' m' }
  ];

  var frames = [];
  var current = 0;
  var timer = null;

  /* Değer kare kökünden mi telemetri nesnesinden mi geliyor: `frame:true` olanlar
     lokalizasyon çıktısı, geri kalanı uçuş kaydı. */
  function value(f, col) {
    return col.frame ? f[col.key] : (f.telemetry || {})[col.key];
  }

  function format(v, col) {
    if (v == null || v === '') return null;
    if (col.fmt) return col.fmt(v);
    if (typeof v !== 'number' || isNaN(v)) return String(v);
    return v.toFixed(col.digits == null ? 2 : col.digits) + (col.unit || '');
  }

  function clamp(i) { return Math.max(0, Math.min(frames.length - 1, i)); }

  function frameFromUrl() {
    var n = parseInt(new URLSearchParams(location.search).get('frame'), 10);
    return isNaN(n) ? 0 : n;
  }

  function buildCards() {
    els.now.innerHTML = COLUMNS.filter(function (c) { return c.card; }).map(function (c) {
      return '<div class="cell"><dt>' + c.label + '</dt>' +
        '<dd id="now-' + c.key + '">—</dd></div>';
    }).join('');
  }

  function buildTable() {
    els.head.innerHTML = '<th>#</th>' + COLUMNS.map(function (c) {
      return '<th>' + c.label + '</th>';
    }).join('');

    els.rows.innerHTML = frames.map(function (f, i) {
      return '<tr aria-selected="false"><td>' + String(i).padStart(3, '0') + '</td>' +
        COLUMNS.map(function (c) {
          return '<td>' + (format(value(f, c), c) || '—') + '</td>';
        }).join('') + '</tr>';
    }).join('');

    Array.prototype.forEach.call(els.rows.children, function (tr, i) {
      tr.addEventListener('click', function () { stop(); show(i); });
    });
  }

  function show(i) {
    current = clamp(i);
    var f = frames[current];
    if (!f) return;

    COLUMNS.forEach(function (c) {
      if (!c.card) return;
      var el = document.getElementById('now-' + c.key);
      var text = format(value(f, c), c);
      el.textContent = text || '—';
      el.classList.toggle('dim', !text);
    });

    Array.prototype.forEach.call(els.rows.children, function (tr, k) {
      var selected = k === current;
      tr.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected) tr.scrollIntoView({ block: 'nearest' });
    });

    els.viewerLink.href = 'index.html?frame=' + current;

    try {
      window.parent.postMessage({ type: 'selection', frame: current,
        props: f.telemetry || {} }, '*');
    } catch (e) { /* farklı origin -- yok say */ }
  }

  function exportCsv() {
    var header = ['idx'].concat(COLUMNS.map(function (c) { return c.key; }));
    var lines = [header.join(',')];
    frames.forEach(function (f, i) {
      lines.push([i].concat(COLUMNS.map(function (c) {
        var v = value(f, c);
        if (v == null) return '';
        if (c.csv) return c.csv(v);
        // Excel virgülü kolon ayracı sanmasın diye metin alanları tırnaklanır.
        return typeof v === 'number' ? v : '"' + String(v).replace(/"/g, '""') + '"';
      })).join(','));
    });

    var url = URL.createObjectURL(new Blob([lines.join('\n')],
      { type: 'text/csv;charset=utf-8;' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = 'telemetri.csv';
    a.click();
    URL.revokeObjectURL(url);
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

      var withTelemetry = frames.filter(function (f) { return f.telemetry; }).length;
      els.summary.textContent = frames.length + ' kare  ·  ' + withTelemetry +
        ' tanesinde uçuş kaydı';

      buildCards();
      buildTable();
      els.loading.hidden = true;
      els.app.hidden = false;
      show(frameFromUrl());
    })
    .catch(function (err) {
      els.loading.textContent = 'veri yuklenemedi: ' + err.message;
      console.error(err);
    });

  els.playBtn.addEventListener('click', togglePlay);
  els.exportBtn.addEventListener('click', exportCsv);

  window.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { stop(); show(current + 1); }
    if (e.key === 'ArrowUp') { stop(); show(current - 1); }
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
