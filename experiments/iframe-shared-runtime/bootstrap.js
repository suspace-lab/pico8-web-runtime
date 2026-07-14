(async function bootstrapSelectedCart() {
  const params = new URLSearchParams(location.search);
  const cart = params.get("cart") || "a";
  if (!/^[ab]$/.test(cart)) throw new Error(`unsupported cart id: ${cart}`);

  function notify(event, details = {}) {
    parent.postMessage({ source: "pico8-runtime-prototype", event, cart, ...details }, location.origin);
  }

  try {
    const response = await fetch(`carts/${cart}.cart`, { cache: "no-store" });
    if (!response.ok) throw new Error(`payload HTTP ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== 0x8000) throw new Error(`payload size ${bytes.length}; expected 32768`);

    window._cartname = [`${cart}.p8`];
    window._cdpos = 0;
    window.iii = 0;
    window.ciii = 0;
    window._cartdat = Array.from(bytes);
    const shellAudioState = window.pico8_audio_context?.state || "missing";
    // Automated/embedded browsers can leave the shell-owned context suspended
    // even after clicking the iframe. In that case let the common runtime create
    // its own context instead of blocking startup on the unusable shell context.
    if (window.pico8_audio_context?.state === "suspended") {
      window.pico8_audio_context.close().catch(() => {});
      window.pico8_audio_context = undefined;
    }
    const moduleConfig = window.Module || {};
    Object.assign(moduleConfig, {
      print(...values) {
        console.log(...values);
        notify("runtime-log", { message: values.map(String).join(" ") });
      },
      printErr(...values) {
        console.warn(...values);
        notify("runtime-warning", { message: values.map(String).join(" ") });
      },
      onRuntimeInitialized() {
        notify("runtime-initialized", { payloadBytes: bytes.length });
      },
    });
    window.Module = moduleConfig;
    notify("payload-ready", {
      payloadBytes: bytes.length,
      audioContextState: shellAudioState,
      runtimeOwnsAudio: !window.pico8_audio_context,
      hasCanvas: Boolean(window.Module?.canvas),
    });

    const runtime = document.createElement("script");
    runtime.src = "runtime/runtime.js";
    runtime.async = true;
    runtime.addEventListener("load", () => notify("runtime-script-loaded"));
    runtime.addEventListener("error", () => notify("error", { message: "runtime.js failed to load" }));
    document.body.appendChild(runtime);
  } catch (error) {
    console.error(error);
    notify("error", { message: error.stack || error.message || String(error) });
  }
})();
