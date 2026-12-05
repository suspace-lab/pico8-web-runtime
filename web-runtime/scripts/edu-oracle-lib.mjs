"use strict";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = resolve(ROOT, "artifacts/exact-v027/oracle-manifest.json");

export function oracleManifest() {
  return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
}

export function verifyOracleFile(path) {
  const manifest = oracleManifest();
  const data = readFileSync(path);
  const digest = createHash("sha256").update(data).digest("hex");
  const problems = [];
  if (data.length !== manifest.runtime_size) problems.push(`size ${data.length} != ${manifest.runtime_size}`);
  if (digest !== manifest.runtime_sha256) problems.push(`sha256 ${digest} != ${manifest.runtime_sha256}`);
  for (const marker of manifest.required_markers || []) {
    if (!data.includes(Buffer.from(marker))) problems.push(`missing marker ${JSON.stringify(marker)}`);
  }
  if (manifest.redistributed !== false) problems.push("manifest must prohibit redistribution");
  if (problems.length) throw new Error(`oracle verification failed: ${problems.join("; ")}`);
  return { target: manifest.target, sha256: digest, size: data.length, verified: true };
}
