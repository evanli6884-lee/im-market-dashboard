"use strict";

const marketWidth = (() => {
  const node = id => document.getElementById(id);
  const chart = node("turnover-chart");
  const map = node("sector-map");
  const exact = (n, decimal = 0) => n.toLocaleString("zh-CN", {maximumFractionDigits: decimal});
  const percent = n => (n > 0 ? "+" : n < 0 ? "−" : "") + Math.abs(n).toFixed(2) + "%";
  const element = (tag, value, className) => {
    const el = document.createElement(tag);
    el.textContent = value;
    if (className) el.className = className;
    return el;
  };
  let lastWidth, sectors = [], turnover = [], metric = 1, selected = null, geometry, activeSector;

  let period = 60, universe = 1;
  const sum = a => a.reduce((x,y)=>x+y,0);
  function fractions(b) {
    const total = sum(b);
    return [sum(b.slice(6)),sum(b.slice(7)),sum(b.slice(0,4)),sum(b.slice(8)),sum(b.slice(0,3)),...b].map(v=>100*v/total);
  }
  function compare(values, now) {
    const a=values.slice().sort((x,y)=>x-y), n=a.length;
    if(n<10) return null;
    const rank=sum(a.map(x=>x<now?1:x===now ? 0.5 : 0));
    return {median:(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2, rank:Math.round(rank*100/n)};
  }
  function renderBreadth(width) {
    const time=width.asof.slice(5,16).replace("T"," ");
    const panel=node("market-width-live");
    let controls=node("width-options");
    if (!controls) {
      controls=element("div","","width-options");
      controls.id="width-options";
      panel.prepend(controls);
      const box=element("div","","width-history");
      box.id="width-history";
      panel.append(box);
    }
    const active=universe===2 && width.csiBins ? 2 : 1;
    const bins=active===2 ? width.csiBins : width.bins.map(b=>b.count);
    const total=sum(bins), now=fractions(bins);
    const prior=(width.comparison||[]).filter(r=>r[0]<width.asof.slice(0,10)).slice(-period);
    const rows=prior.filter(r=>r[active] && sum(r[active])>0).map(r=>[r[0],fractions(r[active])]);
    const stats=now.map((v,i)=>compare(rows.map(r=>r[1][i]),v));
    function buttons(items,selected,choose) {
      const group=element("div","");
      for(const [id,label] of items) {
        const el=element("button",label);
        el.type="button";
        el.setAttribute("aria-pressed",String(id===selected));
        if(label==="中证1000"&&!width.csiBins){el.disabled=true;el.title="成分股有效样本不足";}
        el.onclick=()=>{choose(id);renderBreadth(width);};
        group.append(el);
      }
      return group;
    }
    controls.replaceChildren(buttons([[1,"全 A"],[2,"中证1000"]],active,x=>universe=x),
      buttons([20,60,250].map(n=>[n,n+"日"]),period,x=>period=x));
    node("market-width-time").textContent=(active===1?"沪深京 A 股":"中证1000")+" · "+time;
    const counts=[["涨",sum(bins.slice(6)),"up"],["平",bins[5],""],["跌",sum(bins.slice(0,5)),"down"]];
    node("market-counts").replaceChildren(...counts.map(([name,count,tone])=>{
      const item=element("span",name,tone);
      item.append(element("b",exact(count)));return item;
    }));
    const biggest=Math.max(...now.slice(5),...stats.slice(5).map(x=>x?.median||0),1);
    const coverage=node("market-width-coverage");
    const caption="覆盖 "+exact(total)+" / "+exact(active===2?1000:width.expected)+" 只 · "+(width.closed?"收盘":"盘中")+(stats[0]?"　灰柱为历史中位数":"");
    coverage.textContent=caption;
    node("market-histogram").replaceChildren(...width.bins.map((bin,i)=>{
      const col=element("div","","market-bin "+(i>5?"up":i<5?"down":""));
      const ref=stats[5+i], v=now[5+i];
      const detail=bin.label+" · "+bins[i]+" 只 · "+v.toFixed(2)+"%"+(ref?" · 中位 "+ref.median.toFixed(2)+"% · P"+ref.rank:"");
      col.title=detail;col.tabIndex=0;
      col.onfocus=col.onpointerenter=col.onclick=()=>coverage.textContent=detail;
      col.onblur=col.onpointerleave=()=>coverage.textContent=caption;
      const stack=element("div","");
      stack.className="market-bin-stack";
      const bar=element("i","");
      bar.style.height=v?Math.max(2,65*v/biggest)+"px":"0";
      if(ref){
        const bg=element("div","","width-shadow");
        bg.style.height=65*ref.median/biggest+"px";
        stack.append(bg);
      }
      stack.append(element("b",exact(bins[i])),bar);
      col.append(stack,element("span",bin.label.replace("%","").replace("～","~"),"market-bin-label"));
      return col;
    }).reverse());
    const box=node("width-history");
    const head=element("div","","width-line");
    head.append(element("strong","历史位置"),element("span",(width.closed?"收盘":"同分钟")+" · "+rows.length+"/"+period+" 日"));
    head.title="历史按有效样本占比比较，早期日线由收盘和昨收计算，中证1000按历史月度名单。仅用此前有效样本，百分位按低于当前值的比例计算，同值计一半。至少 10 日。";
    const grid=element("div","","width-grid");
    for(const label of ["指标","当前","中位数","历史百分位"])grid.append(element("span",label,"width-muted"));
    ["上涨占比","涨超 3%","跌超 3%","涨超 5%","跌超 5%"].forEach((label,i)=>{
      const ref=stats[i],color=i===2||i===4?"var(--down)":"var(--up)";
      const meter=element("div","","width-meter");
      const track=element("div","","width-track");
      const fill=element("i","");
      fill.style.cssText="width:"+(ref?.rank||0)+"%;background:"+color;
      track.append(fill);meter.append(track,element("b",ref?"P"+ref.rank:"—"));
      grid.append(element("span",label),element("b",now[i].toFixed(1)+"%"),element("span",ref?ref.median.toFixed(1)+"%":"—"),meter);
    });
    box.replaceChildren(head,grid);
    if(!stats[0]){
      box.append(element("div","可比历史不足 10 日，暂不计算百分位。","width-muted"));
    }else{
      const line=element("div","","width-line");
      const rank=stats[0].rank;
      const state=stats[3].rank>=80&&stats[4].rank>=80?"大涨大跌占比均高":rank>=80?"上涨面偏广":rank<=20?"上涨面偏窄":"上涨面处于常见区间";
      const trend=[...prior.slice(-19).map(r=>[r[0],r[active]?fractions(r[active])[0]:null]),[width.asof.slice(0,10),now[0]]];
      line.append(element("span","近 "+trend.length+" 日上涨占比"),element("strong",state));
      line.title="上涨占比 P80 及以上为偏广，P20 及以下为偏窄。涨跌超 5% 占比同时达到 P80 时标记分化。";
      const chart=element("div","","width-trend");
      const points=trend.map((r,i)=>[3+i*354/(trend.length-1),38-.35*r[1]]);
      const d=points.map(([x,y],i)=>trend[i][1]==null?"":(i&&trend[i-1][1]!=null?"L":"M")+x+","+y).join(" ");
      chart.innerHTML='<svg viewBox="0 0 360 42" preserveAspectRatio="none" width="100%" height="42"><path d="M0 20.5H360" stroke="var(--prior)" stroke-dasharray="3 4" opacity=".6"/><path d="'+d+'" stroke="var(--blue)" stroke-width="1.6" fill="none"/><circle cx="357" cy="'+points.at(-1)[1]+'" r="2.6" fill="var(--blue)"/></svg>';
      chart.onpointermove=e=>{
        const rect=chart.getBoundingClientRect();
        const i=Math.max(0,Math.min(trend.length-1,Math.round((e.clientX-rect.left)/rect.width*(trend.length-1))));
        const [date,v]=trend[i];line.firstChild.textContent=date.slice(5)+" · "+(v===null?"缺失":v.toFixed(1)+"%");
      };
      chart.onpointerleave=()=>line.firstChild.textContent="近 "+trend.length+" 日上涨占比";
      chart.title="虚线为 50%";
      box.append(line,chart);
    }
    node("sector-time").textContent=time+" · 全 A · "+exact(width.count)+" 只";
    sectors=width.sectors;
    renderSectors();
  }

  function renderSectors() {
    const width = map.clientWidth, height = map.clientHeight;
    if (!width || !height || !sectors.length) return;
    const tiles = [];
    function layOut(rows, x, y, w, h) {
      if (rows.length === 1) {
        const sector = rows[0];
        const tile = element("button", "", "sector-tile");
        tile.type = "button";
        tile.classList.toggle("is-small", w < 54 || h < 32);
        tile.classList.toggle("is-tiny", w < 22 || h < 14);
        const color = sector.change > 0 ? "--up" : sector.change < 0 ? "--down" : "--prior";
        tile.style.cssText = [
          "left:" + x + "px", "top:" + y + "px", "width:" + w + "px", "height:" + h + "px",
          "--heat-color:var(" + color + ")", "--heat-alpha:" + Math.min(66, 15 + Math.abs(sector.change) * 20) + "%"
        ].join(";");
        const detail = sector.name + " " + percent(sector.change) + " · " + exact(sector.amount / 1e8, 1)
          + " 亿元 · 涨 " + sector.up + " / 平 " + (sector.count - sector.up - sector.down) + " / 跌 " + sector.down;
        tile.title = detail;
        tile.setAttribute("aria-label", detail);
        tile.append(element("b", sector.name), element("span", percent(sector.change)));
        const read = () => {
          activeSector = sector.name;
          node("sector-read").textContent = detail;
        };
        tile.dataset.sector = sector.name;
        tile.addEventListener("focus", read);
        tile.addEventListener("pointerenter", read);
        tile.addEventListener("click", read);
        tiles.push(tile);
        return;
      }
      const total = rows.reduce((sum, item) => sum + item.amount, 0);
      let partial = rows[0].amount, split = 1;
      while (split < rows.length - 1 && partial + rows[split].amount / 2 < total / 2) {
        partial += rows[split++].amount;
      }
      if (w >= h) {
        const edge = w * partial / total;
        layOut(rows.slice(0, split), x, y, edge, h);
        layOut(rows.slice(split), x + edge, y, w - edge, h);
      } else {
        const edge = h * partial / total;
        layOut(rows.slice(0, split), x, y, w, edge);
        layOut(rows.slice(split), x, y + edge, w, h - edge);
      }
    }
    layOut(sectors, 0, 0, width, height);
    const focused = map.contains(document.activeElement) ? document.activeElement.dataset.sector : null;
    map.replaceChildren(...tiles);
    const active = tiles.find(tile => tile.dataset.sector === activeSector);
    const total = sectors.reduce((sum, row) => sum + row.amount, 0);
    node("sector-read").textContent = active?.title ?? "沪深京合计 " + exact(total / 1e8, 1) + " 亿元 · 选中板块查看明细";
    if (focused) tiles.find(tile => tile.dataset.sector === focused)?.focus({preventScroll: true});
  }

  function minute(clock) {
    const [hour, min] = clock.split(":").map(Number);
    return hour * 60 + min - 570 - (hour >= 13 ? 90 : 0);
  }

  function renderTurnover() {
    const bounds = chart.getBoundingClientRect();
    if (!bounds.width || !turnover.length) return;
    const w = bounds.width, h = bounds.height, dpr = window.devicePixelRatio || 1;
    chart.width = Math.round(w * dpr);
    chart.height = Math.round(h * dpr);
    const ctx = chart.getContext("2d");
    ctx.scale(dpr, dpr);
    const [latest, prior] = turnover.slice().reverse();
    const live = latest.points;
    const x0 = 42, x1 = w - 12, y0 = 10, y1 = h - 22;
    const x = slot => x0 + slot / 240 * (x1 - x0);
    const max = Math.max(...turnover.map(day => day.points.at(-1)[metric] / 1e8));
    const power = 10 ** Math.floor(Math.log10(max / 4));
    const step = Math.ceil(max / (4 * power)) * power;
    const y = raw => y1 - raw / (step * 4 * 1e8) * (y1 - y0);
    const value = raw => exact(raw / 1e8, 1) + (metric === 1 ? " 亿元" : " 亿股");
    const color = deskTheme.color;
    const line = (ax, ay, bx, by, stroke) => {
      ctx.strokeStyle = stroke;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    };
    ctx.font = "10px system-ui, sans-serif";
    ctx.fillStyle = color("dim");
    ctx.textAlign = "right";
    for (let i = 0; i <= 4; i += 1) {
      const top = y(i * step * 1e8);
      line(x0, top, x1, top, color("grid-line"));
      ctx.fillText(exact(i * step), x0 - 5, top + 3);
    }
    ctx.textAlign = "center";
    for (const [slot, label] of [[0,"09:30"], [60,"10:30"], [120,"午休"], [180,"14:00"], [240,"15:00"]]) {
      line(x(slot), y0, x(slot), y1, color("grid-line"));
      ctx.fillText(label, x(slot) - (slot === 240 ? 8 : 0), h - 5);
    }
    function plot(day, key, dashed) {
      if (!day) return;
      ctx.strokeStyle = color(key);
      ctx.lineWidth = dashed ? 1.2 : 2;
      ctx.setLineDash(dashed ? [4, 3] : []);
      ctx.beginPath();
      let lastSlot = null;
      for (const point of day.points) {
        const slot = minute(point[0]);
        const px = x(slot), py = y(point[metric]);
        if (lastSlot === null || slot - lastSlot > 5) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        lastSlot = slot;
      }
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }
    plot(prior, "prior", true);
    plot(latest, "blue", false);
    const active = live[Math.max(0, Math.min(selected ?? live.length - 1, live.length - 1))];
    const previous = prior?.points.find(point => point[0] === active[0]);
    const px = x(minute(active[0]));
    if (selected !== null) {
      ctx.setLineDash([3, 3]);
      line(px, y0, px, y1, color("cursor"));
      ctx.setLineDash([]);
    }
    for (const [point, key] of [[active, "blue"], [previous, "prior"]]) {
      if (!point) continue;
      ctx.fillStyle = color(key);
      ctx.beginPath();
      ctx.arc(px, y(point[metric]), 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    node("turnover-legend").replaceChildren(
      element("span", latest.date.slice(5) + " " + value(live.at(-1)[metric]), "today"),
      element("span", prior ? prior.date.slice(5) + " " + value(prior.points.at(-1)[metric]) : "等待上一交易日", "prior")
    );
    const change = previous?.[metric] > 0 ? percent((active[metric] / previous[metric] - 1) * 100) : "—";
    node("turnover-read").textContent = active[0] + " · " + value(active[metric])
      + " ｜ 上日同时刻 " + (previous ? value(previous[metric]) : "—") + " ｜ 同刻 " + change;
    geometry = {x0, x1, live};
  }

  node("turnover-mode").addEventListener("click", event => {
    const chosen = event.target.closest("button");
    if (!chosen) return;
    metric = Number(chosen.dataset.key);
    for (const button of node("turnover-mode").querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button === chosen));
    }
    renderTurnover();
  });
  function chartPoint(event) {
    if (!geometry) return;
    const {x0, x1, live} = geometry;
    const slot = (event.offsetX - x0) / (x1 - x0) * 240;
    const index = live.reduce((best, point, i) => Math.abs(minute(point[0]) - slot)
      < Math.abs(minute(live[best][0]) - slot) ? i : best, 0);
    if (selected === index) return;
    selected = index;
    renderTurnover();
  }
  chart.addEventListener("pointermove", event => {
    if (event.pointerType !== "touch") chartPoint(event);
  });
  chart.addEventListener("pointerdown", event => {
    if (event.pointerType === "touch") chartPoint(event);
  });
  chart.addEventListener("pointerleave", event => {
    if (event.pointerType !== "touch") { selected = null; renderTurnover(); }
  });
  chart.addEventListener("keydown", event => {
    if (!geometry || !["ArrowLeft", "ArrowRight", "End"].includes(event.key)) return;
    event.preventDefault();
    const last = geometry.live.length - 1;
    selected = event.key === "End" ? null : Math.max(0, Math.min(last,
      (selected ?? last) + (event.key === "ArrowLeft" ? -1 : 1)));
    renderTurnover();
  });
  new ResizeObserver(renderSectors).observe(map);
  new ResizeObserver(renderTurnover).observe(chart);
  window.addEventListener("desk-themechange", renderTurnover);

  return {
    update(view) {
      const width = view.market_width;
      const series = view.market_turnover ?? [];
      node("market-width-live").hidden = !width;
      node("breadth-fallback").hidden = !!width;
      node("sector-panel").hidden = !width;
      node("turnover-panel").hidden = !series.length;
      const stamp=width && [width.asof,width.closed,width.comparison?.length,width.up,width.down,width.csiBins?.join()].join("|");
      if (width && stamp !== lastWidth) {
        lastWidth = stamp;
        renderBreadth(width);
      }
      if (JSON.stringify(series) !== JSON.stringify(turnover)) {
        if (series.at(-1)?.date !== turnover.at(-1)?.date) selected = null;
        turnover = series;
        renderTurnover();
      }
    }
  };
})();
