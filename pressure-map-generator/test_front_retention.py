import datetime as dt
import tempfile
import unittest

import front_archive as arch
import front_retention as fr

NOW = dt.datetime(2027, 3, 1, 12)
MB = 1024 * 1024


def term(days_ago):
    return (NOW - dt.timedelta(days=days_ago)).strftime("%Y%m%d%H")


def files(t, heavy=8 * MB):
    base = f"fronts-archive/{t}"
    return [(f"{base}/fields.npz", heavy // 4), (f"{base}/reference.png", heavy // 2), (f"{base}/reference.geojson", 1000),
            (f"{base}/meta.json", 500), (f"{base}/v/2.0+a/fronts.geojson", 2000), (f"{base}/v/2.0+a/validation.json", 800),
            (f"{base}/v/2.0+a/compare.png", heavy // 8), (f"{base}/v/2.0+a/debug/1-thetaw.png", heavy // 8)]


def cfg(**over):
    return fr.merge_config(over)


def deleted(todo, t, name):
    return todo["delete"].get(f"fronts-archive/{t}/{name}")


class Retention(unittest.TestCase):
    def test_each_category_expires_after_its_own_period(self):
        ages = (10, 59, 61, 89, 91, 364, 366)
        objects = [f for a in ages for f in files(term(a))]
        todo = fr.plan(objects, {term(a): 1 for a in ages}, cfg(), NOW)
        for a in ages:
            t = term(a)
            self.assertEqual(deleted(todo, t, "fields.npz") == "age", a > 60, a)
            self.assertEqual(deleted(todo, t, "v/2.0+a/debug/1-thetaw.png") == "age", a > 60, a)
            self.assertEqual(deleted(todo, t, "v/2.0+a/compare.png") == "age", a > 60, a)
            self.assertEqual(deleted(todo, t, "reference.png") == "age", a > 90, a)
            self.assertEqual(deleted(todo, t, "v/2.0+a/fronts.geojson") == "age", a > 365, a)
            self.assertEqual(deleted(todo, t, "reference.geojson") == "age", a > 365, a)
            # Statistics stay for good.
            self.assertIsNone(deleted(todo, t, "v/2.0+a/validation.json"))
            self.assertIsNone(deleted(todo, t, "meta.json"))

    def test_archive_files_and_statistics_are_never_candidates(self):
        objects = [("fronts-archive/index.json", 10), ("fronts-archive/status.json", 10), ("fronts-archive/storage.json", 10)]
        self.assertEqual(fr.plan(objects, {}, cfg(), NOW)["delete"], {})

    def test_orphans_go_but_a_term_being_written_stays(self):
        old, fresh = term(5), term(1)
        objects = files(old) + files(fresh) + [("fronts-archive/2027010100/v/x/unknown.bin", 5), ("fronts-archive/stray.txt", 5)]
        todo = fr.plan(objects, {"2027010100": 1}, cfg(), NOW)
        self.assertEqual(deleted(todo, old, "fields.npz"), "orphan")
        self.assertIsNone(deleted(todo, fresh, "fields.npz"))
        self.assertEqual(todo["delete"]["fronts-archive/2027010100/v/x/unknown.bin"], "orphan")
        self.assertEqual(todo["delete"]["fronts-archive/stray.txt"], "orphan")

    def test_protected_regime_outlives_its_age_within_its_limit(self):
        a, b = term(100), term(101)
        objects = files(a) + files(b)
        todo = fr.plan(objects, {a: 7, b: 8}, cfg(protected_regimes=[7]), NOW)
        self.assertIsNone(deleted(todo, a, "fields.npz"))
        self.assertIsNone(deleted(todo, a, "reference.png"))
        self.assertEqual(deleted(todo, b, "fields.npz"), "age")
        self.assertEqual(todo["protected"], [a])

    def test_protection_beyond_its_limit_lapses_for_the_oldest_terms(self):
        newer, older = term(100), term(120)
        todo = fr.plan(files(newer, 300 * MB) + files(older, 300 * MB), {newer: 7, older: 7},
                       cfg(protected_regimes=[7], protected_gb=0.5), NOW)
        self.assertIsNone(deleted(todo, newer, "fields.npz"))
        self.assertEqual(deleted(todo, older, "fields.npz"), "age")
        self.assertEqual(todo["lapsed"], [older])

    def test_budget_frees_the_oldest_heavy_files_and_spares_the_validation_window(self):
        ages = (5, 20, 40, 50)                       # 4 x 400 MB against a budget of 1 GB
        objects = [f for a in ages for f in files(term(a), 400 * MB)]
        todo = fr.plan(objects, {term(a): 1 for a in ages}, cfg(budget_gb=1.0), NOW)
        self.assertEqual(deleted(todo, term(50), "fields.npz"), "budget")
        self.assertEqual(deleted(todo, term(40), "fields.npz"), "budget")
        self.assertIsNone(deleted(todo, term(20), "fields.npz"))
        self.assertIsNone(deleted(todo, term(5), "reference.png"))
        self.assertIsNone(deleted(todo, term(50), "v/2.0+a/fronts.geojson"))      # light files never pay for the budget
        self.assertFalse(todo["forced"])
        left = sum(s for k, s in objects if k not in todo["delete"])
        self.assertLessEqual(left, 1.0 * fr.GB)

    def test_budget_never_deletes_the_running_validation_and_asks_for_reduced_archiving(self):
        ages = (1, 2, 3, 34)
        objects = [f for a in ages for f in files(term(a), 600 * MB)]
        todo = fr.plan(objects, {term(a): 1 for a in ages}, cfg(budget_gb=1.0), NOW)
        self.assertEqual(todo["delete"], {})
        self.assertTrue(todo["full"])
        self.assertFalse(todo["forced"])

    def test_budget_takes_protected_terms_only_after_everything_else_and_only_outside_the_validation(self):
        guarded, plain, recent = term(50), term(45), term(5)
        objects = files(guarded, 100 * MB) + files(plain, 400 * MB) + files(recent, 400 * MB)
        regimes = {guarded: 7, plain: 1, recent: 7}
        roomy = fr.plan(objects, regimes, cfg(budget_gb=0.8, protected_regimes=[7]), NOW)
        self.assertEqual(deleted(roomy, plain, "fields.npz"), "budget")
        self.assertIsNone(deleted(roomy, guarded, "fields.npz"))
        self.assertFalse(roomy["forced"])
        tight = fr.plan(objects, regimes, cfg(budget_gb=0.5, protected_regimes=[7]), NOW)
        self.assertEqual(deleted(tight, plain, "fields.npz"), "budget")
        self.assertEqual(deleted(tight, guarded, "fields.npz"), "budget")
        self.assertIsNone(deleted(tight, recent, "fields.npz"))
        self.assertTrue(tight["forced"])

    def test_room_for_one_archive_run_is_kept_free_below_the_budget(self):
        ages = (40, 20, 10)                          # 3 x 400 MB heavy: 1.2 GB against 1.25 GB
        objects = [f for a in ages for f in files(term(a), 400 * MB)]
        todo = fr.plan(objects, {term(a): 1 for a in ages}, cfg(budget_gb=1.25), NOW)
        self.assertEqual(todo["reserve"], round(0.125 * fr.GB))          # eight terms would be more than a tenth of the budget
        self.assertEqual(deleted(todo, term(40), "fields.npz"), "budget")
        self.assertFalse(todo["full"])

    def test_settings_are_clamped_and_the_validation_window_cannot_be_cut(self):
        c = cfg(days={"model": 5, "debug": 45, "reference": 9999, "geojson": 30}, budget_gb=0.01, protected_gb=9, protected_regimes=[3, "x", 3])
        self.assertEqual(c["days"], {"model": 60, "debug": 45, "reference": 90, "geojson": 365})
        self.assertEqual((c["budget_gb"], c["protected_gb"], c["protected_regimes"]), (3.0, 3.0, [3]))
        self.assertEqual(fr.merge_config("nonsense"), fr.merge_config(None))

    def test_warning_levels_growth_and_cost(self):
        self.assertEqual([fr.level(v, 100) for v in (79, 80, 90, 100, 101)], ["ok", "warn80", "warn90", "warn90", "over"])
        hist = [{"day": "2027-01-01", "bytes": 0}, {"day": "2027-01-11", "bytes": 10 * MB}]
        self.assertEqual(fr.growth_per_month(hist), 30 * MB)
        self.assertIsNone(fr.growth_per_month(hist[:1]))
        self.assertEqual(fr.monthly_cost(3e9, 8e9), 0.0)             # bucket below the free 10 GB
        self.assertEqual(fr.monthly_cost(3e9, 12e9), 0.03)           # 2 GB above it
        self.assertEqual(fr.monthly_cost(1e9, 20e9), 0.015)          # at most the archive's own size
        self.assertIsNone(fr.monthly_cost(1e9, None))


class Run(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.store = arch.LocalStore(self.tmp.name)
        self.old, self.new = term(70), term(2)
        for t in (self.old, self.new):
            for key, _ in files(t):
                self.store.put(key, b"x" * 100)
        self.store.put(f"fronts-archive/{term(9)}/fields.npz", b"orphan")
        rows = [{"term": t, "regime": {"id": 1}, "model": {}, "results": {}} for t in (self.old, self.new)]
        arch.put_json(self.store, "fronts-archive/index.json", {"terms": rows, "versions": {}})

    def tearDown(self):
        self.tmp.cleanup()

    def keys(self):
        return {k for k, _ in self.store.list("fronts-archive/")}

    def test_daily_cleanup_deletes_files_marks_the_index_and_leaves_no_orphans(self):
        report = fr.run(self.store, fr.merge_config(None), cleanup=True, now=NOW, log=lambda *_: None)
        keys = self.keys()
        self.assertNotIn(f"fronts-archive/{self.old}/fields.npz", keys)
        self.assertNotIn(f"fronts-archive/{self.old}/v/2.0+a/debug/1-thetaw.png", keys)
        self.assertIn(f"fronts-archive/{self.old}/reference.png", keys)            # 70 days: the chart stays until 90
        self.assertIn(f"fronts-archive/{self.old}/v/2.0+a/validation.json", keys)
        self.assertNotIn(f"fronts-archive/{term(9)}/fields.npz", keys)
        rows = {r["term"]: r for r in arch.get_json(self.store, "fronts-archive/index.json")["terms"]}
        self.assertEqual(rows[self.old]["kept"], {"model": False, "debug": False, "reference": True, "geojson": True})
        self.assertEqual(rows[self.new]["kept"], {"model": True, "debug": True, "reference": True, "geojson": True})
        self.assertEqual(report["last_cleanup"]["deleted"]["age"]["files"], 3)
        self.assertEqual(report["last_cleanup"]["deleted"]["orphan"]["files"], 1)
        others = sum(size for key, size in self.store.list("fronts-archive/") if not key.endswith("storage.json"))
        self.assertEqual(report["total_bytes"], others)
        self.assertEqual(report["level"], "ok")
        # A second run finds nothing left to do.
        again = fr.run(self.store, fr.merge_config(None), cleanup=True, now=NOW, log=lambda *_: None)
        self.assertEqual(again["last_cleanup"]["deleted"], {})

    def test_without_readable_settings_nothing_is_deleted(self):
        before = self.keys()
        report = fr.run(self.store, None, cleanup=True, now=NOW, log=lambda *_: None)
        self.assertEqual(self.keys() - {"fronts-archive/storage.json"}, before)
        self.assertFalse(report["last_cleanup"]["settings_read"])

    def test_between_daily_runs_only_the_budget_acts(self):
        before = self.keys()
        fr.run(self.store, fr.merge_config(None), cleanup=False, now=NOW, log=lambda *_: None)
        self.assertEqual(self.keys() - {"fronts-archive/storage.json"}, before)

    def test_full_archive_switches_to_reduced_archiving_and_back(self):
        tight = fr.merge_config(None)
        tight["budget_gb"] = 300 / fr.GB             # less than the files of the running validation alone
        report = fr.run(self.store, tight, cleanup=True, now=NOW, log=lambda *_: None)
        self.assertEqual(report["archiving"]["mode"], "reduced")
        self.assertEqual(report["level"], "over")
        self.assertIn(f"fronts-archive/{self.new}/fields.npz", self.keys())          # the validation window is untouched
        self.assertIn(f"fronts-archive/{self.new}/reference.png", self.keys())
        since = report["archiving"]["since"]
        later = fr.run(self.store, tight, cleanup=False, now=NOW + dt.timedelta(hours=6), log=lambda *_: None)
        self.assertEqual(later["archiving"]["since"], since)
        # Settings unreadable: the mode stays as it was.
        self.assertEqual(fr.run(self.store, None, cleanup=False, now=NOW, log=lambda *_: None)["archiving"]["mode"], "reduced")
        self.assertEqual(fr.run(self.store, fr.merge_config(None), cleanup=False, now=NOW, log=lambda *_: None)["archiving"]["mode"], "full")

    def test_selftest_passes_on_its_own_files_and_leaves_the_archive_alone(self):
        before = sorted(self.store.list("fronts-archive/"))
        result = fr.selftest(self.store, log=lambda *_: None)
        self.assertEqual([c["name"] for c in result["checks"] if not c["ok"]], [])
        self.assertTrue(result["ok"])
        self.assertGreaterEqual(len(result["checks"]), 12)
        self.assertEqual(sorted(self.store.list("fronts-archive/")), before)
        self.assertEqual(self.store.list(fr.SELFTEST_ROOT), [])

    def test_selftest_notices_a_cleanup_that_deletes_nothing(self):
        real = self.store.delete
        self.store.delete = lambda keys: None        # a store that silently refuses to delete
        try:
            result = fr.selftest(self.store, log=lambda *_: None)
        finally:
            self.store.delete = real
            real([k for k, _ in self.store.list(fr.SELFTEST_ROOT)])
        self.assertFalse(result["ok"])

    def test_archive_run_skips_terms_whose_model_fields_are_gone(self):
        fr.run(self.store, fr.merge_config(None), cleanup=True, now=NOW, log=lambda *_: None)
        rows = {r["term"]: r for r in arch.get_json(self.store, "fronts-archive/index.json")["terms"]}
        self.assertFalse(rows[self.old]["kept"]["model"])


if __name__ == "__main__":
    unittest.main()
