"use strict";
const $ = id => document.getElementById(id);
let view, requestNumber = 0, selection = null;
const fixed = (n, places = 1) => n == null ? "—" : n.toLocaleString("zh-CN", {minimumFractionDigits: places, maximumFractionDigits: places});
const signed = (n, unit = "", places = 2) => n == null ? "—" : (n > 0 ? "+" : "") + fixed(n, places) + unit;
// Snapshots store futures minus spot, including the historical series.
const displayBasis = value => value == null ? null : 0 - value;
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
function displayedSurface(v) {
  return v.surface.some(row => row.atm != null) ? v.surface : volatilityIndicators.officialSurface(v);
}
function paint(v) {
  view = v;
  const s = v.state, m = v.main, b = v.breadth, surface = displayedSurface(v);
  const stale = Date.now() - Date.parse(v.asof) > 10 * 60 * 1000;
  const closing = v.market_status === "lunch" || v.market_status === "closed";
  put("mode", closing ? (v.market_status === "lunch" ? "午间休市 · 最后行情" : "收盘 · 最后行情")
    : stale ? "上一份行情快照" : "行情快照");
  put("asof", v.asof.slice(0, 10) + " " + v.asof.slice(11, 19) + " 北京时间");
  const nearExpiry = v.primary_expiry ?? v.option_table?.expiries?.[0]?.expiry;
  const hasNearIV = surface.some(row => row.expiry === nearExpiry && row.atm != null);
  const missing = v.missing.filter(name => name !== "近月 MO 隐波" || !hasNearIV);
  const notes = [...v.notes, ...(missing.length ? ["缺失或过期 · " + missing.join("、")] : [])];
  if (stale && !closing) notes.unshift("快照已超过 10 分钟。休市或发布延迟时保留上次数据");
  put("data-note", notes.join(" ｜ "));
  $("data-note").hidden = !notes.length;
  put("contract", m?.symbol ?? "");
  put("last", fixed(m?.last, 1));
  put("im-vwap", "日内 VWAP " + fixed(m?.vwap ?? v.bars.at(-1)?.vwap));
  put("day", "较前收 " + signed(m?.return, "%"), m?.return);
  put("oi", signed(s.oi_5m, "%"), s.oi_5m);
  put("oi-day", "日增仓 " + signed(m?.oi_day, " 手", 0));
  put("width", percent(b.up_share));
  put("width-count", b.count == null ? b.reason ?? "等待成分数据"
    : [b.usable ? "参与判断" : b.reason ?? "等待更新", b.source, clock(b.timestamp),
      b.count + " / " + b.expected].filter(Boolean).join(" · "));
  const nearTerm = surface.find(r => r.expiry === nearExpiry);
  put("iv", percent(nearTerm?.atm));
  put("skew", "25Δ Put–Call " + pp(nearTerm?.rr));
  put("state", decisionLog.periodLabel(s.label));
  decisionLog.showContext(s.context);
  put("confidence", "置信度 " + s.confidence);
  const signals = s.context?.windows?.["5"] ? s.signals.filter(signal => !signal.startsWith("近 5 分钟")) : s.signals;
  list("signals", signals, "等待行情");
  list("risks", s.risks, "暂无新增风险信号");
  $("watch-box").hidden = !s.watch;
  put("watch", s.watch ?? "");
  put("judgment-at", s.code ? clock(v.asof) : "");
  decisionLog.update(v);
  $("model-box").hidden = !v.ai;
  if (v.ai) {
    put("model", v.ai.text);
    put("model-time", clock(v.ai.asof));
  }
  put("spot", "中证1000现货 " + fixed(v.spot));
  table("relative", v.relative.map(r => [r.product, r.symbol, [signed(r.return, "%"), r.return], [signed(r.vs_im, " pp"), r.vs_im]]), 4);
  table("basis", v.basis.map(r => [r.symbol, r.fresh ? fixed(r.last) : "过期", signed(displayBasis(r.basis), " 点", 1),
    (r.near_expiry && r.annualized != null ? "≈ " : "") + signed(displayBasis(r.annualized), "%"),
    r.fresh ? signed(r.oi_day, "", 0) : "—", percent(r.share), pp(r.share_change)]), 7);
  table("surface", surface.map(r => [r.expiry, percent(r.atm), pp(r.put_skew), pp(r.call_skew), pp(r.rr)]), 5);
  const roll = v.roll, positions = v.position_summary;
  put("position-summary", positions?.total == null ? "等待四个合约同日持仓"
    : "四合约 " + fixed(positions.total, 0) + " 手 · 较昨收 " + signed(positions.change, " 手", 0) +
      (positions.delivery_week ? " · 交割周" : ""));
  const destinations = roll?.gains?.map(row => row.symbol + " " + signed(row.change, " 手", 0)).join(" / ");
  put("roll", roll ? (roll.possible ? "可能移仓 · " : "近次月变化 · ") + roll.near + " " +
    signed(roll.near_delta, " 手", 0) + " / " + (destinations || roll.next + " " + signed(roll.next_delta, " 手", 0)) +
    " ｜ 次月期货减近月 " + signed(roll.spread, " 点", 1) : "等待近月及次月同日数据");
  const fixedTerms = v.constant_basis ?? [];
  put("constant-basis", "固定期限年化贴水率 · " + [30, 60, 90].map(days => {
    const row = fixedTerms.find(term => term.days === days);
    return days + " 日 " + (row ? signed(displayBasis(row.annualized), "%") : "—");
  }).join(" / "));
  $("constant-basis").title = fixedTerms.map(term => term.days + " 日 " + signed(displayBasis(term.basis), " 点", 1) +
    " · " + term.lower + " " + term.lower_expiry + " / " + term.upper + " " + term.upper_expiry).join(" ｜ ");
  const attribution = v.price_attribution ?? {};
  const vendorIv = v.option_table?.intraday_iv;
  const ivByTime = new Map(vendorIv && "IM" + vendorIv.exp.slice(2) === m?.symbol ? vendorIv.points : []);
  put("attribution-time", (m?.symbol ?? "IM") + " · " + (s.context?.end
    ? "截至 " + clock(s.context.end) : "等待对齐分钟行情"));
  const attributionWindows = [["5", "5 分钟"], ["15", "15 分钟"], ["60", "60 分钟"],
    ["open", "日内首分钟"], ["5d", "5 日"], ["20d", "20 日"]];
  table("attribution", attributionWindows.map(([key, name]) => {
    const row = attribution[key];
    const firstIv = ivByTime.get(row?.start), lastIv = ivByTime.get(row?.end);
    const ivChange = firstIv > 0 && firstIv < 100 && lastIv > 0 && lastIv < 100 ? lastIv - firstIv : null;
    return [row ? name + " " + clock(row.start) : name, ...["spot", "future", "basis", "main_oi", "total_oi"]
      .map((field, i) => {
        const value = field === "basis" ? displayBasis(row?.basis) : row?.[field];
        return [signed(value, "", i < 3 ? 2 : 0), value];
      }), signed(ivChange, "", 2)];
  }), 7);
  const widths = b.usable ? [b.up, b.flat, b.down] : [0, 0, 0];
  [...$("breadth-bar").children].forEach((el, index) => el.style.width = (b.usable ? widths[index] / b.count * 100 : 0) + "%");
  put("breadth-note", b.usable ? "涨 " + b.up + " · 平 " + b.flat + " · 跌 " + b.down + " ｜ VWAP 上方 " + percent(b.above_share) : "用个人链接打开可查看市场宽度");
  marketWidth.update(v);
  const chosen = v.option_expiries.includes(selection) ? selection : v.primary_expiry;
  const period = $("expiry");
  const options = v.option_expiries.length ? v.option_expiries : [""];
  period.replaceChildren(...options.map(val => new Option(val || "暂无到期数据", val)));
  period.value = chosen ?? "";
  gamma();
  intraday.update(v);
  term(surface);
  volatilityIndicators.update(v);
  moSurface.update(v);
}
function canvas(id) {
  const c = $(id), w = c.clientWidth, h = c.clientHeight, d = window.devicePixelRatio || 1;
  c.width = Math.round(w * d); c.height = Math.round(h * d);
  const ctx = c.getContext("2d");
  ctx.scale(d, d);
  ctx.font = "11px -apple-system, sans-serif";
  return {ctx, w, h, c};
}
function line(ctx, x, y, a, b, stroke = deskTheme.color("grid-line")) {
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
function label(ctx, txt, x, y, color = deskTheme.color("dim")) {
  ctx.fillStyle = color; ctx.fillText(txt, x, y);
}
function empty(ctx, w, h, txt) {
  label(ctx, txt, Math.max(8, (w - ctx.measureText(txt).width) / 2), h / 2);
}
function gamma() {
  const expiry = $("expiry").value, g = view.gex[expiry], {ctx,w,h}=canvas("gamma");
  intraday.setGamma(g, expiry, view.gex_basis?.[expiry]);
  put("net",g ? signed(g.net/1e8," 亿",2) : "—",g?.net);
  ["flip","call","put"].forEach((id,i)=>put(id,fixed(g?.[["flip","call_wall","put_wall"][i]],0)));
  const details = ["人民币 / 指数变动 1%"];
  if (g?.contracts) details.push(g.complete + "/" + g.contracts + " 张合约 · Call 正 / Put 负");
  if (g?.timestamp) details.push(clock(g.timestamp));
  if (g?.flip_status === "no_cross") details.push("指数现价 ±8% 内未翻转");
  if (g?.flip_status === "inputs") details.push("翻转估算缺少有效远期价或隐波");
  put("gamma-note", g ? ["模型估算", ...details].join(" · ") : "等待有效 MO 期权链和中证1000现货");
  if (!g?.strikes.length) return empty(ctx,w,h,g ? "上游未提供行权价分布" : "等待行权价分布");
  const zero=(h-24)/2+5, scale=(zero-10)/Math.max(1,...g.strikes.flatMap(r=>[Math.abs(r.call),Math.abs(r.put)]));
  const step=(w-28)/g.strikes.length, bar=Math.max(1,Math.min(step*.32,11));
  line(ctx,10,zero,w-10,zero);
  g.strikes.forEach((r,i)=>{
    const x=12+(i+.5)*step;
    [[r.call,deskTheme.color("up"),-bar],[r.put,deskTheme.color("down"),0]].forEach(([value,color,dx])=>{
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
  path(ctx,rows.map(r=>r.atm),x,y,deskTheme.color("blue"));
  rows.forEach((r,i)=>{
    label(ctx,r.expiry.slice(5),x(i)-13,h-4);
    if (r.atm!=null) {label(ctx,percent(r.atm),x(i)-14,y(r.atm)-8,deskTheme.color("tag-text")); ctx.beginPath();ctx.arc(x(i),y(r.atm),3,0,Math.PI*2);ctx.fill();}
  });
}
function drawAll(){
  if(!view)return;
  intraday.draw();
  gamma();
  term(displayedSurface(view));
  moSurface.resize();
}
async function refresh(){
  const job=++requestNumber;
  try {
    const cacheKey = Math.floor(Date.now() / 60_000);
    const [response, personal] = await Promise.all([
      fetch("./snapshot.json?v=" + cacheKey, {cache: "no-store"}),
      personalMarket.load(cacheKey),
    ]);
    if (!response.ok) throw Error("行情快照未发布");
    const value = await response.json();
    if (job === requestNumber && (!view || Date.parse(value.asof) >= Date.parse(view.asof))) paint({...value, ...personal});
  } catch {
    if(job===requestNumber){
      $("data-note").hidden=false;
      put("data-note","连接中断。屏幕保留上次显示值，请检查快照时间。");
      put("mode","连接中断");
    }
  }
}
$("expiry").addEventListener("change",()=>{selection=$("expiry").value;if(view)gamma();});
window.addEventListener("desk-themechange", drawAll);
window.addEventListener("resize", drawAll);
setInterval(refresh, 60_000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh();
});
refresh();
