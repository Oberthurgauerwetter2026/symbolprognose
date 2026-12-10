"""Tests der experimentellen Testbildfolge (scripts/_advect_variant.py)."""
import unittest
from unittest import mock
from datetime import datetime, timedelta, timezone

import numpy as np

import _advect_variant as av

BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}
N_LAT, N_LON = 40, 84
T0 = datetime(2026, 12, 10, 6, tzinfo=timezone.utc)
NOW = T0 - timedelta(hours=1)
RUN = {"run": "2026-12-10T03:00:00Z", "runStatus": "confirmed"}


def blob(cx, amp=5.0):
    y, x = np.mgrid[0:N_LAT, 0:N_LON]
    return (amp * np.exp(-((y - 20) ** 2 + (x - cx) ** 2) / 60.0)).astype(np.float32)


def frame(hour, grid, source="icon-ch1", temp=3.0, snow=0.0):
    n = N_LAT * N_LON
    return {"source": source, "t": T0 + timedelta(hours=hour), "n_lat": N_LAT, "n_lon": N_LON,
            "grid": grid, "snow": (grid * snow).reshape(-1).tolist(), "temp": [temp] * n,
            "raw_temp": [temp] * n, "dew": [temp - 1] * n, "fzra": [0.0] * n,
            "elev": [500.0] * n, "measured": None, "min_area_px": 14}


def winds(speed_east_ms, hours=6):
    """Gleichmässiger Westwind (weht nach Osten)."""
    times = [(T0 + timedelta(hours=h)).strftime("%Y-%m-%dT%H") for h in range(hours)]
    u = [[[speed_east_ms] * av.WIND_COLS for _ in range(av.WIND_ROWS)] for _ in times]
    v = [[[0.0] * av.WIND_COLS for _ in range(av.WIND_ROWS)] for _ in times]
    return {"times": times, "u": u, "v": v}


# Ein Pixel ist hier 4.2° / 84 ≈ 3.76 km breit; 10 px/h ≈ 10.4 m/s.
PX_MS = 4.2 / N_LON * 111_320.0 * np.cos(np.deg2rad(47.6)) / 3600.0


class Collect:
    def __init__(self):
        self.rendered, self.stored = [], {}

    def render(self, f):
        self.rendered.append(f)
        return f"{f['t'].isoformat()}|{float(np.asarray(f['grid']).sum()):.4f}".encode()

    def put(self, key, png):
        self.stored[key] = png


class PairTests(unittest.TestCase):
    def test_moving_rain_gets_three_frames_between_the_hours(self):
        a, b = frame(0, blob(20)), frame(1, blob(30))
        mids, info = av.pair_frames(a, b, winds(10 * PX_MS), BBOX)
        self.assertEqual(info["mode"], "advected")
        self.assertEqual([m["t"] for m in mids], [T0 + timedelta(minutes=m) for m in (15, 30, 45)])
        cx = [float((np.asarray(m["grid"]).sum(0) * np.arange(N_LON)).sum() / np.asarray(m["grid"]).sum()) for m in mids]
        self.assertTrue(20 < cx[0] < cx[1] < cx[2] < 30)
        self.assertAlmostEqual(cx[1], 25, delta=1.0)

    def test_frames_never_exceed_the_original_hours(self):
        a, b = frame(0, blob(20, 5)), frame(1, blob(30, 3))
        mids, _ = av.pair_frames(a, b, winds(10 * PX_MS), BBOX)
        for m in mids:
            self.assertLessEqual(float(np.asarray(m["grid"]).max()), 5.0 + 1e-4)

    def test_stationary_rain_is_not_moved(self):
        a, b = frame(0, blob(40, 5)), frame(1, blob(40, 4))
        mids, info = av.pair_frames(a, b, winds(12 * PX_MS), BBOX)
        self.assertEqual((len(mids), info["mode"], info["why"]), (3, "scalar", "not-explained"))
        # Nur die Menge geht am Ort über: Lage bleibt, Werte liegen zwischen den Stunden.
        for m, tau in zip(mids, av.TAUS):
            g = np.asarray(m["grid"], dtype=np.float64).reshape(a["n_lat"], a["n_lon"])
            want = (1 - tau) * np.asarray(a["grid"], dtype=np.float64) + tau * np.asarray(b["grid"], dtype=np.float64)
            np.testing.assert_allclose(g, want.reshape(g.shape), atol=1e-5)

    def test_no_wind_never_moves_rain(self):
        a, b = frame(0, blob(20)), frame(1, blob(30))
        mids, info = av.pair_frames(a, b, None, BBOX)
        self.assertEqual((len(mids), info["mode"], info["why"]), (3, "scalar", "no-wind"))
        half = np.asarray(mids[1]["grid"], dtype=np.float64).reshape(a["n_lat"], a["n_lon"])
        np.testing.assert_allclose(half, 0.5 * np.asarray(a["grid"], dtype=np.float64).reshape(half.shape)
                                   + 0.5 * np.asarray(b["grid"], dtype=np.float64).reshape(half.shape), atol=1e-5)

    def test_never_across_a_model_change(self):
        mids, info = av.pair_frames(frame(0, blob(20)), frame(1, blob(30), source="icon-ch2"), winds(10 * PX_MS), BBOX)
        self.assertEqual((mids, info["why"]), ([], "model-change"))

    def test_phase_stays_in_place(self):
        # Schnee nur in Stunde a überall, Regen in Stunde b: Anteil wird ortsfest gemischt.
        a, b = frame(0, blob(20), snow=1.0, temp=-1.0), frame(1, blob(30), snow=0.0, temp=3.0)
        mids, _ = av.pair_frames(a, b, winds(10 * PX_MS), BBOX)
        mid = mids[1]
        self.assertAlmostEqual(mid["temp"][0], 1.0)
        p = np.asarray(mid["grid"]).reshape(-1)
        s = np.asarray(mid["snow"])
        self.assertTrue(np.all(s <= p + 1e-6))


