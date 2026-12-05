from __future__ import annotations

from pathlib import Path
import json
import unittest


ROOT = Path(__file__).resolve().parent.parent


class PlayerSurfaceTests(unittest.TestCase):
    def test_prototype_build_preserves_multi_instance_bridge_and_music_fixture(self) -> None:
        shell = (ROOT / "public" / "index.html").read_text(encoding="utf-8")
        player_sdk = (ROOT / "public" / "player-sdk.js").read_text(encoding="utf-8")
        ide_css = (ROOT / "public" / "ide.css").read_text(encoding="utf-8")
        manifest = json.loads((ROOT / "public" / "manifest.json").read_text(encoding="utf-8"))
        self.assertIn('new URLSearchParams(location.search).get("instance")', shell)
        self.assertIn("showPrototypeControls", player_sdk)
        self.assertIn('querySelector("#prototype-controls")?.setAttribute("hidden", "")', player_sdk)
        self.assertIn('embedded=1', player_sdk)
        self.assertIn('width:calc(100% - 112px)', shell)
        self.assertIn('margin-left:56px', shell)
        self.assertIn('width:min(calc(72vh + 112px),832px)', ide_css)
        self.assertEqual(3, manifest["cart_count"])
        self.assertIn("public/carts/music_resource.cart", [entry["path"] for entry in manifest["files"]])

    def test_hot_switch_probe_is_pinned_as_negative_boundary(self) -> None:
        probe = (ROOT / "public" / "hot-switch-reset-smoke.html").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        for marker in ("_cartdat", "_cartname", "Module.pico8Reset", "hot_switch_supported", "fresh_vm_control"):
            self.assertIn(marker, probe)
        self.assertIn('"hot-switch-reset-smoke.html"', service_worker)

    def test_browser_compiler_defaults_to_local_pyodide_with_explicit_cdn_fallback(self) -> None:
        worker = (ROOT / "public" / "compiler-worker.js").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        self.assertIn('searchParams.get("pyodide") === "cdn"', worker)
        self.assertIn('pyodide_mode: useCdn ? "cdn" : "local"', worker)
        for asset in (
            '"compiler.html"',
            '"compiler-smoke.html"',
            '"compiler-performance-smoke.html"',
            '"compiler-state-smoke.html"',
            '"multicart-load-smoke.html"',
            'compiler/pyodide/0.26.2/pyodide.js',
            'compiler/pyodide/0.26.2/pyodide.asm.wasm',
            'compiler/pyodide/0.26.2/python_stdlib.zip',
        ):
            self.assertIn(asset, service_worker)

    def test_bundled_load_smoke_is_pinned_as_same_vm_positive_boundary(self) -> None:
        smoke = (ROOT / "public" / "multicart-load-smoke.html").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        evidence = (ROOT / "artifacts" / "browser" / "multicart-load-verification.json").read_text(encoding="utf-8")
        official_evidence = (ROOT / "artifacts" / "browser" / "multicart-load-official-verification.json").read_text(encoding="utf-8")
        for marker in ("loadCarts", "same_document", "same_module", "multicart_load_data.p8"):
            self.assertIn(marker, smoke)
        for marker in ('"status": "ok"', '"same_document": true', '"same_module": true', 'run_cart current_filename: multicart_load_data.p8'):
            self.assertIn(marker, evidence)
            self.assertIn(marker, official_evidence)
        self.assertIn('"payload_origin": "official_cli_export"', official_evidence)
        self.assertIn('pico8-web-runtime-shell-v32', service_worker)
        self.assertIn('cache: "reload"', service_worker)
        self.assertIn('"cart-source.js"', service_worker)
        self.assertIn('"resource-workspace.js"', service_worker)
        self.assertIn('"resource-audio-preview.js"', service_worker)
        self.assertIn('"resource-workspace-smoke.html"', service_worker)
        self.assertIn('"core/runtime-core.js"', service_worker)

    def test_project_templates_have_visible_preview_and_pure_core_catalog(self) -> None:
        shell = (ROOT / "public" / "ide.html").read_text(encoding="utf-8")
        ide = (ROOT / "public" / "ide.js").read_text(encoding="utf-8")
        templates = (ROOT / "public" / "core" / "project-templates.js").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        for marker in ('New project template', 'id="new-project-name"', 'id="template-preview"', 'id="new-project"'):
            self.assertIn(marker, shell)
        for marker in ("renderProjectTemplateSelection", "createProjectFromTemplate", "Current project stays unchanged"):
            self.assertIn(marker, ide)
        for marker in ("listProjectTemplates", "projectTemplateInfo", "normalizeProject"):
            self.assertIn(marker, templates)
        for browser_only in ("document.", "window.", "localStorage", "indexedDB"):
            self.assertNotIn(browser_only, templates)
        self.assertIn('"core/project-templates.js"', service_worker)

    def test_resource_workspace_exposes_all_editors_and_semantic_codecs(self) -> None:
        shell = (ROOT / "public" / "ide.html").read_text(encoding="utf-8")
        workspace = (ROOT / "public" / "resource-workspace.js").read_text(encoding="utf-8")
        workspace_model = (ROOT / "public" / "core" / "resource-workspaces.js").read_text(encoding="utf-8")
        audio_preview = (ROOT / "public" / "resource-audio-preview.js").read_text(encoding="utf-8")
        audio_engine = (ROOT / "public" / "pico-audio-engine.js").read_text(encoding="utf-8")
        cart_source = (ROOT / "public" / "cart-source.js").read_text(encoding="utf-8")
        ide = (ROOT / "public" / "ide.js").read_text(encoding="utf-8")
        cart_format = (ROOT / "public" / "cart-format.js").read_text(encoding="utf-8")
        renderer = (ROOT / "public" / "pico-renderer.js").read_text(encoding="utf-8")
        scene = (ROOT / "public" / "pico-scene.js").read_text(encoding="utf-8")
        renderer_browser = (ROOT / "public" / "pico-renderer-browser.js").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        smoke = (ROOT / "public" / "resource-workspace-smoke.html").read_text(encoding="utf-8")
        for marker in ('data-workspace-target="code"', 'data-workspace-target="resources"', 'data-workspace-target="run"'):
            self.assertIn(marker, shell)
        for marker in ('"sprite"', '"map"', '"flags"', '"music"', '"sfx"', '"label"', "TransactionHistory", "rasterLine", "floodFill", "edit-channel-sfx"):
            self.assertIn(marker, workspace)
        for marker in ('id: "graphics"', 'id: "audio"', 'Object.freeze(["sfx", "music"])', "resourceWorkspaceForKind", "resourceKindForWorkspace"):
            self.assertIn(marker, workspace_model)
        for marker in ("Why the map starts with Sprite 0", "preview-channel", "stop-preview", "renderSfxBrowser", "sfx-copy-prev", "SFX pitch grid"):
            self.assertIn(marker, workspace)
        self.assertIn('kind === "flags"', workspace)
        for marker in ("buildSfxTimeline", "buildMusicPatternTimeline", "createResourceAudioPreview"):
            self.assertIn(marker, audio_preview)
        for marker in ("renderSfxPcm", "renderMusicPatternPcm", "sampleBuiltinWaveform", "encodeWav"):
            self.assertIn(marker, audio_engine)
        self.assertIn('"pico-audio-engine.js"', service_worker)
        self.assertIn('"pico-renderer.js"', service_worker)
        self.assertIn('"pico-scene.js"', service_worker)
        self.assertIn('"pico-renderer-browser.js"', service_worker)
        for marker in ("codeViewFromSource", "writeCodeView", "CODE_HIDDEN_SECTION_NAMES"):
            self.assertIn(marker, cart_source)
        for marker in ("editorSourceFor", "commitSourceEditor", "editorSource: elements.source.value"):
            self.assertIn(marker, ide)
        for marker in ("decodeMusicCell", "encodeMusicCell", "decodeSfxNote", "encodeSfxNote", "readSfxProperties", "writeSfxProperties"):
            self.assertIn(marker, cart_format)
        for marker in ("PicoRenderer", "rectfill", "circfill", "sspr", "map", "framebuffer", "rgba", "rgb565", "sget", "mget", "fget"):
            self.assertIn(marker, renderer)
        for marker in ("renderPicoScene", "preset", "commands", "template", "title", "author"):
            self.assertIn(marker, scene)
        for marker in ("drawRendererToCanvas", "encodeRendererPng", "imageSmoothingEnabled"):
            self.assertIn(marker, renderer_browser)
        for marker in ("before_compile_editable", "source_sections", "undo_redo", "round_trip", "invalid_source_read_only", "palette_match", "flags_main_grid", "local_preview_ui", "grouped_navigation", "audio_handoff", "audio_sfx_first", "sfx_compact_editor"):
            self.assertIn(marker, smoke)

    def test_independent_media_lab_composes_audio_renderer_and_png(self) -> None:
        lab = (ROOT / "public" / "media-lab.html").read_text(encoding="utf-8")
        service_worker = (ROOT / "public" / "service-worker.js").read_text(encoding="utf-8")
        for marker in ("renderMusicPatternPcm", "encodeWav", "renderPicoScene", "drawRendererToCanvas", "encodeRendererPng", "rgb565", "encodeSceneP8Png", "official_cli_invoked: false"):
            self.assertIn(marker, lab)
        self.assertIn('"media-lab.html"', service_worker)

    def test_compiler_state_smoke_covers_stale_includes_and_queued_requests(self) -> None:
        smoke = (ROOT / "public" / "compiler-state-smoke.html").read_text(encoding="utf-8")
        worker = (ROOT / "public" / "compiler-worker.js").read_text(encoding="utf-8")
        evidence = json.loads((ROOT / "artifacts" / "browser" / "compiler-state-verification.json").read_text(encoding="utf-8"))
        for marker in (
            "stale_include_rejected",
            "Promise.all",
            "compiler-worker.js?smoke=state",
            "lib.lua",
        ):
            self.assertIn(marker, smoke)
        for marker in (
            "let compileQueue = Promise.resolve()",
            "shutil.rmtree(\"${root}\", ignore_errors=True)",
            "function enqueueCompile(request)",
        ):
            self.assertIn(marker, worker)
        self.assertEqual("ok", evidence["status"])
        self.assertTrue(evidence["stale_include_rejected"])
        self.assertEqual(["a.p8", "b.p8"], evidence["concurrent_filenames"])
        self.assertFalse(evidence["official_cli_invoked"])


if __name__ == "__main__":
    unittest.main()
