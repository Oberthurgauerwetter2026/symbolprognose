"""Regression tests for safe forecast publication; no live API calls."""
import json
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import ingest_openmeteo as ingest


class FakeS3:
    def __init__(self):
        self.objects = {}
        self.events = []
        self.fail_manifest = False

    def put_object(self, Bucket, Key, Body, **kwargs):
        self.events.append(("put", Key))
        if self.fail_manifest and Key == "radar/forecast-frames.json":
            raise RuntimeError("R2 temporarily unavailable")
        self.objects[Key] = {"Body": Body, "LastModified": datetime.now(timezone.utc)}

    def head_object(self, Bucket, Key):
        if Key not in self.objects:
            raise RuntimeError("Object not found")
        self.events.append(("head", Key))
        return {"ContentLength": len(self.objects[Key]["Body"])}

    def get_paginator(self, name):
        return self

    def paginate(self, Bucket, Prefix):
        yield {"Contents": [{"Key": k, "LastModified": v["LastModified"]}
                            for k, v in self.objects.items() if k.startswith(Prefix)]}

    def delete_object(self, Bucket, Key):
        self.events.append(("delete", Key))
        del self.objects[Key]


class ForecastPublicationTests(unittest.TestCase):
    def setUp(self):
        self.s3 = FakeS3()
        self.old_key = "radar/forecast/old.png"
        self.s3.objects[self.old_key] = {
            "Body": b"old precipitation", "LastModified": datetime.now(timezone.utc) - timedelta(hours=7)}
        self.s3.objects["radar/forecast-frames.json"] = {"Body": b"old manifest"}
        self.frames = []
        start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        for h in range(49):
            t = start + timedelta(hours=h)
            key = ingest.forecast_png_key(t.strftime("%Y%m%dT%H%M"), b"new precipitation")
            self.s3.put_object(Bucket="weather", Key=key, Body=b"new precipitation")
            self.frames.append({"t": t.isoformat().replace("+00:00", "Z"),
                                "precipUrl": "https://weather.test/" + key})
        self.s3.events.clear()

    def test_content_change_gets_new_url_for_same_time(self):
        self.assertNotEqual(ingest.forecast_png_key("20261022T1200", b"wet"),
                            ingest.forecast_png_key("20261022T1200", b"dry"))
        self.assertEqual(ingest.forecast_png_key("20261022T1200", b"wet"),
                         ingest.forecast_png_key("20261022T1200", b"wet"))

    def test_cleanup_only_after_successful_manifest_and_keeps_recent_images(self):
        recent = "radar/forecast/recent.png"
        self.s3.put_object(Bucket="weather", Key=recent, Body=b"recent")
        ingest.write_forecast_manifest(self.s3, "weather", self.frames)
        self.assertNotIn(self.old_key, self.s3.objects)
        self.assertIn(recent, self.s3.objects)
        manifest_index = self.s3.events.index(("put", "radar/forecast-frames.json"))
        self.assertGreater(self.s3.events.index(("delete", self.old_key)), manifest_index)
        self.assertEqual(len(json.loads(self.s3.objects["radar/forecast-frames.json"]["Body"])["frames"]), 49)
        for frame in self.frames:
            self.assertIn(frame["precipUrl"].split("weather.test/")[1], self.s3.objects)

    def test_failed_manifest_keeps_old_manifest_and_images(self):
        self.s3.fail_manifest = True
        with self.assertRaises(RuntimeError):
            ingest.write_forecast_manifest(self.s3, "weather", self.frames)
        self.assertEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")
        self.assertIn(self.old_key, self.s3.objects)

    def test_missing_png_prevents_publication_and_cleanup(self):
        del self.s3.objects[self.frames[20]["precipUrl"].split("weather.test/")[1]]
        with self.assertRaises(RuntimeError):
            ingest.write_forecast_manifest(self.s3, "weather", self.frames)
        self.assertEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")
        self.assertIn(self.old_key, self.s3.objects)

    def test_short_horizon_keeps_previous_forecast(self):
        with self.assertRaises(ValueError):
            ingest.write_forecast_manifest(self.s3, "weather", self.frames[:24])
        self.assertEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")

    def test_timeline_gap_keeps_previous_forecast(self):
        with self.assertRaises(ValueError):
            ingest.write_forecast_manifest(self.s3, "weather", self.frames[:20] + self.frames[22:])
        self.assertIn(self.old_key, self.s3.objects)

    def test_batch_pause_precedes_next_request(self):
        events = []
        with patch.dict(ingest.os.environ, {"FETCH_WORKERS": "1", "BATCH_SLEEP_S": "12"}), \
             patch.object(ingest, "fetch", side_effect=lambda *a, **k: events.append("fetch") or [{}]), \
             patch.object(ingest.time, "sleep", side_effect=lambda seconds: events.append(seconds)):
            ingest.chunk_fetch("test", {}, [(47, 9)] * 3, 1)
        self.assertEqual(events, ["fetch", 12.0, "fetch", 12.0, "fetch"])


