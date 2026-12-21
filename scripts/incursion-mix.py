#!/usr/bin/env python3
"""Offline stereo edit of Tra due mondi. Python 3, NumPy, SoundFile, FFmpeg.
All offsets are seconds of screen time. No changes to the animation clock.
Run with no arguments to rebuild the effects only, or pass the local song.
"""
import argparse
import json
import subprocess
from functools import lru_cache
from pathlib import Path

import numpy as np
import soundfile as sf

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'public/assets'
BANK = ASSETS / 'cinematics/golden-void'
OUT = ROOT / '.cache/sentry-sound'
SONG = ROOT / 'src/vfx/cinematics/incursion/local/sentry-score.mp3'
SR = 48000
N = SR * 40
T = np.arange(N) / SR
CUES = []
# The 450 ms prelude, 44% speed ramp and two impact holds are already
# included. References: the 24 and 60 fps WebGPU captures.
IGNITE, CONTACT, PUSH, LAND = 17.581, 23.320, 31.777, 37.072


def db(x):
    return 10 ** (x / 20)


def level(x):
    return 20 * np.log10(np.maximum(1e-10, x))


def envelope(t, points):
    """Cosine transitions with flat tangents on both sides of each key."""
    curve = np.full_like(t, float(points[0][1]))
    for (a, v), (b, w) in zip(points, points[1:]):
        left, right = np.searchsorted(t, (a, b))
        x = (t[left:right] - a) / (b - a)
        curve[left:right] = v + (w - v) * (.5 - .5 * np.cos(np.pi * x))
    end = np.searchsorted(t, points[-1][0])
    curve[end:] = points[-1][1]
    return curve


def eq(x, hp, lp):
    """Padded zero-phase filtering, without moving the leading edge."""
    n = 1 << (len(x) + 6000).bit_length()
    f = np.fft.rfftfreq(n, 1 / SR)
    h = (1 + (hp / np.maximum(f, .01)) ** 6) ** -.5
    h *= (1 + (f / lp) ** 8) ** -.5
    spectrum = np.fft.rfft(x, n, axis=0)
    spectrum *= h[:, None] if x.ndim > 1 else h
    return np.fft.irfft(spectrum, n, axis=0)[:len(x)]


def resample(x, rate, count=None):
    if rate == 1 and count is None:
        return x
    # Cubic interpolation. Low-pass before speeding up a recording.
    t = np.arange(count if count is not None else int((len(x) - 1) / rate)) * rate
    i = t.astype(int)
    u = (t - i)[:, None]
    buf = np.pad(x, ((1, 2), (0, 0)), mode='edge')
    a, b, c, d = (buf[i + j] for j in range(4))
    return b + .5 * u * ((c - a) + u * ((2*a - 5*b + 4*c - d) + u * (3*(b-c) + d-a)))


@lru_cache(maxsize=None)
def source(key):
    if key in ('inhale','exhale','strain'):
        path = ROOT / 'scripts/incursion-samples' / (key + '.flac')
    elif '/' in key:
        path = ASSETS / 'entrances' / (key + '.wav')
    else:
        path = BANK / (key + '.mp3')
        if not path.exists():
            path = ASSETS / 'sfx' / (key + '.mp3')
    x, rate = sf.read(path, always_2d=True)
    return resample(np.broadcast_to(x, (len(x), 2)), rate / SR)


def place(bus, when, x):
    s = round(when * SR)
    lo, hi = max(0, -s), min(len(x), len(bus)-s)
    if lo < hi:
        bus[s+lo:s+hi] += x[lo:hi]


def cue(t, key, gain, speed=1, pan=0, band=(33, 15500), start=0, dur=None, fade=(.002, .055), wet=.14):
    """gain sets the loudest 40 ms, pan can travel. Negative speeds reverse the take."""
    raw = source(key)
    x = raw[round(start * SR):]
    if dur:
        x = x[:round(dur * abs(speed) * SR)]
    if speed < 0:
        x = x[::-1]
    x = eq(x, band[0] / abs(speed), min(19200, band[1] / abs(speed)))
    x = resample(x, abs(speed))
    assert len(x) > 256, key
    time = np.arange(len(x)) / SR
    edge = np.minimum(time / fade[0], (len(x)/SR - time) / fade[1])
    x *= (.5 - .5 * np.cos(np.pi * np.minimum(1, edge)))[:, None]
    mid = x.mean(axis=1)
    side = (x[:, 0] - x[:, 1]) * .5
    pos = np.linspace(*pan, len(x)) if isinstance(pan, tuple) else pan
    x[:, 0] = mid * np.sqrt(1 - pos) + side
    x[:, 1] = mid * np.sqrt(1 + pos) - side
    width = min(len(x), round(.040 * SR))
    energy = np.cumsum(np.r_[0, (x**2).mean(axis=1)])
    body = np.sqrt((energy[width:] - energy[:-width]).max() / width)
    x *= db(gain) / max(body, np.abs(x).max() / 4.7, 1e-10)
    place(dry, t, x)
    place(send, t, x * wet)
    CUES.append([round(t, 4), key, gain, speed, pan])


