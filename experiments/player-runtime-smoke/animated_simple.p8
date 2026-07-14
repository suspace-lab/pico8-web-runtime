pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
right=0
function _update()
 if btn(1) then right=8 else right=0 end
end
function _draw()
 cls(right)
end