class ModelRunPublicationTests(ForecastPublicationTests):
    """Horizont, Modellabschnitte und Transparenz-Block des Manifests."""

    def labelled(self, ch1_hours=20):
        return [{**f, "source": "icon-ch1" if i < ch1_hours else "icon-ch2"}
                for i, f in enumerate(self.frames)]

    def test_forecast_must_end_at_last_valid_model_step(self):
        frames = self.labelled()
        with self.assertRaises(ValueError):
            ingest.write_forecast_manifest(self.s3, "weather", frames[:-1], end_iso=frames[-1]["t"])
        self.assertEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")
        ingest.write_forecast_manifest(self.s3, "weather", frames, end_iso=frames[-1]["t"])
        self.assertNotEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")

    def test_duplicate_time_step_keeps_previous_forecast(self):
        frames = self.labelled()
        with self.assertRaises(ValueError):
            ingest.write_forecast_manifest(self.s3, "weather", frames + [frames[30]])
        self.assertEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")

    def test_models_never_interleave_within_the_timeline(self):
        frames = self.labelled()
        frames[35] = {**frames[35], "source": "icon-ch1"}
        with self.assertRaises(ValueError):
            ingest.write_forecast_manifest(self.s3, "weather", frames)
        self.assertEqual(self.s3.objects["radar/forecast-frames.json"]["Body"], b"old manifest")

    def test_manifest_names_model_run_status_and_horizon_per_segment(self):
        frames = self.labelled()
        now = datetime.now(timezone.utc)
        runs = {
            "icon-ch1": {"model": "icon-ch1", "name": "ICON-CH1", "run": "2026-12-09T03:00:00Z",
                         "runStatus": "confirmed", "lastValid": frames[19]["t"]},
            "icon-ch2": {"model": "icon-ch2", "name": "ICON-CH2", "run": "2026-12-09T00:00:00Z",
                         "runStatus": "derived", "lastValid": frames[-1]["t"]},
        }
        meta = ingest.forecast_metadata(frames, runs, {"icon-ch2": {"grid": [107, 152], "gridKm": [2.1, 2.07]}},
                                        {"name": "ICON-D2", "run": None, "runStatus": "unknown", "used": False}, now)
        ingest.write_forecast_manifest(self.s3, "weather", frames, meta=meta, end_iso=frames[-1]["t"])
        body = json.loads(self.s3.objects["radar/forecast-frames.json"]["Body"])
        ch1, ch2 = body["models"]["icon-ch1"], body["models"]["icon-ch2"]
        self.assertEqual((ch1["run"], ch1["runStatus"], ch1["frames"]), ("2026-12-09T03:00:00Z", "confirmed", 20))
        self.assertEqual((ch2["run"], ch2["runStatus"], ch2["frames"]), ("2026-12-09T00:00:00Z", "derived", 29))
        self.assertEqual((ch1["lastFrame"], ch2["firstFrame"]), (frames[19]["t"], frames[20]["t"]))
        self.assertEqual(ch2["gridKm"], [2.1, 2.07])
        self.assertEqual(body["models"]["icon-d2"]["runStatus"], "unknown")
        self.assertEqual(body["horizon"]["end"], ingest.mr.iso(ingest.mr.parse(frames[-1]["t"])))
        self.assertEqual(body["validation"]["status"], "ok")
        self.assertEqual(body["validation"]["checks"]["seam"], {"ch1End": frames[19]["t"], "ch2Start": frames[20]["t"]})
        self.assertEqual([f["source"] for f in body["frames"]], ["icon-ch1"] * 20 + ["icon-ch2"] * 29)

    def test_unknown_run_is_published_as_unknown_not_guessed(self):
        meta = ingest.forecast_metadata(self.labelled(), {}, {}, None, datetime.now(timezone.utc))
        self.assertEqual((meta["models"]["icon-ch1"]["run"], meta["models"]["icon-ch1"]["runStatus"]), (None, "unknown"))


