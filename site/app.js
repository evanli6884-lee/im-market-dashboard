"use strict";
const $ = id => document.getElementById(id);
let view, requestNumber = 0, selection = null;
const fixed = (n, places = 1) => n == null ? "—" : n.toLocaleString("zh-CN", {minimumFractionDigits: places, maximumFractionDigits: places});
const signed = (n, unit = "", places = 2) => n == null ? "—" : (n > 0 ? "+" : "") + fixed(n, places) + unit;
const pp = n => n == null ? "—" : signed(n * 100, " pp");
const percent = n => n == null ? "—" : fixed(n * 100, 1) + "%";
const clock = stamp => stamp?.slice(11, 16) ?? "—";
function put(id, msg, tone) {
  const node = $(id);
  node.textContent = msg;
  node.classList.toggle("up", tone > 0);
  node.classList.toggle("down", tone < 0);
}
function list(id, values, fallback) {
  const target = $(id);
  target.replaceChildren(...(values.length ? values : [fallback]).map(value => {
    const li = document.createElement("li");
    li.textContent = value;
    return li;
  }));
}
function table(id, rows, columns) {
  const target = $(id);
  target.replaceChildren(...(rows.length ? rows : [Array(columns).fill("—")]).map(items => {
    const tr = document.createElement("tr");
    for (const item of items) {
      const td = document.createElement("td");
      const [label, tone] = Array.isArray(item) ? item : [item, 0];
      td.textContent = label ?? "—";
      if (tone) td.className = tone > 0 ? "up" : "down";
      tr.append(td);
    }
    return tr;
  }));
}
function paint(v) {
  view = v;
  const s = v.state, m = v.main, b = v.breadth, term = v.surface;
  const stale = Date.now() - Date.parse(v.asof) > 10 * 60 * 1000;
  put("mode", stale ? "上一份行情快照" : "行情快照");
  put("asof", v.asof.slice(0, 10) + " " + v.asof.slice(11, 19) + " 北京时间");
  const notes = [...v.notes, ...(v.missing.length ? ["缺失或过期 · " + v.missing.join("、")] : [])];
  if (stale) notes.unshift("快照已超过 10 分钟。休市或发布延迟时保留上次数据");
  put("data-note", notes.join(" ｜ "));
  $("data-note").hidden = !notes.length;
  put("contract", m?.symbol ?? "");
  put("last", fixed(m?.last, 1));
  put("im-vwap", "日内 VWAP " + fixed(m?.vwap ?? v.bars.at(-1)?.vwap));
  put("day", "较前收 " + signed(m?.return, "%"), m?.return);
  put("oi", signed(s.oi_5m, "%"), s.oi_5m);
  put("oi-day", "日增仓 " + signed(m?.oi_day, " 手", 0));
  put("width", percent(b.up_share));
  put("width-count", b.count == null ? "等待成分数据" : "覆盖 " + b.count + " / " + b.expected);
  const nearTerm = term.find(r => r.expiry === v.primary_expiry);
  put("iv", percent(nearTerm?.atm));
  put("skew", "25Δ Put–Call " + pp(nearTerm?.rr));
  put("state", s.label);
  put("confidence", "置信度 " + s.confidence);
  list("signals", s.signals, "等待行情");
  list("risks", s.risks, "暂无新增风险信号");
  $("watch-box").hidden = !s.watch;
  put("watch", s.watch ?? "");
  list("events", s.events.map(event => event[1]), "暂无触发");
  $("model-box").hidden = !v.ai;
  if (v.ai) {
    put("model", v.ai.text);
    put("model-time", clock(v.ai.asof));
  }
  put("spot", "中证1000现货 " + fixed(v.spot));
  table("relative", v.relative.map(r => [r.product, r.symbol, [signed(r.return, "%"), r.return], [signed(r.vs_im, " pp"), r.vs_im]]), 4);
  table("basis", v.basis.map(r => [r.symbol, r.fresh ? fixed(r.last) : "过期", signed(r.basis, " 点", 1),
    signed(r.annualized, "%"), r.fresh ? signed(r.oi_day, "", 0) : "—", percent(r.share)]), 6);
  table("surface", term.map(r => [r.expiry, percent(r.atm), pp(r.put_skew), pp(r.call_skew), pp(r.rr)]), 5);
  const roll = v.roll;
  put("roll", roll ? (roll.possible ? "可能移仓 · " : "近次月变化 · ") + roll.near + " " +
    signed(roll.near_delta, " 手", 0) + " / " + roll.next + " " +
    signed(roll.next_delta, " 手", 0) + " ｜ 次减近 " + signed(roll.spread, " 点", 1) : "等待近月及次月同日数据");
  const widths = b.usable ? [b.up, b.flat, b.down] : [0, 0, 0];
  [...$("breadth-bar").children].forEach((el, index) => el.style.width = (b.usable ? widths[index] / b.count * 100 : 0) + "%");
  put("breadth-note", b.usable ? "涨 " + b.up + " · 平 " + b.flat + " · 跌 " + b.down + " ｜ VWAP 上方 " + percent(b.above_share) : "等待有效宽度");
  const chosen = v.option_expiries.includes(selection) ? selection : v.primary_expiry;
  const period = $("expiry");
  const options = v.option_expiries.length ? v.option_expiries : [""];
  period.replaceChildren(...options.map(val => new Option(val || "暂无到期数据", val)));
  period.value = chosen ?? "";
  put("bar-read", barText(v.bars.at(-1)));
  drawAll();
}
function canvas(id) {
  const c = $(id), w = c.clientWidth, h = c.clientHeight, d = window.devicePixelRatio || 1;
  c.width = Math.round(w * d); c.height = Math.round(h * d);
  const ctx = c.getContext("2d");
  ctx.scale(d, d);
  ctx.font = "11px -apple-system, sans-serif";
  return {ctx, w, h, c};
}
function line(ctx, x, y, a, b, stroke = "#293a50") {
  ctx.strokeStyle = stroke; ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(a,b); ctx.stroke();
}
function path(ctx, values, x, y, color) {
  let connected = false;
  ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = 1.45;
  values.forEach((val, i) => {
    if (val == null) { connected = false; return; }
    if (connected) ctx.lineTo(x(i),y(val)); else ctx.moveTo(x(i),y(val));
    connected = true;
  });
  ctx.stroke(); ctx.lineWidth = 1;
}
function label(ctx, txt, x, y, color = "#a6b4c7") {
  ctx.fillStyle = color; ctx.fillText(txt, x, y);
}
function empty(ctx, w, h, txt) {
  label(ctx, txt, Math.max(8, (w - ctx.measureText(txt).width) / 2), h / 2);
}
function barText(b) {
  return b ? [clock(b.ts), "开 " + fixed(b.open), "高 " + fixed(b.high), "低 " + fixed(b.low),
    "收 " + fixed(b.close), "VWAP " + fixed(b.vwap), "量 " + fixed(b.volume, 0), "持仓 " + fixed(b.oi, 0)].join("  ·  ") : "等待分钟线";
}
function candles(bars) {
  const {ctx,w,h} = canvas("candle");
  if (!bars.length) return empty(ctx,w,h,"等待有效分钟线");
  const px = 11, right = w - 54, plot = Math.round(h*.63), lower = h-20;
  const delta = (right-px) / bars.length;
  const x = i => px + (i+.5)*delta;
  const low = Math.min(...bars.map(b=>Math.min(b.low,b.vwap ?? b.low)));
  const high = Math.max(...bars.map(b=>Math.max(b.high,b.vwap ?? b.high)));
  const y = p => 12 + (high-p)/Math.max(high-low,1)*(plot-20);
  for(let j=0;j<=4;j++) {
    const p = low + (high-low)*j/4;
    line(ctx,px,y(p),right,y(p)); label(ctx,fixed(p,0),right+4,y(p)+4);
  }
  const volume = Math.max(1,...bars.map(b=>b.volume));
  const oiValues = bars.map(b=>b.oi).filter(o=>o!=null);
  const oiLow = Math.min(...oiValues), oiHigh = Math.max(...oiValues);
  line(ctx,px,plot,right,plot); line(ctx,px,lower,right,lower);
  bars.forEach((b,i)=>{
    const color=b.close>=b.open?"#ff7986":"#67d2ac", bw=Math.max(1,Math.min(delta*.64,9));
    line(ctx,x(i),y(b.high),x(i),y(b.low),color);
    ctx.fillStyle=color;
    ctx.fillRect(x(i)-bw/2,Math.min(y(b.open),y(b.close)),bw,Math.max(1,Math.abs(y(b.open)-y(b.close))));
    const bar = b.volume/volume*(lower-plot-6);
    ctx.globalAlpha=.32; ctx.fillRect(x(i)-bw/2,lower-bar,bw,bar); ctx.globalAlpha=1;
  });
  path(ctx,bars.map(b=>b.vwap),x,y,"#f5c875");
  if (oiValues.length) path(ctx,bars.map(b=>b.oi),x,
    val=>plot+6+(lower-plot-12)*(oiHigh-val)/Math.max(oiHigh-oiLow,1),"#91bcff");
  for (const index of new Set([0,Math.floor(bars.length/3),Math.floor(bars.length*2/3),bars.length-1])) {
    label(ctx,clock(bars[index].ts),Math.min(w-38,Math.max(0,x(index)-13)),h-4);
  }
}
function gamma() {
  const g = view.gex[$("expiry").value], {ctx,w,h}=canvas("gamma");
  put("net",g ? signed(g.net/1e8," 亿",2) : "—",g?.net);
  ["flip","call","put"].forEach((id,i)=>put(id,fixed(g?.[["flip","call_wall","put_wall"][i]],0)));
  put("gamma-note",g ? g.source + " · 人民币 / 标的变动 1%" + (g.timestamp ? " · " + clock(g.timestamp) : "") : "该到期的 GEX 暂不可用");
  if (!g?.strikes.length) return empty(ctx,w,h,g ? "上游未提供行权价分布" : "等待行权价分布");
  const zero=(h-24)/2+5, scale=(zero-10)/Math.max(1,...g.strikes.flatMap(r=>[Math.abs(r.call),Math.abs(r.put)]));
  const step=(w-28)/g.strikes.length, bar=Math.max(1,Math.min(step*.32,11));
  line(ctx,10,zero,w-10,zero);
  g.strikes.forEach((r,i)=>{
    const x=12+(i+.5)*step;
    [[r.call,"#ff7986",-bar],[r.put,"#67d2ac",0]].forEach(([value,color,dx])=>{
      ctx.fillStyle=color; ctx.fillRect(x+dx,Math.min(zero,zero-value*scale),bar,Math.abs(value*scale));
    });
    if(i%Math.max(1,Math.ceil(g.strikes.length/7))===0)label(ctx,String(r.strike),x-12,h-4);
  });
}
function term(rows) {
  const {ctx,w,h}=canvas("term"), usable=rows.filter(r=>r.atm!=null);
  if (!usable.length) return empty(ctx,w,h,"等待有效 IV 曲面");
  const lo=Math.min(...usable.map(r=>r.atm))-.002, hi=Math.max(...usable.map(r=>r.atm))+.002;
  const x=i=>22+(w-50)*(rows.length===1?.5:i/(rows.length-1));
  const y=val=>24+(h-49)*(hi-val)/(hi-lo);
  line(ctx,14,h-20,w-12,h-20);
  path(ctx,rows.map(r=>r.atm),x,y,"#91bcff");
  rows.forEach((r,i)=>{
    label(ctx,r.expiry.slice(5),x(i)-13,h-4);
    if (r.atm!=null) {label(ctx,percent(r.atm),x(i)-14,y(r.atm)-8,"#bad7ff"); ctx.beginPath();ctx.arc(x(i),y(r.atm),3,0,Math.PI*2);ctx.fill();}
  });
}
function drawAll(){
  if(!view)return;
  candles(view.bars);gamma();term(view.surface);
}
async function refresh(){
  const job=++requestNumber;
  try {
    const cacheKey = Math.floor(Date.now() / 60_000);
    const response = await fetch("./snapshot.json?v=" + cacheKey, {cache: "no-store"});
    if (!response.ok) throw Error("行情快照未发布");
    const value = await response.json();
    if (job === requestNumber && (!view || Date.parse(value.asof) >= Date.parse(view.asof))) paint(value);
  } catch {
    if(job===requestNumber){
      $("data-note").hidden=false;
      put("data-note","连接中断。屏幕保留上次显示值，请检查快照时间。");
      put("mode","连接中断");
    }
  }
}
$("expiry").addEventListener("change",()=>{selection=$("expiry").value;if(view)gamma();});
$("candle").addEventListener("pointermove",event=>{
  if(!view?.bars.length)return;
  const index=Math.floor((event.offsetX-11)/(event.currentTarget.clientWidth-65)*view.bars.length);
  put("bar-read",barText(view.bars[Math.min(view.bars.length-1,Math.max(0,index))]));
});
$("candle").addEventListener("pointerleave",()=>{if(view)put("bar-read",barText(view.bars.at(-1)));});
window.addEventListener("resize", drawAll);
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
});
refresh();
