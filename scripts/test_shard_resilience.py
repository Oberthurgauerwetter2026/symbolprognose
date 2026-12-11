"""Robustheit des Teilabrufs: Teilstand, Zeitbudget, Laufnachweis, Nachholen."""
import json
import os
import tempfile
import unittest
from datetime import timedelta
from unittest.mock import patch

import _model_runs as mr
import ingest_openmeteo as ingest

INIT = "2026-12-09T00:00:00Z"
META = {"init": INIT}
NEXT = {"init": "2026-12-09T03:00:00Z"}


def loc(init=INIT, horizon=33):
    start = mr.parse(init)
    times = [(start + timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M") for h in range(-1, 35)]
    return {"minutely_15": {"time": times, "precipitation": [0.0 if h <= horizon else None for h in range(-1, 35)]}}


class Env(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cache = os.path.join(self.tmp.name, "cache")
        self.out = os.path.join(self.tmp.name, "out")
        self.pts = [(46.6 + i * 0.01, 7.4) for i in range(24)]  # 2 Shards zu 12 Punkten, Blöcke zu 3
        self.calls = []
        for target, kw in ((ingest.time, {"sleep": lambda s: None}),):
            p = patch.multiple(target, **kw)
            p.start()
            self.addCleanup(p.stop)
        ingest.DEADLINE = None
        self.addCleanup(lambda: setattr(ingest, "DEADLINE", None))
        ingest.QUOTA_BLOCKED = None
        self.addCleanup(lambda: setattr(ingest, "QUOTA_BLOCKED", None))

    def run_segment(self, metas, fail=(), data_init=INIT, pinned=None):
        metas = list(metas)

        def fake_fetch(label, params, optional=False):
            n = int(label.split("batch ")[1].split("/")[0])
            self.calls.append(n)
            return None if n in fail else [loc(data_init) for _ in params["latitude"].split(",")]

        with patch.object(ingest, "fetch", side_effect=fake_fetch), \
             patch.object(ingest.mr, "fetch_meta", side_effect=lambda *a, **k: metas.pop(0)), \
             patch.dict(os.environ, {"FETCH_WORKERS": "1", "BATCH_SLEEP_S": "0", "RETRY_BATCH_SLEEP_S": "0"}):
            return ingest.fetch_shard_segment(
                "icon-ch1", {"minutely_15": "precipitation"}, self.pts, 0, 2, 3, 1.0,
                self.cache, self.out, pinned_meta=pinned)


class ResumeTests(Env):
    def test_interrupted_fetch_keeps_finished_blocks_and_next_run_fetches_only_the_rest(self):
        with self.assertRaises(SystemExit) as ctx:
            self.run_segment([META], fail={3})
        self.assertIn("3/4", str(ctx.exception.code))
        self.assertFalse(os.path.exists(os.path.join(self.out, "phase1_shard_0.json")))
        self.calls.clear()
        payload = self.run_segment([META, META])
        self.assertEqual(self.calls, [3])
        self.assertEqual(len(payload["data"]), 12)
        self.assertTrue(os.path.exists(os.path.join(self.cache, "phase1_shard_0.json")))
        self.assertFalse(os.path.exists(os.path.join(self.cache, "phase1_shard_0.json.partial")))

    def test_blocks_of_another_model_run_are_never_resumed(self):
        with self.assertRaises(SystemExit):
            self.run_segment([META], fail={3})
        self.calls.clear()
        self.run_segment([NEXT, NEXT], data_init=NEXT["init"])
        self.assertEqual(self.calls, [1, 2, 3, 4])

    def test_partial_with_wrong_block_size_is_ignored(self):
        path = os.path.join(self.tmp.name, "p.json")
        ident = {"init": INIT}
        ingest.partial_save(path, ident, {0: [loc()], 1: [loc(), loc()]})
        self.assertEqual(sorted(ingest.partial_load(path, ident, [1, 3])), [0])
        self.assertEqual(ingest.partial_load(path, {"init": NEXT["init"]}, [1, 3]), {})


class RunProofTests(Env):
    def test_unreadable_metadata_after_fetch_is_not_a_run_change_when_data_end_at_the_horizon(self):
        payload = self.run_segment([META, None])
        self.assertEqual(payload["meta"]["after"], META)
        self.assertEqual(payload["meta"]["afterSource"], "data")
        self.assertTrue(ingest.cached_shard_usable(payload, self.pts, 0, 2, "icon-ch1", META))

    def test_unreadable_metadata_with_data_of_another_run_writes_nothing(self):
        with self.assertRaises(SystemExit):
            self.run_segment([META, None], data_init=NEXT["init"])
        self.assertFalse(os.path.exists(os.path.join(self.out, "phase1_shard_0.json")))

    def test_real_run_change_refetches_the_new_run_once(self):
        payload = self.run_segment([META, NEXT, NEXT, NEXT], data_init=NEXT["init"])
        self.assertEqual(self.calls, [1, 2, 3, 4, 1, 2, 3, 4])
        self.assertEqual(payload["meta"]["before"], NEXT)

    def test_run_changing_twice_gives_up(self):
        with self.assertRaises(SystemExit):
            self.run_segment([META, NEXT, NEXT, {"init": "2026-12-09T06:00:00Z"}])

    def test_data_proof_needs_nearly_all_points_at_the_horizon(self):
        good = [loc() for _ in range(100)]
        self.assertTrue(mr.data_confirms_run("icon-ch1", META, good, "minutely_15"))
        self.assertFalse(mr.data_confirms_run("icon-ch1", META, good[:95] + [loc(NEXT["init"])] * 5, "minutely_15"))
        self.assertFalse(mr.data_confirms_run("icon-ch1", None, good, "minutely_15"))

    def test_metadata_read_is_repeated_after_a_dropped_connection(self):
        class R:
            def raise_for_status(self): pass
            def json(self): return {"last_run_initialisation_time": 1796774400}
        seen = []

        def get(url, timeout=None):
            seen.append(url)
            if len(seen) < 3:
                raise OSError("connect timeout")
            return R()

        self.assertIsNotNone(mr.fetch_meta("icon-ch1", get=get, attempts=4, sleep=lambda s: None))
        self.assertEqual(len(seen), 3)
        self.assertIsNone(mr.fetch_meta("icon-ch1", get=lambda *a, **k: (_ for _ in ()).throw(OSError()), attempts=2, sleep=lambda s: None))


class SharedRunSnapshotTests(Env):
    def test_pinned_run_never_consults_changing_live_metadata(self):
        payload = self.run_segment([], pinned=META)
        self.assertEqual(payload["meta"]["before"], META)
        self.assertEqual(payload["meta"]["after"], META)
        self.assertEqual(payload["meta"]["afterSource"], "snapshot-data")
        self.assertEqual(self.calls, [1, 2, 3, 4])

    def test_pinned_run_rejects_other_run_and_removes_its_partial_state(self):
        with self.assertRaisesRegex(SystemExit, "centrally pinned run"):
            self.run_segment([], data_init=NEXT["init"], pinned=META)
        self.assertFalse(os.path.exists(os.path.join(self.out, "phase1_shard_0.json")))
        self.assertFalse(os.path.exists(os.path.join(self.cache, "phase1_shard_0.json.partial")))

    def test_snapshot_file_requires_both_valid_model_runs(self):
        path = os.path.join(self.tmp.name, "model-runs.json")
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"icon-ch1": META, "icon-ch2": NEXT}, fh)
        loaded = ingest.load_run_snapshot(path)
        self.assertEqual(loaded["icon-ch1"]["init"], INIT)
        self.assertEqual(loaded["icon-ch2"]["init"], NEXT["init"])
        with open(path, "w", encoding="utf-8") as fh:
            json.dump({"icon-ch1": META, "icon-ch2": None}, fh)
        with self.assertRaisesRegex(ValueError, "icon-ch2"):
            ingest.load_run_snapshot(path)

    def test_missing_snapshot_file_never_falls_back_to_independent_run_choices(self):
        with self.assertRaisesRegex(ValueError, "unlesbar"):
            ingest.load_run_snapshot(os.path.join(self.tmp.name, "missing.json"))


class BudgetTests(Env):
    def test_no_request_starts_after_the_time_budget(self):
        ingest.DEADLINE = ingest.time.time() - 1
        with self.assertRaises(SystemExit):
            self.run_segment([META])
        self.assertEqual(self.calls, [])

    def test_single_request_gives_up_without_waiting_past_the_budget(self):
        ingest.DEADLINE = ingest.time.time() - 1
        before = dict(ingest.FETCH_STATS)
        self.assertIsNone(ingest.fetch("x", {}, optional=True))
        self.assertEqual(ingest.FETCH_STATS["requests"], before["requests"])


class QuotaTests(Env):
    DAILY = '{"reason":"Daily API request limit exceeded. Please try again tomorrow.","error":true}'
    MINUTE = '{"reason":"Minutely API request limit exceeded. Please try again in one minute.","error":true}'

    class Resp:
        ok = False
        status_code = 429

        def __init__(self, text):
            self.text = text

    def session(self, text):
        calls = self.calls

        class S:
            def get(self_inner, *a, **k):
                calls.append(1)
                return QuotaTests.Resp(text)

            def close(self_inner):
                pass
        return S()

    def test_only_long_quotas_count_as_blocking(self):
        self.assertEqual(ingest.quota_block_reason(self.DAILY), "Tageskontingent")
        self.assertEqual(ingest.quota_block_reason("Hourly API request limit exceeded."), "Stundenkontingent")
        self.assertIsNone(ingest.quota_block_reason(self.MINUTE))
        self.assertIsNone(ingest.quota_block_reason(""))

    def test_exhausted_daily_quota_stops_after_one_request_for_all_remaining_blocks(self):
        with patch.object(ingest, "_session", side_effect=lambda reset=False: self.session(self.DAILY)), \
             patch.dict(os.environ, {"FETCH_WORKERS": "1", "BATCH_SLEEP_S": "0", "RETRY_BATCH_SLEEP_S": "0"}):
            out = ingest.chunk_fetch("phase2", {}, self.pts, 3, optional=True)
        self.assertIsNone(out)
        self.assertEqual(len(self.calls), 1)  # 8 Blöcke, keine Wiederholung, kein Nachlauf

    def test_minute_limit_is_still_retried(self):
        with patch.object(ingest, "_session", side_effect=lambda reset=False: self.session(self.MINUTE)):
            self.assertIsNone(ingest.fetch("x", {}, optional=True))
        self.assertEqual(len(self.calls), 6)
        self.assertIsNone(ingest.QUOTA_BLOCKED)

    def test_optional_section_budget_never_loosens_a_tighter_budget(self):
        tight = ingest.time.time() + 5
        ingest.DEADLINE = tight
        with ingest.time_budget(480):
            self.assertEqual(ingest.DEADLINE, tight)
        self.assertEqual(ingest.DEADLINE, tight)
        ingest.DEADLINE = None
        with ingest.time_budget(480):
            self.assertLessEqual(ingest._time_left(), 480)
        self.assertIsNone(ingest.DEADLINE)


class CompletionTests(Env):
    def write(self, names):
        os.makedirs(self.out, exist_ok=True)
        for n in names:
            with open(os.path.join(self.out, n), "w", encoding="utf-8") as fh:
                fh.write("{}")

    def test_missing_segments_are_found_per_model_and_shard(self):
        self.write(["phase1_shard_0.json", "phase1_shard_1.json", "phase2_shard_0.json"])
        self.assertEqual(ingest.missing_segments(self.out, 2), [("icon-ch2", 1)])
        self.assertEqual(ingest.completion_points([("icon-ch2", 1)], {"icon-ch2": 24}, 2), 12)

    def test_too_many_missing_parts_keep_the_previous_forecast(self):
        self.write(["phase1_shard_0.json"])
        segs = {"icon-ch1": ({}, self.pts, 3), "icon-ch2": ({}, self.pts, 3)}
        with patch.dict(os.environ, {"COMPLETE_MAX_POINTS": "20"}), \
             patch.object(ingest, "fetch_shard_segment") as seg, self.assertRaises(SystemExit):
            ingest.complete_missing_shards(self.out, 2, segs, 1.0)
        seg.assert_not_called()

    def test_single_missing_part_is_fetched_by_the_publish_job(self):
        self.write(["phase1_shard_0.json", "phase1_shard_1.json", "phase2_shard_0.json"])
        segs = {"icon-ch1": ({}, self.pts, 3), "icon-ch2": ({"p": 1}, self.pts, 3)}
        with patch.dict(os.environ, {"COMPLETE_MAX_POINTS": "20"}), patch.object(ingest, "fetch_shard_segment") as seg:
            ingest.complete_missing_shards(self.out, 2, segs, 1.0, run_snapshot={"icon-ch2": NEXT})
        self.assertEqual(seg.call_args[0][:5], ("icon-ch2", {"p": 1}, self.pts, 1, 2))
        self.assertEqual(seg.call_args.kwargs["pinned_meta"], NEXT)
        self.assertIsNone(ingest.DEADLINE)


class AnnotationTests(unittest.TestCase):
    def test_failed_shard_is_a_warning_and_failed_publication_an_error(self):
        with patch.dict(os.environ, {"SHARD_SOFT_FAIL": "1", "SHARD_INDEX": "5"}):
            self.assertTrue(ingest.gh_error_line("x").startswith("::warning "))
        with patch.dict(os.environ, {"SHARD_SOFT_FAIL": "", "SHARD_INDEX": ""}):
            self.assertTrue(ingest.gh_error_line("x").startswith("::error "))


if __name__ == "__main__":
    unittest.main()