class HourlySegmentTests(unittest.TestCase):
    """ICON-CH2-Abschnitt: reicht bis zum letzten gültigen Schritt, schliesst
    lückenlos an ICON-CH1 an und rendert unveränderte Bilder nicht neu."""

    def setUp(self):
        self.s3 = FakeS3()
        self.now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        self.times = [self.now + timedelta(hours=h) for h in range(-2, 30)]
        self.valid_until = self.now + timedelta(hours=24)
        t_axis = [t.strftime("%Y-%m-%dT%H:%M") for t in self.times]
        vals = [1.0 if t <= self.valid_until else None for t in self.times]
        temp = [5.0 if t <= self.valid_until else None for t in self.times]
        self.lats, self.lons = [46.6, 47.6, 48.6], [7.4, 9.5, 11.6]
        self.locs = [{"elevation": 400.0, "hourly": {
            "time": t_axis, "precipitation": vals, "snowfall": [0.0 if v else None for v in vals],
            "temperature_2m": temp, "dew_point_2m": temp, "freezing_level_height": [2500.0 if v else None for v in vals],
        }} for _ in range(9)]
        self.after = (self.now + timedelta(hours=12)).strftime("%Y-%m-%dT%H:%M:00Z")
        self.end = self.valid_until.strftime("%Y-%m-%dT%H:%M:00Z")

    def render(self, **kwargs):
        with patch.object(ingest, "_render_frame_png", side_effect=lambda *a, **k: repr(k["frame_time"]).encode()) as png, \
             patch("_measured_phase.forecast_context", return_value=None):
            frames = ingest.rasterize_forecast_hourly_pngs(
                self.s3, "weather", "https://weather.test", self.lats, self.lons, self.locs,
                self.after, end_iso=self.end, **kwargs)
        return frames, png.call_count

    def test_segment_starts_after_ch1_and_ends_at_last_valid_step(self):
        frames, rendered = self.render()
        self.assertEqual(frames[0]["t"], (self.now + timedelta(hours=13)).strftime("%Y-%m-%dT%H:%M:00Z"))
        self.assertEqual(frames[-1]["t"], self.end)
        self.assertEqual((len(frames), rendered), (12, 12))
        self.assertEqual({f["source"] for f in frames}, {"icon-ch2"})
        # Keine Lücke, kein doppelter Zeitschritt.
        stamps = [ingest.mr.parse(f["t"]) for f in frames]
        self.assertTrue(all(b - a == timedelta(hours=1) for a, b in zip(stamps, stamps[1:])))

    def test_null_tail_beyond_the_run_is_never_drawn_as_dry(self):
        frames, _ = self.render()
        self.assertFalse(any(ingest.mr.parse(f["t"]) > self.valid_until for f in frames))

    def test_unchanged_images_of_the_same_run_are_reused_not_rerendered(self):
        frames, _ = self.render()
        again, rendered = self.render(reuse={f["t"]: f for f in frames})
        self.assertEqual(rendered, 0)
        self.assertEqual(again, frames)

    def test_reuse_never_covers_the_measurement_corrected_first_hours(self):
        self.after = self.now.strftime("%Y-%m-%dT%H:%M:00Z")
        frames, _ = self.render()
        again, rendered = self.render(reuse={f["t"]: f for f in frames})
        # Stunden +1 … +9 hängen von Messung und Radarabgleich ab → neu gerendert.
        self.assertEqual(rendered, 9)
        self.assertEqual(len(again), 24)

    def test_reused_entry_with_missing_image_is_rendered_again(self):
        frames, _ = self.render()
        gone = frames[5]["precipUrl"].split("weather.test/")[1]
        del self.s3.objects[gone]
        again, rendered = self.render(reuse={f["t"]: f for f in frames})
        self.assertEqual(rendered, 1)
        self.assertIn(gone, self.s3.objects)


