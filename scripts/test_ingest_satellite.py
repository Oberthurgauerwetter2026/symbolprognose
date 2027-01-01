"""Satelliten-Zwischenspeicher: nur Fehlendes holen, nie Leer- oder Doppelbilder."""
import io
import itertools
import json
import random
import tempfile
import unittest
from datetime import datetime, timezone

from PIL import Image

import ingest_satellite as sat

NOW = datetime(2027, 1, 1, 10, 17, tzinfo=timezone.utc)


def jpeg(seed: int, blank: bool = False) -> bytes:
    """Testbild; je Startwert ein deutlich anderes Blockmuster."""
    image = Image.new("RGB", (64, 64), (60, 60, 60))
    if not blank:
        pick = random.Random(seed)
        for x in range(0, 64, 8):
            for y in range(0, 64, 8):
                image.paste((pick.randrange(256),) * 3, (x, y, x + 8, y + 8))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=100)
    return out.getvalue()


class Fetch:
    def __init__(self, body=None):
        self.urls: list[str] = []
        self.body = body
        self.seed = itertools.count(1)

    def __call__(self, url: str) -> bytes:
        self.urls.append(url)
        return self.body or jpeg(next(self.seed))


class SatelliteCacheTest(unittest.TestCase):
    def test_time_axis_matches_app(self):
        times = sat.frame_times(NOW, 10, 30)
        self.assertEqual(len(times), 18)
        self.assertEqual(sat.iso(times[-1]), "2027-01-01T09:40:00.000Z")

    def test_second_run_downloads_nothing_new(self):
        with tempfile.TemporaryDirectory() as root:
            store = sat.DirStore(root)
            first = Fetch()
            sat.run(store, NOW, fetch=first)
            self.assertTrue(first.urls)
            manifest = json.loads(store.get(sat.MANIFEST_KEY))
            newest = manifest["regions"]["alpen-ch"]["frames"][-1]
            self.assertIsNotNone(store.get(newest["wide"]))
            self.assertIsNotNone(store.get(newest["compact"]))
            second = Fetch()
            sat.run(store, NOW, fetch=second)
            self.assertEqual(second.urls, [])

    def test_blank_images_are_never_published(self):
        with tempfile.TemporaryDirectory() as root:
            store = sat.DirStore(root)
            self.assertEqual(sat.run(store, NOW, fetch=Fetch(jpeg(1, blank=True))), 0)
            manifest = json.loads(store.get(sat.MANIFEST_KEY))
            self.assertEqual(manifest["regions"]["alpen-ch"]["frames"], [])

    def test_repeated_image_is_not_frozen_under_a_new_time(self):
        with tempfile.TemporaryDirectory() as root:
            store = sat.DirStore(root)
            sat.run(store, NOW, fetch=Fetch(jpeg(7)))
            frames = json.loads(store.get(sat.MANIFEST_KEY))["regions"]["alpen-ch"]["frames"]
            self.assertEqual(len(frames), 1)


if __name__ == "__main__":
    unittest.main()
