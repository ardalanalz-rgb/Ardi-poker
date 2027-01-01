const STARTING = 300000;
const MAX_PLAYERS = 9;
const RANKS = "23456789TJQKA";
const SUITS = ["♠", "♥", "♦", "♣"];

function freshRoom() {
  return { players: {}, order: [], host: null, dealer: null, hand: 0, phase: "waiting",
    deck: [], board: [], pot: 0, current: 0, minraise: 2000, turn: null,
    hands: {}, bets: {}, folded: [], acted: [], message: "برای شروع، دوستانتان را به میز دعوت کنید." };
}
function shuffledDeck() {
  const d = [...RANKS].flatMap(r => SUITS.map(s => [r, s]));
  for (let i=d.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [d[i],d[j]]=[d[j],d[i]]; }
  return d;
}
function score5(cards) {
  const vals=cards.map(c=>RANKS.indexOf(c[0])+2).sort((a,b)=>b-a);
  const counts={}; vals.forEach(v=>counts[v]=(counts[v]||0)+1);
  const groups=Object.entries(counts).map(([v,n])=>[n,Number(v)]).sort((a,b)=>b[0]-a[0]||b[1]-a[1]);
  const flush=cards.every(c=>c[1]===cards[0][1]);
  const uniq=[...new Set(vals)].sort((a,b)=>b-a);
  const straight=uniq.length===5?(uniq[0]-uniq[4]===4?uniq[0]:(uniq.join(",")==="14,5,4,3,2"?5:0)):0;
  if(flush&&straight)return [8,straight];
  if(groups[0][0]===4)return [7,groups[0][1],groups[1][1]];
  if(groups[0][0]===3&&groups[1][0]===2)return [6,groups[0][1],groups[1][1]];
  if(flush)return [5,...vals];
  if(straight)return [4,straight];
  if(groups[0][0]===3)return [3,groups[0][1],...vals.filter(v=>v!==groups[0][1])];
  if(groups[0][0]===2&&groups[1][0]===2)return [2,...groups.filter(g=>g[0]===2).map(g=>g[1]).sort((a,b)=>b-a),groups.find(g=>g[0]===1)[1]];
  if(groups[0][0]===2)return [1,groups[0][1],...vals.filter(v=>v!==groups[0][1])];
  return [0,...vals];
}
function cmp(a,b) { for(let i=0;i<Math.max(a.length,b.length);i++){const d=(a[i]||0)-(b[i]||0);if(d)return d;}return 0; }
function best(cards) {
  let high=null;
  for(let a=0;a<cards.length-4;a++)for(let b=a+1;b<cards.length-3;b++)for(let c=b+1;c<cards.length-2;c++)for(let d=c+1;d<cards.length-1;d++)for(let e=d+1;e<cards.length;e++){
    const s=score5([cards[a],cards[b],cards[c],cards[d],cards[e]]);if(!high||cmp(s,high)>0)high=s;
  }
  return high;
}
function active(r){return Object.keys(r.hands).filter(p=>!r.folded.includes(p));}
function nextPlayer(r,after){
  const i=r.order.indexOf(after);
  for(let n=1;n<=r.order.length;n++){const p=r.order[(i+n+r.order.length)%r.order.length];if(r.hands[p]&&!r.folded.includes(p)&&r.players[p]?.stack>0)return p;}
  return null;
}
function settle(r){
  const a=active(r);let winners=a;
  if(a.length>1){let high=null;winners=[];for(const p of a){const s=best([...r.hands[p],...r.board]);const c=high?cmp(s,high):1;if(c>0){high=s;winners=[p];}else if(c===0)winners.push(p);}}
  const share=Math.floor(r.pot/winners.length),rem=r.pot-share*winners.length;
  winners.forEach(p=>r.players[p].stack+=share);if(rem)r.players[winners[0]].stack+=rem;
  r.message="🏆 برنده: "+winners.map(p=>r.players[p].name).join("، ");r.phase="showdown";r.turn=null;
}
function advance(r){
  const live=active(r).filter(p=>r.players[p].stack>0);
  if(active(r).length<=1){settle(r);return;}
  if(!live.length){while(r.phase!=="river"){r.deck.pop();if(r.phase==="preflop"){r.board.push(...r.deck.splice(-3));r.phase="flop";}else if(r.phase==="flop"){r.board.push(r.deck.pop());r.phase="turn";}else if(r.phase==="turn"){r.board.push(r.deck.pop());r.phase="river";}}settle(r);return;}
  r.acted=[];r.bets={};r.current=0;r.minraise=2000;
  r.deck.pop();
  if(r.phase==="preflop"){r.board.push(...r.deck.splice(-3));r.phase="flop";}
  else if(r.phase==="flop"){r.board.push(r.deck.pop());r.phase="turn";}
  else if(r.phase==="turn"){r.board.push(r.deck.pop());r.phase="river";}
  else {settle(r);return;}
  r.turn=nextPlayer(r,r.dealer);r.message="مرحله "+r.phase.toUpperCase();
}
function start(r){
  const ready=r.order.filter(p=>r.players[p].stack>0);
  if(ready.length<2){r.message="برای شروع حداقل دو بازیکن با ژتون لازم است.";return;}
  r.hand++;r.deck=shuffledDeck();r.board=[];r.pot=0;r.current=0;r.minraise=2000;r.folded=[];r.acted=[];r.bets={};
  r.hands=Object.fromEntries(ready.map(p=>[p,[r.deck.pop(),r.deck.pop()]]));
  if(!ready.includes(r.dealer))r.dealer=ready[0];else r.dealer=ready[(ready.indexOf(r.dealer)+1)%ready.length];
  const sb=nextPlayer(r,r.dealer),bb=nextPlayer(r,sb);
  for(const [p,n] of [[sb,1000],[bb,2000]]){const paid=Math.min(n,r.players[p].stack);r.players[p].stack-=paid;r.bets[p]=paid;r.pot+=paid;}
  r.current=Math.max(...Object.values(r.bets));r.turn=nextPlayer(r,bb);r.phase="preflop";r.message="دست "+r.hand+" شروع شد.";
}
function act(r,uid,a,amount=0){
  if(uid!==r.turn)return "نوبت شما نیست.";
  const p=r.players[uid],bet=r.bets[uid]||0,call=Math.max(0,r.current-bet),old=r.current;
  if(a==="fold")r.folded.push(uid);
  else if(a==="check"||a==="call"){
    if(a==="check"&&call)return "برای Check باید مبلغی برای پرداخت باقی نمانده باشد.";
    const paid=Math.min(call,p.stack);p.stack-=paid;r.bets[uid]=bet+paid;r.pot+=paid;
  } else if(a==="raise"||a==="allin"){
    const target=a==="allin"?bet+p.stack:Number(amount);
    if(!Number.isFinite(target)||target<=old||target-bet>p.stack)return "مبلغ افزایش شرط معتبر نیست.";
    if(a==="raise"&&target-old<r.minraise)return "حداقل افزایش شرط "+r.minraise.toLocaleString("en-US")+" است.";
    const paid=target-bet;p.stack-=paid;r.bets[uid]=target;r.pot+=paid;r.current=target;r.minraise=Math.max(r.minraise,target-old);r.acted=[uid];
  } else return "حرکت نامعتبر است.";
  if(active(r).length===1){settle(r);return "حرکت ثبت شد.";}
  if(!r.acted.includes(uid))r.acted.push(uid);
  const live=active(r).filter(x=>r.players[x].stack>0);
  if(live.every(x=>(r.bets[x]||0)===r.current)&&live.every(x=>r.acted.includes(x)))advance(r);
  else r.turn=nextPlayer(r,uid);
  return "حرکت ثبت شد.";
}
function publicState(r,uid){
  return {players:r.order.map(p=>({id:p,name:r.players[p].name,stack:r.players[p].stack,bet:r.bets[p]||0,dealer:p===r.dealer,folded:r.folded.includes(p),me:p===uid,allin:r.players[p].stack===0&&!!r.hands[p]})),
    host:r.host,phase:r.phase,board:r.board,pot:r.pot,current_bet:r.current,turn:r.turn,hand:r.hand,my_cards:r.hands[uid]||[],message:r.message,can_act:uid===r.turn};
}

