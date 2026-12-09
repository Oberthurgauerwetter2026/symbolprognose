"""Tests des Originalwind-Abrufs aus ICON-CH1/CH2 (scripts/_ch_winds.py), ohne Netz und ohne eccodes."""
import json
import unittest
from datetime import datetime, timedelta, timezone

import _ch_winds as cw

RUN = datetime(2026, 12, 10, 3, tzinfo=timezone.utc)
RUN_S = "2026-12-10T03:00:00Z"
POINTS = [(48.6, 7.4), (48.6, 8.0), (46.6, 7.4), (46.6, 8.0)]


def hours(*leads):
    return [RUN + timedelta(hours=h) for h in leads]


class PureTests(unittest.TestCase):
    def test_horizon_format(self):
        self.assertEqual(cw.horizon(6), "P0DT06H00M00S")
        self.assertEqual(cw.horizon(30), "P1DT06H00M00S")
        self.assertEqual(cw.horizon(120), "P5DT00H00M00S")

    def test_message_size_needs_a_grib2_header(self):
        head = b"GRIB" + b"\x00\x00\x00\x02" + (2296159).to_bytes(8, "big")
        self.assertEqual(cw.message_size(head), 2296159)
        self.assertIsNone(cw.message_size(b"<?xml version=\"1.0\"?>"))
        self.assertIsNone(cw.message_size(b"GRIB" + b"\x00\x00\x00\x01" + (100).to_bytes(8, "big")))
        self.assertIsNone(cw.message_size(head[:10]))

    def test_one_level_is_one_byte_range(self):
        self.assertEqual(cw.level_range(1, 1000), (0, 999))
        self.assertEqual(cw.level_range(52, 1000), (51000, 51999))
        with self.assertRaises(ValueError):
            cw.level_range(81, 1000)

    def test_only_hours_inside_the_run_are_requested(self):
        got = cw.lead_hours(RUN, [RUN - timedelta(hours=1), *hours(0, 5, 33, 34), RUN + timedelta(minutes=30)], 33)
        self.assertEqual([lead for _, lead in got], [0, 5, 33])

    def test_archive_expiry_reads_the_run_from_the_name(self):
        now = datetime(2026, 12, 10, tzinfo=timezone.utc)
        self.assertTrue(cw.expired(cw.archive_key("icon-ch1", now - timedelta(days=46)), now))
        self.assertFalse(cw.expired(cw.archive_key("icon-ch1", now - timedelta(days=44)), now))
        self.assertFalse(cw.expired("radar/forecast-advect-winds-archive/icon-ch1/unlesbar.json", now))


