from __future__ import annotations

from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parent.parent


class BrowserWorkerHardeningTests(unittest.TestCase):
    def test_worker_serializes_and_resets_compilation_state(self) -> None:
        worker = (ROOT / "public" / "compiler-worker.js").read_text(encoding="utf-8")
        self.assertIn("let compileQueue = Promise.resolve()", worker)
        self.assertIn("compileQueue = compileQueue", worker)
        self.assertIn(".then(() => compile(request))", worker)
        self.assertIn('shutil.rmtree("${root}", ignore_errors=True)', worker)
        self.assertIn('Path("${root}").mkdir(parents=True, exist_ok=True)', worker)

    def test_worker_keeps_request_id_on_queued_failures(self) -> None:
        worker = (ROOT / "public" / "compiler-worker.js").read_text(encoding="utf-8")
        self.assertIn("id: request?.id", worker)
        self.assertIn("if (!request || request.type !== \"compile\") return;", worker)


if __name__ == "__main__":
    unittest.main()