export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    const match=url.pathname.match(/^\/ws\/([^/]+)\/([^/]+)\/([^/]+)$/);
    if(match){
      const room=decodeURIComponent(match[1]);
      const id=env.ROOMS.idFromName(room);
      return env.ROOMS.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

export class PokerRoom {
  constructor(state, env) {
    this.state=state;this.env=env;this.clients=new Map();this.room=freshRoom();
    this.ready=this.state.blockConcurrencyWhile(async()=>{this.room=(await this.state.storage.get("room"))||freshRoom();});
  }
  async save(){await this.state.storage.put("room",this.room);}
  async broadcast(){
    for(const [ws,uid] of this.clients){try{ws.send(JSON.stringify(publicState(this.room,uid)));}catch{}}
  }
  async fetch(request){
    await this.ready;
    if(request.headers.get("Upgrade")!=="websocket")return new Response("WebSocket required",{status:426});
    const url=new URL(request.url),parts=url.pathname.split("/").map(decodeURIComponent),uid=parts[3],name=parts[4]||"بازیکن";
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];server.accept();
    if(!this.room.players[uid]){
      if(Object.keys(this.room.players).length>=MAX_PLAYERS){server.send(JSON.stringify({error:"میز پر است؛ ظرفیت حداکثر ۹ نفر است."}));server.close(1000,"Room full");return new Response(null,{status:101,webSocket:client});}
      this.room.players[uid]={name:name.slice(0,22),stack:STARTING};this.room.order.push(uid);if(!this.room.host)this.room.host=uid;
    }
    this.clients.set(server,uid);this.room.message=name.slice(0,22)+" به میز پیوست.";await this.save();await this.broadcast();
    server.addEventListener("message",async event=>{
      let d;try{d=JSON.parse(event.data);}catch{return;}
      if(d.cmd==="start"&&uid===this.room.host&&["waiting","showdown"].includes(this.room.phase))start(this.room);
      else if(d.cmd==="start")this.room.message="فقط سازندهٔ میز می‌تواند دست بعدی را شروع کند.";
      else if(d.cmd==="rebuy"&&this.room.players[uid]?.stack===0&&["waiting","showdown"].includes(this.room.phase)){this.room.players[uid].stack+=STARTING;this.room.message=name.slice(0,22)+" دوباره وارد بازی شد.";}
      else if(d.cmd==="act"){const msg=act(this.room,uid,d.action,d.amount);if(msg!=="حرکت ثبت شد.")this.room.message=msg;}
      await this.save();await this.broadcast();
    });
    const close=()=>{this.clients.delete(server);this.room.message=name.slice(0,22)+" اتصالش قطع شد؛ صندلی تا پایان دست محفوظ است.";this.save().then(()=>this.broadcast());};
    server.addEventListener("close",close);server.addEventListener("error",close);
    return new Response(null,{status:101,webSocket:client});
  }
}
