pico-8 cartridge // http://www.pico-8.com
version 41
__lua__
function _draw()
 cls(1)
 pset(2,3,8)
 line(4,5,20,11,9)
 rect(30,5,40,15,10)
 rectfill(45,5,55,15,11)
 circ(12,32,7,12)
 circfill(32,32,7,13)
 oval(45,25,61,39,14)
 ovalfill(68,25,84,39,15)
 camera(5,7)
 pset(95,39,7)
 camera()
 clip(100,5,10,10)
 rectfill(95,0,115,20,6)
 clip()
 fillp(23130)
 rectfill(5,50,20,65,36)
 fillp()
end
__gfx__
00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
