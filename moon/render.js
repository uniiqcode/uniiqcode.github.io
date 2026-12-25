/*
 * The Moon - 描画（WebGL2）
 *   1. 月の描画: 月面の地図・傾き・高さから、太陽の光が当たった月を1枚の絵にする（1時間に1回だけ）
 *   2. 望遠鏡の描画: その絵を、大気のゆらぎで揺らしながら画面に出す（毎コマ）
 * 地図の形（ランベルト正積方位図法）と値の意味は tools/moon/make_maps.py と合わせる。
 */
(function () {
  'use strict';
  var VERT = '#version 300 es\nin vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }';

  var MOON = `#version 300 es
  precision highp float;
  uniform sampler2D albedoMap, slopeXMap, slopeYMap, reliefMap;
  uniform float size;          // 絵の1辺（px）
  uniform float radius;        // 絵の中の月の半径（px）
  uniform vec3 right, up, toward, sun;   // 月の座標での向き
  uniform float gain, earthshine;
  out vec4 color;

  const float EDGE = 1.51;        // 地図の端の半径（中央から約98度）
  const float SLOPE = 0.6;        // 傾きの地図の範囲（±）
  const float RELIEF = 0.0023;    // 高さの地図の範囲（±。月の半径を1とする。約4km）
  const float SOFT = 0.036;       // 影のふちのぼかし（ラジアン。本物の太陽は0.0047）

  vec2 mapUV(vec3 p) { return 0.5 + 0.5 * p.yz * sqrt(2. / (1. + p.x)) / EDGE; }
  float relief(vec3 p) { return (textureLod(reliefMap, mapUV(p), 0.).r * 2. - 1.) * RELIEF; }

  // 太陽に向かって進み、途中の山に隠れるかを調べる。0=影 1=日なた
  float sunlight(vec3 p, float h) {
    float seen = 1.;
    for (int i = 0; i < 72; i++) {
      float f = (float(i) + 1.) / 72.;
      float t = 0.0022 + 0.1 * f * f;
      vec3 q = p * (1. + h) + sun * t;
      float r = length(q);
      seen = min(seen, (r - 1. - relief(q / r)) / t);
    }
    return smoothstep(-SOFT, SOFT, seen);
  }

  void main() {
    vec2 xy = (gl_FragCoord.xy - 0.5 * size) / radius;
    float rr = dot(xy, xy);
    float edge = 1. - smoothstep(1. - 1.5 / radius, 1. + 0.5 / radius, sqrt(rr));
    if (edge <= 0.) { color = vec4(0., 0., 0., 1.); return; }
    if (rr > 0.9995) { xy *= sqrt(0.9995 / rr); rr = 0.9995; }
    vec3 p = xy.x * right + xy.y * up + sqrt(1. - rr) * toward;
    vec2 uv = mapUV(p);

    float albedo = pow(texture(albedoMap, uv).r, 3.1) * 1.55;   // 海と高地の差を、目で見た印象に近づける
    vec2 s = (vec2(texture(slopeXMap, uv).r, texture(slopeYMap, uv).r) * 2. - 1.) * SLOPE;
    // ふちの山の裏側は本当は手前の山に隠れて見えないので、ふちでは傾きと影を弱める
    float facing = smoothstep(0., 0.35, dot(p, toward));
    float side = max(facing, smoothstep(0.1, 0.5, 1. - dot(sun, toward)));
    s *= mix(0.2, 1., side);
    float k = 1. / (1. + p.x);
    vec3 e1 = vec3(-p.y, 1. - p.y * p.y * k, -p.y * p.z * k);
    vec3 e2 = vec3(-p.z, -p.y * p.z * k, 1. - p.z * p.z * k);
    vec3 n = normalize(p - s.x * e1 - s.y * e2);

    // 月の砂の反射（ロンメル・ゼーリガーの式）: 満月では中央もふちもほぼ同じ明るさになる
    float mu0 = dot(n, sun), mu = max(dot(n, toward), 0.05);
    mu0 = 0.5 * (mu0 + sqrt(mu0 * mu0 + 0.0016));     // 境界で急に0にしない
    float light = 2. * mu0 / (mu0 + mu);
    light *= mix(0.35, 1., smoothstep(0., 0.55, mu0));   // 光の境界に向かってゆっくり暗くする
    float height = dot(p, sun);
    if (height < -0.09) light = 0.;
    else if (height < 0.45) light *= mix(1., sunlight(p, relief(p)), side);

    float v = albedo * (light * gain + earthshine);
    v = 1. - exp(-1.15 * v);     // 明るい所が白く飛ばないように
    color = vec4(vec3(pow(v, 1. / 2.2) * edge), 1.);
  }`;

  var SCOPE = `#version 300 es
  precision highp float;
  uniform sampler2D now, before;
  uniform vec2 screen;
  uniform float size, radius, time, amount, fade;
  uniform vec3 skyTop, skyMid, skyLow;   // 空の色: 画面の上・中央・下（app.js の SKY）
  uniform vec3 tint;                     // 月の光の色（app.js の MOONLIGHT）
  uniform float level;                   // 月の輝度（app.js の LEVEL）
  out vec4 color;

  float hash(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z) * 2. - 1.;
  }
  vec2 noise2(vec3 p) { return vec2(noise(p), noise(p + vec3(57.3, 19.1, 7.7))); }
  float moon(vec2 q) {
    vec2 uv = 0.5 + q * radius / size;
    float a = texture(now, uv).r;
    return fade < 1. ? mix(texture(before, uv).r, a, fade) : a;
  }

  void main() {
    vec2 q = (gl_FragCoord.xy - 0.5 * screen) / radius;
    float d = length(q), y = gl_FragCoord.y / screen.y;
    vec3 sky = y > 0.5 ? mix(skyMid, skyTop, y * 2. - 1.) : mix(skyLow, skyMid, y * 2.);
    // 色の縞を消す細かい点。真っ黒の所には足さない（夜の背景は、有機ELなら画素が消灯する完全な0にする）
    float grain = (hash(vec3(gl_FragCoord.xy, 1.)) - 0.5) / 255.;
    if (d > 1.03) { color = vec4(sky + grain * step(0.5 / 255., sky), 1.); return; }

    // 大気のゆらぎ: 全体の揺れ ＋ 風に流れる大きなうねり ＋ 細かいさざ波
    vec2 wind = vec2(0.55, 0.16) * time;
    vec2 shake = noise2(vec3(3.1, 8.7, time * 1.7)) * 0.0020;
    vec2 swell = noise2(vec3(q * 3.2 + wind, time * 0.9)) * 0.0046;
    vec2 ripple = noise2(vec3(q * 13. + wind * 3.4, time * 2.6)) * 0.0022;
    vec2 at = q + (shake + swell + ripple) * amount;

    // ピントの甘さも、場所と時間で少しずつ変わる
    float focus = 0.5 + 0.5 * noise(vec3(q * 2.4 + wind * 1.5, time * 0.7));
    float blur = max(0.7 / radius, (0.0004 + 0.0016 * focus) * amount);
    float sum = moon(at) * 2., weight = 2.;
    for (int i = 0; i < 10; i++) {
      float a = float(i) * 2.39996, r = sqrt((float(i) + .5) / 10.);
      float w = 1. - 0.6 * r;
      sum += moon(at + vec2(cos(a), sin(a)) * r * blur * 1.6) * w; weight += w;
    }
    float v = sum / weight;
    // 昼は空の明るさが月に重なる: 影の側と地球照は空に溶け、海の模様は淡く残る
    float bright = dot(sky, vec3(0.2126, 0.7152, 0.0722));
    v = max(0., v - 0.12 * bright) / (1. - 0.12 * bright);
    v = pow(v, 1. + 0.9 * bright) * level;
    vec3 c = 1. - (1. - sky) * (1. - v * tint);
    vec3 lit = step(0.5 / 255., c);
    color = vec4((c + grain) * lit, 1.);
  }`;

  function program(gl, frag) {
    var pr = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]].forEach(function (x) {
      var s = gl.createShader(x[0]);
      gl.shaderSource(s, x[1]); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(pr, s);
    });
    gl.bindAttribLocation(pr, 0, 'p');
    gl.linkProgram(pr);
    var cache = {};
    return { id: pr, at: function (n) { return n in cache ? cache[n] : (cache[n] = gl.getUniformLocation(pr, n)); } };
  }

  function MoonRenderer(canvas) {
    var gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('webgl2');
    var moonProg = program(gl, MOON), scopeProg = program(gl, SCOPE);
    var maps = null, now = null, before = null, size = 0, radius = 0, fadeStart = -1e9;
    var tone = [], toneFrom = [], toneStart = -1e9;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    var aniso = gl.getExtension('EXT_texture_filter_anisotropic');

    function bind(unit, tex, prog, name) {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(prog.at(name), unit);
    }
    function target(n) {
      var t = gl.createTexture(), f = gl.createFramebuffer();
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, n, n);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { tex: t, fb: f };
    }
    function drop(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } }

    this.maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);

    // images: [明るさ, 傾きX, 傾きY, 高さ]
    this.setMaps = function (images) {
      if (maps) maps.forEach(function (t) { gl.deleteTexture(t); });
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      maps = images.map(function (img) {
        var t = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
        return t;
      });
    };

    // 月を1枚の絵にする。smooth が true なら前の絵からゆっくり切り替える
    this.drawMoon = function (view, moonRadius, smooth) {
      if (!maps) return;
      var n = Math.min(Math.ceil(moonRadius * 2 * 1.04), this.maxTexture);
      var same = n === size;
      drop(before); before = now; now = target(n); size = n; radius = moonRadius;
      if (!same || !smooth) { drop(before); before = null; }
      fadeStart = before ? performance.now() : -1e9;
      gl.viewport(0, 0, n, n);
      gl.useProgram(moonProg.id);
      ['albedoMap', 'slopeXMap', 'slopeYMap', 'reliefMap'].forEach(function (name, i) { bind(i, maps[i], moonProg, name); });
      gl.uniform1f(moonProg.at('size'), n);
      gl.uniform1f(moonProg.at('radius'), radius);
      ['right', 'up', 'toward', 'sun'].forEach(function (k) { gl.uniform3fv(moonProg.at(k), view[k]); });
      // 細い月ほど露出を上げ、地球照（地球の照り返し）も見えるようにする
      gl.uniform1f(moonProg.at('gain'), 1.0 + 0.5 * (1 - view.lit));
      gl.uniform1f(moonProg.at('earthshine'), 0.012 * Math.pow(1 - view.lit, 2.5));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    // 空の色（上・中央・下の RGB を並べた9個、0〜1）と、月の輝度、月の光の色（RGB）。smooth が true なら4秒かけて変える
    this.setTone = function (sky, level, tint, smooth) {
      var next = sky.concat(level, tint);
      if (String(next) === String(tone)) return;
      toneFrom = tone.length ? toneAt(performance.now()) : next; tone = next;
      toneStart = smooth ? performance.now() : -1e9;
    };
    function toneAt(ms) {
      var f = Math.max(0, Math.min(1, (ms - toneStart) / 4000));
      return tone.map(function (v, i) { return toneFrom[i] + (v - toneFrom[i]) * f; });
    }

    this.drawScreen = function (ms, amount) {
      if (!now) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(scopeProg.id);
      var fade = Math.min(1, (ms - fadeStart) / 4000);
      if (fade >= 1 && before) { drop(before); before = null; }
      bind(0, now.tex, scopeProg, 'now');
      bind(1, (before || now).tex, scopeProg, 'before');
      gl.uniform2f(scopeProg.at('screen'), canvas.width, canvas.height);
      gl.uniform1f(scopeProg.at('size'), size);
      gl.uniform1f(scopeProg.at('radius'), radius);
      gl.uniform1f(scopeProg.at('time'), (ms / 1000) % 3600);
      gl.uniform1f(scopeProg.at('amount'), amount);
      gl.uniform1f(scopeProg.at('fade'), Math.max(0, fade));
      var t = toneAt(ms);
      ['skyTop', 'skyMid', 'skyLow'].forEach(function (k, i) { gl.uniform3fv(scopeProg.at(k), t.slice(i * 3, i * 3 + 3)); });
      gl.uniform1f(scopeProg.at('level'), t[9]);
      gl.uniform3fv(scopeProg.at('tint'), t.slice(10, 13));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    this.fading = function () { return !!before || performance.now() - toneStart < 4200; };
  }
  window.MoonRenderer = MoonRenderer;
})();
