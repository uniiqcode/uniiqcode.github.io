/*
 * The Moon - 画面の動き（仕様: docs/moon.md）
 * 位置 → 月の向きの計算（sky.js）→ 描画（render.js）を、毎正時（1時間に1回）くり返す。
 */
(function () {
  'use strict';
  var TOKYO = { lat: 35.68, lon: 139.77 };
  var FILL = 0.96;                       // 画面の短い辺に対する月の直径
  var FRAME = 1000 / 30;                 // ゆらぎは1秒30コマ（電池のため）
  var LEVELS = { off: 0, low: 0.55, mid: 1, high: 1.9 };
  // 0〜23時の固定表: [背景の明るさ, 月の輝度]（0〜1）。Still Here の COLORS と同じ考え方で、計算はしない。
  // 6〜18時は明るい背景、20〜5時は完全な黒（0 = 発色なし）。深夜は寝室でまぶしくないよう月も暗くする（いちばん暗いのは2時）
  var TONES = [
    [0, 0.40], [0, 0.34], [0, 0.30], [0, 0.34], [0, 0.42], [0, 0.55],              //  0〜 5時 深夜・夜明け前
    [0.50, 1], [0.63, 1], [0.70, 1], [0.74, 1], [0.75, 1], [0.76, 1],              //  6〜11時 朝
    [0.76, 1], [0.76, 1], [0.75, 1], [0.73, 1], [0.68, 1], [0.58, 1],              // 12〜17時 昼・夕方
    [0.40, 1], [0.08, 0.95], [0, 0.85], [0, 0.75], [0, 0.62], [0, 0.50]            // 18〜23時 夕暮れ・夜
  ];
  var KEY_PLACE = 'uniiqcode-moon-place', KEY_LEVEL = 'uniiqcode-moon-seeing';
  // 確認用: ?t=2026-12-24T18:00:00%2B09:00&lat=35.7&lon=139.7（?h=13 で、その時の背景と輝度だけを見る）
  var query = new URLSearchParams(location.search);

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('moon'), panel = $('panel');

  function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存できなくても動く */ } }

  var fixed = query.has('lat') && query.has('lon') ? { lat: +query.get('lat'), lon: +query.get('lon') } : null;
  var place = fixed || load(KEY_PLACE);
  var level = load(KEY_LEVEL);
  if (!(level in LEVELS)) level = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'mid';

  var renderer, view, shownHour = -1, dirty = true, loadedSize = 0;

  function currentTime() { return query.has('t') ? new Date(query.get('t')) : new Date(); }
  function hourOf(ms) { return Math.floor((ms / 60000 - new Date(ms).getTimezoneOffset()) / 60); }  // 端末の時刻での「時」

  function gray(v) { var n = Math.round(v * 255); return 'rgb(' + n + ',' + n + ',' + n + ')'; }
  function applyTone(date, smooth) {
    var h = query.has('h') ? parseInt(query.get('h'), 10) : date.getHours();
    var tone = TONES[h] || TONES[date.getHours()], sky = tone[0];
    renderer.setTone(sky, tone[1], smooth);
    var root = document.documentElement.style;
    root.setProperty('--bg', gray(sky));
    // 説明の文字: 明るい背景では黒に近く、夜は月の輝度に合わせて暗くする
    root.setProperty('--fg', gray(sky > 0.45 ? 0.05 : sky > 0.2 ? 0.97 : 0.42 + 0.44 * tone[1]));
    document.querySelector('meta[name="theme-color"]').setAttribute('content', gray(sky));
  }

  // ---- 計算と表示の更新 ----
  function update(smooth) {
    var date = currentTime(), at = place || TOKYO;
    view = window.moonView(date, at.lat, at.lon);
    shownHour = hourOf(Date.now());
    applyTone(date, smooth);
    if (loadedSize) renderer.drawMoon(view, moonRadius(), smooth);
    dirty = true;
    showInfo(date);
  }

  function moonRadius() { return Math.min(canvas.width, canvas.height) * FILL / 2; }

  function phaseName(v) {
    var near = function (deg) { return Math.abs(((v.phase - deg + 540) % 360) - 180) < 6.1; };
    if (near(0)) return '新月';
    if (near(90)) return '上弦の月';
    if (near(180)) return '満月';
    if (near(270)) return '下弦の月';
    if (v.phase < 90) return '三日月から上弦へ';
    if (v.phase < 180) return '上弦から満月へ';
    if (v.phase < 270) return '満月から下弦へ';
    return '下弦から新月へ';
  }
  function direction(az) {
    return ['北', '北東', '東', '南東', '南', '南西', '西', '北西'][Math.round(az / 45) % 8];
  }
  function showInfo(date) {
    $('phase').textContent = phaseName(view);
    $('detail').textContent = '月齢 ' + view.age.toFixed(1) + '　輝面 ' + Math.round(view.lit * 100) + '%';
    $('where').textContent = view.altitude > 0
      ? direction(view.azimuth) + 'の空、高さ ' + Math.round(view.altitude) + '°'
      : '今は地平線の下（空には出ていません）';
    var hm = date.getHours() + ':' + ('0' + date.getMinutes()).slice(-2);
    $('time').textContent = hm + ' の月' + (place ? '（今いる場所）' : '（東京。位置情報を許可すると今いる場所の月になります）');
  }

  // ---- 位置。端末の中だけに持ち、どこにも送らない ----
  function locate() {
    if (fixed || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(function (pos) {
      var next = { lat: +pos.coords.latitude.toFixed(2), lon: +pos.coords.longitude.toFixed(2) };
      var moved = !place || Math.abs(place.lat - next.lat) + Math.abs(place.lon - next.lon) > 0.2;
      place = next; save(KEY_PLACE, next);
      if (moved) update(true); else showInfo(currentTime());
    }, function () { /* 許可されない・取れない時は、前回の場所か東京のまま */ },
    { enableHighAccuracy: false, timeout: 15000, maximumAge: 30 * 60 * 1000 });
  }

  // ---- 月面の地図 ----
  function loadMaps(size) {
    return Promise.all(['albedo', 'slope-x', 'slope-y', 'relief'].map(function (name) {
      return new Promise(function (resolve, reject) {
        var img = new Image();
        img.onload = function () { resolve(img); };
        img.onerror = function () { reject(new Error(name)); };
        img.src = 'maps/' + name + '-' + size + '.jpg';
      });
    })).then(function (images) {
      renderer.setMaps(images);
      loadedSize = size;
      update(false);
      $('message').hidden = true;
    });
  }
  var wanting = false;
  function wantDetail() {      // 大きな画面だけ、細かい地図に差し替える
    if (wanting || loadedSize !== 2048 || moonRadius() < 700 || renderer.maxTexture < 4096) return;
    wanting = true;
    loadMaps(4096).catch(function () { wanting = false; });
  }

  // ---- 画面の大きさ ----
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h || (w === canvas.width && h === canvas.height)) return;
    canvas.width = w; canvas.height = h;
    if (view && loadedSize) { renderer.drawMoon(view, moonRadius(), false); wantDetail(); }
    dirty = true;
  }

  var last = 0;
  function frame(ms) {
    requestAnimationFrame(frame);
    if (ms - last < FRAME - 4) return;
    var amount = LEVELS[level];
    if (!amount && !dirty && !renderer.fading()) return;
    last = ms; dirty = false;
    renderer.drawScreen(ms, amount);
  }

  // ---- 画面を消さない ----
  var lock = null;
  function keepAwake() {
    if (!('wakeLock' in navigator) || document.hidden || lock) return;
    navigator.wakeLock.request('screen').then(function (l) {
      lock = l; l.addEventListener('release', function () { lock = null; });
    }).catch(function () { /* 省電力モードなどでは断られる */ });
  }

  // ---- 操作 ----
  var hideTimer;
  function togglePanel(show) {
    panel.classList.toggle('show', show);
    clearTimeout(hideTimer);
    if (panel.classList.contains('show')) hideTimer = setTimeout(function () { togglePanel(false); }, 12000);
  }
  canvas.addEventListener('click', function () { togglePanel(); keepAwake(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') togglePanel(false);
    else if ((e.key === 'Enter' || e.key === ' ') && e.target === document.body) togglePanel();
    else if (e.key === 'f') fullscreen();
  });
  panel.addEventListener('click', function () { togglePanel(true); });
  panel.addEventListener('focusin', function () { togglePanel(true); });
  Array.prototype.forEach.call(document.querySelectorAll('[name=seeing]'), function (r) {
    r.checked = r.value === level;
    r.addEventListener('change', function () { level = r.value; save(KEY_LEVEL, level); dirty = true; });
  });
  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function () {});
  }
  if (document.fullscreenEnabled) {
    $('full').hidden = false;
    $('full').addEventListener('click', fullscreen);
  }

  // ---- 始める ----
  function fail(text) { $('message').textContent = text; $('message').hidden = false; }
  function start() {
    try { renderer = new window.MoonRenderer(canvas); } catch (e) {
      fail('このブラウザでは月を表示できません（WebGL2 が必要です）'); return;
    }
    resize();
    update(false);
    loadMaps(2048).then(wantDetail).catch(function () { fail('月面の画像を読み込めませんでした。通信を確かめて、開き直してください'); });
    locate();
    keepAwake();
    requestAnimationFrame(frame);

    function hourly() {
      if (!document.hidden && hourOf(Date.now()) !== shownHour) { update(true); locate(); }
    }
    setInterval(hourly, 20 * 1000);
    document.addEventListener('visibilitychange', function () { hourly(); keepAwake(); dirty = true; });
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
    window.addEventListener('resize', resize);
    // 描画の仕組みが端末の都合で止められたら、開き直す
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', function () { location.reload(); });
  }
  start();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
