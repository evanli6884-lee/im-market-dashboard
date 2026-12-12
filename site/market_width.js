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

  function renderBreadth(width) {
    const time = width.asof.slice(5, 16).replace("T", " ");
    node("market-width-time").textContent = "沪深京 A 股 · " + time;
    const counts = [["涨", width.up, "up"], ["平", width.flat, ""], ["跌", width.down, "down"]];
    node("market-counts").replaceChildren(...counts.map(([name, count, tone]) => {
      const item = element("span", name, tone);
      item.append(element("b", exact(count)));
      return item;
    }));
    const biggest = Math.max(...width.bins.map(bin => bin.count), 1);
    node("market-histogram").replaceChildren(...width.bins.slice().reverse().map(bin => {
      const tone = bin.direction > 0 ? "up" : bin.direction < 0 ? "down" : "";
      const column = element("div", "", "market-bin " + tone);
      column.title = bin.label + " · " + exact(bin.count) + " 只";
      const stack = element("div", exact(bin.count), "market-bin-stack");
      const bar = element("i", "");
      bar.style.height = bin.count ? Math.max(2, 65 * bin.count / biggest) + "px" : "0";
      stack.append(bar);
      column.append(stack, element("span", bin.label.replace("%", "").replace("～", "~"), "market-bin-label"));
      return column;
    }));
    const countLabel = "覆盖 " + exact(width.count) + " / " + exact(width.expected) + " 只 · " + (width.closed ? "收盘" : "盘中");
    node("market-width-time").title = countLabel;
    node("market-width-coverage").textContent = countLabel;
    node("sector-time").textContent = time + " · " + countLabel;
    sectors = width.sectors;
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
      if (width && width.asof !== lastWidth) {
        lastWidth = width.asof;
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
