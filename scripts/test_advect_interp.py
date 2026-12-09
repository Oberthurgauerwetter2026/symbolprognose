"""Tests der experimentellen Advektions-Zwischenbilder (scripts/_advect_interp.py)."""
import unittest

import numpy as np

import _advect_interp as ai

BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}
SHAPE = (100, 210)


def blob(cy, cx, amp=5.0, r=8.0):
    y, x = np.mgrid[0:SHAPE[0], 0:SHAPE[1]]
    return amp * np.exp(-((y - cy) ** 2 + (x - cx) ** 2) / (2 * r * r))


def const_disp(px_x, px_y):
    return np.full(SHAPE, float(px_x)), np.full(SHAPE, float(px_y))


def centroid(f):
    y, x = np.mgrid[0:SHAPE[0], 0:SHAPE[1]]
    return (f * y).sum() / f.sum(), (f * x).sum() / f.sum()


class AdvectInterpTest(unittest.TestCase):
    def test_west_wind_points_east(self):
        u, v = ai.wind_uv(10, 270)
        self.assertAlmostEqual(float(u), 10, places=6)
        self.assertAlmostEqual(float(v), 0, places=6)
        dx, dy = ai.displacement_px(np.full((3, 4), 10.0), np.zeros((3, 4)), SHAPE, BBOX)
        self.assertTrue((dx > 0).all())
        self.assertTrue(np.allclose(dy, 0))
        # 10 m/s = 36 km/h; ein Pixel ist hier rund 1,5 km breit.
        self.assertAlmostEqual(float(dx[0, 0]), 36_000 / (4.2 / 210 * 111_320 * np.cos(np.deg2rad(47.6))), places=3)

    def test_south_wind_moves_north(self):
        u, v = ai.wind_uv(10, 180)
        dx, dy = ai.displacement_px(np.full((2, 2), float(u)), np.full((2, 2), float(v)), SHAPE, BBOX)
        self.assertTrue((dy < 0).all())  # Zeile 0 = Norden

    def test_missing_wind_gives_no_motion(self):
        self.assertIsNone(ai.displacement_px(np.full((2, 2), np.nan), np.zeros((2, 2)), SHAPE, BBOX))
        self.assertIsNone(ai.fit_motion(blob(50, 60), blob(50, 90), None, None))

    def test_moving_cell_travels_instead_of_fading(self):
        p0, p1 = blob(50, 60), blob(50, 100)
        dx, dy = const_disp(40, 0)
        res = ai.quarter_frames(p0, p1, dx, dy)
        self.assertIsNotNone(res)
        self.assertEqual(res["motion"]["alpha"], 1.0)
        mid = res["frames"][1]
        self.assertAlmostEqual(centroid(mid)[1], 80, delta=1.0)
        # Ein Kern, nicht zwei halbe: Maximum bleibt erhalten.
        self.assertGreater(mid.max(), 0.9 * p0.max())
        cross = 0.5 * (p0 + p1)
        self.assertLess(cross.max(), 0.6 * p0.max())

    def test_endpoints_are_exact_originals(self):
        p0, p1 = blob(50, 60), blob(50, 100)
        dx, dy = const_disp(40, 0)
        m = ai.fit_motion(p0, p1, dx, dy)
        self.assertTrue(np.array_equal(ai.interpolate(p0, p1, dx, dy, m, 0.0), p0))
        self.assertTrue(np.array_equal(ai.interpolate(p0, p1, dx, dy, m, 1.0), p1))

    def test_never_more_rain_than_originals(self):
        p0, p1 = blob(50, 60, amp=4), blob(45, 95, amp=9)
        dx, dy = const_disp(35, -5)
        res = ai.quarter_frames(p0, p1, dx, dy)
        self.assertIsNotNone(res)
        for f in res["frames"]:
            self.assertLessEqual(f.max(), max(p0.max(), p1.max()) + 1e-9)
            self.assertGreaterEqual(f.min(), 0)

    def test_stationary_orographic_rain_stays_put(self):
        # Ortsfester Stau, der nur stärker wird, trotz kräftigem Wind.
        p0, p1 = blob(70, 120, amp=3), blob(70, 120, amp=5)
        dx, dy = const_disp(40, 0)
        self.assertIsNone(ai.quarter_frames(p0, p1, dx, dy))

    def test_mixed_scene_moves_cell_but_keeps_stau(self):
        stau0, stau1 = blob(80, 160, amp=4, r=10), blob(80, 160, amp=4.5, r=10)
        p0 = blob(25, 40, amp=6) + stau0
        p1 = blob(25, 80, amp=6) + stau1
        dx, dy = const_disp(40, 0)
        res = ai.quarter_frames(p0, p1, dx, dy)
        self.assertIsNotNone(res)
        mid = res["frames"][1]
        w = res["motion"]["weight"]
        self.assertGreater(w[25, 60], 0.8)
        self.assertLess(w[80, 160], 0.2)
        # Der Stau-Kern steht weiterhin an seinem Ort.
        sub = mid[60:100, 130:190]
        iy, ix = np.unravel_index(np.argmax(sub), sub.shape)
        self.assertLessEqual(abs(iy + 60 - 80), 2)
        self.assertLessEqual(abs(ix + 130 - 160), 2)

    def test_wind_against_the_model_evolution_falls_back(self):
        # Wind sagt Osten, das Modellfeld zieht nach Westen → keine Zwischenbilder.
        p0, p1 = blob(50, 120), blob(50, 80)
        dx, dy = const_disp(40, 0)
        self.assertIsNone(ai.quarter_frames(p0, p1, dx, dy))

    def test_dry_scene_falls_back(self):
        z = np.zeros(SHAPE)
        dx, dy = const_disp(40, 0)
        self.assertIsNone(ai.quarter_frames(z, z, dx, dy))

    def test_new_formation_fades_in_without_ghost_upstream(self):
        # P0 trocken, P1 mit neuer Zelle: Zwischenbild darf nur schwächer sein.
        p0 = blob(25, 40, amp=6)
        p1 = blob(25, 80, amp=6) + blob(70, 150, amp=5)
        dx, dy = const_disp(40, 0)
        res = ai.quarter_frames(p0, p1, dx, dy)
        self.assertIsNotNone(res)
        q = res["frames"][0]
        self.assertLess(q[55:85, 100:170].max(), 0.4 * 5)


if __name__ == "__main__":
    unittest.main()