def space():
    """Two decorrelated tails from the recorded wind. First reflections
    bounce to the opposite wall. Leave the low end free for the song."""
    field = source('avenue').mean(axis=1)
    wet = np.zeros_like(send)
    size = 1 << (N + SR * 2).bit_length()
    for channel, offset in enumerate([.76, 2.64]):
        ir = field[round(offset*SR):round((offset+1.75)*SR)]
        t = np.arange(len(ir)) / SR
        ir = eq(ir, 270, 6600) * np.exp(-5.4 * t) * np.minimum(t / .025, 1)
        ir /= np.sqrt(np.sum(ir**2))
        x = send[:, channel] + .24 * send[:, 1-channel]
        tail = np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(ir, size), size)[:N]
        place(wet[:, channel], .047, tail * .47)
        for dt, weight in [(.016, .71), (.036, .58), (.079, .40), (.139, .27), (.209, .14)]:
            place(wet[:, channel], dt + .0021 * channel, send[:, 1-channel] * weight)
    return wet


def limiter(x, peak_db):
    """Linked stereo with 4 ms lookahead and a 100 ms return."""
    step = SR // 1000
    peak = np.abs(x.reshape(-1, step * 2)).max(axis=1)
    reduction = np.maximum(0, level(peak) - peak_db)
    held = np.maximum.reduce([np.roll(reduction, i) for i in range(-2, 4)])
    for i in range(1, len(held)):
        held[i] = max(held[i], held[i-1] * .987)
    for i in range(len(held)-2, -1, -1):
        held[i] = max(held[i], held[i+1] * .72)
    gain = db(-np.interp(T*1000, np.arange(len(held))+.5, held))
    print(f'  max attenuation {held.max():.2f} dB, >1 dB for {np.mean(held>1)*100:.2f}%')
    return x * gain[:, None]


