import os, json, random, itertools, asyncio, time
from collections import Counter
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
import uvicorn

app=FastAPI(title="ARDI POKER")
app.mount("/web",StaticFiles(directory="web"),name="web")
STARTING=300000; MAX=9; rooms={}; sockets={}; locks={}
RANKS="23456789TJQKA"; SUITS="♠♥♦♣"
def deck():
 d=[(r,s) for r in RANKS for s in SUITS]; random.SystemRandom().shuffle(d); return d
def score5(cs):
 v=sorted([RANKS.index(r)+2 for r,s in cs],reverse=True); c=Counter(v); g=sorted(((n,x) for x,n in c.items()),reverse=True); f=len({s for r,s in cs})==1; u=sorted(set(v),reverse=True); st=(u[0] if len(u)==5 and u[0]-u[-1]==4 else 5 if u==[14,5,4,3,2] else 0)
 if f and st:return (8,st)
 if g[0][0]==4:return (7,g[0][1],g[1][1])
 if g[0][0]==3 and g[1][0]==2:return (6,g[0][1],g[1][1])
 if f:return (5,*v)
 if st:return (4,st)
 if g[0][0]==3:return (3,g[0][1],*[x for x in v if x!=g[0][1]])
 if g[0][0]==2 and g[1][0]==2:
  ps=sorted([x for x,n in c.items() if n==2],reverse=True); return (2,*ps,max(x for x,n in c.items() if n==1))
 if g[0][0]==2:return (1,g[0][1],*[x for x in v if x!=g[0][1]])
 return (0,*v)
def best(cs): return max(score5(x) for x in itertools.combinations(cs,5))
def room_new(): return dict(players={},order=[],host=None,dealer=None,hand=0,phase="waiting",deck=[],board=[],pot=0,current=0,minraise=2000,turn=None,hands={},bets={},folded=set(),acted=set(),message="برای شروع، دوستانتان را به میز دعوت کنید.",last_activity=time.time())
def active(r): return [x for x in r["hands"] if x not in r["folded"]]
def nxt(r,after,eligible=None):
 o=r["order"]; start=o.index(after) if after in o else -1
 for i in range(1,len(o)+1):
  p=o[(start+i)%len(o)]
  if p in r["hands"] and p not in r["folded"] and r["players"][p]["stack"] > 0 and (eligible is None or p in eligible): return p
 return None
def public(r,uid):
 ps=[]
 for p in r["order"]:
  x=r["players"][p]; ps.append(dict(id=p,name=x["name"],stack=x["stack"],bet=r["bets"].get(p,0),dealer=p==r["dealer"],folded=p in r["folded"],me=p==uid,allin=x["stack"]==0 and p in r["hands"]))
 return dict(players=ps,host=r.get("host"),phase=r["phase"],board=r["board"],pot=r["pot"],current_bet=r["current"],turn=r["turn"],hand=r["hand"],my_cards=r["hands"].get(uid,[]),message=r["message"],can_act=uid==r["turn"])
def settle(r):
 a=active(r)
 if len(a)==1: winners=a
 else:
  scores={p:best(r["hands"][p]+r["board"]) for p in a}; high=max(scores.values()); winners=[p for p,v in scores.items() if v==high]
 share=r["pot"]//len(winners); rem=r["pot"]-share*len(winners)
 for p in winners:r["players"][p]["stack"]+=share
 if rem:r["players"][winners[0]]["stack"]+=rem
 r["message"]="🏆 برنده: "+", ".join(r["players"][p]["name"] for p in winners); r["phase"]="showdown"; r["turn"]=None
def advance(r):
 live=[p for p in active(r) if r["players"][p]["stack"]>0]
 if len(active(r))<=1: settle(r); return
 if not live:
  while r["phase"]!="river":
   burn=r["deck"].pop()
   if r["phase"]=="preflop":r["board"] += [r["deck"].pop() for _ in range(3)];r["phase"]="flop"
   elif r["phase"]=="flop":r["board"].append(r["deck"].pop());r["phase"]="turn"
   elif r["phase"]=="turn":r["board"].append(r["deck"].pop());r["phase"]="river"
  settle(r); return
 r["acted"]=set();r["bets"]={};r["current"]=0;r["minraise"]=2000
 if r["phase"]=="preflop":r["deck"].pop();r["board"] += [r["deck"].pop() for _ in range(3)];r["phase"]="flop"
 elif r["phase"]=="flop":r["deck"].pop();r["board"].append(r["deck"].pop());r["phase"]="turn"
 elif r["phase"]=="turn":r["deck"].pop();r["board"].append(r["deck"].pop());r["phase"]="river"
 elif r["phase"]=="river":settle(r);return
 r["turn"]=nxt(r,r["dealer"]);r["message"]="مرحله "+r["phase"].upper()
