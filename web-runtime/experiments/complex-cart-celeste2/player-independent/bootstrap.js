(async function loadComplexCart() {
  const logElement = document.querySelector("#research-log");
  const statusElement = document.querySelector("#research-status");
  function log(message) {
    const timestamp = new Date().toISOString().slice(11, 23);
    logElement.textContent += `[${timestamp}] ${message}\n`;
    logElement.scrollTop = logElement.scrollHeight;
  }
  window.addEventListener("error", (event) => log(`ERROR ${event.message}`));
  window.addEventListener("unhandledrejection", (event) => log(`REJECTION ${event.reason}`));

  try {
    const [cartResponse, runtimeResponse] = await Promise.all([
      fetch("../celeste2-independent.cart", { cache: "no-store" }),
      fetch("../../../public/runtime/runtime.js"),
    ]);
    if (!cartResponse.ok) throw new Error(`cart HTTP ${cartResponse.status}`);
    if (!runtimeResponse.ok) throw new Error(`runtime HTTP ${runtimeResponse.status}`);
    const bytes = new Uint8Array(await cartResponse.arrayBuffer());
    const runtimeSource = await runtimeResponse.text();
    if (bytes.length !== 0x8000) throw new Error(`payload size ${bytes.length}`);

    const header =
      "var _cartname=[`celeste2-web.p8`];\n" +
      "var _cdpos=0; var iii=0; var ciii=0;\n" +
      `var _cartdat=[${Array.from(bytes).join(",")}];\n`;
    const combinedUrl = URL.createObjectURL(
      new Blob([header, runtimeSource], { type: "application/javascript" }),
    );
    const moduleConfig = window.Module || {};
    moduleConfig.locateFile = (path) =>
      path.endsWith(".wasm")
        ? new URL("../../../public/runtime/empty.wasm", location.href).href
        : path;
    moduleConfig.print = (...values) => {
      console.log(...values);
      const message = values.map(String).join(" ");
      if (/mount_embedded_cart:|run_cart current_filename:|audio_init_webaudio/.test(message)) {
        log(`runtime: ${message}`);
      }
      if (/run_cart current_filename: celeste2-web\.p8/.test(message)) {
        statusElement.textContent = "Celeste 2 running from independent compiler payload";
      }
    };
    moduleConfig.printErr = (...values) => {
      console.warn(...values);
      log(`warning: ${values.map(String).join(" ")}`);
    };
    window.Module = moduleConfig;
    log(`payload ready: ${bytes.length} bytes; shared runtime URL requested`);

    const script = document.createElement("script");
    script.src = combinedUrl;
    script.async = true;
    script.addEventListener("load", () => {
      URL.revokeObjectURL(combinedUrl);
      log("shared runtime loaded; click official play icon");
    });
    script.addEventListener("error", () => log("ERROR combined runtime failed"));
    document.body.appendChild(script);
  } catch (error) {
    console.error(error);
    log(`ERROR ${error.stack || error.message || String(error)}`);
    statusElement.textContent = "load error";
  }
})();
