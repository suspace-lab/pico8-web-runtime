pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _update()
 if btn(1) then printh("INPUT_RIGHT") end
end
function _draw()
 if btn(1) then cls(8) else cls(0) end
end
