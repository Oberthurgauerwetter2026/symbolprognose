"""Shared pixel-level observation/trend correction for radar and forecast PNGs."""
from datetime import datetime, timedelta, timezone
import numpy as np
from _phase import (LAPSE, _km, near_index, phase_temp, station_correct, terrain_temp,
                    terrain_fraction, OBS_RADIUS_KM, OBS_DZ_M)


def thermal_fraction(temp):
    """Continuous melt transition; categorical alpha thresholds stay unchanged."""
    t = np.asarray(temp, dtype=np.float32)
    return np.interp(t, [.5, 1., 1.5, 2.5], [1., .7, .5, 0.]).astype(np.float32)


def correct_pixels(frac, temp, dew, precip, lat, lon, dem, obs, baseline_temp=None, baseline_dew=None, ground_obs=None):
    """Correct real terrain pixels against a fixed, current model baseline.

    The residual persists for all short-range hours; future T/Td carry the
    model's delta. Near-station confidence is spatial, not time-decayed.
    Distant/uncovered terrain retains the existing model phase.
    """
    if dem is None or not obs:
        return frac, temp
    shape = temp.shape
    flat = lambda a: np.asarray(a, dtype=np.float32).reshape(-1)
    ground_obs = obs if ground_obs is None else ground_obs
    t_obs = [(a, b, c, t) for a, b, c, t, _ in ground_obs if c <= 900]
    d_obs = [(a, b, c, d) for a, b, c, _, d in ground_obs if c <= 900 and d is not None]
    base_t = temp if baseline_temp is None else baseline_temp
    base_d = dew if baseline_dew is None else baseline_dew
    t = temp + (station_correct(flat(lat), flat(lon), flat(dem), flat(base_t), t_obs).reshape(shape) - base_t)
    td = dew + (station_correct(flat(lat), flat(lon), flat(dem), flat(base_d), d_obs).reshape(shape) - base_d)
    # Match mountain pixels to the projected mountain measurement itself,
    # rather than adding a ground-model delta a second time.
    aloft_t = [(a, b, c, t) for a, b, c, t, _ in obs if c > 900]
    aloft_d = [(a, b, c, d) for a, b, c, _, d in obs if c > 900 and d is not None]
    t = station_correct(flat(lat), flat(lon), flat(dem), flat(t), aloft_t, max_alt=3000).reshape(shape)
    td = station_correct(flat(lat), flat(lon), flat(dem), flat(td), aloft_d, max_alt=3000).reshape(shape)
    td = np.minimum(td, t)
    # Do not let an uncorrected model freezing level cool a warm observation
    # back down. Evaporative/precipitation cooling remains active.
    eff = phase_temp(t, td, precip_mmh=precip)
    lat_f, lon_f, dem_f = flat(lat), flat(lon), flat(dem)
    weight = np.zeros(lat_f.shape, dtype=np.float32)
    for a, b, c, _ in t_obs + aloft_t:
        ni = near_index(lat_f, lon_f, a, b, 3*OBS_RADIUS_KM)
        dist = _km(lat_f[ni], lon_f[ni], a, b)
        w = np.exp(-(dist / OBS_RADIUS_KM)**2) * np.exp(-((dem_f[ni]-c)/OBS_DZ_M)**2)
        weight[ni] += np.where(dist < 3*OBS_RADIUS_KM, w, 0.)
    weight = weight.reshape(shape)
    confidence = np.clip(weight / .3, 0, 1)
    # Smooth temperature-based boundary near actual ground measurements.
    result = frac * (1-confidence) + thermal_fraction(eff) * confidence
    # Positive temperature at a summit alone is not a warm melting column.
    # A clearly warm lower mountain layer can melt snow below it; near-zero
    # layers preserve isothermy and snowfall. No Säntis-wide rain override.
    result = np.where(confidence > 1e-6, terrain_fraction(result, eff), frac)
    # terrain_fraction can reinstate snow at a cold surface under a warm
    # measured layer; apply the melting constraint after that operation.
    result = np.asarray(result, dtype=np.float32).reshape(-1).copy()
    t_f = flat(t)
    for a, b, c, value, _ in obs:
        if 700 <= c <= 1800 and value > .5:
            # Positive degree-metres along the measured surface-to-station
            # segment, with a triangular warm part if the surface is cold.
            ni = near_index(lat_f, lon_f, a, b, 80.)
            upper, lower = value-.5, t_f[ni]-.5
            depth = np.clip(c-dem_f[ni], 0., 1000.)
            energy = np.where(lower >= 0., .5*(upper+lower)*depth,
                              .5*upper**2/np.maximum(upper-lower, .01)*depth)
            melt = np.clip((energy-200.)/600., 0., 1.) * np.clip((80.-_km(lat_f[ni], lon_f[ni], a, b))/35., 0., 1.)
            result[ni] = np.minimum(result[ni], 1-melt)
    result = result.reshape(shape)
    return np.clip(result, 0, 1).astype(np.float32), eff


def reference_index(times, now):
    if not times:
        return None
    parsed = np.array([datetime.fromisoformat(s.replace('Z', '+00:00')).replace(tzinfo=timezone.utc).timestamp() for s in times])
    i = int(np.argmin(abs(parsed-now.timestamp())))
    return i if abs(parsed[i]-now.timestamp()) <= 45*60 else None


def forecast_context(lats, lons, times, temperatures, dews, now):
    """One observation snapshot per publish, not a network request per frame."""
    from _obs import observations_at
    i = reference_index(times, now)
    if i is None:
        return None
    def at(rows):
        return np.array([r[i] if i < len(r) and r[i] is not None else np.nan for r in rows], dtype=np.float32)
    temp, dew = at(temperatures), at(dews)
    if not np.isfinite(temp).all() or not np.isfinite(dew).all():
        return None
    try:
        obs = observations_at(now)
    except Exception as exc:
        print(f'phase: no current observation snapshot ({exc!r})', flush=True)
        return None
    return {'obs': obs, 'now': now, 'temp': temp, 'dew': dew, 'lats': lats, 'lons': lons} if obs else None


def forecast_pixels(context, target, frac, temp, dew, precip, elev, dem, upsample):
    if context is None or not 0 <= (target-context['now']).total_seconds() <= 8*3600 or dem is None:
        return frac, temp
    from _column_trend import project_aloft
    nlat, nlon = len(context['lats']), len(context['lons'])
    def grid(values, offset=0.):
        raw = np.flipud(np.asarray(values).reshape(nlat, nlon))
        if not np.isfinite(raw).all():
            return None
        return upsample(raw+offset, *dem.shape)-offset
    base_t, base_d = grid(context['temp'], 60.), grid(context['dew'], 100.)
    if base_t is None or base_d is None:
        return frac, temp
    base_t = terrain_temp(base_t, elev, dem)
    base_d = terrain_temp(base_d, elev, dem)
    lon, lat = np.meshgrid(np.linspace(min(context['lons']), max(context['lons']), dem.shape[1]),
                          np.linspace(max(context['lats']), min(context['lats']), dem.shape[0]))
    obs = project_aloft(context['obs'], context['now'], target)
    return correct_pixels(frac, temp, dew, precip, lat, lon, dem, obs, base_t, base_d, context['obs'])