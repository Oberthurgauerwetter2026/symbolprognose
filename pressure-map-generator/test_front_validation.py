import unittest

import numpy as np

import dwd_reference as ref
import front_analysis as fa
import front_archive as arch
import front_validation as fv


def line(lon, lat0=40.0, lat1=60.0, kind="cold", **props):
    lats = np.arange(lat0, lat1 + 0.01, 0.25)
    return {"type": "Feature", "properties": {"type": kind, "gradient": 2.0, "length_km": 2200, **props},
            "geometry": {"type": "LineString", "coordinates": [[lon, float(b)] for b in lats]}}


def points(lon, lat0=40.0, lat1=60.0, kind="cold", system=1):
    lats = np.arange(lat0, lat1 + 0.01, 0.2)
    return {"lon": np.full(len(lats), float(lon)), "lat": lats, "type": np.array([kind] * len(lats), dtype=object),
            "system": np.full(len(lats), system)}


def join(*sets):
    return {k: np.concatenate([s[k] for s in sets]) for k in sets[0]}


def east_km(km, lat=50.0):
    return km / (111.2 * np.cos(np.radians(lat)))


class Validation(unittest.TestCase):
    def test_identical_fronts_score_one_at_every_tolerance(self):
        r = fv.validate([line(10.0)], points(10.0))
        for tol in fv.TOLERANCES:
            self.assertEqual(r["tol"][str(tol)]["recall"], 1.0)
            self.assertEqual(r["tol"][str(tol)]["precision"], 1.0)
            self.assertEqual(r["tol"][str(tol)]["f1"], 1.0)
        self.assertLess(r["position"]["median"], 15.0)

    def test_displacement_decides_which_tolerance_matches(self):
        # 120 km east at 50 N: missed at 50 and 100 km, found at 150 and 200 km.
        r = fv.validate([line(10.0 + east_km(120), 49.0, 51.0)], points(10.0, 49.0, 51.0))
        self.assertEqual(r["tol"]["50"]["recall"], 0.0)
        self.assertEqual(r["tol"]["100"]["recall"], 0.0)
        self.assertEqual(r["tol"]["150"]["recall"], 1.0)
        self.assertEqual(r["tol"]["200"]["precision"], 1.0)
        self.assertAlmostEqual(r["position"]["median"], 120.0, delta=8.0)
        self.assertAlmostEqual(r["position"]["p95"], 120.0, delta=10.0)

    def test_extra_front_lowers_precision_only(self):
        r = fv.validate([line(10.0), line(30.0)], points(10.0))
        t = r["tol"]["200"]
        self.assertEqual(t["recall"], 1.0)
        self.assertAlmostEqual(t["precision"], 0.5, delta=0.02)
        self.assertAlmostEqual(t["f1"], 2 / 3, delta=0.02)
        self.assertEqual(t["systems"]["precision"], 0.5)
        self.assertEqual(r["false"]["none_km"] + r["false"]["weak_km"] + r["false"]["displaced_km"], r["false"]["fronts"][0]["km"])

    def test_missed_front_lowers_recall_only(self):
        r = fv.validate([line(10.0)], join(points(10.0, system=1), points(30.0, system=2)))
        t = r["tol"]["200"]
        self.assertEqual(t["precision"], 1.0)
        self.assertAlmostEqual(t["recall"], 0.5, delta=0.01)
        self.assertEqual((r["ref_systems"], t["ref_systems_found"]), (2, 1))

    def test_confusion_matrix_counts_reference_type_against_own_type(self):
        r = fv.validate([line(10.0, kind="cold")], points(10.0, kind="stationary"))
        n = r["n_ref"]
        self.assertEqual(r["confusion"], {"stationary>cold": n})
        self.assertEqual(r["type_agreement"], {"same": 0, "matched": n})
        self.assertEqual(r["by_type"]["stationary"]["200"]["ref_hit"], n)
        self.assertEqual(r["by_type"]["stationary"]["200"]["ref_hit_same_type"], 0)
        self.assertEqual(r["by_type"]["cold"]["200"]["own_hit"], r["n_own"])

    def test_unmatched_fronts_are_described_not_filtered(self):
        near = line(10.0 + east_km(300), 49.0, 55.0)                 # 300 km beside a reference front
        weak = line(-15.0, 45.0, 51.0, gradient=1.0)
        strong = line(35.0, 45.0, 51.0, gradient=3.0)
        r = fv.validate([near, weak, strong], points(10.0, 49.0, 55.0))
        self.assertEqual(sorted(f["cause"] for f in r["false"]["fronts"]), ["displaced", "none", "weak"])
        self.assertEqual(r["n_own"], sum(len(fa.resample(*np.array(f["geometry"]["coordinates"]).T)[0]) for f in (near, weak, strong)))

    def test_points_outside_the_map_or_the_chart_do_not_count(self):
        outside_map = line(50.0)                                      # east of the published map
        r = fv.validate([line(10.0), outside_map, line(30.0)], points(10.0), inside=lambda lon, lat: lon < 20.0)
        self.assertEqual(r["tol"]["200"]["precision"], 1.0)

    def test_parts_of_one_front_form_one_system(self):
        a, b = line(10.0, 40.0, 50.0, "cold"), line(10.0, 50.0, 60.0, "stationary")
        self.assertEqual(fv.validate([a, b], points(10.0))["own_systems"], 1)

    def test_time_check_separates_new_and_lingering_fronts(self):
        now = join(points(10.0, system=1), points(-10.0, system=2))   # the front at 10 W is new
        before = join(points(10.0, system=1), points(30.0, system=2))  # the front at 30 E is gone
        r = fv.validate([line(10.0), line(30.0)], now, prev_ref=before)
        t = r["temporal"]
        self.assertEqual(t["new_ref"], len(points(-10.0)["lon"][fv.in_map(points(-10.0)["lon"], points(-10.0)["lat"])]))
        self.assertEqual(t["new_ref_hit"], 0)
        self.assertEqual(t["old_ref_hit"], t["old_ref"])
        self.assertEqual(t["own_lingering"], t["own_unmatched"])
        self.assertGreater(t["own_lingering"], 0)

    def test_occlusion_candidates_are_compared_with_analysed_occlusions(self):
        r = fv.validate([line(10.0, occlusion=0.9), line(30.0, occlusion=0.1)], points(10.0, kind="occluded"))
        o = r["occlusion"]
        self.assertEqual((o["ref_near_candidate"], o["candidates_near_ref"]), (o["ref"], o["candidates"]))
        self.assertGreater(o["candidates"], 0)

    def test_tolerance_below_twice_the_reference_uncertainty_is_flagged(self):
        r = fv.validate([line(10.0)], points(10.0), ref_uncertainty_km=30.0)
        self.assertFalse(r["tol"]["50"]["resolved"])
        self.assertTrue(r["tol"]["100"]["resolved"])