def start(r):
 ready=[p for p in r["order"] if r["players"][p]["stack"]>0]
 if len(ready)<2:r["message"]="برای شروع حداقل دو بازیکن با ژتون لازم است.";return
 r["hand"]+=1;r["deck"]=deck();r["board"]=[];r["pot"]=0;r["current"]=0;r["minraise"]=2000;r["folded"]=set();r["acted"]=set();r["bets"]={};r["hands"]={p:[r["deck"].pop(),r["deck"].pop()] for p in ready}
 if r["dealer"] not in ready:r["dealer"]=ready[0]
 else:
  i=ready.index(r["dealer"]);r["dealer"]=ready[(i+1)%len(ready)]
 sb=nxt(r,r["dealer"]);bb=nxt(r,sb)
 for p,n in ((sb,1000),(bb,2000)):
  paid=min(n,r["players"][p]["stack"]);r["players"][p]["stack"]-=paid;r["bets"][p]=paid;r["pot"]+=paid
 r["current"]=max(r["bets"].values());r["turn"]=nxt(r,bb);r["phase"]="preflop";r["message"]=f"دست {r['hand']} شروع شد."
def action(r,uid,a,amount=0):
 if uid!=r["turn"]:return "نوبت شما نیست."
 p=r["players"][uid]; bet=r["bets"].get(uid,0); call=max(0,r["current"]-bet); old=r["current"]
 if a=="fold":r["folded"].add(uid)
 elif a in ("check","call"):
  if a=="check" and call:return "برای Check باید مبلغی برای پرداخت باقی نمانده باشد."
  paid=min(call,p["stack"]);p["stack"]-=paid;r["bets"][uid]=bet+paid;r["pot"]+=paid
 elif a in ("raise","allin"):
  target=bet+p["stack"] if a=="allin" else int(amount)
  if target<=old or target-bet>p["stack"]:return "مبلغ افزایش شرط معتبر نیست."
  if a=="raise" and target-old<r["minraise"]:return f"حداقل افزایش شرط {r['minraise']:,} است."
  paid=target-bet;p["stack"]-=paid;r["bets"][uid]=target;r["pot"]+=paid;r["current"]=target;r["minraise"]=max(r["minraise"],target-old);r["acted"]={uid}
 else:return "حرکت نامعتبر است."
 if len(active(r))==1:settle(r);return "دست تمام شد."
 r["acted"].add(uid)
 live=[x for x in active(r) if r["players"][x]["stack"]>0]
 if all(r["bets"].get(x,0)==r["current"] for x in live) and all(x in r["acted"] for x in live):advance(r)
 else:r["turn"]=nxt(r,uid)
 return "حرکت ثبت شد."
async def broadcast(room):
 r=rooms[room]
 for ws,uid in list(sockets.get(room,[])):
  try:await ws.send_json(public(r,uid))
  except:pass
@app.get("/healthz")
def health():return {"status":"ok","app":"ARDI POKER"}
@app.get("/")
def index():return FileResponse("web/index.html")
@app.websocket("/ws/{room_id}/{user_id}/{name}")
async def ws(websocket:WebSocket,room_id:str,user_id:str,name:str):
 await websocket.accept();r=rooms.setdefault(room_id,room_new());lock=locks.setdefault(room_id,asyncio.Lock())
 async with lock:
  if user_id not in r["players"]:
   if len(r["players"])>=MAX:
    await websocket.send_json({"error":"میز پر است؛ ظرفیت حداکثر ۹ نفر است."});await websocket.close();return
   r["players"][user_id]={"name":name[:22],"stack":STARTING};r["order"].append(user_id)
   if r["host"] is None:r["host"]=user_id
  sockets.setdefault(room_id,[]).append((websocket,user_id));r["message"]=name[:22]+" به میز پیوست."
  await broadcast(room_id)
 try:
  while True:
   d=await websocket.receive_json()
   async with lock:
    if d.get("cmd")=="start" and user_id==r.get("host") and r["phase"] in ("waiting","showdown"):start(r)
    elif d.get("cmd")=="start":r["message"]="فقط سازندهٔ میز می‌تواند دست بعدی را شروع کند."
    elif d.get("cmd")=="rebuy" and r["players"][user_id]["stack"]==0 and r["phase"] in ("waiting","showdown"):
     r["players"][user_id]["stack"]+=STARTING;r["message"]=name[:22]+" دوباره وارد بازی شد."
    elif d.get("cmd")=="act":
     msg=action(r,user_id,d.get("action"),d.get("amount",0))
     if msg!="حرکت ثبت شد.":r["message"]=msg
    await broadcast(room_id)
 except WebSocketDisconnect:pass
 finally:
  async with lock:
   sockets[room_id]=[(s,u) for s,u in sockets.get(room_id,[]) if s is not websocket]
   r["message"]=name[:22]+" اتصالش قطع شد؛ صندلی تا پایان دست محفوظ است."
   await broadcast(room_id)
if __name__=="__main__":uvicorn.run(app,host="0.0.0.0",port=int(os.getenv("PORT","8000")))
