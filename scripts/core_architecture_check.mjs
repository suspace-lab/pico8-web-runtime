#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  mergeProjects,
  normalizeProject,
  parseProjectArchive,
  serializeProjectArchive,
} from "../public/core/project-model.js";
import {
  createProjectFromTemplate,
  listProjectTemplates,
  projectTemplateInfo,
} from "../public/core/project-templates.js";
import {
  RESOURCE_WORKSPACES,
  resourceKindForWorkspace,
  resourceWorkspaceForKind,
} from "../public/core/resource-workspaces.js";
import { Pico8RuntimeCore } from "../public/core/runtime-core.js";
import { makeProjectArchive, readProjectArchive } from "../public/project-store.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const project = normalizeProject({
  files: {
    "main.p8": "__lua__\n#include lib/player.lua\n",
    "lib/player.lua": "function draw_player() end\n",
  },
  active: "lib/player.lua",
  main: "main.p8",
});

const payload = Uint8Array.from({ length: 0x8000 }, (_, index) => index & 0xff);
const archiveText = serializeProjectArchive(project, {
  payload,
  payloadFilename: "build/main.p8",
  payloadSource: "core-test",
  exportedAt: "2026-07-15T00:00:00.000Z",
});
const archive = parseProjectArchive(archiveText);
assert.deepEqual(archive.project, project);
assert.deepEqual(archive.payload, payload);
assert.equal(archive.payloadFilename, "build/main.p8");
const compatibilityArchive = await readProjectArchive(makeProjectArchive(project, {
  payload,
  payloadFilename: "build/main.p8",
  exportedAt: "2026-07-15T00:00:00.000Z",
}));
assert.deepEqual(compatibilityArchive.project, project);
assert.deepEqual(compatibilityArchive.payload, payload);

const merged = mergeProjects(project, {
  files: { "main.p8": "__lua__\nprint('incoming')\n" },
  active: "main.p8",
  main: "main.p8",
});
assert.deepEqual(merged.renames, [{ from: "main.p8", to: "main.imported.p8" }]);
assert.equal(merged.project.main, "main.p8");

const templates = listProjectTemplates();
assert.deepEqual(templates.map(template => template.id), ["hello", "platformer", "multifile", "blank"]);
assert.deepEqual(projectTemplateInfo("multifile").files, ["main.p8", "lib/player.lua"]);
const platformerProject = createProjectFromTemplate("platformer");
assert.match(platformerProject.files["main.p8"], /btnp\(4\)/);
const firstHelloProject = createProjectFromTemplate("hello");
firstHelloProject.files["main.p8"] = "mutated";
assert.notEqual(createProjectFromTemplate("hello").files["main.p8"], "mutated", "template instances must be detached");
assert.throws(() => createProjectFromTemplate("missing"), /unknown project template/);

assert.deepEqual(RESOURCE_WORKSPACES.map(workspace => workspace.id), ["graphics", "map", "flags", "audio"]);
assert.deepEqual(resourceWorkspaceForKind("label").kinds, ["sprite", "label"]);
assert.deepEqual(resourceWorkspaceForKind("sfx").kinds, ["sfx", "music"]);
assert.equal(resourceWorkspaceForKind("sfx").id, "audio");
assert.equal(resourceKindForWorkspace("audio", "sfx"), "sfx");
assert.equal(resourceKindForWorkspace("audio", "label"), "sfx");

const calls = [];
const compiler = {
  ready: Promise.resolve({ adapter: "fake" }),
  async compile(files, main, options) {
    calls.push({ type: "compile", files, main, options });
    return { payload, filename: main, manifest: { adapter: "fake" } };
  },
};
const player = {
  async load(bytes, options) { calls.push({ type: "load", bytes, options }); },
  start() { calls.push({ type: "start" }); },
};
const core = new Pico8RuntimeCore({ compiler, player });
const artifact = await core.compile(project, { forceCompress: true });
assert.equal(calls[0].main, "main.p8");
assert.ok(calls[0].files["main.p8"] instanceof Uint8Array);
assert.equal(new TextDecoder().decode(calls[0].files["lib/player.lua"]), project.files["lib/player.lua"]);
assert.deepEqual(calls[0].options, { forceCompress: true });
await core.run(artifact);
assert.deepEqual(calls.map(call => call.type), ["compile", "load", "start"]);
assert.notEqual(calls[1].bytes, payload, "core must detach payloads at its public boundary");
assert.deepEqual(calls[1].bytes, payload);

for (const relative of ["public/core/project-model.js", "public/core/project-templates.js", "public/core/resource-workspaces.js", "public/core/runtime-core.js"]) {
  const source = fs.readFileSync(path.join(root, relative), "utf8");
  for (const browserOnly of ["document.", "window.", "indexedDB", "localStorage", "new Worker", "new Blob", "new File"]) {
    assert.equal(source.includes(browserOnly), false, `${relative} must not depend on ${browserOnly}`);
  }
}

const ideSource = fs.readFileSync(path.join(root, "public/ide.js"), "utf8");
assert.match(ideSource, /import \{ Pico8RuntimeCore \} from "\.\/core\/runtime-core\.js/);
assert.match(ideSource, /from "\.\/core\/project-templates\.js/);
assert.match(ideSource, /state\.core\.compile\(/);
assert.match(ideSource, /state\.core\.run\(/);
for (const bypass of ["state.compiler.compile(", "state.player.load(", "state.player.start("]) {
  assert.equal(ideSource.includes(bypass), false, `IDE must use the core port instead of ${bypass}`);
}
const storeSource = fs.readFileSync(path.join(root, "public/project-store.js"), "utf8");
assert.match(storeSource, /from "\.\/core\/project-model\.js"/);
const serviceWorkerSource = fs.readFileSync(path.join(root, "public/service-worker.js"), "utf8");
for (const asset of ["core/project-model.js", "core/project-templates.js", "core/resource-workspaces.js", "core/runtime-core.js"]) assert.ok(serviceWorkerSource.includes(`"${asset}"`));

console.log("core: project model and injected compile/player ports verified without browser globals");
