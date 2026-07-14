pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _init()
 cartdata("pico8_web_runtime_save_probe_20260715c")
 local value=dget(0)
 printh("SAVE_VALUE:"..value)
 if value==0 then
  dset(0,42)
  printh("SAVE_SET:42")
 end
end

function _draw()
 cls()
 print("save "..dget(0),2,2,7)
end
