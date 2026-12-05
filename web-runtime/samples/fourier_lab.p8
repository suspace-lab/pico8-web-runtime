pico-8 cartridge // http://www.pico-8.com
version 42

__lua__
a={4,1,1,0,0,0,0}
f={1,3,5,2,4,6,8}
c={}
s=1

function _update()
 if btnp(2) then s=(s+5)%7+1 end
 if btnp(3) then s=s%7+1 end
 if btnp(0) then a[s]=max(-8,a[s]-1) end
 if btnp(1) then a[s]=min(8,a[s]+1) end
 if btnp(4) then c[s]=not c[s] end
 if btnp(5) then f[s]=f[s]%8+1 end
end

function wave(t)
 local v=0
 for i=1,7 do
  v+=a[i]*(c[i] and cos(t*f[i]) or sin(t*f[i]))
 end
 return v
end

function _draw()
 cls(1)
 print("fourier wave lab",34,1,12)
 rect(2,8,125,68,5)
 line(3,38,124,38,5)
 local m=0
 for i=1,7 do m+=abs(a[i]) end
 m=max(4,m)
 local py=38-wave(0)*27/m
 for x=4,124 do
  local y=38-wave((x-3)/121)*27/m
  line(x-1,py,x,y,10)
  py=y
 end
 print("ud select lr amp  o type  x freq",2,71,6)
 for i=1,7 do
  local q=(c[i] and "cos" or "sin")
  local p=(i==s and ">" or " ")..i.." "..q.."("..f[i].."x)  a:"..(a[i]>=0 and "+" or "")..a[i]/4
  print(p,6,80+(i-1)*6,i==s and 11 or (a[i]!=0 and 7 or 5))
 end
end
