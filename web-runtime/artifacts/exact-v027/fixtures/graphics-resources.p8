pico-8 cartridge // http://www.pico-8.com
version 41
__lua__
function _init()
 sset(8,0,8)
 sset(15,0,9)
 sset(8,7,10)
 sset(15,7,11)
 sset(11,3,12)
 sset(12,3,13)
 mset(0,0,1)
 mset(1,0,1)
 fset(1,0,true)
end
function _draw()
 cls(1)
 spr(1,2,2)
 spr(1,14,2,1,1,true,false)
 spr(1,26,2,1,1,false,true)
 spr(1,38,2,1,1,true,true)
 sspr(8,0,8,8,2,16,16,16)
 sspr(8,0,8,8,22,16,4,4)
 pal(8,14)
 spr(1,32,16)
 pal()
 map(0,0,2,38,2,1,1)
 palt(0,false)
 spr(1,22,38)
 palt()
end
__gfx__
00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000
