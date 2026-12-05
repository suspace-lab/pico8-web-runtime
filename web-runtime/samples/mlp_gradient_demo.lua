-- 2x8x6x1 mlp / twin spirals
function _init()
 n=120 xs={} ys={} z={} w1={} b1={} w2={} b2={} w3={}
 for k=1,n do
  local c=k%2 local r=.08+.82*rnd() local a=1.7*r+c/2
  xs[k]=r*cos(a)+(rnd()-.5)*.11 ys[k]=r*sin(a)+(rnd()-.5)*.11 z[k]=c
 end
 for i=1,8 do
  w1[i*2-1]=rnd(2)-1 w1[i*2]=rnd(2)-1 b1[i]=.1
 end
 for j=1,6 do
  b2[j]=.1 w3[j]=rnd(2)-1
  for i=1,8 do w2[(j-1)*8+i]=rnd(2)-1 end
 end
 b3=0 h1={} h2={} loss=.25 acc=0 hist={} tick=0 scan=68 score()
end

function f(x,y)
 for i=1,8 do h1[i]=max(0,w1[i*2-1]*x+w1[i*2]*y+b1[i]) end
 for j=1,6 do
  local v=b2[j]
  for i=1,8 do v+=w2[(j-1)*8+i]*h1[i] end
  h2[j]=max(0,v)
 end
 local v=b3
 for j=1,6 do v+=w3[j]*h2[j] end
 out=1/(1+2.71828^-v)
 return out
end

function step()
 local k=flr(rnd(n))+1
 if k%5==0 then k=k%n+1 end
 local x=xs[k] local y=ys[k] local p=f(x,y)
 local d3=2*(p-z[k])*p*(1-p) local d2={} local d1={}
 for j=1,6 do d2[j]=d3*w3[j]*(h2[j]>0 and 1 or 0) end
 for i=1,8 do
  local d=0
  for j=1,6 do d+=d2[j]*w2[(j-1)*8+i] end
  d1[i]=d*(h1[i]>0 and 1 or 0)
 end
 local r=.055
 for j=1,6 do
  w3[j]-=r*d3*h2[j]
  for i=1,8 do w2[(j-1)*8+i]-=r*d2[j]*h1[i] end
  b2[j]-=r*d2[j]
 end
 for i=1,8 do
  w1[i*2-1]-=r*d1[i]*x w1[i*2]-=r*d1[i]*y b1[i]-=r*d1[i]
 end
 b3-=r*d3
end

function score()
 local e=0 local ok=0 local nt=0
 for k=1,n do
  local p=f(xs[k],ys[k])
  if k%5==0 then nt+=1 if (p>.5)==(z[k]>0) then ok+=1 end
  else e+=(p-z[k])^2 end
 end
 loss=e/(n-nt) acc=ok/nt add(hist,loss)
 if #hist>16 then deli(hist,1) end
end

function _update60()
 if btnp(5) then _init() return end
 for q=1,32 do step() end
 for row=1,min(7,scan) do
  local y=68-scan
  for x=0,119 do sset(x,y,heat(f(x/59.5-1,1-y/33.5))) end
  scan-=1
 end
 tick+=1
 if tick%10==0 then score() scan=68 end
end

function col(v)
 return v>.7 and 10 or v>.15 and 9 or 5
end

function heat(v)
 local a={8,2,13,1,5,3,11}
 return a[min(7,flr(v*7)+1)]
end

function _draw()
 cls(1) print("twin spiral mlp  x:new data",11,1,12)
 rect(2,8,125,76,5)
 sspr(0,0,120,68,4,10)
 for k=1,n do
  local x=4+(xs[k]+1)*60 local y=42-ys[k]*32 local c=z[k]>0 and 11 or 8
  if k%5==0 then circ(x,y,2,7) end
  circfill(x,y,1,c)
 end
 print("loss:"..flr(loss*1000)/1000,3,79,8)
 print("test acc:"..flr(acc*100).."%",68,79,11)
 f(xs[flr(time()*8)%n+1],ys[flr(time()*8)%n+1])
 for i=1,8 do line(8,100,28,83+i*4,w1[i*2-1]>0 and 3 or 2) end
 for j=1,6 do
  for i=1,8 do line(28,83+i*4,50,85+j*5,w2[(j-1)*8+i]>0 and 3 or 2) end
  line(50,85+j*5,70,103,w3[j]>0 and 3 or 2)
 end
 circfill(8,96,2,11) circfill(8,105,2,8)
 for i=1,8 do circfill(28,83+i*4,2,col(h1[i])) end
 for j=1,6 do circfill(50,85+j*5,2,col(h2[j])) end
 circfill(70,103,3,col(out))
 rect(77,87,125,118,5)
 for i=2,#hist do line(80+(i-2)*3,115-min(25,hist[i-1]*100),80+(i-1)*3,115-min(25,hist[i]*100),8) end
 print("2-8-6-1 relu",2,121,6) print("loss",106,121,6)
end
