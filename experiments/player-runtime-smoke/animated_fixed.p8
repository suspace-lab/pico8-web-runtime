pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
frame=0
function _update()
 frame=(frame+1)%120
 if btn(1) then printh("INPUT_RIGHT") end
end

function _draw()
 cls()
 print("frame "..frame,2,2,7)
 rectfill(frame,30,frame+4,34,8)
 print("right "..tostr(btn(1)),2,12,7)
end
