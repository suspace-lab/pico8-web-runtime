pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
frame=0
function _update()
 frame=(frame+1)%120
end
function _draw()
 cls(8)
 print(frame,2,2,7)
end