class BuildTests(unittest.TestCase):
    def frames(self):
        return [frame(0, blob(20)), frame(1, blob(30)), frame(2, blob(30, 4)), frame(3, blob(40, 4))]

    def test_original_hours_plus_computed_quarters(self):
        c = Collect()
        m = av.build(self.frames(), winds(10 * PX_MS), BBOX, c.render, c.put, "https://x/", NOW, RUN)
        self.assertEqual([h["mode"] for h in m["hours"]], ["advected", "scalar", "advected", "last"])
        self.assertEqual([f.get("method") for f in m["frames"] if f["t"][11:13] == "07"],
                         [None, "scalar", "scalar", "scalar"])
        self.assertEqual({f.get("method") for f in m["frames"] if f["t"][11:13] == "06" and f["kind"] == "computed"},
                         {"advected"})
        kinds = [(f["t"][11:16], f["kind"]) for f in m["frames"]]
        self.assertEqual(kinds, [("06:00", "original"), ("06:15", "computed"), ("06:30", "computed"),
                                 ("06:45", "computed"), ("07:00", "original"), ("07:15", "computed"),
                                 ("07:30", "computed"), ("07:45", "computed"), ("08:00", "original"),
                                 ("08:15", "computed"), ("08:30", "computed"), ("08:45", "computed"),
                                 ("09:00", "original")])
        self.assertTrue(all(f["url"].startswith("https://x/radar/forecast-advect/") for f in m["frames"]))
        self.assertTrue(m["experimental"])

    def test_original_hours_are_rendered_from_unchanged_input(self):
        c = Collect()
        src = self.frames()
        av.build(src, winds(10 * PX_MS), BBOX, c.render, c.put, "https://x", NOW, RUN)
        originals = [f for f in c.rendered if f["t"].minute == 0]
        self.assertEqual(len(originals), 4)
        for o, s in zip(originals, src):
            self.assertIs(o, s)

    def test_gap_ends_the_sequence(self):
        c = Collect()
        src = self.frames()[:2] + [frame(4, blob(50))]
        m = av.build(src, winds(10 * PX_MS), BBOX, c.render, c.put, "https://x", NOW, RUN)
        self.assertEqual(m["frames"][-1]["t"], "2026-12-10T07:00:00Z")

    def test_budget_stops_early_without_breaking(self):
        c = Collect()
        ticks = iter([0, 0, 999, 999, 999, 999])
        m = av.build(self.frames(), winds(10 * PX_MS), BBOX, c.render, c.put, "https://x", NOW, RUN,
                     budget_s=10, clock=lambda: next(ticks))
        self.assertIsNone(m)

    def test_far_hours_of_same_run_are_reused(self):
        c = Collect()
        far = [frame(h + 12, g["grid"]) for h, g in enumerate(self.frames())]
        first = av.build(far, winds(10 * PX_MS, 20), BBOX, c.render, c.put, "https://x", NOW, RUN)
        c2 = Collect()
        second = av.build(far, winds(10 * PX_MS, 20), BBOX, c2.render, c2.put, "https://x", NOW, RUN, prev=first)
        self.assertEqual(second["frames"], first["frames"])
        self.assertEqual(len(c2.rendered), 0)  # nichts neu gerechnet
        c3 = Collect()
        other = {"run": "2026-12-10T06:00:00Z", "runStatus": "confirmed"}
        av.build(far, winds(10 * PX_MS, 20), BBOX, c3.render, c3.put, "https://x", NOW, other, prev=first)
        self.assertEqual(len(c3.rendered), len(first["frames"]))

    def test_native_wind_of_the_same_run_comes_first(self):
        c = Collect()
        native = winds(10 * PX_MS, 2)  # deckt nur die erste Stunde ab
        m = av.build(self.frames(), [(av.WIND_NATIVE, native), (av.WIND_D2, winds(10 * PX_MS))], BBOX,
                     c.render, c.put, "https://x", NOW, RUN)
        self.assertEqual([h.get("wind") for h in m["hours"]], ["icon-ch1", "icon-d2", "icon-d2", None])
        self.assertEqual(m["windSource"], ["icon-ch1", "icon-d2"])
        self.assertEqual(m["stats"]["nativeWind"], 1)

    def test_without_any_wind_only_the_amount_changes(self):
        c = Collect()
        m = av.build(self.frames(), [], BBOX, c.render, c.put, "https://x", NOW, RUN)
        self.assertEqual([h["mode"] for h in m["hours"]], ["scalar", "scalar", "scalar", "last"])
        self.assertIsNone(m["windSource"])

    def test_hours_are_recomputed_once_the_native_wind_arrives(self):
        far = [frame(h + 12, g["grid"]) for h, g in enumerate(self.frames())]
        d2 = (av.WIND_D2, winds(10 * PX_MS, 20))
        first = av.build(far, [d2], BBOX, Collect().render, Collect().put, "https://x", NOW, RUN)
        c = Collect()
        second = av.build(far, [(av.WIND_NATIVE, winds(10 * PX_MS, 20)), d2], BBOX, c.render, c.put, "https://x", NOW, RUN, prev=first)
        self.assertEqual({h.get("wind") for h in second["hours"][:-1]}, {"icon-ch1"})
        self.assertEqual(len(c.rendered), len(first["frames"]) - 1)  # nur die letzte Originalstunde bleibt

    def test_trial_set_keeps_everything_but_locally_moved_hours(self):
        # Stunde 0: Zelle zieht neben ortsfestem, stärker werdendem Stau → global nicht belegt.
        def stau(amp):
            y, x = np.mgrid[0:N_LAT, 0:N_LON]
            return (amp * np.exp(-((y - 30) ** 2 + (x - 70) ** 2) / 40.0)).astype(np.float32)

        def cell(cx):
            y, x = np.mgrid[0:N_LAT, 0:N_LON]
            return (5.0 * np.exp(-((y - 8) ** 2 + (x - cx) ** 2) / 30.0)).astype(np.float32)

        seq = [frame(0, cell(15) + stau(4.0)), frame(1, cell(25) + stau(14.0)), frame(2, stau(14.0))]
        c = Collect()
        w = winds(10 * PX_MS)
        # Die Entscheidung über das ganze Bild sei negativ ausgefallen.
        with mock.patch.object(av.ai, "fit_motion", return_value=None):
            std = av.build(seq, w, BBOX, c.render, c.put, "https://x/", NOW, RUN)
        self.assertEqual([h["mode"] for h in std["hours"]], ["scalar", "scalar", "last"])
        n = len(c.rendered)
        trial = av.build_local(std, seq, w, BBOX, c.render, c.put, "https://x/")
        self.assertEqual([h["mode"] for h in trial["hours"]], ["advected", "scalar", "last"])
        self.assertEqual(trial["hours"][0]["scope"], "local")
        self.assertEqual(len(c.rendered) - n, 3)
        self.assertEqual(trial["stats"]["advectedLocal"], 1)
        # Originalstunden und unbewegte Stunden sind dieselben Bilder wie im Standard.
        same = lambda m: [f["url"] for f in m["frames"] if f["kind"] == "original" or f["hour"] != std["hours"][0]["t"]]  # noqa: E731
        self.assertEqual(same(trial), same(std))
        self.assertEqual(trial["run"], std["run"])
        self.assertNotEqual(trial["version"], std["version"])
        # Zweiter Durchgang desselben Laufs: nichts wird neu gerechnet.
        n = len(c.rendered)
        again = av.build_local(std, seq, w, BBOX, c.render, c.put, "https://x/", prev=trial)
        self.assertEqual(len(c.rendered), n)
        self.assertEqual([f["url"] for f in again["frames"]], [f["url"] for f in trial["frames"]])

    def test_winds_parse_roundtrip(self):
        n = av.WIND_ROWS * av.WIND_COLS
        locs = [{"hourly": {"time": ["2026-12-10T06:00", "2026-12-10T07:00"],
                            "wind_speed_850hPa": [10, 10], "wind_direction_850hPa": [270, 270],
                            "wind_speed_700hPa": [20, None], "wind_direction_700hPa": [270, None]}} for _ in range(n)]
        w = av.parse_winds(locs)
        self.assertAlmostEqual(w["u"][0][0][0], 0.65 * 10 + 0.35 * 20, places=2)
        self.assertAlmostEqual(w["u"][1][0][0], 10, places=2)
        dx, dy = av.displacement(w, T0, (N_LAT, N_LON), BBOX)
        self.assertGreater(float(dx.mean()), 0)
        self.assertAlmostEqual(float(dy.mean()), 0, places=6)
        self.assertIsNone(av.displacement(w, T0 + timedelta(hours=1), (N_LAT, N_LON), BBOX))
        self.assertIsNone(av.parse_winds(locs[:3]))


if __name__ == "__main__":
    unittest.main()