def effects():
    # Orbit. The two masses close in from opposite sides, the first
    # low note falls behind the first kick, a thin metal strain answers.
    cue(.023, 'objects/latch-3', -31, .62, (.25, -.1), (85, 3600))
    cue(.13, 'mythic_portal', -28, .63, (-.58, .08), (70, 2600), dur=1.5)
    cue(.422, 'clash_hit_2', -19, .78, band=(28, 520), wet=.35)
    cue(.34, 'mythic_rumble', -25, .6, (.02, -.3), (36, 490), fade=(.25, 1.24))
    cue(.77, 'pressure', -33, .86, (.62, .15), (90, 1100), fade=(.45, .74))
    cue(1.37, 'objects/steel', -45, -.39, (.35, -.36), (400, 4400), fade=(.14,.28), wet=.4)
    cue(1.99, 'mythic_void', -27, .73, (-.32, .4), (70, 1200), dur=2.14, fade=(.065,.72))
    cue(2.42, 'mythic_thunder', -32, .9, .4, (60, 1700), dur=1.94, fade=(.16,.63))

    # Pavement. Pre-lap the street, then narrow in to the shoulder and
    # the tiny stagger of the fingers. The dry pulse leads the leather.
    cue(3.2, 'avenue', -37, .82, (-.35,.17), (160, 8000))
    cue(3.49, 'elements/gust', -32, -.78, (.42,-.22), (210, 4800), fade=(.3,.085))
    cue(4.09, 'objects/cloth-2', -34, .68, -.3)
    cue(4.332, 'inhale', -26.5, .82, .065, (130,7800), fade=(.1,.19), wet=.055)
    cue(5.761, 'exhale', -30, .95, .06, (150,6500), fade=(.07,.23), wet=.053)
    cue(4.44, 'cloth', -43, .75, .53, (380, 4200), dur=1.78, fade=(.2,.35))
    cue(5.25, 'pulse', -24, .93, band=(36,780), wet=.05)
    cue(5.41, 'elements/drop-2', -51, .85, .62)
    cue(6.32, 'leather', -35, .76, .07, (96,7500), dur=1.97)
    cue(6.68, 'objects/cloth-3', -31, .82, -.14)
    for i, t in enumerate([6.97, 7.15, 7.37, 7.615, 7.94]):
        cue(t, 'leather', -39+i*.66, 1.18-i*.086, -.23+.077*i, (190, 6100),
            start=1.01+.051*i, dur=.246, fade=(.011,.049), wet=.04)
    cue(7.91, 'objects/latch-3', -31, .59, .25, (250,6400))
    cue(7.977, 'elements/land', -26, .49, .08, (52,430))
    cue(7.934, 'mythic_charge', -32, -.58, (.22,-.21), (58,1750), start=.1, dur=1.08, fade=(.34,.1))

    # Two distinct water crowns and a scatter of fine droplets falling back.
    cue(8.42, 'elements/drop', -42, .84, -.36)
    cue(8.51, 'water', -36, -1.32, (.38, .1), (520, 8400))
    cue(8.935, 'mythic_wings', -23, .79, (0,-.28), (45,3500), wet=.24)
    cue(8.976, 'elements/splash', -26, .81, -.34, (120, 11500))
    cue(9.071, 'elements/splash-2', -28, 1.06, .37, (135, 12500))
    cue(9.135, 'water', -30, .71, (.22,-.27), (380, 12100))
    cue(9.213, 'cloth', -27, .74, (-.12,.52), (110,7400), dur=1.54, fade=(.06,.43))
    for i, (t, p) in enumerate([(9.47,.38),(9.63,-.43),(9.692,-.28),(9.83,.21),(10.02,-.64),(10.38,.41)]):
        cue(t, 'elements/drop' + ('-2' if i%2 else ''), -36-i*1.1, 1.3-.079*i, p, (560,10800))
    cue(9.49, 'avenue', -35, 1.03, (.27,-.32), (123,8100), dur=4.95, fade=(.41,.4))

    # Reverse angle. Cloth crosses from right to left, then its edge
    # cracks behind his head. Pull the entire space into the iris.
    cue(10.49, 'elements/gust', -30, -.92, (.63,-.35), (156,5300))
    cue(10.93, 'cloth', -25, .8, (.38,-.72), (80,8600), wet=.29)
    cue(11.13, 'mythic_thunder', -25, .72, (.15,-.31), (35,1800), dur=3.19, fade=(.15,.84))
    cue(11.735, 'objects/wing-3', -35, .57, -.67)
    cue(12.21, 'cloth', -31, .89, -.6, (105,6500), start=.67, dur=1.36, fade=(.08,.41))
    cue(12.71, 'pressure', -30, -.88, (.61,-.3), (76,2700), start=.29, dur=1.696, fade=(.55,.09))
    cue(13.45, 'mythic_portal', -24, -.82, (.42,0), (97,5000), dur=.957, fade=(.32,.033))
    cue(14.381, 'objects/glass-3', -44, .41, .17, (1220,8200), wet=.34)
    for t, g, rate in [(14.558,-16.2,.94), (15.489,-17.1,1.015)]:
        cue(t, 'pulse', g, rate, band=(32,680), wet=.035)
        cue(t+.055, 'elements/heart-2', g-5.5, rate*1.25, band=(83,720), wet=.03)
    cue(14.485, 'avenue', -46, -.58, (-.13,.14), (380,1400), start=.95, dur=1.62, fade=(.32,.46))
    cue(15.82, 'corona', -33, .83, (-.19,.15), (340,8700), dur=1.69, fade=(.54,.085))
    cue(16.12, 'inhale', -34, 1.33, -.05, (158,5700), fade=(.084,.18), wet=.063)
    cue(16.189, 'objects/cloth', -40, .86, .28)
    cue(16.24, 'mythic_charge', -27, -.77, (.24,0), (94,3750), start=.036, dur=1.27, fade=(.6,.083))

    # A flash, not a sustained sizzle. The reflections travel away from
    # centre; the camera pulls out into the wind and falling masonry.
    cue(IGNITE-.054, 'vfx_lightning', -30, 1.53, (-.38,.26), (920,14200), dur=.242)
    cue(IGNITE-.018, 'action/spark', -30, 1.28, .03, (930,11900), wet=.41)
    cue(IGNITE-.009, 'mythic_snap', -25, .86, band=(44,4700))
    cue(IGNITE-.27, 'mythic_star', -32, 1.26, (-.18,.54), (1420,10400), wet=.28)
    cue(IGNITE+.047, 'corona', -34, .71, (.63,-.44), (730,8100), start=1.1, dur=.72)
    cue(18.095, 'card_whoosh', -24, .58, (.54,-.54), (124,5800))
    cue(18.79, 'vfx_flame', -26, .8, (-.05,.44), (74,5200))
    cue(18.31, 'avenue', -34, .82, (-.14,.36), (110,7700), dur=5.1, fade=(.6,.47))
    cue(19.09, 'cloth', -30, .67, (-.2,-.54), (170,6300))
    for k, (t,p) in enumerate([(19.28,-.48),(19.83,.55),(20.55,-.25),(21.64,.64),(22.19,-.45)]):
        cue(t, 'elements/rubble' + ('-2' if k%2 else ''), -33+k%3, .64+.073*k, p, (176,6900))
        cue(t+.18, 'objects/chip-2', -41, 1.06-k*.07, p*.78)
    cue(19.88, 'objects/steel', -36, .51, .42, (370,6000))
    cue(20.838, 'mythic_rumble', -25, -.94, (-.22,.19), (36,590), dur=2.35, fade=(.71,.19))
    cue(21.22, 'mythic_charge', -28, -.84, (.52,-.22), (145,5800), dur=1.9, fade=(.31,.1))
    cue(21.68, 'corona', -33, .85, (-.6,.16), (360,6950), dur=1.55, fade=(.48,.065))
    cue(22.3, 'clash_hit', -23, -.51, band=(45,1650), dur=.872, fade=(.46,.079))

    # First contact and the drag in its wake. Offset the two hands by
    # 34 ms; a delayed, darker wave is heard from the buildings behind.
    cue(CONTACT-.007, 'clash_hit_2', -14, .84, band=(34,560), wet=.19)
    cue(CONTACT-.004, 'mythic_explosion', -23, .95, (.09,-.25), (132,6300), dur=1.24, fade=(.002,.53))
    cue(CONTACT-.003, 'clash_crack', -21, .76, -.24, (147,9400), wet=.28)
    cue(CONTACT+.031, 'vfx_lightning', -24, 1.2, (.44,-.16), (230,9100), dur=.38, wet=.31)
    cue(CONTACT-.097, 'mythic_thunder', -20, .79, (0,.25), (39,1800), dur=2.3, fade=(.119,.61))
    cue(CONTACT+.186, 'elements/land', -26, .63, -.38)
    cue(CONTACT+.382, 'elements/rubble-2', -29, .67, .56)
    cue(23.86, 'pressure', -25, .92, (-.45,.31), (90,4800), dur=2.55, fade=(.55,.29))
    cue(24.68, 'mythic_void', -24, .67, (.21,-.31), (38,820), dur=1.71, fade=(.09,.55))
    cue(24.77, 'objects/steel-3', -34, -.33, (.55,.08), (160,3300), fade=(.07,.15))
    cue(25.24, 'corona', -32, 1.03, (.15,-.54), (281,8500), dur=2.8, fade=(.49,.18))
    cue(26.349, 'objects/cloth-2', -34, .58, -.37)
    for k,(t,p,r) in enumerate([(26.391,-.47,.72),(26.606,-.29,1.08),(27.121,-.51,.85),
                                (27.407,-.21,1.27),(27.89,-.42,.75),(28.229,-.16,.83)]):
        cue(t, 'action/spark' + ('-2' if k%2 else ''), -32+k%3, r, p, (740,10200))
        cue(t-.027,'vfx_lightning', -30+k%2, r*1.72, (p-.08,p+.21), (2100,12700), dur=.128, fade=(.002,.042))
        cue(t+.01, 'corona', -33+k%3, r*1.48, (p-.09,p+.13), (720,11200), start=.95+.077*k,
            dur=.118+.051*(k%3), fade=(.008,.067))
    cue(26.37, 'leather', -36, .76, -.34, (157,4500), start=.64, dur=1.36)
    cue(27.835, 'strain', -24.8, .89, .04, (96,7400), fade=(.044,.23), wet=.075)
    cue(27.865, 'objects/string-2', -36, .76, -.37, (94,1200))
    cue(28.21, 'objects/cloth-3', -30, .7, -.21)
    cue(28.416, 'pulse', -20, .87, band=(39,640), wet=.041)
    cue(28.85, 'elements/gust-2', -29, -1.29, (-.54,.02), (211,5300))

    # The release and separation have different scales. Let the two
    # discharges meet in the centre and the aftermath recede to the sides.
    cue(29.292, 'exhale', -27, .7, -.03, (99,7400), fade=(.06,.21), wet=.24)
    cue(29.234, 'mythic_wings', -22, .68, (-.11,-.68), (70,5200))
    cue(29.292, 'cloth', -27, .87, (.28,-.37), (140,7100))
    cue(29.486, 'mythic_charge', -26, -.93, (.33,.03), (148,5300), dur=2.15, fade=(.47,.08))
    cue(29.76, 'corona', -29, .79, (-.62,-.09), (230,8200), dur=1.88, fade=(.51,.14))
    cue(30.378, 'corona', -31, 1.13, (.67,.06), (670,7400), start=.4, dur=1.24, fade=(.25,.1))
    cue(30.44, 'mythic_thunder', -23, -1.27, band=(32,610), start=.36, dur=1.211, fade=(.55,.108))
    cue(31.155, 'card_whoosh_3', -26, .79, (.51,-.47), (200,6200))
    cue(PUSH-.012, 'mythic_explosion', -16, .66, band=(32,6800), wet=.28)
    cue(PUSH-.006, 'clash_hit_3', -17, .71, band=(35,790))
    cue(PUSH+.012, 'mythic_glass', -26, .62, (.04,-.31), (807,9400), wet=.33)
    cue(PUSH+.088, 'vfx_lightning', -28, .78, (.1,.73), (320,7100), dur=.73)
    cue(PUSH+.395, 'mythic_thunder', -20, .79, (0,-.31), (35,1850), dur=2.61, fade=(.097,.91))
    cue(PUSH+.064, 'mythic_rumble', -23, .69, (0,.16), (32,570))
    cue(31.792, 'pressure', -25, .76, (-.1,-.68), (140,2300), dur=4.47, fade=(.23,1.31))
    cue(32.167, 'avenue', -33, 1.32, (.07,.74), (180,8000), dur=3.951, fade=(.21,1.71))
    cue(33.892, 'mythic_star', -34, .56, (-.52,.38), (600,8600), wet=.36)
    cue(34.199, 'mythic_portal', -26, .6, (.33,-.36), (49,3150), dur=2.167, fade=(.18,.31))
    cue(35.62, 'card_whoosh_2', -26, .69, (.39,-.56), (190,7300))
    cue(36.242, 'action/slide-2', -28, .68, (.28,-.14), (71,4900))
    cue(36.362, 'card_inspect_open', -37, .62, (-.24,.23), (230,7600))
    cue(36.605, 'objects/paper', -32, .55, (.33,0), (411,9300))
    cue(LAND-.01, 'card_place_2', -19, .89, wet=.25)
    cue(LAND+.016, 'card_place', -24, .67, band=(118,4200))
    cue(LAND+.111, 'action/unlock', -30, .74, .11, (350,8100), wet=.45)
    cue(LAND+.143, 'objects/steel', -32, .798, (.02,-.26), (220,5800), wet=.63)
    cue(LAND+.207, 'mythic_portal', -30, .81, (-.22,.27), (84,2100), fade=(.45,.68))

    x = dry + space()
    # Sub bass stays centred in headphones and survives a mono phone speaker.
    mono = eq(x.mean(axis=1), 31, 17200)
    side = eq((x[:,0]-x[:,1]) * .5, 135, 15700)
    x = np.column_stack((mono+side, mono-side))
    x *= envelope(T, [(0,0),(.03,1),(14.31,1),(14.49,.84),(15.78,1),(37.88,1),(39.155,0)])[:,None]
    return limiter(x * db(.85), -4.85)


