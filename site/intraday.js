"use strict";

const intraday = (() => {
  const color = deskTheme.color;
  const seriesColors = ["basis-a", "basis-b", "basis-c", "basis-d"];
  const plotLeft = 46, rightGutter = 57;
  let allBars = new Map();
  let latestQuote = null;
  let ivPoints = new Map();
  let ivTenor = null;
  let showIv = false;
  let series = [];
  let timestamps = [];
  let visible = [];
  let selected = new Set();
  let cursor = null;
  let range = 0;
  let frame = 0;
  let lastView;
  let history;
  let historyKey;
  let loadingHistory = false;
  let historyRetry = 0;

  function plotBounds(width) {
    const left = plotLeft, right = Math.max(left + 1, width - rightGutter);
    const span = right - left;
    const gap = Math.min(Math.max(span * 0.18, 69), 132, span * 0.37);
    return {left, right, dataRight: right - gap};
  }

  function plot(id) {
    const result = canvas(id);
    const bounds = plotBounds(result.w);
    const step = (bounds.dataRight - bounds.left) / Math.max(1, visible.length);
    return {...result, ...bounds, step, x: index => bounds.left + (index + 0.5) * step};
  }

  function axis(chart, top, bottom, min, max, ticks, format) {
    const {ctx, left, right} = chart;
    const y = value => bottom - (value - min) / (max - min) * (bottom - top);
    for (let j = 0; j < ticks; j += 1) {
      const value = min + (max - min) * j / (ticks - 1);
      line(ctx, left, y(value), right, y(value), color("grid-line"));
      label(ctx, format(value), right + 4, y(value) + 4);
    }
    return y;
  }

  function extent(values, padMin) {
    const low = Math.min(...values), high = Math.max(...values);
    const pad = Math.max((high - low) * 0.08, padMin);
    return [low - pad, high + pad];
  }

  function spaced(index) {
    return index > 0 && Date.parse(visible[index]) - Date.parse(visible[index - 1]) !== 60_000;
  }

  function trace(chart, values, y, color, interval = 1) {
    const {ctx, x} = chart;
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    let previous = null;
    values.forEach((value, index) => {
      if (value == null) return;
      if (previous == null || Date.parse(visible[index]) - Date.parse(visible[previous]) > interval * 60_000) {
        ctx.moveTo(x(index), y(value));
      } else {
        ctx.lineTo(x(index), y(value));
      }
      previous = index;
    });
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  function readTime(ts) {
    return range === "5d" ? ts.slice(5, 10) + " " + clock(ts) : clock(ts);
  }

  function finish(chart, idx, top, bottom) {
    const {ctx, w, h, left, right, x} = chart;
    const ticks = new Set([0, Math.floor((visible.length - 1) / 3),
      Math.floor(2 * (visible.length - 1) / 3), visible.length - 1]);
    let lastEnd = -Infinity;
    if (range === "5d") {
      let first = 0;
      for (let i = 1; i <= visible.length; i += 1) {
        const day = visible[first].slice(0, 10);
        if (visible[i]?.startsWith(day)) continue;
        const text = day.slice(5), width = ctx.measureText(text).width;
        const at = (x(first) + x(i - 1) - width) / 2;
        if (at > lastEnd + 3) {
          label(ctx, text, at, h - 4);
          lastEnd = at + width;
        }
        if (i < visible.length) line(ctx, x(i) - chart.step / 2, top, x(i) - chart.step / 2, bottom, color("grid-line"));
        first = i;
      }
    } else for (const i of ticks) {
      const at = Math.min(w - 37, Math.max(1, x(i) - 13));
      if (at > lastEnd + 6) {
        label(ctx, clock(visible[i]), at, h - 4);
        lastEnd = at + 29;
      }
    }
    if (idx < 0) return;
    ctx.setLineDash([3, 4]);
    line(ctx, x(idx), top, x(idx), bottom, color("cursor"));
    ctx.setLineDash([]);
    ctx.fillStyle = color("cursor-bg");
    const text = readTime(visible[idx]), width = Math.ceil(ctx.measureText(text).width) + 8;
    const at = Math.max(left, Math.min(right - width, x(idx) - width / 2));
    ctx.fillRect(at, bottom + 3, width, 16);
    label(ctx, text, at + 4, bottom + 15, color("cursor-text"));
  }

  function dot(chart, i, y, value, color) {
    if (i < 0 || value == null) return;
    chart.ctx.fillStyle = color;
    chart.ctx.beginPath();
    chart.ctx.arc(chart.x(i), y(value), 3, 0, Math.PI * 2);
    chart.ctx.fill();
  }

  function badgeInk(hex) {
    const channels = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
    const luminance = .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
    return luminance > .2 ? "#0b111b" : "#fff";
  }

  function markLatest(chart, marks, top, bottom) {
    if (!marks.length) return;
    const {ctx, w} = chart;
    const height = 17, spacing = 21;
    const min = top + height / 2, max = bottom - height / 2;
    const byHeight = marks.slice().sort((a, b) => a.y - b.y);
    const centers = [];
    byHeight.forEach((mark, i) => {
      const lower = i === 0 ? min : centers[i - 1] + spacing;
      const remaining = byHeight.length - i - 1;
      centers.push(Math.min(max - remaining * spacing, Math.max(lower, mark.y)));
    });

    ctx.save();
    ctx.font = "600 11px -apple-system, sans-serif";
    byHeight.forEach((mark, i) => {
      const center = centers[i];
      const width = Math.ceil(ctx.measureText(mark.text).width) + 12;
      const boxEnd = w - 4, boxX = boxEnd - width;
      const elbow = Math.max(mark.x, boxX - 6);
      ctx.setLineDash([4, 3]);
      line(ctx, mark.x, mark.y, elbow, mark.y, mark.color);
      ctx.setLineDash([]);
      if (Math.abs(center - mark.y) > 0.5) line(ctx, elbow, mark.y, boxX, center, mark.color);
      else line(ctx, elbow, mark.y, boxX, mark.y, mark.color);
      ctx.fillStyle = mark.color;
      ctx.beginPath();
      ctx.arc(mark.x, mark.y, 2.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.roundRect(boxX, center - height / 2, width, height, 4);
      ctx.fill();
      label(ctx, mark.text, boxX + 6, center + 4, badgeInk(mark.color));
    });
    ctx.restore();
  }

  function charts(idx) {
    const chart = plot("candle");
    const {ctx, w, h, left, right, step, x} = chart;
    const bars = visible.map(ts => allBars.get(ts));
    const valid = bars.filter(Boolean);
    if (!valid.length) {
      empty(ctx, w, h, "等待有效分钟线");
      return;
    }

    const lastIndex = bars.findLastIndex(Boolean);
    const last = bars[lastIndex];
    const elapsed = Date.parse(latestQuote?.timestamp) - Date.parse(last.ts);
    const afterCandle = latestQuote?.fresh && Number.isFinite(latestQuote.last) && elapsed >= 0 && elapsed <= 120_000;
    const latestPrice = afterCandle ? latestQuote.last : last.close;
    const priceStart = x(lastIndex) + (afterCandle ? Math.min(step * elapsed / 60_000, 8) : 0);
    const delta = latestQuote?.return ?? (latestPrice - last.open);
    const priceColor = color(delta < 0 ? "down" : "up");

    const bottom = h - 22;
    const priceTop = 16, priceBottom = Math.round(h * 0.55);
    const volTop = priceBottom + 23, volBottom = Math.round(h * 0.76);
    const oiTop = volBottom + 22;
    const prices = valid.flatMap(b => b.vwap == null ? [b.low, b.high] : [b.low, b.high, b.vwap]);
    prices.push(latestPrice);
    const [low, high] = extent(prices, 0.5);
    const yPrice = axis(chart, priceTop, priceBottom, low, high, 5, n => fixed(n, 1));
    const ivValues = visible.map(ts => ivPoints.get(ts));
    const ivValid = ivValues.filter(value => value != null);
    let ivY;
    if (ivValid.length) {
      const [floor, ceiling] = extent(ivValid, 0.08);
      ivY = value => priceBottom - (value - floor) / (ceiling - floor) * (priceBottom - priceTop);
      for (let i = 0; i < 4; i += 1) {
        const value = floor + (ceiling - floor) * i / 3;
        const text = fixed(value, 1) + "%";
        label(ctx, text, left - ctx.measureText(text).width - 5, ivY(value) + 4, color("iv"));
      }
      label(ctx, "隐波", 8, 10, color("iv"));
    }
    const yVol = axis(chart, volTop, volBottom, 0, Math.max(1, ...valid.map(b => b.volume)), 2, n => fixed(n, 0));

    label(ctx, "价格 · 点", left, 10);
    label(ctx, "成交量 · 手", left, volTop - 8);
    label(ctx, "持仓 · 手", left, oiTop - 8);
    line(ctx, left, priceBottom + 6, right, priceBottom + 6);
    line(ctx, left, volBottom + 5, right, volBottom + 5);

    bars.forEach((bar, i) => {
      if (!bar) return;
      const candleColor = color(bar.close >= bar.open ? "up" : "down");
      const width = Math.max(1, Math.min(step * 0.65, 10));
      line(ctx, x(i), yPrice(bar.high), x(i), yPrice(bar.low), candleColor);
      ctx.fillStyle = candleColor;
      ctx.fillRect(x(i) - width / 2, Math.min(yPrice(bar.open), yPrice(bar.close)),
        width, Math.max(1, Math.abs(yPrice(bar.open) - yPrice(bar.close))));
      ctx.globalAlpha = 0.65;
      ctx.fillRect(x(i) - width / 2, yVol(bar.volume), width, volBottom - yVol(bar.volume));
      ctx.globalAlpha = 1;
    });
    trace(chart, bars.map(bar => bar?.vwap), yPrice, color("amber"));
    if (ivY) {
      const today = lastView.asof.slice(0, 10);
      if (range === "5d") {
        ctx.save();
        ctx.setLineDash([3, 2]);
        trace(chart, ivValues.map((value, i) => visible[i].startsWith(today) ? null : value),
          ivY, color("iv"), 5);
        ctx.restore();
      }
      trace(chart, ivValues.map((value, i) => visible[i].startsWith(today) ? value : null), ivY, color("iv"));
      if (ivValid.length === 1) {
        const i = ivValues.findIndex(value => value != null);
        dot(chart, i, ivY, ivValues[i], color("iv"));
      }
    }

    const oi = valid.map(bar => bar.oi).filter(value => value != null);
    let oiMark;
    if (oi.length) {
      const [min, max] = extent(oi, 1);
      const yOi = axis(chart, oiTop, bottom, min, max, 2, n => fixed(n, 0));
      trace(chart, bars.map(bar => bar?.oi), yOi, color("blue"));
      dot(chart, idx, yOi, bars[idx]?.oi, color("blue"));
      const i = bars.findLastIndex(bar => bar?.oi != null);
      oiMark = {x: x(i), y: yOi(bars[i].oi), text: fixed(bars[i].oi, 0), color: color("blue")};
    } else {
      label(ctx, "暂无持仓数据", left, bottom);
    }
    finish(chart, idx, priceTop, bottom);
    dot(chart, idx, yPrice, bars[idx]?.close, color("text"));
    const priceMarks = [{x: priceStart, y: yPrice(latestPrice), text: fixed(latestPrice, 1), color: priceColor}];
    if (ivY) {
      dot(chart, idx, ivY, ivValues[idx], color("iv"));
      const i = ivValues.findLastIndex(value => value != null);
      if (visible[i].startsWith(lastView.asof.slice(0, 10))) {
        priceMarks.push({x: x(i), y: ivY(ivValues[i]), text: fixed(ivValues[i], 2) + "%", color: color("iv")});
      }
    }
    markLatest(chart, priceMarks, priceTop, priceBottom);
    if (oiMark) markLatest(chart, [oiMark], oiTop, bottom);
  }

  function basisChart(idx) {
    const chart = plot("basis-chart");
    const {ctx, w, h, left, right} = chart;
    const active = series.filter(row => selected.has(row.symbol));
    const values = active.map(row => visible.map(ts => row.points.get(ts)));
    const finite = values.flat().filter(value => value != null);
    if (!finite.length) {
      const message = !series.length ? "等待期货和现货的同分钟收盘价"
        : !active.length ? "选择合约以显示基差" : "当前时段暂无已对齐基差";
      empty(ctx, w, h, message);
      return;
    }
    let [min, max] = extent(finite, 1);
    const margin = (max - min) * 0.15;
    if (min > 0 && min < margin) min = 0;
    if (max < 0 && max > -margin) max = 0;
    const top = 14, bottom = h - 22;
    const y = axis(chart, top, bottom, min, max, 4, n => fixed(n, 1));
    if (min <= 0 && max >= 0) line(ctx, left, y(0), right, y(0), color("axis-zero"));
    const marks = [];
    active.forEach((item, i) => {
      const points = values[i], ink = color(item.color);
      trace(chart, points, y, ink);
      dot(chart, idx, y, points[idx], ink);
      const last = points.findLastIndex(value => value != null);
      if (last >= 0) {
        const value = points[last];
        marks.push({x: chart.x(last), y: y(value), text: signed(value, "", 1), color: ink});
      }
    });
    finish(chart, idx, top, bottom);
    markLatest(chart, marks, top, bottom);
  }

  function showValues(ts) {
    const bar = allBars.get(ts);
    const before = bar && allBars.get(visibleDateBefore(bar.ts));
    const change = (now, prior) => now == null || prior == null ? null : now - prior;
    const priceChange = change(bar?.close, before?.close);
    const oiChange = change(bar?.oi, before?.oi);
    put("bar-time", ts ? readTime(ts) : "—");
    put("bar-close", fixed(bar?.close, 1));
    put("bar-price-delta", signed(priceChange, " 点", 1), priceChange);
    put("bar-volume", fixed(bar?.volume, 0));
    put("bar-oi", fixed(bar?.oi, 0));
    put("bar-oi-delta", signed(oiChange, " 手", 0), oiChange);
    const ivTime = ivPoints.has(ts) ? ts : !cursor && ts
      ? visible.findLast(time => time.startsWith(ts.slice(0, 10)) && ivPoints.has(time)) : null;
    const ivValue = ivPoints.get(ivTime);
    $("bar-iv").hidden = !showIv;
    const ivLabel = ivTenor ? "MO" + ivTenor : "同月 MO";
    const ivKind = ivTime && !ivTime.startsWith(lastView.asof.slice(0, 10)) ? "估算平值隐波 " : "平值隐波 ";
    put("bar-iv", "OpenVLab · " + ivLabel + " " + ivKind +
      (ivValue == null ? "—" : fixed(ivValue, 2) + "%" + (ivTime === ts ? "" : " · " + readTime(ivTime))));
    put("bar-read", bar ? "开 " + fixed(bar.open) + " · 高 " + fixed(bar.high) +
      " · 低 " + fixed(bar.low) + " · VWAP " + fixed(bar.vwap) : "等待分钟线");
    const active = series.filter(row => selected.has(row.symbol));
    const readout = ts && active.length
      ? readTime(ts) + " · " + active.map(row => row.symbol + " " + signed(row.points.get(ts), " 点", 1)).join(" ｜ ")
      : "期货分钟收盘价减中证1000现货同分钟收盘价";
    put("basis-read", readout);
  }

  function visibleDateBefore(ts) {
    const i = timestamps.indexOf(ts);
    if (i <= 0) return null;
    const prior = timestamps[i - 1];
    return Date.parse(ts) - Date.parse(prior) === 60_000 ? prior : null;
  }

  function draw() {
    const i = visible.indexOf(cursor);
    charts(i);
    basisChart(i);
    showValues(visible[i] ?? visible.at(-1));
  }

  function queueDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function applyRange() {
    visible = typeof range === "number" && range > 0 ? timestamps.slice(-range) : timestamps;
    if (!visible.includes(cursor)) cursor = null;
    draw();
  }

  function setupLegend() {
    const legend = $("basis-contracts");
    const buttons = series.map(row => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = row.symbol;
      button.style.setProperty("--series-color", "var(--" + row.color + ")");
      button.setAttribute("aria-pressed", selected.has(row.symbol));
      button.addEventListener("click", () => {
        if (selected.has(row.symbol)) selected.delete(row.symbol);
        else selected.add(row.symbol);
        button.setAttribute("aria-pressed", selected.has(row.symbol));
        draw();
      });
      return button;
    });
    legend.replaceChildren(...buttons);
  }

  function rebuild(view) {
    const archive = range === "5d" ? history : null;
    allBars = new Map([...(archive?.bars ?? []), ...view.bars].map(bar => [bar.ts, bar]));
    latestQuote = view.mode === "live" ? view.main : null;
    const intradayIv = view.option_table?.intraday_iv;
    showIv = Boolean(view.option_table && view.mode !== "demo");
    ivTenor = view.main?.symbol?.slice(2);
    const todayIv = ivTenor && intradayIv?.exp?.slice(2) === ivTenor ? intradayIv.points : [];
    ivPoints = new Map([...(archive?.iv ?? []), ...todayIv]);
    const archiveBasis = new Map((archive?.basis_series ?? []).map(row => [row.symbol, row.points]));
    const previous = series.map(row => row.symbol).join(",");
    const basis = view.basis_series ?? [];
    const symbols = [...new Set([...basis.map(row => row.symbol), ...archiveBasis.keys()])];
    series = symbols.map((symbol, index) => ({
      symbol, points: new Map([...(archiveBasis.get(symbol) ?? []),
        ...(basis.find(row => row.symbol === symbol)?.points ?? [])]), color: seriesColors[index % seriesColors.length]
    }));
    if (previous !== series.map(row => row.symbol).join(",")) {
      const retained = series.filter(row => selected.has(row.symbol));
      selected = new Set((retained.length ? retained : series.slice(0, 2)).map(row => row.symbol));
      setupLegend();
    }
    const keys = new Set(allBars.keys());
    series.forEach(row => row.points.forEach((_, ts) => keys.add(ts)));
    timestamps = Array.from(keys).sort();
    $("history-note").hidden = range !== "5d";
    if (range === "5d") {
      const dates = new Set(timestamps.map(ts => ts.slice(0, 10)));
      const daysWithIv = new Set([...ivPoints.keys()].map(ts => ts.slice(0, 10))).size;
      const status = archive
        ? dates.size + " 个交易日 · 价格与基差联动" + (daysWithIv ? " · 隐波覆盖 " + daysWithIv + " 日" : "")
        : loadingHistory ? "在加载前 4 个交易日" : "暂未取得历史分钟数据";
      put("history-note", status);
    }
    applyRange();
  }

  async function loadHistory() {
    const key = historyKey;
    if (!key || history || loadingHistory || Date.now() < historyRetry) return;
    loadingHistory = true;
    try {
      const response = await fetch("./five-day.json");
      if (!response.ok) throw new Error("没有历史分钟数据");
      const archive = await response.json();
      if (key !== archive.day + "/" + archive.symbol || !archive.bars?.length) throw new Error("仍在加载历史数据");
      if (historyKey === key) history = archive;
    } catch {
      if (historyKey === key) historyRetry = Date.now() + 60_000;
    } finally {
      loadingHistory = false;
      if (range === "5d" && lastView) rebuild(lastView);
    }
  }

  function update(view) {
    lastView = view;
    const key = view.mode === "live" && view.main?.symbol ? view.asof.slice(0, 10) + "/" + view.main.symbol : null;
    if (key !== historyKey) {
      historyKey = key;
      history = null;
      historyRetry = 0;
    }
    if (range === "5d") loadHistory();
    rebuild(view);
  }

  document.getElementById("chart-ranges").addEventListener("click", event => {
    const button = event.target.closest("button[data-range]");
    if (!button) return;
    range = button.dataset.range === "5d" ? "5d" : Number(button.dataset.range);
    for (const other of document.querySelectorAll("#chart-ranges button")) {
      other.setAttribute("aria-pressed", other === button);
    }
    if (lastView) update(lastView);
  });

  for (const id of ["candle", "basis-chart"]) {
    const element = document.getElementById(id);
    function aim(event) {
      if (!visible.length) return;
      const pixels = event.clientX - element.getBoundingClientRect().left;
      const {left, dataRight} = plotBounds(element.clientWidth);
      const ratio = (pixels - left) / Math.max(dataRight - left, 1);
      const index = Math.max(0, Math.min(visible.length - 1, Math.floor(ratio * visible.length)));
      if (cursor !== visible[index]) {
        cursor = visible[index];
        queueDraw();
      }
    }
    element.addEventListener("pointermove", aim);
    element.addEventListener("pointerdown", aim);
    element.addEventListener("pointerleave", event => {
      if (event.pointerType !== "mouse") return;
      cursor = null;
      queueDraw();
    });
    element.addEventListener("keydown", event => {
      if (!visible.length || !["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Escape") cursor = null;
      else {
        const i = cursor ? visible.indexOf(cursor) : visible.length - 1;
        cursor = visible[Math.max(0, Math.min(visible.length - 1, i + (event.key === "ArrowLeft" ? -1 : 1)))];
      }
      queueDraw();
    });
  }
  return {update, draw};
})();
