"""DWD is independent; smaller caches and 72-h series stay alive."""
import json
import os
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
import re
import ingest_openmeteo as ingest

class DwdWorkflowTest(unittest.TestCase):
    def test_jobs_are_independent_and_sums_are_unchanged(self):
        text = (Path(__file__).resolve().parents[1] / '.github/workflows/openmeteo-ingest.yml').read_text()
        parts = re.split(r'^  ([a-z-]+):\n', text.split('jobs:\n', 1)[1], flags=re.M)
        jobs = dict(zip(parts[1::2], parts[2::2]))
        self.assertEqual(set(jobs), {'radar-dwd', 'auxiliary-cache', 'sum-series'})
        for job in jobs.values():
            self.assertNotIn('    needs:', job)
            self.assertNotIn('    strategy:', job)
        self.assertIn('run: python -u scripts/ingest_icon_d2.py', jobs['radar-dwd'])
        self.assertIn('run: python -u scripts/ingest_model_series.py', jobs['sum-series'])
        self.assertIn('ONLY_AUXILIARY: "1"', jobs['auxiliary-cache'])

    def test_auxiliary_fetch_keeps_small_grids_and_never_writes_radar(self):
        s3 = MagicMock()
        prev = {'phaseA': ['symbol'], 'phase1': ['old'], 'phase2': ['old2'], 'phaseC': ['bias']}
        with patch.dict(os.environ, {'ONLY_AUXILIARY': '1', 'SKIP_PHASEA': '1', 'ADVECT_TEST': '0',
                                     'R2_BUCKET': 'test', 'R2_PUBLIC_URL': 'https://example.test'}, clear=True), \
             patch.object(ingest, 'make_s3', return_value=s3), \
             patch.object(ingest, 'read_existing_payload', return_value=prev), \
             patch.object(ingest, 'load_reality', return_value={}), \
             patch.object(ingest, 'chunk_fetch', return_value=None) as fetch, \
             patch.object(ingest, 'rasterize_forecast_pngs') as render:
            ingest.main()
        self.assertEqual([c.args[0] for c in fetch.call_args_list], ['phase1', 'phase2', 'phaseC'])
        self.assertEqual(len(fetch.call_args_list[0].args[2]), 22 * 36)
        render.assert_not_called()
        self.assertEqual(s3.put_object.call_count, 1)
        self.assertEqual(s3.put_object.call_args.kwargs['Key'], 'openmeteo/forecast.json')
        body = json.loads(s3.put_object.call_args.kwargs['Body'])
        self.assertEqual(body['phaseA'], ['symbol'])
        self.assertEqual(body['phase1'], ['old'])
        self.assertEqual(body['phase2'], ['old2'])

if __name__ == '__main__':
    unittest.main()
