"""Tests der räumlich adaptiven Verlagerung (scripts/_advect_local.py, experimentell)."""
import unittest

import numpy as np

import _advect_interp as ai
import _advect_local as al

H, W = 66, 96


def blob(cy, cx, amp=5.0, s=30.0):
    y, x = np.mgrid[0:H, 0:W]
    return amp * np.exp(-((y - cy) ** 2 + (x - cx) ** 2) / s)


def wind(dx_px, dy_px=0.0):
    return np.full((H, W), float(dx_px)), np.full((H, W), float(dy_px))


class LocalMotionTests(unittest.TestCase):
    def test_moving_cell_beside_stationary_rain_moves_alone(self):
        # Stau (ortsfest, schwankende Stärke) im Süden, ziehende Zelle im Norden.
        stau0, stau1 = blob(50, 48, 6.0, 60.0), 1.3 * blob(50, 48, 6.0, 60.0)
        p0, p1 = stau0 + blob(12, 20), stau1 + blob(12, 30)
        dx, dy = wind(10)
        self.assertIsNone(ai.fit_motion(p0, p1, dx, dy) and None)
        m = al.fit_motion_local(p0, p1, dx, dy)
        self.assertIsNotNone(m)
        self.assertGreater(m["weight"][12, 25], 0.6)
        self.assertLess(m["weight"][50, 48], 0.05)
        mid = ai.interpolate(p0, p1, dx, dy, m, 0.5)
        # Zelle liegt zur halben Stunde auf halbem Weg, der Stau bleibt am Ort.
        self.assertEqual(int(np.argmax(mid[12])), 25)
        self.assertAlmostEqual(mid[50, 48], 0.5 * (p0[50, 48] + p1[50, 48]), delta=0.05)

    def test_stationary_rain_never_moves(self):
        p0, p1 = blob(40, 48, 6.0, 300.0), 0.7 * blob(40, 48, 6.0, 300.0)
        self.assertIsNone(al.fit_motion_local(p0, p1, *wind(12)))

    def test_new_rain_downwind_is_not_dragged(self):
        # Neubildung stromab bei bleibendem Niederschlag: kein Zug.
        p0 = blob(30, 30)
        p1 = blob(30, 30) + blob(30, 42)
        self.assertIsNone(al.fit_motion_local(p0, p1, *wind(12)))

    def test_motion_against_the_wind_is_not_followed(self):
        p0, p1 = blob(30, 50), blob(30, 40)
        self.assertIsNone(al.fit_motion_local(p0, p1, *wind(10)))

    def test_frames_never_exceed_the_original_hours(self):
        p0, p1 = blob(12, 20), blob(12, 30)
        got = al.quarter_frames(p0, p1, *wind(10))
        self.assertIsNotNone(got)
        for f in got["frames"]:
            self.assertLessEqual(f.max(), max(p0.max(), p1.max()) + 1e-9)

    def test_no_wind_or_dry_gives_nothing(self):
        self.assertIsNone(al.fit_motion_local(blob(12, 20), blob(12, 30), None, None))
        self.assertIsNone(al.fit_motion_local(np.zeros((H, W)), np.zeros((H, W)), *wind(10)))


if __name__ == "__main__":
    unittest.main()
