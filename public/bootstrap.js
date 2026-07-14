(async function bootstrapSelectedCart() {
  const params = new URLSearchParams(location.search);
  const cart = params.get("cart") || "a";
  const logElement = document.querySelector("#prototype-log");
  const statusElement = document.querySelector("#prototype-status");

  function log(message) {
    const timestamp = new Date().toISOString().slice(11, 23);
    if (logElement) {
      logElement.textContent += `[${timestamp}] ${message}\n`;
      logElement.scrollTop = logElement.scrollHeight;
    }
  }

  if (!/^(?:[ab]|compiled)$/.test(cart)) {
    log(`ERROR unsupported cart id: ${cart}`);
    return;
  }

  window.addEventListener("error", (event) => log(`ERROR ${event.message}`));
  window.addEventListener("unhandledrejection", (event) => log(`REJECTION ${event.reason}`));

  try {
    const runtimeResponse = await fetch("runtime/runtime.js");
    if (!runtimeResponse.ok) throw new Error(`runtime HTTP ${runtimeResponse.status}`);
    let bytes;
    let cartFilename;
    if (cart === "compiled") {
      const encoded = sessionStorage.getItem("pico8-compiled-cart");
      if (!encoded) throw new Error("no compiled payload in sessionStorage");
      const binary = atob(encoded);
      bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
      cartFilename = sessionStorage.getItem("pico8-compiled-cart-name") || "compiled.p8";
    } else {
      const response = await fetch(`carts/${cart}.cart`, { cache: "no-store" });
      if (!response.ok) throw new Error(`payload HTTP ${response.status}`);
      bytes = new Uint8Array(await response.arrayBuffer());
      cartFilename = `${cart}.p8`;
    }
    // The filename is inserted into a generated JavaScript preamble. Keep the
    // local prototype safe even if an uploaded File has unusual punctuation.
    cartFilename = String(cartFilename).replace(/[\\`\r\n]/g, "_");
    const runtimeSource = await runtimeResponse.text();
    if (bytes.length !== 0x8000) throw new Error(`payload size ${bytes.length}; expected 32768`);

    const headerSource =
      `var _cartname=[\`${cartFilename}\`];\n` +
      "var _cdpos=0; var iii=0; var ciii=0;\n" +
      `var _cartdat=[${Array.from(bytes).join(",")}];\n`;
    const combinedUrl = URL.createObjectURL(
      new Blob([headerSource, runtimeSource], { type: "application/javascript" }),
    );
    const moduleConfig = window.Module || {};
    const originalConsoleLog = console.log.bind(console);
    console.log = (...values) => {
      originalConsoleLog(...values);
      const message = values.map(String).join(" ");
      if (/audio_init_webaudio/.test(message)) log(`runtime audio: ${message}`);
    };
    moduleConfig.locateFile = (path) =>
      path.endsWith(".wasm") ? new URL("runtime/empty.wasm", location.href).href : path;
    moduleConfig.print = (...values) => {
      console.log(...values);
      const message = values.map(String).join(" ");
      log(`runtime: ${message}`);
      if (/run_cart current_filename:/.test(message) && statusElement) {
        statusElement.textContent = `Cart ${cartFilename} running`;
      }
    };
    moduleConfig.printErr = (...values) => {
      console.warn(...values);
      log(`runtime warning: ${values.map(String).join(" ")}`);
    };
    window.Module = moduleConfig;

    log(`payload ready: Cart ${cart.toUpperCase()}, ${bytes.length} bytes, shell audio=${window.pico8_audio_context?.state || "missing"}`);

    const runtime = document.createElement("script");
    runtime.src = combinedUrl;
    runtime.async = true;
    runtime.addEventListener("load", () => {
      URL.revokeObjectURL(combinedUrl);
      log("shared runtime.js loaded into one combined in-memory script");
      if (statusElement) statusElement.textContent = `Cart ${cart.toUpperCase()} runtime loaded`;
    });
    runtime.addEventListener("error", () => {
      URL.revokeObjectURL(combinedUrl);
      log("ERROR combined runtime script failed to load");
    });
    document.body.appendChild(runtime);
  } catch (error) {
    console.error(error);
    log(`ERROR ${error.stack || error.message || String(error)}`);
    if (statusElement) statusElement.textContent = "load error";
  }
})();
