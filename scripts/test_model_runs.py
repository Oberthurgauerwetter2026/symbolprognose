"""Run identity, shard drift and grid sizing; no live API calls."""
import unittest
from datetime import datetime, timezone

import _model_runs as mr


def loc(times, values, block="hourly"):
    return {block: {"time": times, "precipitation": values}}


def hours(start_h, n):
    return [f"2026-12-09T{h:02d}:00" if h < 24 else f"2026-12-10T{h - 24:02d}:00" for h in range(start_h, start_h + n)]


META00 = {"init": "2026-12-09T00:00:00Z", "availableAt": "2026-12-09T02:10:45Z"}
META03 = {"init": "2026-12-09T03:00:00Z"}


class RunStatusTests(unittest.TestCase):
    def test_confirmed_needs_stable_metadata_and_matching_data_end(self):
        run = mr.resolve_run("icon-ch1", META00, META00, "2026-12-10T09:00:00Z")
        self.assertEqual((run["run"], run["runStatus"]), ("2026-12-09T00:00:00Z", "confirmed"))
        self.assertEqual(run["availableAt"], "2026-12-09T02:10:45Z")

    def test_run_change_during_fetch_is_never_a_run_time(self):
        run = mr.resolve_run("icon-ch1", META00, META03, "2026-12-10T09:00:00Z")
        self.assertIsNone(run["run"])
        self.assertTrue(run["changedDuringFetch"])

    def test_without_metadata_the_time_is_only_derived(self):
        run = mr.resolve_run("icon-ch2", None, None, "2026-12-14T00:00:00Z")
        self.assertEqual((run["run"], run["runStatus"]), ("2026-12-09T00:00:00Z", "derived"))

    def test_metadata_disagreeing_with_data_is_not_confirmed(self):
        # Metadaten nennen 03 UTC, die Daten enden aber wie der 00-UTC-Lauf.
        run = mr.resolve_run("icon-ch1", META03, META03, "2026-12-10T09:00:00Z")
        self.assertEqual((run["run"], run["runStatus"]), ("2026-12-09T00:00:00Z", "derived"))
        self.assertEqual(run["metadataRun"], "2026-12-09T03:00:00Z")

    def test_implausible_data_end_stays_unknown(self):
        # 33 h vor 10:00 wäre 01 UTC — kein ICON-CH1-Lauf.
        run = mr.resolve_run("icon-ch1", None, None, "2026-12-10T10:00:00Z")
        self.assertEqual((run["run"], run["runStatus"]), (None, "unknown"))


class WindowTests(unittest.TestCase):
    def test_absolute_window_replaces_relative_counts(self):
        p = mr.with_window({"minutely_15": "precipitation", "past_minutely_15": 48, "forecast_minutely_15": 132,
                            "hourly": "wind_speed_10m", "past_hours": 12, "forecast_hours": 33}, "icon-ch1", META00)
        self.assertEqual((p["start_minutely_15"], p["end_minutely_15"]), ("2026-12-08T12:00", "2026-12-10T10:00"))
        self.assertEqual((p["start_hour"], p["end_hour"]), ("2026-12-08T12:00", "2026-12-10T10:00"))
        self.assertFalse({"past_minutely_15", "forecast_minutely_15", "past_hours", "forecast_hours"} & set(p))

    def test_without_metadata_request_is_unchanged(self):
        p = {"hourly": "precipitation", "past_hours": 12, "forecast_hours": 120}
        self.assertEqual(mr.with_window(p, "icon-ch2", None), p)


class ShardDriftTests(unittest.TestCase):
    def shard(self, i, end_valid=10, meta=META00, start=0):
        t = hours(start, 12)
        v = [0.1] * end_valid + [None] * (12 - end_valid)
        return {"shard": i, "data": [loc(t, v), loc(t, v)], "meta": {"before": meta, "after": meta}}

    def test_consistent_shards_yield_one_run(self):
        t = [f"2026-12-{9 + (h // 24):02d}T{h % 24:02d}:00" for h in range(0, 34)]
        v = [0.0] * 34
        shards = [{"shard": i, "data": [loc(t, v)], "meta": {"before": META00, "after": META00}} for i in range(3)]
        run = mr.combine_shards("icon-ch1", shards, "hourly")
        self.assertEqual((run["run"], run["runStatus"], run["lastValid"]),
                         ("2026-12-09T00:00:00Z", "confirmed", "2026-12-10T09:00:00Z"))

    def test_shards_ending_at_different_steps_are_mixed_runs(self):
        with self.assertRaisesRegex(ValueError, "mixed model runs"):
            mr.combine_shards("icon-ch1", [self.shard(0, 10), self.shard(1, 7)], "hourly")

    def test_shards_with_shifted_time_axis_abort(self):
        with self.assertRaisesRegex(ValueError, "time axes"):
            mr.combine_shards("icon-ch1", [self.shard(0), self.shard(1, start=1)], "hourly")

    def test_shards_naming_different_runs_abort(self):
        with self.assertRaisesRegex(ValueError, "different model runs"):
            mr.combine_shards("icon-ch1", [self.shard(0), self.shard(1, meta=META03)], "hourly")

    def test_shard_fetched_across_a_run_change_aborts(self):
        s = self.shard(0)
        s["meta"]["after"] = META03
        with self.assertRaisesRegex(ValueError, "across a model-run change"):
            mr.combine_shards("icon-ch1", [s], "hourly")

    def test_points_of_one_shard_ending_differently_abort(self):
        t = hours(0, 12)
        s = {"shard": 0, "data": [loc(t, [0.1] * 10 + [None] * 2)] * 9 + [loc(t, [0.1] * 6 + [None] * 6)]}
        with self.assertRaisesRegex(ValueError, "ends inconsistently"):
            mr.combine_shards("icon-ch1", [s], "hourly")


