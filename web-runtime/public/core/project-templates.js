"use strict";

// Pure project-template catalog. This module owns template metadata and project
// creation, but deliberately has no DOM, storage, prompt, or browser dependencies.

import { normalizeProject } from "./project-model.js";

export const DEFAULT_PROJECT_SOURCE = `pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _draw()
 cls()
 print("hello from the browser IDE", 12, 58, 7)
end
`;

const BLANK_SOURCE = `pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _update()
end

function _draw()
 cls()
end
`;

const PLATFORMER_SOURCE = `pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
local p={x=60,y=96,dx=0,dy=0}
function _update60()
 p.dx=(btn(1) and 1 or 0)-(btn(0) and 1 or 0)
 if btnp(4) and p.y>=96 then p.dy=-3 end
 p.dy=min(p.dy+.16,3)
 p.x=mid(0,p.x+p.dx,120)
 p.y=min(96,p.y+p.dy)
end
function _draw()
 cls(12)
 rectfill(0,104,127,127,3)
 rectfill(p.x,p.y,p.x+7,p.y+7,8)
 print("arrows + z",40,8,7)
end
`;

const MULTIFILE_MAIN_SOURCE = `pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
#include lib/player.lua
function _update() update_player() end
function _draw() cls(1) draw_player() end
`;

const MULTIFILE_PLAYER_SOURCE = `local player={x=60,y=60}
function update_player()
 player.x=mid(0,player.x+(btn(1) and 1 or 0)-(btn(0) and 1 or 0),120)
 player.y=mid(0,player.y+(btn(3) and 1 or 0)-(btn(2) and 1 or 0),120)
end
function draw_player()
 rectfill(player.x,player.y,player.x+7,player.y+7,11)
 print("included from lib/player.lua",10,10,7)
end
`;

const TEMPLATE_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: "hello",
    label: "Hello world",
    description: "One-file cart that draws a browser IDE greeting.",
    suggestedName: "hello-game",
    files: Object.freeze({ "main.p8": DEFAULT_PROJECT_SOURCE }),
    active: "main.p8",
    main: "main.p8",
  }),
  Object.freeze({
    id: "platformer",
    label: "Platformer starter",
    description: "Movement, jump physics, ground, and a starter player.",
    suggestedName: "platformer-game",
    files: Object.freeze({ "main.p8": PLATFORMER_SOURCE }),
    active: "main.p8",
    main: "main.p8",
  }),
  Object.freeze({
    id: "multifile",
    label: "Multi-file cart",
    description: "A main cart using #include with a separate player module.",
    suggestedName: "multi-file-game",
    files: Object.freeze({
      "main.p8": MULTIFILE_MAIN_SOURCE,
      "lib/player.lua": MULTIFILE_PLAYER_SOURCE,
    }),
    active: "main.p8",
    main: "main.p8",
  }),
  Object.freeze({
    id: "blank",
    label: "Blank cart",
    description: "Minimal empty update and draw functions for a clean start.",
    suggestedName: "blank-game",
    files: Object.freeze({ "main.p8": BLANK_SOURCE }),
    active: "main.p8",
    main: "main.p8",
  }),
]);

const TEMPLATE_BY_ID = new Map(TEMPLATE_DEFINITIONS.map(template => [template.id, template]));

function templateDefinition(id) {
  const template = TEMPLATE_BY_ID.get(String(id || ""));
  if (!template) throw new Error(`unknown project template: ${id}`);
  return template;
}

function publicTemplateInfo(template) {
  return Object.freeze({
    id: template.id,
    label: template.label,
    description: template.description,
    suggestedName: template.suggestedName,
    files: Object.freeze(Object.keys(template.files)),
  });
}

export function listProjectTemplates() {
  return Object.freeze(TEMPLATE_DEFINITIONS.map(publicTemplateInfo));
}

export function projectTemplateInfo(id) {
  return publicTemplateInfo(templateDefinition(id));
}

export function createProjectFromTemplate(id) {
  const template = templateDefinition(id);
  return normalizeProject({
    files: { ...template.files },
    active: template.active,
    main: template.main,
  });
}