class Ch1SegmentTests(unittest.TestCase):
    def test_hole_inside_the_run_is_not_published_as_early_end(self):
        now = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0)
        times = [now + timedelta(minutes=15 * i) for i in range(0, 40)]
        hole = times[20]
        vals = [None if t >= hole and t < hole + timedelta(hours=1) else 0.25 for t in times]
        loc = {"elevation": 400.0, "minutely_15": {
            "time": [t.strftime("%Y-%m-%dT%H:%M") for t in times], "precipitation": vals,
            "snowfall": [0.0] * 40, "temperature_2m": [5.0] * 40, "dew_point_2m": [5.0] * 40,
            "freezing_level_height": [2500.0] * 40}}
        s3 = FakeS3()
        args = (s3, "weather", "https://weather.test", [46.6, 47.6, 48.6], [7.4, 9.5, 11.6], [loc] * 9)
        with patch.object(ingest, "_render_frame_png", side_effect=lambda *a, **k: repr(k["frame_time"]).encode()), \
             patch("_measured_phase.forecast_context", return_value=None):
            with self.assertRaisesRegex(ValueError, "letzten gültigen Schritt"):
                ingest.rasterize_forecast_pngs(*args, end_iso=times[-1].strftime("%Y-%m-%dT%H:%M:00Z"))
            self.assertEqual(s3.objects, {})
            # Endet die Bildfolge genau am letzten gültigen Schritt, wird sie übernommen.
            frames = ingest.rasterize_forecast_pngs(*args, end_iso=times[19].strftime("%Y-%m-%dT%H:%M:00Z"))
        self.assertEqual(frames[-1]["t"], times[19].strftime("%Y-%m-%dT%H:%M:00Z"))


class ShardCacheTests(unittest.TestCase):
    """Ein gespeicherter Shard gilt genau so lange wie sein Modelllauf."""

    META = {"init": "2026-12-09T00:00:00Z"}

    def setUp(self):
        self.pts = [(46.6 + i * 0.1, 7.4 + j * 0.1) for i in range(4) for j in range(5)]
        start, end = ingest.shard_bounds(len(self.pts), 1, 2)
        self.payload = json.loads(json.dumps(ingest.shard_payload(
            1, 2, self.pts, [{"hourly": {}} for _ in range(end - start)],
            segment="icon-ch2", meta={"before": self.META, "after": self.META})))

    def usable(self, meta_now=META, payload=None, **kw):
        return ingest.cached_shard_usable(payload or self.payload, self.pts, 1, 2, "icon-ch2", meta_now, **kw)

    def test_same_run_is_reused(self):
        self.assertTrue(self.usable())

    def test_new_model_run_forces_a_fresh_fetch(self):
        self.assertFalse(self.usable({"init": "2026-12-09T06:00:00Z"}))

    def test_other_model_grid_or_shard_is_rejected(self):
        self.assertFalse(ingest.cached_shard_usable(self.payload, self.pts, 1, 2, "icon-ch1", self.META))
        self.assertFalse(ingest.cached_shard_usable(self.payload, self.pts, 0, 2, "icon-ch2", self.META))
        self.assertFalse(ingest.cached_shard_usable(self.payload, self.pts[:-1], 1, 2, "icon-ch2", self.META))

    def test_shard_fetched_across_a_run_change_is_never_cached_data(self):
        mixed = {**self.payload, "meta": {"before": self.META, "after": {"init": "2026-12-09T06:00:00Z"}}}
        self.assertFalse(self.usable(payload=mixed))

    def test_incomplete_shard_is_rejected(self):
        gaps = {**self.payload, "data": [{ingest.MISSING_KEY: True}] + self.payload["data"][1:]}
        self.assertFalse(self.usable(payload=gaps))

    def test_without_run_metadata_cache_holds_at_most_one_run_interval(self):
        fetched = ingest.mr.parse(self.payload["fetchedAt"])
        self.assertTrue(self.usable(None, now=fetched + timedelta(hours=5)))
        self.assertFalse(self.usable(None, now=fetched + timedelta(hours=7)))


