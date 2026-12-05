pico-8 cartridge // http://www.pico-8.com
version 41
__lua__
function _draw()
 camera()
 clip()
 cls(1)

 color(9)
 pset(2,2)
 color(10)
 line(2,4,8,4)
 cursor(2,7,11)
 print("abc")
 cursor(2,14,12)
 print("x\nz")

 pset(20,2,8)
 pset(21,2,pget(20,2))
 camera(3,4)
 pset(26,8,9)
 pset(30,8,pget(23,4))
 camera()

 sset(8,0,13)
 pset(30,2,sget(8,0))
 mset(0,0,14)
 pset(31,2,mget(0,0))
 fset(1,10)
 pset(32,2,fget(1))
 fset(2,3,true)
 if fget(2,3) then
  pset(33,2,15)
 else
  pset(33,2,8)
 end
end
__gfx__
00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
