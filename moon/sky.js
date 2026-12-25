/*
 * The Moon - 月の向きの計算
 * 場所と時刻から「その場所の空で見える月」の向きを出す（天文計算は lib/astronomy.browser.min.js）。
 *
 * 月の座標: x = 地球を向いた面の中央（経度0・緯度0）、y = 月の東（危機の海の側）、z = 月の北
 * 画面の座標: 右・上（天頂の方向）・手前（見ている人の方向）
 */
(function (root) {
  'use strict';
  var A = root.Astronomy, RAD = Math.PI / 180;

  function v(a) { return [a.x, a.y, a.z]; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function mix(a, p, b, q) { return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q]; }
  function unit(a) { var l = Math.sqrt(dot(a, a)); return [a[0] / l, a[1] / l, a[2] / l]; }

  function moonView(date, lat, lon) {
    var time = A.MakeTime(date);
    var observer = new A.Observer(lat, lon, 0);

    // 月の自転軸と向き（IAU の式。首振り＝秤動も含まれる）
    var axis = A.RotationAxis(A.Body.Moon, time);
    var north = v(axis.north), ra = axis.ra * 15 * RAD, w = axis.spin * RAD;
    var node = [-Math.sin(ra), Math.cos(ra), 0];
    var bx = unit(mix(node, Math.cos(w), cross(north, node), Math.sin(w)));
    var body = [bx, unit(cross(north, bx)), unit(north)];

    // 見ている場所から月への方向と、天頂の方向
    var look = unit(v(A.Equator(A.Body.Moon, time, observer, false, true).vec));
    var zenith = v(A.RotateVector(A.Rotation_HOR_EQJ(time, observer), new A.Vector(0, 0, 1, time)));
    var up = unit(mix(zenith, 1, look, -dot(zenith, look)));
    var right = cross(look, up);
    var toward = [-look[0], -look[1], -look[2]];

    // 月から太陽への方向
    var sun = unit(mix(v(A.GeoVector(A.Body.Sun, time, true)), 1, v(A.GeoVector(A.Body.Moon, time, true)), -1));

    function toBody(p) { return [dot(body[0], p), dot(body[1], p), dot(body[2], p)]; }

    var prevNew = A.SearchMoonPhase(0, time, -31);
    return {
      right: toBody(right), up: toBody(up), toward: toBody(toward), sun: toBody(sun),
      lit: (1 + dot(toward, sun)) / 2,              // 光っている割合（0〜1）
      phase: A.MoonPhase(time),                     // 0=新月 90=上弦 180=満月 270=下弦
      age: prevNew ? time.ut - prevNew.ut : NaN     // 月齢（日）
    };
  }

  // 太陽の高さ（度）と、昇っている途中か（朝か夕方か）
  function sunAt(date, lat, lon) {
    var observer = new A.Observer(lat, lon, 0);
    function altitude(ms) {
      var time = A.MakeTime(new Date(ms)), eq = A.Equator(A.Body.Sun, time, observer, true, true);
      return A.Horizon(time, observer, eq.ra, eq.dec, 'normal').altitude;
    }
    var now = altitude(+date);
    return { altitude: now, rising: altitude(+date + 300000) > now };
  }

  // 今の月の高さ・方角と、次に昇る・沈む時刻と方角。up は月が出ているか
  function moonPlace(date, lat, lon) {
    var observer = new A.Observer(lat, lon, 0);
    function at(time) {
      var eq = A.Equator(A.Body.Moon, time, observer, true, true);
      return A.Horizon(time, observer, eq.ra, eq.dec, 'normal');
    }
    function next(direction) {      // 極地などで3日以内に無い時は null
      var t = A.SearchRiseSet(A.Body.Moon, observer, direction, A.MakeTime(date), 3);
      return t && { date: t.date, azimuth: at(t).azimuth };
    }
    var now = at(A.MakeTime(date)), rise = next(1), set = next(-1);
    return {
      altitude: now.altitude, azimuth: now.azimuth, rise: rise, set: set,
      up: rise && set ? set.date < rise.date : now.altitude > 0
    };
  }

  root.moonView = moonView;
  root.moonPlace = moonPlace;
  root.sunAt = sunAt;
})(typeof window !== 'undefined' ? window : globalThis);