class ShardTests(unittest.TestCase):
    def setUp(self):
        # 66×96-Gitter wie im Workflow, 3 Shards.
        lats = [46.6 + 2.0 * i / 65 for i in range(66)]
        lons = [7.4 + 4.2 * j / 95 for j in range(96)]
        self.pts = [(la, lo) for la in lats for lo in lons]
        self.data = [{"idx": i} for i in range(len(self.pts))]

    def shards(self, count=3):
        out = []
        for i in range(count):
            start, end = ingest.shard_bounds(len(self.pts), i, count)
            out.append(json.loads(json.dumps(
                ingest.shard_payload(i, count, self.pts, self.data[start:end]))))
        return out

    def test_three_shards_stay_under_hourly_limit(self):
        sizes = [e - s for s, e in (ingest.shard_bounds(len(self.pts), i, 3) for i in range(3))]
        self.assertEqual(sum(sizes), 6336)
        self.assertTrue(all(n < 5000 for n in sizes))
        # Auch zwei Shards auf derselben IP bleiben unter 5000.
        self.assertLess(sizes[0] + sizes[1], 5000)

    def test_merge_restores_exact_point_order(self):
        shards = self.shards()
        merged = ingest.merge_shards(list(reversed(shards)), self.pts)
        self.assertEqual(merged, self.data)

    def test_missing_shard_aborts_merge(self):
        with self.assertRaises(ValueError):
            ingest.merge_shards(self.shards()[:2], self.pts)

    def test_shard_from_other_grid_aborts_merge(self):
        shards = self.shards()
        shards[1]["points"][0] = [0.0, 0.0]
        with self.assertRaises(ValueError):
            ingest.merge_shards(shards, self.pts)


class ImportWithoutBoto3Test(unittest.TestCase):
    def test_module_imports_without_boto3(self):
        import importlib, sys
        saved = sys.modules.get("boto3")
        sys.modules["boto3"] = None
        try:
            mod = importlib.reload(ingest)
            self.assertTrue(hasattr(mod, "shard_payload"))
        finally:
            if saved is not None:
                sys.modules["boto3"] = saved
            else:
                del sys.modules["boto3"]
            importlib.reload(ingest)


class EdgeRoughenTest(unittest.TestCase):
    def test_edges_rougher_and_mass_kept(self):
        import numpy as np
        import ingest_openmeteo as m
        h, w = 200, 420
        yy, xx = np.mgrid[0:h, 0:w]
        field = np.clip(3.0 - np.hypot(yy - 100, xx - 210) / 25.0, 0, None).astype(np.float32)
        def perim(a):
            b = a > 0.2
            return int((b[1:] != b[:-1]).sum() + (b[:, 1:] != b[:, :-1]).sum())
        rough = m._edge_roughen(field)
        self.assertGreater(perim(rough), perim(field) * 1.3)
        self.assertAlmostEqual(float(rough.sum()) / float(field.sum()), 1.0, delta=0.05)
        np.testing.assert_array_equal(rough, m._edge_roughen(field))

    def test_strong_cores_are_not_changed(self):
        import numpy as np
        yy, xx = np.mgrid[0:200, 0:420]
        field = np.clip(20.0 - np.hypot(yy - 100, xx - 210) / 4.0, 0, None).astype(np.float32)
        rough = ingest._edge_roughen(field)
        np.testing.assert_array_equal(rough[field >= 4.0], field[field >= 4.0])
        self.assertAlmostEqual(float(rough.sum()) / float(field.sum()), 1.0, delta=0.05)

    def test_dry_field_stays_dry(self):
        import numpy as np
        field = np.zeros((200, 420), dtype=np.float32)
        np.testing.assert_array_equal(ingest._edge_roughen(field), field)


if __name__ == "__main__":
    unittest.main()