class Reference(unittest.TestCase):
    def test_projection_round_trip(self):
        lon, lat = np.array([-20.0, 10.0, 40.0]), np.array([35.0, 50.0, 68.0])
        back = ref.unproject(*ref.project(lon, lat))
        np.testing.assert_allclose(back[0], lon, atol=1e-6)
        np.testing.assert_allclose(back[1], lat, atol=1e-6)

    def test_alternating_colours_are_a_stationary_front(self):
        lat = np.arange(45.0, 55.0, 0.2)
        colour = np.array(["warm", "cold"] * (len(lat) // 2), dtype=object)
        kinds = ref.resolve_types(np.full(len(lat), 5.0), lat, colour, np.ones(len(lat), int))
        self.assertEqual(set(kinds), {"stationary"})
        pure = ref.resolve_types(np.full(len(lat), 5.0), lat, np.array(["cold"] * len(lat), dtype=object), np.ones(len(lat), int))
        self.assertEqual(set(pure), {"cold"})

    def test_newest_issue_of_a_term_wins(self):
        name = "Z__C_EDZW_{}_tka01%2Cana_bwkman_dwdna_O_000000_000000_202612011200_WV12.png"
        html = "".join(f'<a href="{name.format(i)}">x</a>' for i in ("20261201151516", "20261201153645"))
        html += '<a href="Z__C_EDZW_LATEST_tka01%2Cana_bwkman_dwdna_O_000000_000000_LATEST_WV12.png">x</a>'
        charts = ref.list_charts(html)
        self.assertEqual(list(charts), ["2026120112"])
        self.assertEqual(charts["2026120112"][0], "20261201153645")

    def test_wrong_sheet_size_makes_the_reference_unusable(self):
        self.assertFalse(ref.check_georeference(np.zeros((100, 100, 3), np.uint8))["usable"])

    def test_geojson_round_trip_keeps_points_and_types(self):
        p = join(points(10.0, kind="cold", system=1), points(20.0, kind="warm", system=2))
        back = ref.from_geojson(ref.to_geojson(p, {}))
        self.assertEqual(len(back["lon"]), len(p["lon"]))
        self.assertEqual(sorted(set(back["type"])), ["cold", "warm"])


class Regimes(unittest.TestCase):
    def test_a_regime_never_serves_calibration_and_validation(self):
        r1 = arch.next_regime(None, "2026120100", None, 1e9)
        same = arch.next_regime(r1, "2026120106", 0.9, 6)
        changed = arch.next_regime(same, "2026120112", 0.3, 6)
        gap = arch.next_regime(changed, "2026120300", 0.95, 36)
        self.assertEqual((r1["role"], same["role"], changed["role"], gap["role"]),
                         ("calibration", "calibration", "validation", "calibration"))
        self.assertEqual([r["id"] for r in (r1, same, changed, gap)], [1, 1, 2, 3])
        self.assertEqual(same["anchor"], "2026120100")

    def test_pattern_correlation_and_flow_label(self):
        lon, lat = np.arange(-37.0, 57.01, 0.5), np.arange(20.0, 82.01, 0.5)
        lat2 = np.meshgrid(lon, lat)[1]
        north_low = 1015.0 - 1.5 * (lat2 - 50.0)          # pressure falls northwards: westerly flow
        self.assertTrue(arch.regime_type(north_low, lon, lat).startswith("West"))
        self.assertTrue(arch.regime_type(2030.0 - north_low, lon, lat).startswith("Ost"))
        self.assertTrue(arch.regime_type(np.full(lat2.shape, 1015.0), lon, lat).startswith("gradientschwach"))
        self.assertAlmostEqual(arch.pattern_correlation(north_low, north_low + 3.0, lon, lat), 1.0, places=6)
        self.assertAlmostEqual(arch.pattern_correlation(north_low, -north_low, lon, lat), -1.0, places=6)

    def test_fields_survive_the_archive(self):
        lon, lat = np.arange(0.0, 3.0), np.arange(40.0, 42.0)
        level = {k: np.random.default_rng(1).normal(size=(2, 3)) for k in ("thetaw", "u", "v")}
        got = {"now": {"levels": {850: level}, "surface": {"pmsl": np.full((2, 3), 101500.0)}}, "earlier": None,
               "before": {"levels": {850: level}}}
        stack, pmsl = arch.unpack_fields(arch.pack_fields(got, lon, lat))
        np.testing.assert_allclose(stack["now"][850]["thetaw"], level["thetaw"], atol=1e-5)
        self.assertIsNone(stack["earlier"])
        self.assertIn(850, stack["before"])
        np.testing.assert_allclose(pmsl, 1015.0)

    def test_version_changes_with_a_parameter(self):
        self.assertNotEqual(fa.version_id(), fa.version_id({"core_t": -2e-10}))
        self.assertTrue(fa.version_id().startswith(fa.VERSION + "+"))


if __name__ == "__main__":
    unittest.main()