def music(song):
    """Use the attacks of this particular file, preserving pitch and tempo.
    Intro -> last instrumental chorus -> last guitar accent and real decay.
    Read only those excerpts. ffmpeg honours the MP3's encoder delay.
    """
    def excerpt(skip):
        pcm = subprocess.check_output([
            'ffmpeg', '-v', 'error', '-ss', str(skip), '-i', str(song), '-map', '0:a:0',
            '-ar', str(SR), '-ac', '2', '-t', '40', '-f', 'f32le', '-'])
        track = np.frombuffer(pcm, '<f4').reshape(-1, 2)
        if len(track) < N:
            raise ValueError('This edit needs the 4:36 source recording, with the original lead-in.')
        return track[:N]

    a, b = excerpt(0), excerpt(231.224)
    a = np.pad(a, ((round(.226*SR),0),(0,0)))[:N]
    # Remove an eighth-note under the flare to land the final attack on
    # the pedestal. The two sides of this splice are strongly correlated.
    c = np.roll(b, -round(.348333*SR), axis=0)
    join = envelope(T, [(36.241,0), (36.287,1)])[:,None]
    end = (b * (1-join) + c * join) * db(-2.8)
    xfade = envelope(T, [(23.084,0), (23.199,1)])[:,None]
    x = a * np.sqrt(1-xfade) + end * np.sqrt(xfade)
    # Back off the snare at the intimate cuts. Close the spectrum first
    # on the eye and the collapse; let the pickup emerge before the downbeat.
    low = eq(x, 32, 490)
    close = envelope(T, [(0,.68),(.44,.67),(2.6,.38),(4.13,.14),(5.4,0),
                         (13.77,0),(14.43,1),(16.65,.96),(17.527,0),
                         (27.51,0),(28.42,.84),(28.92,.76),(29.328,0),
                         (35.712,0),(36.183,.81),(36.6,0)])[:,None]
    x = x*(1-close) + low*close
    # Leave the 42–53 Hz bass drum space for the first contact and split.
    bass = eq(x, 20, 84)
    pocket = envelope(T, [(0,0),(8.85,0),(9,.37),(9.46,0),(23.134,0),(23.31,.53),
                          (23.89,0),(31.63,0),(31.75,.65),(32.42,0),(36.93,0),(37.04,.41),(37.47,0)])
    x -= bass*pocket[:,None]
    rides = [(0,-2.5),(.64,-1.7),(1.3,0),(4,-.9),(5.55,0),(6.45,0),(7.22,-1.8),
             (8.05,-.8),(9.07,-2.45),(9.69,0),(10.89,-1.5),(11.74,0),(13.68,0),
             (14.407,-22),(15.514,-22),(16.704,-10),(17.02,-7),(17.479,1.3),
             (18.6,.75),(19.1,-.8),(20.3,0),(22.55,0),(23.147,-3.9),(23.46,-2),
             (24.28,0),(25.93,0),(26.53,-1.5),(27.66,-1.7),(28.286,-9.6),(28.8,-8.6),
             (29.315,1.3),(31.3,.42),(31.72,-2.35),(32.38,.73),(35.36,1.3),
             (36.23,-4),(36.59,-1.1),(36.92,-.55),(37.35,1.3),(38.96,2)]
    x *= (db(envelope(T,rides)-6.3)*envelope(T,[(0,1),(38.44,1),(39.18,0)]))[:,None]
    return limiter(x, -6.0)


