"""Schon verarbeitete Radardateien dürfen nur übersprungen werden, wenn ihr
Bild der aktuellen Generation wirklich noch vorhanden ist."""
import os
import unittest

os.environ.setdefault("R2_BUCKET", "x")
os.environ.setdefault("R2_PUBLIC_URL", "https://x")
import ingest_radar as ir

V = ir.RADAR_INGEST_VERSION
KEY = f"radar/precip/{V}/20261210T2000.png"


class AssetIndexTests(unittest.TestCase):
    def test_known_and_present_is_skipped(self):
        self.assertEqual(ir.known_asset_key({"precip/a.h5": KEY}, {KEY}, "precip", "a.h5"), KEY)

    def test_missing_image_is_processed_again(self):
        self.assertIsNone(ir.known_asset_key({"precip/a.h5": KEY}, set(), "precip", "a.h5"))

    def test_unknown_file_is_processed(self):
        self.assertIsNone(ir.known_asset_key({}, {KEY}, "precip", "a.h5"))

    def test_old_generation_is_processed_again(self):
        old = "radar/precip/v0/20261210T2000.png"
        self.assertIsNone(ir.known_asset_key({"precip/a.h5": old}, {old}, "precip", "a.h5"))

    def test_same_name_in_other_product_is_not_mixed_up(self):
        self.assertIsNone(ir.known_asset_key({"precip/a.h5": KEY}, {KEY}, "hail", "a.h5"))


if __name__ == "__main__":
    unittest.main()
