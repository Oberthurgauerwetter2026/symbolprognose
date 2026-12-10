import unittest
import numpy as np

from _flow import advect
from _nowcast_guided import guided, model_factor, stationary_part


class NowcastGuidedTest(unittest.TestCase):
    def test_persistent_rain_stays_and_moving_cell_moves(self):
        frames = []
        for k in range(3):  # 30, 15, 0 Minuten vor der Messung
            f = np.zeros((60, 120)); f[20:40, 20:40] = 2.0          # Stauregen, ortsfest
            f[10:15, 50 + 10 * k:55 + 10 * k] = 4.0                 # Zelle zieht nach Osten
            frames.append(f)
        cur = frames[-1]
        stat = stationary_part(cur, frames[:-1])
        self.assertTrue(np.allclose(stat[20:40, 20:40], 2.0))
        self.assertEqual(float(stat[10:15].sum()), 0.0)
        u = np.full(cur.shape, 10 / 15.0); v = np.zeros(cur.shape)
        out = guided(stat, advect(cur - stat, u, v, 15), None, None)
        self.assertTrue(np.allclose(out[25:35, 25:35], 2.0))          # steht
        self.assertAlmostEqual(float(out[12, 82]), 4.0, places=5)     # 10 px weiter
        self.assertAlmostEqual(float(out[12, 72]), 0.0, places=5)

    def test_missing_measurement_counts_as_dry_not_stationary(self):
        cur = np.full((8, 8), 1.0); old = np.full((8, 8), np.nan)
        self.assertEqual(float(stationary_part(cur, [old]).sum()), 0.0)

    def test_model_factor_is_neutral_bounded_and_never_creates_rain(self):
        m = np.full((80, 80), 1.0)
        self.assertTrue(np.allclose(model_factor(m, m), 1.0))
        self.assertIsNone(model_factor(None, m))
        grow = model_factor(m, m * 100)
        self.assertLessEqual(float(grow.max()), 3 ** 0.5 + 1e-9)
        decay = model_factor(m, m * 0)
        self.assertGreaterEqual(float(decay.min()), (1 / 3) ** 0.5 - 1e-9)
        radar = np.zeros((80, 80)); radar[10:20, 10:20] = 1.0
        out = guided(np.zeros_like(radar), radar, None, grow)
        self.assertEqual(float(out[radar == 0].sum()), 0.0)

    def test_dry_model_does_not_swing_the_factor(self):
        a = np.full((80, 80), 0.01); b = np.full((80, 80), 0.03)
        self.assertLess(float(model_factor(a, b).max()), 1.1)


class SpeedFactorTest(unittest.TestCase):
    def _cell(self, x):
        a = np.zeros((40, 80))
        a[15:25, x:x + 10] = 2.0
        return a

    def test_stationary_rain_stops_the_vector(self):
        from _nowcast_guided import choose_speed_factor
        old = self._cell(30)
        # Der Vektor behauptet 20 Pixel Verlagerung, gemessen blieb die Zelle stehen.
        factor, errors = choose_speed_factor(lambda f: np.roll(old, int(round(20 * f)), axis=1), self._cell(30))
        self.assertEqual(factor, 0.0)
        self.assertLess(errors[0.0], errors[1.0])

    def test_moving_rain_keeps_the_full_vector(self):
        from _nowcast_guided import choose_speed_factor
        old = self._cell(30)
        factor, _ = choose_speed_factor(lambda f: np.roll(old, int(round(20 * f)), axis=1), self._cell(50))
        self.assertEqual(factor, 1.0)

    def test_half_speed_is_found(self):
        from _nowcast_guided import choose_speed_factor
        old = self._cell(30)
        factor, _ = choose_speed_factor(lambda f: np.roll(old, int(round(20 * f)), axis=1), self._cell(40))
        self.assertEqual(factor, 0.5)

    def test_dry_field_and_ties_keep_the_full_vector(self):
        from _nowcast_guided import choose_speed_factor
        self.assertEqual(choose_speed_factor(lambda f: np.zeros((40, 80)), np.zeros((40, 80))), (1.0, {}))
        even = np.full((40, 80), 1.0)
        self.assertEqual(choose_speed_factor(lambda f: even, even)[0], 1.0)


if __name__ == "__main__":
    unittest.main()
