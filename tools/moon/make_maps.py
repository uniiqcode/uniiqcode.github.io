"""The Moon（moon/）の月面の地図を作る。

元データ: NASA SVS「CGI Moon Kit」https://science.nasa.gov/svs/cgi-moon-kit
  python3 make_maps.py lroc_color_16bit_srgb_8k.tif ldem_16_uint.tif ../../moon/maps

緯度経度の地図を、地球から見える面を中心にした丸い地図（ランベルト正積方位図法、中央から約98度まで）に直す。
  albedo  … 月面の明るさ（グレースケール）
  slope-x … 東西の傾き、slope-y … 南北の傾き（±0.6 を 0〜255 に）
  relief  … 大きなうねりを除いた高さ（±0.0023 × 月の半径 を 0〜255 に。影を落とすのに使う）
範囲の値は moon/render.js の EDGE・SLOPE・RELIEF と合わせる。
必要なもの: numpy scipy pillow tifffile imagecodecs
"""
import sys
import numpy as np
import tifffile
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

EDGE, SLOPE, RELIEF, RADIUS_M = 1.51, 0.6, 0.0023, 1737400.0
SIZES = {4096: (82, 82, 88), 2048: (86, 86, 90)}   # 画像の質: 明るさ・傾き・高さ


def sample(img, p):
    """月の座標（x=地球側, y=東, z=北）の向きで、緯度経度の地図を読む"""
    h, w = img.shape
    lon = np.arctan2(p[1], p[0])
    lat = np.arcsin(np.clip(p[2], -1, 1))
    col = (lon / (2 * np.pi) + 0.5) * w - 0.5
    row = np.clip((0.5 - lat / np.pi) * h - 0.5, 0, h - 1)
    return map_coordinates(img, [row, col], order=1, mode='grid-wrap').astype(np.float32)


def main(color_path, height_path, out):
    color = tifffile.imread(color_path)
    peak = np.iinfo(color.dtype).max
    gray = (color[..., :3].astype(np.float32) @ np.float32([0.2126, 0.7152, 0.0722])) / peak
    del color
    height = tifffile.imread(height_path).astype(np.float32) * 0.5 / RADIUS_M   # 0.5m 単位 → 月の半径を1に
    if height.ndim == 3:
        height = height[..., 0]
    height -= height.mean()

    n = 4096
    g = ((np.arange(n, dtype=np.float32) + 0.5) / n * 2 - 1) * EDGE
    y, z = np.meshgrid(g, -g)
    rho2 = np.minimum(y * y + z * z, 3.9)
    k = np.sqrt(1 - rho2 / 4)
    p = np.stack([1 - rho2 / 2, y * k, z * k])
    p /= np.linalg.norm(p, axis=0)

    q = 1 / (1 + np.maximum(p[0], -0.98))
    e1 = np.stack([-p[1], 1 - p[1] ** 2 * q, -p[1] * p[2] * q])
    e2 = np.stack([-p[2], -p[1] * p[2] * q, 1 - p[2] ** 2 * q])
    step = np.pi / height.shape[0]

    def slope(e):
        a, b = p + e * step, p - e * step
        return (sample(height, a / np.linalg.norm(a, axis=0)) - sample(height, b / np.linalg.norm(b, axis=0))) / (2 * step)

    albedo = sample(gray, p)
    sx, sy = slope(e1), slope(e2)
    h = sample(height, p)
    smooth = gaussian_filter(h, 0.09 * n / (2 * EDGE), mode='nearest')          # 約5度より大きなうねりを除く
    relief = h - smooth
    print('傾き 99.9%%: %.2f  高さ 0.1/99.9%%: %s km' % (np.percentile(abs(sx), 99.9), np.percentile(relief, [.1, 99.9]) * 1737.4))

    layers = {'albedo': (albedo, 0), 'slope-x': (sx / SLOPE / 2 + .5, 1), 'slope-y': (sy / SLOPE / 2 + .5, 1),
              'relief': (relief / RELIEF / 2 + .5, 2)}
    for name, (data, q_index) in layers.items():
        for size, quality in SIZES.items():
            d = data if size == n else data.reshape(size, n // size, size, n // size).mean(axis=(1, 3))
            Image.fromarray(np.uint8(np.clip(d * 255 + .5, 0, 255))).save(
                f'{out}/{name}-{size}.jpg', quality=quality[q_index], optimize=True, progressive=True)


if __name__ == '__main__':
    main(*sys.argv[1:4])
