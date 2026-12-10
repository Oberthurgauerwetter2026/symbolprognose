"""Der Prognose-Import muss ohne numpy/Pillow ladbar sein: die Schritte
«Resolve model runs», der Shard-Abruf und die Symbolprognose laufen in
Umgebungen, in denen nur `requests` installiert ist."""
import os
import subprocess
import sys
import unittest

BLOCK = """
import sys, importlib.abc
class Block(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path, target=None):
        if name.split('.')[0] in ('numpy', 'PIL', 'scipy', 'boto3'):
            raise ModuleNotFoundError(name)
sys.meta_path.insert(0, Block())
import ingest_openmeteo
print('ok')
"""


class ImportTests(unittest.TestCase):
    def test_forecast_ingest_imports_without_numpy(self):
        for flag in ("0", "1"):
            out = subprocess.run([sys.executable, "-c", BLOCK], cwd=os.path.dirname(os.path.abspath(__file__)),
                                 env={**os.environ, "ADVECT_TEST": flag}, capture_output=True, text=True)
            self.assertEqual((out.returncode, out.stdout.strip()), (0, "ok"), out.stderr[-400:])


if __name__ == "__main__":
    unittest.main()


def test_gh_error_line_names_reason_and_counts():
    import ingest_openmeteo as io

    line = io.gh_error_line("shard 4: icon-ch1 fetch failed\n100% weg")
    assert line.startswith("::error title=Open-Meteo-Import::shard 4: icon-ch1 fetch failed%0A100%25 weg")
    assert "Timeout" in line and "\n" not in line
