/*
 * The Moon - 画面の動き（仕様: docs/moon.md）
 * 位置 → 月の向きの計算（sky.js）→ 描画（render.js）を、5分ごとにくり返す。空の色だけは30秒ごと。
 */
(function () {
  'use strict';
  var TOKYO = { lat: 35.68, lon: 139.77 };
  var FILL = 0.96;                       // 画面の短い辺に対する月の直径
  var STEP = 5 * 60 * 1000;              // 月を計算し直す間隔。月は南の高い所で1時間に30度近く傾くので、1時間ごとでは粗い
  var RELOCATE = 60 * 60 * 1000;         // 位置を取り直す間隔（電池のため、月より長くする）
  var FRAME = 1000 / 30;                 // ゆらぎは1秒30コマ（電池のため）
  var LEVELS = { off: 0, low: 0.55, mid: 1, high: 1.9 };
  // 空の色: [太陽の高さ（度）, 画面の上, 中央, 下（地平線の側）]。間はなめらかにつなぐ。晴れた空の色で、雲や雨は反映しない。
  // 朝は桃色寄り、夕方は橙色寄り。太陽が10度より高い時は朝夕同じ
  var NIGHT = [[-14, '#000000', '#000000', '#000000'], [-10, '#02040a', '#050a18', '#0d1326']];
  var DAY = [[10, '#3f7fca', '#7fb0de', '#d2dfe4'], [25, '#2f74c8', '#5b9bdc', '#a6cdee'], [50, '#2468be', '#468cd6', '#8abdea']];
  var SKY = {
    morning: NIGHT.concat([[-6, '#0d1838', '#2b3562', '#86586c'], [-3, '#213a6e', '#75709c', '#e4967f'],
      [0, '#4470aa', '#ad9fb8', '#f7b38a'], [4, '#4a80c0', '#a3b9d2', '#f6d6ae']], DAY),
    evening: NIGHT.concat([[-6, '#0b1434', '#2a2a58', '#8a4640'], [-3, '#1b2e62', '#6a587f', '#dd7440'],
      [0, '#375a96', '#a88a96', '#f39448'], [4, '#4577b6', '#aab2bf', '#f6c680']], DAY)
  };
  // 月の輝度（0〜23時）。深夜は寝室でまぶしくないよう暗くする（いちばん暗いのは2時）。空が明るい時は1に近づける
  var LEVEL = [0.62, 0.58, 0.55, 0.58, 0.62, 0.70, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.95, 0.90, 0.84, 0.76, 0.68];
  // 月の光の色: [月の高さ（度）, 色]。低い月ほど、光が空気の中を長く通って青が失われ、橙色になる
  var MOONLIGHT = [[0, '#f08c42'], [3, '#f5a35a'], [7, '#f9bb78'], [14, '#fcd29c'], [25, '#fde2bb'], [45, '#feeed6'], [75, '#fdf4e6']];
  var KEY_PLACE = 'uniiqcode-moon-place', KEY_LEVEL = 'uniiqcode-moon-seeing', KEY_COLOR = 'uniiqcode-moon-color';
  // 確認用: ?t=2026-12-24T18:00:00%2B09:00&lat=35.7&lon=139.7
  var query = new URLSearchParams(location.search);

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('moon'), panel = $('panel');

  function load(key) { try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; } }
  function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存できなくても動く */ } }

  var fixed = query.has('lat') && query.has('lon') ? { lat: +query.get('lat'), lon: +query.get('lon') } : null;
  var place = fixed || load(KEY_PLACE);
  var level = load(KEY_LEVEL);
  if (!(level in LEVELS)) level = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'off' : 'mid';

  var color = load(KEY_COLOR) === 'gray' ? 'gray' : 'natural';

  var renderer, view, shownStep = -1, locatedAt = 0, dirty = true, loadedSize = 0;

  function currentTime() { return query.has('t') ? new Date(query.get('t')) : new Date(); }
  function stepOf(ms) { return Math.floor(ms / STEP); }

  function hexRgb(h) { return [1, 3, 5].map(function (i) { return parseInt(h.substr(i, 2), 16) / 255; }); }
  function css(c) { return 'rgb(' + c.map(function (v) { return Math.round(v * 255); }).join(',') + ')'; }
  function luminance(c) {
    var l = c.map(function (v) { return v <= 0.04 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  }
  // 太陽の高さから、空の色（上・中央・下の RGB、9個）を出す
  function skyColor(sun) {
    return blend(sun.rising ? SKY.morning : SKY.evening, sun.altitude);
  }
  // 高さの表から、間をなめらかにつないだ色（RGB を並べた配列）を出す
  function blend(table, altitude) {
    var alt = Math.max(table[0][0], Math.min(table[table.length - 1][0], altitude)), i = 1;
    while (alt > table[i][0]) i++;
    var p = table[i - 1], q = table[i], f = (alt - p[0]) / (q[0] - p[0]);
    return p.slice(1).reduce(function (all, hex, k) {
      var x = hexRgb(hex), y = hexRgb(q[k + 1]);
      return all.concat(x.map(function (v, j) { return v + (y[j] - v) * f; }));
    }, []);
  }
  // 月の光の色。グレーの時と、月が出ていない時は白。昼は空の青が重なって白く見えるので、太陽が高いほど白に近づける
  function moonlight(date, at, sun) {
    var moon = color === 'natural' && window.moonPlace(date, at.lat, at.lon);
    if (!moon || !moon.up) return [1, 1, 1];
    var white = Math.max(0, Math.min(1, (sun.altitude + 4) / 14));
    return blend(MOONLIGHT, moon.altitude).map(function (v) { return v + (1 - v) * white; });
  }

  // ---- 空の色と、月の輝度・色（30秒ごと）。?h=17.5 のように書くと、今日のその時刻の空になる ----
  function applySky(smooth) {
    var date = currentTime(), at = place || TOKYO;
    if (query.has('h')) { var h = +query.get('h') || 0; date.setHours(Math.floor(h), Math.round(h % 1 * 60), 0, 0); }
    var hour = date.getHours();
    // 深夜（21〜3時）は、白夜の土地でも必ず真っ黒にする
    var sun = window.sunAt(date, at.lat, at.lon);
    var sky = hour >= 21 || hour < 4 ? [0, 0, 0, 0, 0, 0, 0, 0, 0] : skyColor(sun);
    var low = sky.slice(6), day = Math.min(1, luminance(sky.slice(3, 6)) / 0.15);
    var level = LEVEL[hour] + (1 - LEVEL[hour]) * day;
    renderer.setTone(sky, level, moonlight(date, at, sun), smooth);
    var root = document.documentElement.style, light = luminance(low), n = 0.42 + 0.44 * level;
    root.setProperty('--bg', css(low));
    // 説明の文字: 明るい空では黒に近く、暗い空では白、夜は月の輝度に合わせて暗くする
    root.setProperty('--fg', css(light > 0.18 ? [0.05, 0.05, 0.05] : light > 0.02 ? [1, 1, 1] : [n, n, n]));
    document.querySelector('meta[name="theme-color"]').setAttribute('content', css(sky.slice(0, 3)));
    dirty = true;
  }

  // ---- 計算と表示の更新 ----
  function update(smooth) {
    var date = currentTime(), at = place || TOKYO;
    view = window.moonView(date, at.lat, at.lon);
    shownStep = stepOf(Date.now());
    applySky(smooth);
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
  function clock(date) { return date.getHours() + ':' + ('0' + date.getMinutes()).slice(-2); }
  // 「18:42ごろ」。今日でない時は「あす」などを付ける
  function around(date, now) {
    var days = Math.round((new Date(date).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
    return (days === 0 ? '' : days === 1 ? 'あす ' : (date.getMonth() + 1) + '月' + date.getDate() + '日 ') + clock(date) + 'ごろ';
  }
  // 月が今どこにあるか、次にいつどこから昇る（どこに沈む）か。30秒ごとに直す
  function showPlace() {
    var now = currentTime(), at = place || TOKYO, m = window.moonPlace(now, at.lat, at.lon);
    $('where').textContent = m.up
      ? '今、' + direction(m.azimuth) + 'の空に出ています（高さ ' + Math.max(0, Math.round(m.altitude)) + '°）'
      : '今は出ていません';
    var next = m.up ? m.set : m.rise;
    $('next').textContent = !next ? ''
      : around(next.date, now) + '、' + direction(next.azimuth) + (m.up ? 'に沈みます' : 'の空に昇ってきます');
  }
  function showInfo(date) {
    $('phase').textContent = phaseName(view);
    $('detail').textContent = '月齢 ' + view.age.toFixed(1) + '　輝面 ' + Math.round(view.lit * 100) + '%';
    showPlace();
    $('time').textContent = clock(date) + ' の月' + (place ? '（今いる場所）' : '（東京。位置情報を許可すると今いる場所の月になります）');
  }

  // ---- 位置。端末の中だけに持ち、どこにも送らない ----
  function locate() {
    if (fixed || !('geolocation' in navigator)) return;
    locatedAt = Date.now();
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
  function choice(name, value, change) {
    Array.prototype.forEach.call(document.querySelectorAll('[name=' + name + ']'), function (r) {
      r.checked = r.value === value;
      r.addEventListener('change', function () { change(r.value); });
    });
  }
  choice('seeing', level, function (v) { level = v; save(KEY_LEVEL, v); dirty = true; });
  choice('color', color, function (v) { color = v; save(KEY_COLOR, v); applySky(true); });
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

    function refresh() {
      if (document.hidden) return;
      if (stepOf(Date.now()) !== shownStep) update(true); else { applySky(true); showPlace(); }
      if (Date.now() - locatedAt >= RELOCATE) locate();
    }
    setInterval(refresh, 30 * 1000);
    document.addEventListener('visibilitychange', function () { refresh(); keepAwake(); dirty = true; });
    if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
    window.addEventListener('resize', resize);
    // 描画の仕組みが端末の都合で止められたら、開き直す
    canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); });
    canvas.addEventListener('webglcontextrestored', function () { location.reload(); });
  }
  start();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
