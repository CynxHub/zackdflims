#!/usr/bin/env python3
"""Builds the generated assets the scenes load:

  web/assets/earth.jpg        4096x2048 globe colour map: NASA Blue Marble land + ETOPO1 sea-floor relief (both public domain)
  web/assets/landmask.png     2048x1024 land mask (Natural Earth coastlines from skills/vox/world.json, public domain)
  web/assets/bloop_spec.json  spectrogram of NOAA's bloop.wav (0-50 Hz in real time = 0-800 Hz in the 16x file)

    python3 tools/make_assets.py
"""
import json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import soundfile as sf
from scipy import signal

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(HERE, 'web', 'assets')
os.makedirs(OUT, exist_ok=True)
Image.MAX_IMAGE_PIXELS = None


def land_mask(w, h):
    world = json.load(open(os.path.join(REPO, 'skills', 'vox', 'world.json')))
    im = Image.new('L', (w * 2, h * 2), 0)
    d = ImageDraw.Draw(im)
    px = lambda ring: [((x / 100 + 180) / 360 * w * 2, (90 - y / 100) / 180 * h * 2) for x, y in zip(ring[0::2], ring[1::2])]
    for ring in world['land']:
        d.polygon(px(ring), fill=255)
    for ring in world['holes'] + world['lakes']:
        d.polygon(px(ring), fill=0)
    im = np.asarray(im.resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    # world.json stops at 55 S, so Antarctica comes from ETOPO1: its ice surface is near-white, the sea saturated blue
    et = np.asarray(Image.open(os.path.join(HERE, 'assets/src/etopo1.jpg')).convert('RGB').resize((w, h), Image.LANCZOS)).astype(np.float32) / 255
    sat = et.max(-1) - et.min(-1)
    lat = 90 - (np.arange(h) + 0.5) / h * 180
    ice = ((sat < 0.16) & (et.mean(-1) > 0.55) & (lat[:, None] < -58)).astype(np.float32)
    ice = np.asarray(Image.fromarray((ice * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5))).astype(np.float32) / 255
    return Image.fromarray((np.maximum(im, ice) * 255).astype(np.uint8))


def earth():
    W, H = 4096, 2048
    bm = np.asarray(Image.open(os.path.join(HERE, 'assets/src/bmng.jpg')).convert('RGB').resize((W, H), Image.LANCZOS)).astype(np.float32) / 255
    et = np.asarray(Image.open(os.path.join(HERE, 'assets/src/etopo1.jpg')).convert('RGB').resize((W, H), Image.LANCZOS)).astype(np.float32) / 255
    mask = np.asarray(land_mask(W, H)).astype(np.float32) / 255
    mask = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32)[..., None] / 255
    # sea-floor: ETOPO1's ocean palette runs dark blue (deep) -> cyan (shallow); its luminance is a depth proxy
    lum = (0.2 * et[..., 0] + 0.5 * et[..., 1] + 0.3 * et[..., 2])
    lum = (lum - np.percentile(lum, 2)) / (np.percentile(lum, 98) - np.percentile(lum, 2))
    lum = np.clip(lum, 0, 1)[..., None]
    # fine relief detail (ridges, fracture zones) from the high-pass of the ETOPO1 image
    blur = np.asarray(Image.fromarray((lum[..., 0] * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6))).astype(np.float32)[..., None] / 255
    detail = np.clip((lum - blur) * 3.0, -0.25, 0.25)
    deep = np.array([0.012, 0.035, 0.085]); shallow = np.array([0.05, 0.16, 0.26])
    ocean = deep + (shallow - deep) * (lum ** 1.6) + detail * np.array([0.06, 0.10, 0.14])
    # Blue Marble's own ocean colour, very slightly, so the coastlines blend
    ocean = ocean * 0.85 + bm * 0.15
    land = bm ** 1.1
    col = ocean * (1 - mask) + land * mask
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8)).save(os.path.join(OUT, 'earth.jpg'), quality=90)
    small = land_mask(2048, 1024)
    small.save(os.path.join(OUT, 'landmask.png'))
    print('earth.jpg, landmask.png')


def spectrogram():
    a, sr = sf.read(os.path.join(HERE, 'assets/noaa/bloop.wav'))
    f, t, S = signal.spectrogram(a, sr, nperseg=512, noverlap=512 - 128, window='hann')
    keep = f <= 800                     # 16x sped-up file: 800 Hz here = 50 Hz in the ocean
    S = 10 * np.log10(S[keep] + 1e-12)
    lo, hi = np.percentile(S, 8), np.percentile(S, 99.8)
    S = np.clip((S - lo) / (hi - lo), 0, 1)
    # resample to 64 frequency rows
    rows = 64
    idx = np.linspace(0, S.shape[0] - 1, rows)
    S = np.stack([np.interp(idx, np.arange(S.shape[0]), S[:, j]) for j in range(S.shape[1])], axis=1)
    data = {
        'about': "Spectrogram of NOAA PMEL's bloop.wav (recorded 1997, sped up 16x). Rows: 0-50 Hz real frequency (0-800 Hz in the file), bottom row first. Columns: file time.",
        'dt': float(t[1] - t[0]), 't0': float(t[0]), 'rows': rows, 'cols': int(S.shape[1]),
        'data': [[int(v * 255) for v in S[:, j]] for j in range(S.shape[1])],
    }
    json.dump(data, open(os.path.join(OUT, 'bloop_spec.json'), 'w'), separators=(',', ':'))
    print('bloop_spec.json', S.shape)


if __name__ == '__main__':
    earth()
    spectrogram()
