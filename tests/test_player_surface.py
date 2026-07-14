from __future__ import annotations

from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parent.parent


class PlayerSurfaceTests(unittest.TestCase):
    def test_hot_switch_probe_is_pinned_as_negative_boundary(self) -> None:
        probe = (ROOT / "public" / "hot-switch-reset-smoke.html").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        for marker in ("_cartdat", "_cartname", "Module.pico8Reset", "hot_switch_supported", "fresh_vm_control"):
            self.assertIn(marker, probe)
        self.assertIn('"hot-switch-reset-smoke.html"', service_worker)


if __name__ == "__main__":
    unittest.main()