class CappedEndTests(unittest.TestCase):
    NOW = datetime(2026, 12, 11, 12, 52, tzinfo=timezone.utc)

    def test_images_stop_sixty_hours_from_now_on_a_full_hour(self):
        # Lauf 06 UTC reicht bis +120 h; gezeigt wird nur bis jetzt + 60 h.
        self.assertEqual(mr.capped_end("2026-12-16T06:00", self.NOW, 60), "2026-12-14T00:00:00Z")

    def test_run_ending_earlier_is_not_extended(self):
        self.assertEqual(mr.capped_end("2026-12-13T06:00:00Z", self.NOW, 60), "2026-12-13T06:00:00Z")

    def test_cap_can_be_switched_off_and_unknown_end_stays_unknown(self):
        self.assertEqual(mr.capped_end("2026-12-16T06:00", self.NOW, 0), "2026-12-16T06:00:00Z")
        self.assertIsNone(mr.capped_end(None, self.NOW, 60))


class SettledRunTests(unittest.TestCase):
    NEW = {"init": "2026-12-11T15:00:00Z", "availableAt": "2026-12-11T16:57:04Z"}

    def test_freshly_announced_run_keeps_the_previous_run_pinned(self):
        now = datetime(2026, 12, 11, 17, 0, 35, tzinfo=timezone.utc)
        held = mr.settled_meta("icon-ch1", self.NEW, now, 20)
        self.assertEqual(held, {"init": "2026-12-11T12:00:00Z", "heldBack": "2026-12-11T15:00:00Z"})
        ch2 = mr.settled_meta("icon-ch2", {"init": "2026-12-11T12:00:00Z", "availableAt": "2026-12-11T16:50:00Z"}, now, 20)
        self.assertEqual(ch2["init"], "2026-12-11T06:00:00Z")

    def test_settled_run_is_pinned_unchanged(self):
        now = datetime(2026, 12, 11, 17, 30, 35, tzinfo=timezone.utc)
        self.assertIs(mr.settled_meta("icon-ch1", self.NEW, now, 20), self.NEW)

    def test_without_announcement_time_or_switch_off_nothing_is_held_back(self):
        now = datetime(2026, 12, 11, 17, 0, 35, tzinfo=timezone.utc)
        self.assertIs(mr.settled_meta("icon-ch1", META03, now, 20), META03)
        self.assertIs(mr.settled_meta("icon-ch1", self.NEW, now, 0), self.NEW)
        self.assertIsNone(mr.settled_meta("icon-ch1", None, now, 20))


class GridTests(unittest.TestCase):
    BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}

    def test_native_ch2_grid_respects_shrinking_longitude(self):
        n_lat, n_lon = mr.native_grid_shape(self.BBOX, 2.1)
        self.assertEqual((n_lat, n_lon), (107, 152))
        lat_km, lon_km = mr.grid_spacing_km(self.BBOX, n_lat, n_lon)
        self.assertLessEqual(lat_km, 2.1)
        self.assertLessEqual(lon_km, 2.1)
        # Gleich viele Grad je Achse wären im Osten-Westen zu grob bzw. zu fein.
        self.assertNotAlmostEqual(n_lon / n_lat, 4.2 / 2.0, places=1)

    def test_previous_sparse_grid_was_far_from_native(self):
        lat_km, lon_km = mr.grid_spacing_km(self.BBOX, 22, 36)
        self.assertGreater(lat_km, 10)
        self.assertGreater(lon_km, 8.5)


if __name__ == "__main__":
    unittest.main()
