"""Guard the user-approved model removal without changing ICON imports."""
import ast
from pathlib import Path
import unittest


class RemovedModelTests(unittest.TestCase):
    def test_symbol_request_keeps_other_models_but_not_arome(self):
        tree = ast.parse(Path(__file__).with_name("ingest_openmeteo.py").read_text())
        requests = []
        for node in ast.walk(tree):
            if isinstance(node, ast.Assign) and any(
                isinstance(target, ast.Name) and target.id == "pa" for target in node.targets
            ) and isinstance(node.value, ast.Dict):
                for key, value in zip(node.value.keys, node.value.values):
                    if isinstance(key, ast.Constant) and key.value == "models":
                        requests.append(ast.literal_eval(value))
        self.assertEqual(requests, ["icon_seamless,icon_d2,arpege_europe,gfs_global"])


if __name__ == "__main__":
    unittest.main()