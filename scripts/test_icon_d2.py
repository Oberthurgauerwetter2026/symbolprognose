import unittest
from datetime import datetime, timedelta, timezone

import numpy as np

import _icon_d2 as d2
from ingest_icon_d2 import radar_manifest

UTC = timezone.utc
RUN = datetime(2026, 12, 10, 18, tzinfo=UTC)


def listing(steps):
    return " ".join(f'<a href="{d2.step_name(s)}">' for s in steps)


class IconD2Test(unittest.TestCase):
    def test_step_names_and_urls(self):
        self.assertEqual(d2.step_name(0), "PT000H00M.grib2")
        self.assertEqual(d2.step_name(75), "PT001H15M.grib2")
        self.assertEqual(d2.step_name(2880), "PT048H00M.grib2")
        self.assertTrue(d2.file_url("TOT_PREC", RUN, 15).endswith("/TOT_PREC/r/2026-12-10T18%3A00/s/PT000H15M.grib2"))

    def test_runs_newest_first(self):
        runs = d2.parse_runs('<a href="2026-12-10T15%3A00/">x</a> <a href="2026-12-10T18:00/">y</a>')
        self.assertEqual(runs, [RUN, RUN - timedelta(hours=3)])

    def test_only_complete_run_is_used(self):
        full = listing(d2.precip_steps())
        hourly = listing(d2.hourly_steps())
        self.assertTrue(d2.run_complete(full, hourly))
        self.assertFalse(d2.run_complete(listing(d2.precip_steps()[:-1]), hourly))
        self.assertFalse(d2.run_complete(full, listing(d2.hourly_steps()[:-1])))
        older = RUN - timedelta(hours=3)
        now = RUN + timedelta(hours=1)
        # Neuester Lauf noch unvollständig → der vorherige vollständige gilt.
        self.assertEqual(d2.pick_run([RUN, older], lambda r: r == older, now), older)
        # Zu alter Lauf wird nie als aktuelle Prognose gezeigt.
        self.assertIsNone(d2.pick_run([older], lambda r: True, older + timedelta(hours=13)))

    def test_accumulation_to_mm_per_hour(self):
        acc = np.array([[0.0, 0.0], [0.25, 0.0], [0.75, 0.1], [0.74, 0.1]])
        rate = d2.rates_mmh(acc)
        np.testing.assert_allclose(rate, [[1.0, 0.0], [2.0, 0.4], [0.0, 0.0]], atol=1e-6)
        # Vier Viertelstunden ergeben wieder die Stundensumme.
        hour = np.array([[0.0], [0.3], [0.5], [1.1], [1.2]])
        self.assertAlmostEqual(float(d2.rates_mmh(hour).sum() / 4), 1.2, places=5)

    def test_hourly_fields_interpolated_in_place(self):
        h = np.array([[0.0, 10.0], [4.0, 10.0]])
        np.testing.assert_allclose(d2.interp_hourly(h, 15), [1.0, 10.0])
        np.testing.assert_allclose(d2.interp_hourly(h, 60), [4.0, 10.0])
        np.testing.assert_allclose(d2.interp_hourly(h, 600), [4.0, 10.0])

    def test_nearest_cell_without_averaging(self):
        cell_lat = np.array([47.0, 47.0, 48.0, 48.0, 60.0])
        cell_lon = np.array([8.0, 9.0, 8.0, 9.0, 8.0])
        idx = d2.nearest_cells(cell_lat, cell_lon, [47.1, 47.9], [8.1, 8.9])
        self.assertEqual(idx.tolist(), [0, 1, 2, 3])

    def test_reuse_only_same_run_beyond_nine_hours(self):
        now = RUN + timedelta(hours=2)
        near = {"t": d2.iso(now + timedelta(hours=3)), "url": "a"}
        far = {"t": d2.iso(now + timedelta(hours=10)), "url": "b"}
        prev = {"version": "v", "run": d2.iso(RUN), "frames": [near, far]}
        self.assertEqual(list(d2.reusable_frames(prev, d2.iso(RUN), "v", now)), [far["t"]])
        self.assertEqual(d2.reusable_frames(prev, d2.iso(RUN - timedelta(hours=3)), "v", now), {})
        self.assertEqual(d2.reusable_frames(prev, d2.iso(RUN), "w", now), {})

    def test_standard_manifest_has_only_d2_and_full_48_hour_run(self):
        end = d2.iso(RUN + timedelta(hours=48))
        frames = [{"t": d2.iso(RUN + timedelta(minutes=15 * k)), "url": f"png-{k}"}
                  for k in range(1, 193)]
        manifest = {"frames": frames, "runEnd": end, "run": d2.iso(RUN), "generatedAt": d2.iso(RUN)}
        out = radar_manifest(manifest, {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6})
        self.assertEqual(out["bbox"], {"minLat": 46.6, "maxLat": 48.6, "minLon": 7.4, "maxLon": 11.6})
        self.assertEqual(out["horizon"]["end"], end)
        self.assertEqual(set(out["models"]), {"icon-d2"})
        self.assertEqual({f["source"] for f in out["frames"]}, {"icon-d2"})
        self.assertEqual(out["frames"][-1]["precipUrl"], "png-192")
        with self.assertRaises(ValueError):
            radar_manifest({**manifest, "frames": frames[:-1]}, {})
        with self.assertRaises(ValueError):
            radar_manifest({**manifest, "frames": frames[:10] + frames[11:]}, {})

    def test_gapless(self):
        f = [{"t": d2.iso(RUN + timedelta(minutes=15 * k))} for k in range(4)]
        self.assertTrue(d2.gapless(f))
        self.assertFalse(d2.gapless(f[:2] + f[3:]))


if __name__ == "__main__":
    unittest.main()
