pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _draw()
 cls(1)

 -- scope frame and grid
 rect(5,13,122,115,3)
 for x=8,120,8 do
  line(x,14,x,114,3)
 end
 for y=16,112,8 do
  line(6,y,121,y,3)
 end
 line(6,64,121,64,11)
 line(64,14,64,114,11)

 -- animated sine trace
 local phase=time()/2
 local py=64+sin(phase)*36
 for x=7,121 do
  local y=64+sin((x-7)/48+phase)*36
  line(x-1,py,x,y,10)
  py=y
 end

 print("sin(t)  0.5 hz",7,4,11)
 print("1 div = 8 px",73,119,3)
end
