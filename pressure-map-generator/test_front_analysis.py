import unittest

import numpy as np

import front_analysis as fa

COLS, ROWS, WEST, NORTH, STEP = 57, 33, -25.0, 70.0, 1.25


def grids(u, amplitude=7.0, elevation=None, earlier=True, shift=0.0):
    """Warm air east of 10 degrees east, cold air to the west, boundary north-south."""
    lon = WEST + STEP * np.arange(COLS)

    def fields(offset):
        t = np.tile(2 + amplitude * np.tanh((lon - 10 - offset) / 4), (ROWS, 1))
        wrap = lambda a: {"values": a.ravel().tolist(), "cols": COLS, "rows": ROWS}
        return {"t850": wrap(t), "rh850": wrap(np.full_like(t, 70.0)),
                "u850": wrap(np.full_like(t, float(u))), "v850": wrap(np.zeros_like(t))}

    g = {**fields(0.0), "west": WEST, "north": NORTH, "step": STEP}
    if earlier:
        g["earlier"] = fields(shift)
    if elevation is not None:
        g["elevation"] = {"values": [elevation] * (COLS * ROWS), "cols": COLS, "rows": ROWS}
    return g


def fronts(g, **options):
    return fa.analyse(g, options)[0]["features"]


def mean_lon(f):
    return float(np.mean([p[0] for p in f["geometry"]["coordinates"]]))


def goes_north(f):
    c = f["geometry"]["coordinates"]
    return c[-1][1] > c[0][1]


class ThetaW(unittest.TestCase):
    def test_rises_with_temperature_and_moisture(self):
        self.assertGreater(fa.theta_w(10, 80), fa.theta_w(0, 80))
        self.assertGreater(fa.theta_w(10, 90), fa.theta_w(10, 30))

    def test_saturated_air_at_1000_hpa_keeps_its_temperature(self):
        self.assertAlmostEqual(float(fa.theta_w(15, 100, 1000.0)), 288.15, delta=0.3)

    def test_smoothing_scales_with_the_grid(self):
        self.assertEqual(fa.nsmooth_for(0.75), 8)
        self.assertEqual(fa.nsmooth_for(1.25), 3)


class Detection(unittest.TestCase):
    def test_westerly_wind_gives_one_cold_front_on_the_warm_edge(self):
        found = fronts(grids(12))
        self.assertEqual([f["properties"]["type"] for f in found], ["cold"])
        f = found[0]
        self.assertTrue(10 < mean_lon(f) < 18, mean_lon(f))
        # Symbols point east, into the warm air: right of a northbound line.
        self.assertEqual(f["properties"]["side"], -1 if goes_north(f) else 1)
        self.assertGreater(f["properties"]["length_km"], 3000)

    def test_easterly_wind_gives_a_warm_front_pointing_west(self):
        found = fronts(grids(-12))
        self.assertEqual([f["properties"]["type"] for f in found], ["warm"])
        self.assertEqual(found[0]["properties"]["side"], 1 if goes_north(found[0]) else -1)

    def test_no_wind_across_the_boundary_is_stationary(self):
        self.assertEqual([f["properties"]["type"] for f in fronts(grids(0))], ["stationary"])

    def test_uniform_air_has_no_front(self):
        self.assertEqual(fronts(grids(12, amplitude=0.0)), [])

    def test_weak_contrast_below_the_reference_thresholds_is_no_front(self):
        self.assertEqual(fronts(grids(12, amplitude=1.0)), [])

    def test_front_that_did_not_exist_three_hours_earlier_is_dropped(self):
        self.assertEqual(len(fronts(grids(12, shift=-3.0))), 1)
        self.assertEqual(fronts(grids(12, shift=-25.0)), [])

    def test_missing_earlier_fields_keep_the_analysis(self):
        self.assertEqual(len(fronts(grids(12, earlier=False))), 1)

    def test_front_continues_across_terrain_above_850_hpa(self):
        g = grids(12)
        elev = np.zeros((ROWS, COLS))
        elev[14:18, :] = 2500.0
        g["elevation"] = {"values": elev.ravel().tolist(), "cols": COLS, "rows": ROWS}
        found = fronts(g)
        self.assertEqual(len(found), 1)
        self.assertGreater(found[0]["properties"]["length_km"], 3000)


class Lines(unittest.TestCase):
    def setUp(self):
        self.opts = dict(fa.DEFAULTS, minlength=250.0)
        y = np.arange(40.0, 60.01, 0.5)
        self.x, self.y = np.zeros_like(y), y

    def sample(self, weak):
        def tfp(x, y):
            out = np.full(len(x), -5e-11)
            out[weak] = 0.0
            return out
        const = lambda v: (lambda x, y: np.full(len(x), v))
        return {"tfp": tfp, "maggrad": const(2e-5), "frspeed": const(-5.0),
                "dtdx": const(1e-5), "dtdy": const(0.0)}

    def test_break_within_the_search_radius_is_bridged(self):
        found, _ = fa.extract_fronts([(self.x, self.y)], self.sample(slice(20, 22)), self.opts)
        self.assertEqual(len(found), 1)
        self.assertEqual(len(found[0]["x"]), len(self.x))

    def test_break_beyond_the_search_radius_splits_the_line(self):
        found, rejected = fa.extract_fronts([(self.x, self.y)], self.sample(slice(17, 24)), self.opts)
        self.assertEqual(len(found), 2)
        self.assertTrue(any(r["reason"] == "schwach" for r in rejected))

    def test_short_line_is_dropped(self):
        found, rejected = fa.extract_fronts([(self.x[:4], self.y[:4])], self.sample(slice(0, 0)), self.opts)
        self.assertEqual(found, [])
        self.assertEqual(rejected[0]["reason"], "kurz")

    def test_hooked_end_is_cut(self):
        x = np.concatenate([np.zeros(21), np.arange(0.5, 3.01, 0.5)])
        y = np.concatenate([np.arange(40.0, 50.01, 0.5), np.full(6, 50.0)])
        lo, hi = fa.trim_hooks(x, y, 150.0, 60.0)
        self.assertEqual(lo, 0)
        self.assertLessEqual(x[hi], 1.0)
        self.assertGreaterEqual(y[hi], 47.0)

    def test_short_stretch_takes_the_type_of_its_longer_neighbour(self):
        types = ["cold", "cold", "cold", "warm", "cold", "cold"]
        self.assertEqual(fa.merge_short_runs(types, [0, 200, 400, 600, 700, 900], 280), ["cold"] * 6)

    def test_weaker_parallel_line_is_dropped(self):
        strong = {"x": self.x, "y": self.y, "maggrad": np.full(len(self.y), 3e-5)}
        weak = {"x": self.x + 1.5, "y": self.y, "maggrad": np.full(len(self.y), 1e-5)}
        far = {"x": self.x + 15, "y": self.y, "maggrad": np.full(len(self.y), 1e-5)}
        kept, dropped = fa.drop_duplicates([weak, strong, far], fa.DEFAULTS)
        self.assertEqual([k is strong or k is far for k in kept], [True, True])
        self.assertIs(dropped[0], weak)


if __name__ == "__main__":
    unittest.main()
