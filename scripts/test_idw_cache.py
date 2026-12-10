"""Die gemerkte Nachbarschaftssuche muss exakt dieselben Werte liefern wie die
direkte Rechnung – sie darf nur Zeit sparen, nie die Phase verändern."""
import unittest

import numpy as np

import _phase


def reference(pt_lat, pt_lon, pt_vals, grid_lat, grid_lon, k=6):
    gl = grid_lat.ravel().astype(np.float32)
    go = grid_lon.ravel().astype(np.float32)
    plat = pt_lat.astype(np.float32)
    plon = pt_lon.astype(np.float32)
    coslat = np.float32(np.cos(np.deg2rad(float(np.mean(plat)))))
    out = np.zeros(gl.size, dtype=np.float32)
    k = max(1, min(k, plat.size))
    for i in range(0, gl.size, 2048):
        dy = gl[i:i + 2048, None] - plat[None, :]
        dx = (go[i:i + 2048, None] - plon[None, :]) * coslat
        d2 = dy * dy + dx * dx
        idx = np.argpartition(d2, k - 1, axis=1)[:, :k]
        dk = np.take_along_axis(d2, idx, axis=1)
        w = 1.0 / np.maximum(dk, 1e-8)
        out[i:i + 2048] = (w * pt_vals[idx]).sum(axis=1) / w.sum(axis=1)
    return out.reshape(grid_lat.shape)


class IdwCacheTests(unittest.TestCase):
    def setUp(self):
        _phase._IDW_CACHE.clear()
        rng = np.random.default_rng(7)
        self.rng = rng
        self.lat = rng.uniform(45.5, 48.2, 300)
        self.lon = rng.uniform(5.5, 11.0, 300)
        self.glat, self.glon = np.meshgrid(np.linspace(48.2, 45.5, 90), np.linspace(5.5, 11.0, 130), indexing="ij")

    def test_identical_to_direct_computation_first_and_cached(self):
        for _ in range(3):
            vals = self.rng.normal(2.0, 6.0, 300).astype(np.float32)
            got = _phase.idw_to_grid(self.lat, self.lon, vals, self.glat, self.glon, k=4)
            np.testing.assert_array_equal(got, reference(self.lat, self.lon, vals, self.glat, self.glon, k=4))
        self.assertEqual(len(_phase._IDW_CACHE), 1)

    def test_other_points_or_k_never_reuse_neighbours(self):
        vals = self.rng.normal(0.0, 3.0, 300).astype(np.float32)
        _phase.idw_to_grid(self.lat, self.lon, vals, self.glat, self.glon, k=4)
        ok = vals > 0
        got = _phase.idw_to_grid(self.lat[ok], self.lon[ok], vals[ok], self.glat, self.glon, k=4)
        np.testing.assert_array_equal(got, reference(self.lat[ok], self.lon[ok], vals[ok], self.glat, self.glon, k=4))
        got6 = _phase.idw_to_grid(self.lat, self.lon, vals, self.glat, self.glon, k=6)
        np.testing.assert_array_equal(got6, reference(self.lat, self.lon, vals, self.glat, self.glon, k=6))
        self.assertEqual(len(_phase._IDW_CACHE), 3)

    def test_cache_stays_bounded(self):
        vals = np.ones(300, dtype=np.float32)
        for n in range(_phase._IDW_CACHE_MAX + 4):
            _phase.idw_to_grid(self.lat[: 50 + n], self.lon[: 50 + n], vals[: 50 + n], self.glat, self.glon, k=4)
        self.assertEqual(len(_phase._IDW_CACHE), _phase._IDW_CACHE_MAX)


if __name__ == "__main__":
    unittest.main()
