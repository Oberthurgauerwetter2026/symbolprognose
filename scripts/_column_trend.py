"""Independent upper-air trends for measured mountain temperatures (soft fail).

ICON-D2 supplies dynamics, never a replacement observation. Lake heat is
represented by actual shore air T/Td; no invented water-temperature offset.
"""
from datetime import datetime, timedelta, timezone
import requests
import numpy as np

_CACHE = None
LEVELS = (925, 850, 700)


def load_profiles():
    global _CACHE
    if _CACHE is not None:
        return _CACHE
    _CACHE = []
    try:
        from _obs import MCH
        sites = [s for s in MCH if s[3] >= 700]
        fields = [f'{v}_{p}hPa' for p in LEVELS for v in ('temperature', 'geopotential_height')]
        r = requests.get('https://api.open-meteo.com/v1/forecast', params={
            'latitude': ','.join(str(s[1]) for s in sites),
            'longitude': ','.join(str(s[2]) for s in sites),
            'models': 'icon_d2', 'hourly': ','.join(fields),
            'timezone': 'UTC', 'past_hours': 1, 'forecast_hours': 10,
        }, timeout=30)
        r.raise_for_status()
        docs = r.json()
        if isinstance(docs, dict):
            docs = [docs]
        for doc in docs:
            if 'hourly' in doc:
                _CACHE.append(doc)
    except Exception as exc:
        print(f'obs: upper-air trend unavailable ({exc!r}); retaining measured column', flush=True)
    return _CACHE


def project_aloft(obs, reference, target, profiles=None):
    """Each mountain follows its own nearest pressure level, not ground cooling."""
    if target <= reference or target - reference > timedelta(hours=8):
        return obs
    profiles = load_profiles() if profiles is None else profiles
    out = []
    for la, lo, alt, t, td in obs:
        if alt < 700 or not profiles:
            out.append((la, lo, alt, t, td))
            continue
        doc = min(profiles, key=lambda d: (d['latitude']-la)**2 + (d['longitude']-lo)**2)
        hourly = doc['hourly']
        times = np.array([datetime.fromisoformat(s).replace(tzinfo=timezone.utc).timestamp()
                          for s in hourly.get('time', [])])
        delta = 0.
        if len(times) and times[0] <= reference.timestamp() <= target.timestamp() <= times[-1]:
            candidates = []
            for p in LEVELS:
                h = np.asarray(hourly.get(f'geopotential_height_{p}hPa', []), dtype=float)
                v = np.asarray(hourly.get(f'temperature_{p}hPa', []), dtype=float)
                if len(h) != len(times) or len(v) != len(times) or not np.isfinite(h).all() or not np.isfinite(v).all():
                    continue
                height = np.interp(reference.timestamp(), times, h)
                candidates.append((abs(height-alt), np.interp(target.timestamp(), times, v)-np.interp(reference.timestamp(), times, v)))
            if candidates:
                gap, change = min(candidates)
                if gap <= 600:
                    delta = float(np.clip(change, -10, 10))
        out.append((la, lo, alt, t + delta, None if td is None else min(t + delta, td + delta)))
    return out