class CacheTests(unittest.TestCase):
    def test_new_run_never_keeps_winds_of_the_old_run(self):
        old = cw.fresh_cache(None, "icon-ch1", "2026-12-10T00:00:00Z", POINTS)
        old["cells"] = [1, 2, 3, 4]
        old["hours"]["2026-12-10T06"] = {"u": [1] * 4, "v": [0] * 4}
        new = cw.fresh_cache(old, "icon-ch1", RUN_S, POINTS)
        self.assertEqual(new["hours"], {})
        self.assertEqual(new["cells"], [1, 2, 3, 4])  # Gitterzellen hängen nur an den Stützpunkten
        same = cw.fresh_cache(old, "icon-ch1", "2026-12-10T00:00:00Z", POINTS)
        self.assertIn("2026-12-10T06", same["hours"])
        moved = cw.fresh_cache(old, "icon-ch1", RUN_S, POINTS[:3])
        self.assertIsNone(moved["cells"])
        other = cw.fresh_cache(old, "icon-ch2", "2026-12-10T00:00:00Z", POINTS)
        self.assertEqual((other["hours"], other["cells"]), ({}, None))

    def test_update_fetches_only_missing_hours_nearest_first(self):
        cache = cw.fresh_cache(None, "icon-ch1", RUN_S, POINTS)
        cache["hours"][cw.hour_key(RUN + timedelta(hours=2))] = {"u": [0] * 4, "v": [0] * 4}
        asked = []

        def fetch_hour(lead, cells):
            asked.append((lead, tuple(cells)))
            return [lead] * 4, [-lead] * 4

        added = cw.update(cache, cw.lead_hours(RUN, hours(4, 2, 3), 33), lambda: [7, 8, 9, 10], fetch_hour)
        self.assertEqual(added, 2)
        self.assertEqual(asked, [(3, (7, 8, 9, 10)), (4, (7, 8, 9, 10))])
        self.assertEqual(cache["hours"]["2026-12-10T07"], {"u": [4.0] * 4, "v": [-4.0] * 4})

    def test_budget_and_errors_keep_what_was_fetched(self):
        cache = cw.fresh_cache(None, "icon-ch1", RUN_S, POINTS)
        ticks = iter([0, 0, 99, 99])
        added = cw.update(cache, cw.lead_hours(RUN, hours(1, 2, 3), 33), lambda: [1, 2, 3, 4],
                          lambda lead, cells: ([1.0] * 4, [1.0] * 4), budget_s=10, clock=lambda: next(ticks))
        self.assertEqual(added, 1)

        def broken(lead, cells):
            if lead == 3:
                raise RuntimeError("Fläche 51 statt 52")
            return [1.0] * 4, [1.0] * 4

        added = cw.update(cache, cw.lead_hours(RUN, hours(2, 3, 4), 33), lambda: [1, 2, 3, 4], broken)
        self.assertEqual(added, 1)
        self.assertEqual(sorted(cache["hours"]), ["2026-12-10T04", "2026-12-10T05"])

    def test_wrong_number_of_values_is_rejected(self):
        cache = cw.fresh_cache(None, "icon-ch1", RUN_S, POINTS)
        self.assertEqual(cw.update(cache, cw.lead_hours(RUN, hours(1), 33), lambda: [1, 2, 3, 4],
                                   lambda lead, cells: ([1.0] * 3, [1.0] * 3)), 0)
        self.assertEqual(cache["hours"], {})

    def test_as_winds_matches_the_shape_the_test_images_expect(self):
        cache = cw.fresh_cache(None, "icon-ch1", RUN_S, POINTS)
        cache["hours"] = {"2026-12-10T05": {"u": [1, 2, 3, 4], "v": [5, 6, 7, 8]},
                          "2026-12-10T04": {"u": [0, 0, 0, 0], "v": [0, 0, 0, 0]},
                          "2026-12-10T06": {"u": [1, 2], "v": [5, 6]}}
        w = cw.as_winds(cache, 2, 2)
        self.assertEqual(w["times"], ["2026-12-10T04", "2026-12-10T05"])
        self.assertEqual(w["u"][1], [[1, 2], [3, 4]])
        self.assertEqual(w["v"][1], [[5, 6], [7, 8]])
        self.assertIsNone(cw.as_winds({"hours": {}}, 2, 2))


class FakeS3:
    def __init__(self, objects=None):
        self.objects = dict(objects or {})

    def get_object(self, Bucket, Key):
        if Key not in self.objects:
            raise KeyError(Key)
        return {"Body": type("B", (), {"read": lambda _self, k=Key: self.objects[k]})()}

    def put_object(self, Bucket, Key, Body, **_):
        self.objects[Key] = Body

    def delete_object(self, Bucket, Key):
        self.objects.pop(Key, None)

    def get_paginator(self, _name):
        s3 = self
        return type("P", (), {"paginate": lambda _self, Bucket, Prefix: [
            {"Contents": [{"Key": k} for k in list(s3.objects) if k.startswith(Prefix)]}]})()


class LoadTests(unittest.TestCase):
    def test_unconfirmed_run_gets_no_native_wind(self):
        s3 = FakeS3()
        self.assertIsNone(cw.load(s3, "b", "icon-ch1", {"run": RUN_S, "runStatus": "derived"}, POINTS, hours(1), 33))
        self.assertIsNone(cw.load(s3, "b", "icon-ch1", None, POINTS, hours(1), 33))
        self.assertEqual(s3.objects, {})

    def test_cached_hours_need_no_request(self):
        cache = cw.fresh_cache(None, "icon-ch1", RUN_S, POINTS)
        cache["cells"] = [1, 2, 3, 4]
        for h in (1, 2):
            cache["hours"][cw.hour_key(RUN + timedelta(hours=h))] = {"u": [1.0] * 4, "v": [2.0] * 4}
        s3 = FakeS3({cw.cache_key("icon-ch1"): json.dumps(cache).encode()})
        got = cw.load(s3, "b", "icon-ch1", {"run": RUN_S, "runStatus": "confirmed"}, POINTS, hours(1, 2), 33,
                      session=object())  # jede Netzanfrage würde hier scheitern
        self.assertEqual(sorted(got["hours"]), ["2026-12-10T04", "2026-12-10T05"])
        self.assertEqual(list(s3.objects), [cw.cache_key("icon-ch1")])


if __name__ == "__main__":
    unittest.main()
