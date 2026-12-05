pico-8 cartridge // http://www.pico-8.com
version 41
__lua__
function _draw()
 camera()
 clip()
 fillp()
 pal()
 cls(1)

 line(-30,2,30,2,8)
 line(30,4,-31,7,9)
 line(2,-30,5,30,10)
 line(12,30,9,-30,11)
 line(-100,-100,100,100,12)
 line(127,-100,127,200,13)

 rect(-4,12,8,20,8)
 rect(28,20,16,12,9)
 rectfill(-6,24,8,29,10)
 rectfill(28,29,16,24,11)

 circ(4,38,0,8)
 circ(10,38,1,9)
 circ(18,38,2,10)
 circ(-2,48,8,11)
 circfill(12,50,0,12)
 circfill(20,50,1,13)
 circfill(30,50,2,14)
 circfill(45,49,-1,15)

 oval(2,62,2,62,8)
 oval(6,62,6,70,9)
 oval(10,62,19,62,10)
 oval(31,72,21,62,11)
 ovalfill(36,62,36,62,12)
 ovalfill(40,62,40,70,13)
 ovalfill(44,62,53,62,14)
 ovalfill(65,72,56,62,15)

 clip(-5,82,20,14)
 rectfill(-10,78,22,100,8)
 clip(24,82,-4,10)
 rectfill(20,78,32,100,9)
 clip(36,82,14,-3)
 rectfill(32,78,54,100,10)
 clip()

 camera(80,90)
 rectfill(80,90,92,100,11)
 camera(-10,-8)
 rectfill(-10,-8,-2,0,12)
 camera()

 fillp(0b1010010110100101.1)
 rectfill(70,82,85,97,0xe3)
 fillp(0xa5a5)
 pal(3,14)
 rectfill(88,82,103,97,0x63)
 fillp()
 pal()
end
__gfx__
00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
