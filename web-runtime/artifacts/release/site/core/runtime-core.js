"use strict";

import { validatePayload } from "../cart-format.js";
import { normalizeProject, normalizeProjectFilename } from "./project-model.js";

function requireMethod(value, method, port) {
  if (!value || typeof value[method] !== "function") {
    throw new TypeError(`${port} adapter must implement ${method}()`);
  }
  return value;
}

/** Convert the project model to the compiler port's byte-oriented request. */
export function prepareCompileRequest(value) {
  const project = normalizeProject(value);
  const files = Object.fromEntries(
    Object.entries(project.files).map(([name, source]) => [name, new TextEncoder().encode(source)]),
  );
  return { project, files, main: project.main };
}

/** Validate and detach a compiler/player artifact at the core boundary. */
export function normalizeCompileArtifact(value, fallbackFilename = "compiled.p8") {
  if (!value || typeof value !== "object") throw new TypeError("compile result must be an object");
  return {
    ...value,
    payload: validatePayload(value.payload),
    filename: normalizeProjectFilename(value.filename || fallbackFilename),
    manifest: value.manifest && typeof value.manifest === "object" ? value.manifest : {},
  };
}

/**
 * UI-independent application service for compile/run workflows.
 *
 * The compiler and player are injected ports. BrowserCompiler/Pico8Player are
 * the current browser adapters, while tests, a native shell, or a future UI can
 * provide different implementations without changing this module.
 */
export class Pico8RuntimeCore {
  constructor({ compiler, player = null } = {}) {
    this.compiler = requireMethod(compiler, "compile", "compiler");
    this.player = player == null ? null : requireMethod(player, "load", "player");
  }

  async ready() {
    return this.compiler.ready == null ? undefined : await this.compiler.ready;
  }

  async compile(projectValue, options = {}) {
    const request = prepareCompileRequest(projectValue);
    await this.ready();
    const result = await this.compiler.compile(request.files, request.main, options);
    return normalizeCompileArtifact(result, request.main);
  }

  async run(artifactValue, options = {}) {
    const player = requireMethod(this.player, "load", "player");
    requireMethod(player, "start", "player");
    const artifact = normalizeCompileArtifact(artifactValue, options.filename || "compiled.p8");
    await player.load(artifact.payload, { ...options, filename: options.filename || artifact.filename });
    await player.start();
    return artifact;
  }

  async compileAndRun(projectValue, options = {}) {
    const artifact = await this.compile(projectValue, options.compile);
    await this.run(artifact, options.player);
    return artifact;
  }

  dispose() {
    if (typeof this.compiler.dispose === "function") this.compiler.dispose();
    if (typeof this.player?.dispose === "function") this.player.dispose();
  }
}
