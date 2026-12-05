pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
frames=0

function _update()
 frames+=1
 if frames==30 then
  load("multicart_load_data.p8")
 end
end

function _draw()
 cls(1)
 print("MAIN BEFORE LOAD",10,10,7)
end
__label__
00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
