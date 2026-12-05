# PICO-8-compatible tools workspace

This repository contains two independent product projects that share one Git history:

| Project | Purpose | Status |
| --- | --- | --- |
| [`web-runtime/`](web-runtime/) | Existing PICO-8 web runtime research, browser compiler, player, IDE, fixtures, tests, and reproducible evidence | Active and complete enough for continued browser hardening |
| [`android-app/`](android-app/) | Commercial Android creator companion using a distributable FAKE-08-based runtime instead of the official web runtime | Installable alpha; owner/Play Console and physical-device release gates remain |

Each project owns its source, documentation, build commands, tests, artifacts, and third-party inventory. Run project commands from that project's directory unless its README says otherwise.

Shared repository-level files are intentionally limited to Git configuration, CI orchestration, and this workspace overview.

## Documentation

- Web runtime architecture, IDE, API, research findings, and roadmap: [`web-runtime/docs/`](web-runtime/docs/)
- Android product and implementation plan: [`android-app/docs/IMPLEMENTATION-PLAN.md`](android-app/docs/IMPLEMENTATION-PLAN.md)
- FAKE-08 source and license analysis for the Android runtime decision: [`android-app/docs/FAKE-08-ANALYSIS.md`](android-app/docs/FAKE-08-ANALYSIS.md)

## Quick start

Web runtime:

```bash
cd web-runtime
python3 -m http.server 8123 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8123/public/ide.html`.

Android alpha:

```bash
cd android-app
git submodule update --init --recursive
npm ci
npm run build:editor
./gradlew assembleDebug
```

The debug APK is written to `android-app/app/build/outputs/apk/debug/app-debug.apk`. See the Android README and implementation status for supported editor/runtime features and the remaining Play release gates.
