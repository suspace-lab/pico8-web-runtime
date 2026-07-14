pico-8 cartridge // http://www.pico-8.com
version 42
__lua__
function _init()
 music(0)
 printh("MUSIC_BYTES:"..peek(0x3100)..","..peek(0x3101)..","..peek(0x3102)..","..peek(0x3103))
 printh("MUSIC_STAT57:"..tostr(stat(57)))
end

function _draw()
 cls(1)
 print("music resource",38,56,7)
end
__music__
07 12345678
00 00000000
