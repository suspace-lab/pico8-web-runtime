#!/usr/bin/env node

import { readFile } from "node:fs/promises";

const HELP = `Usage: inspect_wasm.mjs [--text | --json | --imports | --exports] <module.wasm>

Inspect a WebAssembly module with Node's native WebAssembly API.

Options:
  --text       Print stable tab-separated sections (default).
  --json       Print stable, pretty-printed JSON.
  --imports    Print only imports as: kind, module, name (TSV).
  --exports    Print only exports as: kind, name (TSV).
  -h, --help   Show this help.

Entries are sorted by module, name, and kind for reproducible output. Export
entries use null for module because WebAssembly.Module.exports() does not
associate an export with a module name.
`;

function parseArgs(argv) {
  let format = "text";
  let input = null;

  for (const arg of argv) {
    if (arg === "-h" || arg === "--help") {
      return { help: true, format, input };
    }
    if (arg === "--json") {
      format = "json";
      continue;
    }
    if (arg === "--text") {
      format = "text";
      continue;
    }
    if (arg === "--imports") {
      format = "imports";
      continue;
    }
    if (arg === "--exports") {
      format = "exports";
      continue;
    }
    if (arg.startsWith("-")) {
      throw new Error(`unknown option: ${arg}`);
    }
    if (input !== null) {
      throw new Error("expected exactly one WebAssembly file");
    }
    input = arg;
  }

  if (input === null) {
    throw new Error("missing WebAssembly file");
  }
  return { help: false, format, input };
}

function compareText(left, right) {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

function compareEntries(left, right) {
  return (
    compareText(left.module ?? "", right.module ?? "") ||
    compareText(left.name, right.name) ||
    compareText(left.kind, right.kind)
  );
}

function inspect(module) {
  const imports = WebAssembly.Module.imports(module)
    .map(({ module: moduleName, name, kind }) => ({
      kind,
      module: moduleName,
      name,
    }))
    .sort(compareEntries);

  const exports = WebAssembly.Module.exports(module)
    .map(({ name, kind }) => ({ kind, module: null, name }))
    .sort(compareEntries);

  return { imports, exports };
}

function textSection(name, entries) {
  const lines = [`${name}\t${entries.length}`, "kind\tmodule\tname"];
  for (const entry of entries) {
    lines.push(
      `${JSON.stringify(entry.kind)}\t${JSON.stringify(entry.module)}\t${JSON.stringify(entry.name)}`,
    );
  }
  return lines.join("\n");
}

function renderText(result) {
  return `${textSection("imports", result.imports)}\n\n${textSection("exports", result.exports)}\n`;
}

function renderImports(entries) {
  return `${entries.map((entry) => `${entry.kind}\t${entry.module}\t${entry.name}`).join("\n")}\n`;
}

function renderExports(entries) {
  return `${entries.map((entry) => `${entry.kind}\t${entry.name}`).join("\n")}\n`;
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`inspect_wasm.mjs: ${error.message}`);
    console.error("Try 'inspect_wasm.mjs --help' for usage.");
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  let bytes;
  try {
    bytes = await readFile(options.input);
  } catch (error) {
    throw new Error(`cannot read ${JSON.stringify(options.input)}: ${error.message}`);
  }

  let module;
  try {
    module = new WebAssembly.Module(bytes);
  } catch (error) {
    throw new Error(`cannot compile ${JSON.stringify(options.input)}: ${error.message}`);
  }

  const result = inspect(module);
  if (options.format === "json") {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (options.format === "imports") {
    process.stdout.write(renderImports(result.imports));
  } else if (options.format === "exports") {
    process.stdout.write(renderExports(result.exports));
  } else {
    process.stdout.write(renderText(result));
  }
}

main().catch((error) => {
  console.error(`inspect_wasm.mjs: ${error.message}`);
  process.exitCode = 1;
});