def write(key, audio, dest, fader):
    # The in-game buses apply 0.79 * 0.9^2 and 0.72^2 at the default
    # settings. Preserve the balance with separate files. Allow codec headroom.
    wav = OUT / (key + '.wav')
    sf.write(wav, audio, SR, subtype='PCM_24')
    print(key, f'peak {level(abs(audio).max()):.1f} dBFS rms {level(np.mean(audio**2)**.5):.1f} dBFS')
    if dest is not None:
        dest.parent.mkdir(exist_ok=True, parents=True)
        gain = .78 / fader
        assert np.max(abs(audio))*gain < .94
        subprocess.run(['ffmpeg','-v','error','-y','-i',str(wav),'-t','39.20','-af',f'volume={gain}',
                        '-map_metadata','-1','-c:a','libmp3lame','-b:a','256k', str(dest)], check=True)


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('song', nargs='?', type=Path)
    opt = args.parse_args()
    OUT.mkdir(exist_ok=True, parents=True)
    dry = np.zeros((N,2))
    send = np.zeros_like(dry)
    fx = effects()
    write('effects',fx,BANK / 'scape.mp3',.79*.9**2)
    (OUT / 'cues.json').write_text(json.dumps(sorted(CUES), indent=1))
    print(len(CUES), 'effects,',len(set(c[1] for c in CUES)), 'recordings')
    if opt.song:
        score = music(opt.song)
        write('music',score,SONG,.72**2)
        write('mix',limiter((score + fx) * db(1.65),-2.0),None,1)
