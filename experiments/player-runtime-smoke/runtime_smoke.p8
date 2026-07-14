pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
function _init()
 cartdata("pico8_web_runtime_smoke_20260714")
 printh("SAVE_VALUE:"..dget(0))
end

function _update()
 if btn(1) then
  dset(0,42)
  printh("INPUT_RIGHT")
 end
end

function _draw()
 cls()
 print("input "..btn(1),2,2,7)
 print("save "..dget(0),2,10,7)
end
