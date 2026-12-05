"use strict";

// Pure resource-navigation model. Resource kinds remain the transaction and
// source-writeback boundary; workspaces only group related editors for the UI.

export const RESOURCE_KINDS = Object.freeze(["sprite", "map", "flags", "music", "sfx", "label"]);

export const RESOURCE_WORKSPACES = Object.freeze([
  Object.freeze({ id: "graphics", label: "Graphics", kinds: Object.freeze(["sprite", "label"]) }),
  Object.freeze({ id: "map", label: "Map", kinds: Object.freeze(["map"]) }),
  Object.freeze({ id: "flags", label: "Flags", kinds: Object.freeze(["flags"]) }),
  Object.freeze({ id: "audio", label: "Audio", kinds: Object.freeze(["sfx", "music"]) }),
]);

const WORKSPACE_BY_ID = new Map(RESOURCE_WORKSPACES.map(workspace => [workspace.id, workspace]));
const WORKSPACE_BY_KIND = new Map(RESOURCE_WORKSPACES.flatMap(workspace => workspace.kinds.map(kind => [kind, workspace])));

export function resourceKindLabel(kind) {
  if (!RESOURCE_KINDS.includes(kind)) throw new RangeError(`unknown resource kind: ${kind}`);
  return kind === "sfx" ? "SFX" : kind[0].toUpperCase() + kind.slice(1);
}

export function resourceWorkspaceForKind(kind) {
  const workspace = WORKSPACE_BY_KIND.get(kind);
  if (!workspace) throw new RangeError(`unknown resource kind: ${kind}`);
  return workspace;
}

export function resourceKindForWorkspace(workspaceId, preferredKind = null) {
  const workspace = WORKSPACE_BY_ID.get(workspaceId);
  if (!workspace) throw new RangeError(`unknown resource workspace: ${workspaceId}`);
  return preferredKind && workspace.kinds.includes(preferredKind) ? preferredKind : workspace.kinds[0];
}
