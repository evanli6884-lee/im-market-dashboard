"use strict";

const intraday = (() => {
  const color = deskTheme.color;
  const seriesColors = ["basis-a", "basis-b", "basis-c", "basis-d"];
  const minBasisSamples = 10;
  const plotLeft = 46, rightGutter = 57;
  const openingSlots = 40, minimumSlots = 8, sessionSlots = 240;
  let allBars = new Map();
  let oiChanges = new Map();
  let oiMode = "total";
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
  let timeWindow = null;
  let firstVisible = 0;
  let slotCount = openingSlots;
  let drag = null;
  let priceDomain;
  let pricePan;
  let gammaSnapshot;
  let gammaExpiry;
  let gammaBasis;
  const gammaControls = document.getElementById("price-gex");
  const gammaButtons = [...gammaControls.querySelectorAll("button[data-gex-level]")];
  const gammaFields = {call: "call_wall", put: "put_wall", flip: "flip"};
  const enabledGamma = new Set(Object.keys(gammaFields));
  const oiToolbar = document.getElementById("oi-toolbar");
  const oiButtons = [...oiToolbar.querySelectorAll("button[data-oi-view]")];
  const oiLookbacks = [5, 15, 60];
  const axisZoom = new Map();
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

  function plotBounds(width) {
    const left = plotLeft, right = Math.max(left + 1, width - rightGutter);
    const span = right - left;
    const dataRight = right - Math.min(span * 0.07, 40);
    const step = (dataRight - left) / slotCount;
    return {left, right, dataRight, step, x: index => left + (index + 0.5) * step};
  }

  function plot(id) {
    const result = canvas(id);
    return {...result, ...plotBounds(result.w)};
  }

  function plotBands(id, height) {
    const bottom = height - 22;
    if (id === "basis-chart") return {basis: [14, bottom]};
    const toolbarHeight = oiToolbar.offsetHeight;
    const upperHeight = height - 60 - Math.max(0, toolbarHeight - 34);
    const priceBottom = Math.round(upperHeight * 0.55), volBottom = Math.round(upperHeight * 0.76);
    return {price: [16, priceBottom], volume: [priceBottom + 23, volBottom],
      oi: [volBottom + Math.max(44, toolbarHeight + 18), bottom]};
  }

  function clipPanel(chart, top, bottom, draw) {
    const {ctx, left, right} = chart;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, right - left, bottom - top);
    ctx.clip();
    draw();
    ctx.restore();
  }

  function axis(chart, top, bottom, min, max, ticks, format, name, leftFormat) {
    const {ctx, left, right} = chart;
    const zoom = axisZoom.get(name) ?? 1;
    const center = name === "volume" ? 0 : (min + max) / 2;
    const offset = name === "price" ? pricePan?.offset ?? 0 : 0;
    min = center + offset + (min - center) * zoom;
    max = center + offset + (max - center) * zoom;
    const y = value => bottom - (value - min) / (max - min) * (bottom - top);
    let prior;
    for (let j = 0; j < ticks; j += 1) {
      const value = min + (max - min) * j / (ticks - 1);
      line(ctx, left, y(value), right, y(value), color("grid-line"));
      label(ctx, format(value), right + 4, y(value) + 4);
      if (leftFormat) {
        const text = leftFormat(value);
        if (text !== prior) label(ctx, text, left - ctx.measureText(text).width - 5, y(value) + 4);
        prior = text;
      }
    }
    return y;
  }

  function extent(values, padMin) {
    const low = Math.min(...values), high = Math.max(...values);
    const pad = Math.max((high - low) * 0.08, padMin);
    return [low - pad, high + pad];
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
    if (range === "5d" && visible[0].slice(0, 10) !== visible.at(-1).slice(0, 10)) {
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
    } else {
      for (const i of ticks) {
        const text = clock(visible[i]), width = ctx.measureText(text).width;
        const at = Math.min(w - width - 4, Math.max(1, x(i) - width / 2));
        if (at > lastEnd + 6) {
          label(ctx, text, at, h - 4);
          lastEnd = at + width;
        }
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
    marks = marks.filter(mark => mark.y >= top && mark.y <= bottom);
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
      if (!mark.guide) ctx.setLineDash([4, 3]);
      line(ctx, mark.x, mark.y, elbow, mark.y, mark.color);
      ctx.setLineDash([]);
      if (Math.abs(center - mark.y) > 0.5) line(ctx, elbow, mark.y, boxX, center, mark.color);
      else line(ctx, elbow, mark.y, boxX, mark.y, mark.color);
      ctx.fillStyle = mark.color;
      if (!mark.guide) {
        ctx.beginPath();
        ctx.arc(mark.x, mark.y, 2.65, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.roundRect(boxX, center - height / 2, width, height, 4);
      ctx.fill();
      label(ctx, mark.text, boxX + 6, center + 4, badgeInk(mark.color));
    });
    ctx.restore();
  }

  // Both timestamps in the published view use Beijing time.
  function alignedBasis(snapshot, basis) {
    if (!Number.isFinite(basis?.basis) || basis.fresh === false || !basis.symbol) return null;
    const a = snapshot?.timestamp, b = basis.timestamp;
    if (![a,b].every(t => typeof t === "string" && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(t))) return null;
    if (a.slice(0,10) !== b.slice(0,10)) return null;
    const millis = t => Date.parse(t.replace(" ", "T").replace(/^(.*T[\d:.]+)$/, "$1+08:00"));
    return Math.abs(millis(a) - millis(b)) <= 300000 ? basis : null;
  }

  function equivalentLevel(point, basis) {
    if (!Number.isFinite(point) || point <= 0 || !Number.isFinite(basis?.basis)) return null;
    const result = point + basis.basis;
    return Number.isFinite(result) && result > 0 ? result : null;
  }

  function displayGamma() {
    const status = gammaBasis && gammaSnapshot
      ? "GEX 近似折算 · " + gammaBasis.symbol + " · 期货−现货 " + signed(gammaBasis.basis, " 点", 2) +
        " · " + clock(gammaBasis.timestamp)
      : gammaSnapshot ? "GEX 折算暂停 · 等待同日有效基差（时差≤5分钟）" : "GEX 折算 · 暂无数据";
    put("price-gex-status", status);
    $("price-gex-status").title = gammaSnapshot?.timestamp
      ? "现货 GEX " + clock(gammaSnapshot.timestamp) + " · " + gammaExpiry + " 到期 · 近似折算" : "";
    for (const button of gammaButtons) {
      const name = button.dataset.gexLevel, point = gammaSnapshot?.[gammaFields[name]];
      const equivalent = equivalentLevel(point, gammaBasis);
      button.disabled = equivalent == null;
      button.setAttribute("aria-pressed", !button.disabled && enabledGamma.has(name));
      button.title = Number.isFinite(point) && point > 0 ? "原始现货 " + fixed(point, 1) + " 点" +
        (equivalent != null ? " · 折算期货 " + fixed(equivalent, 1) + " 点" : "")
        : name === "flip" && gammaSnapshot?.flip_status === "no_cross" ? "现价 ±8% 内未翻转" : "该点位暂不可用";
    }
  }

  function setGamma(snapshot, expiry, basis) {
    if (gammaSnapshot === snapshot && gammaExpiry === expiry && gammaBasis === basis) return;
    gammaSnapshot = snapshot;
    gammaExpiry = expiry;
    gammaBasis = alignedBasis(snapshot, basis);
    displayGamma();
    queueDraw();
  }

  gammaControls.addEventListener("click", event => {
    const button = event.target.closest("button[data-gex-level]");
    if (!button || button.disabled) return;
    const name = button.dataset.gexLevel;
    if (enabledGamma.has(name)) enabledGamma.delete(name);
    else enabledGamma.add(name);
    displayGamma();
    queueDraw();
  });

  function gammaGuides(chart, levels, yPrice, top, bottom) {
    const {ctx, left, right} = chart;
    const inView = new Map();
    const marks = levels.map(level => {
      const y = yPrice(level.point);
      const edge = y < top ? "↑ " : y > bottom ? "↓ " : "";
      if (!edge) {
        const pixel = Math.round(y);
        const group = inView.get(pixel) ?? [];
        group.push(level);
        inView.set(pixel, group);
      }
      return {x: right, y: clamp(y, top, bottom), text: edge + fixed(level.point, 0),
        color: level.color, guide: true};
    });
    ctx.save();
    ctx.lineWidth = 1.2;
    for (const [pixel, group] of inView) {
      ctx.setLineDash(group.length === 1 ? [5, 4] : [5, group.length * 7 - 5]);
      group.forEach((level, i) => {
        ctx.lineDashOffset = -7 * i;
        const y = clamp(pixel + .5, top, bottom);
        line(ctx, left, y, right, y, level.color);
      });
    }
    ctx.restore();
    return marks;
  }

  function holdingsChart(chart, bars, idx, top, bottom, width) {
    const {ctx, left, right, x} = chart;
    const net = oiMode === "net";
    const values = net ? visible.map(ts => oiChanges.get(ts)) : bars.map(bar => bar?.oi);
    const valid = values.filter(Number.isFinite);
    if (!valid.length) {
      label(ctx, net ? "等待连续两分钟持仓" : "暂无持仓数据", left, top + 14);
      return null;
    }
    if (net) {
      const limit = Math.max(1, ...valid.map(Math.abs)) * 1.1;
      const y = axis(chart, top, bottom, -limit, limit, 3, n => signed(n, "", 0), "oi");
      const zero = y(0);
      line(ctx, left, zero, right, zero, color("axis-zero"));
      clipPanel(chart, top, bottom, () => {
        values.forEach((value, i) => {
          if (value == null) return;
          const at = y(value);
          ctx.fillStyle = color(value === 0 ? "dim" : value > 0 ? "up" : "down");
          ctx.fillRect(x(i) - width / 2, Math.min(zero, at), width, Math.max(1, Math.abs(zero - at)));
        });
        dot(chart, idx, y, values[idx], color("text"));
      });
      return null;
    }
    const [min, max] = extent(valid, 1);
    const y = axis(chart, top, bottom, min, max, 2, n => fixed(n, 0), "oi");
    clipPanel(chart, top, bottom, () => {
      trace(chart, values, y, color("blue"));
      dot(chart, idx, y, values[idx], color("blue"));
    });
    const i = values.findLastIndex(Number.isFinite);
    return {x: x(i), y: y(values[i]), text: fixed(values[i], 0), color: color("blue")};
  }

  function charts(idx) {
    const extra = Math.max(0, oiToolbar.offsetHeight - 34) + "px";
    const wrapper = oiToolbar.parentElement;
    if (wrapper.style.getPropertyValue("--oi-extra") !== extra) wrapper.style.setProperty("--oi-extra", extra);
    const chart = plot("candle");
    const {ctx, w, h, left, right, step, x} = chart;
    const {price: [priceTop, priceBottom], volume: [volTop, volBottom], oi: [oiTop, bottom]} = plotBands("candle", h);
    oiToolbar.style.top = (volBottom + 8) + "px";
    const bars = visible.map(ts => allBars.get(ts));
    const valid = bars.filter(Boolean);
    if (!valid.length) {
      priceDomain = null;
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

    const levels = [...enabledGamma].map(name => ({
      point: equivalentLevel(gammaSnapshot?.[gammaFields[name]], gammaBasis), color: color("gex-" + name)
    })).filter(level => Number.isFinite(level.point));
    const prices = valid.flatMap(b => b.vwap == null ? [b.low, b.high] : [b.low, b.high, b.vwap]);
    prices.push(latestPrice);
    priceDomain = pricePan?.domain ?? extent(prices, 0.5);
    const [low, high] = priceDomain;
    const yPrice = axis(chart, priceTop, priceBottom, low, high, 5, n => fixed(n, 1), "price");
    const levelMarks = gammaGuides(chart, levels, yPrice, priceTop, priceBottom);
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
    const yVol = axis(chart, volTop, volBottom, 0, Math.max(1, ...valid.map(b => b.volume)), 2, n => fixed(n, 0), "volume");

    label(ctx, "价格 · 点", left, 10);
    label(ctx, "成交量 · 手", left, volTop - 8);
    line(ctx, left, priceBottom + 6, right, priceBottom + 6);
    line(ctx, left, volBottom + 5, right, volBottom + 5);

    const barWidth = Math.max(1, Math.min(step * 0.72, 32));
    clipPanel(chart, volTop, volBottom, () => {
      ctx.globalAlpha = 0.65;
      bars.forEach((bar, i) => {
        if (!bar) return;
        ctx.fillStyle = color(bar.close >= bar.open ? "up" : "down");
        ctx.fillRect(x(i) - barWidth / 2, yVol(bar.volume), barWidth, volBottom - yVol(bar.volume));
      });
    });
    clipPanel(chart, priceTop, priceBottom, () => {
      bars.forEach((bar, i) => {
        if (!bar) return;
        const candleColor = color(bar.close >= bar.open ? "up" : "down");
        line(ctx, x(i), yPrice(bar.high), x(i), yPrice(bar.low), candleColor);
        ctx.fillStyle = candleColor;
        ctx.fillRect(x(i) - barWidth / 2, Math.min(yPrice(bar.open), yPrice(bar.close)),
          barWidth, Math.max(1, Math.abs(yPrice(bar.open) - yPrice(bar.close))));
      });
      trace(chart, bars.map(bar => bar?.vwap), yPrice, color("amber"));
      dot(chart, idx, yPrice, bars[idx]?.close, color("text"));
      if (ivY) {
        const today = lastView.asof.slice(0, 10);
        if (range === "5d") {
          ctx.setLineDash([3, 2]);
          trace(chart, ivValues.map((value, i) => visible[i].startsWith(today) ? null : value),
            ivY, color("iv"), 5);
          ctx.setLineDash([]);
        }
        trace(chart, ivValues.map((value, i) => visible[i].startsWith(today) ? value : null), ivY, color("iv"));
        const i = ivValid.length === 1 ? ivValues.findIndex(value => value != null) : idx;
        dot(chart, i, ivY, ivValues[i], color("iv"));
      }
    });

    const oiMark = holdingsChart(chart, bars, idx, oiTop, bottom, barWidth);
    finish(chart, idx, priceTop, bottom);
    const priceMarks = [{x: priceStart, y: yPrice(latestPrice), text: fixed(latestPrice, 1), color: priceColor}];
    if (ivY) {
      const i = ivValues.findLastIndex(value => value != null);
      if (visible[i].startsWith(lastView.asof.slice(0, 10))) {
        priceMarks.push({x: x(i), y: ivY(ivValues[i]), text: fixed(ivValues[i], 2) + "%", color: color("iv")});
      }
    }
    markLatest(chart, [...priceMarks, ...levelMarks], priceTop, priceBottom);
    if (oiMark) markLatest(chart, [oiMark], oiTop, bottom);
  }

  function basisSelection() {
    const active = series.filter(row => selected.has(row.symbol));
    const [first, second] = active;
    if (!first) return null;
    const archive = lastView?.basis_reference;
    const near = archive?.series?.[first.symbol], far = second ? archive?.series?.[second.symbol] : null;
    const samples = [];
    const dates = [];
    const difference = (a, b) => Math.round((a - b) * 1000) / 1000;
    if (near && (!second || far)) {
      near.forEach((value, i) => {
        if (Number.isFinite(value) && (!second || Number.isFinite(far[i]))) {
          samples.push(second ? difference(far[i], value) : displayBasis(value));
          dates.push(archive.dates[i]);
        }
      });
      samples.sort((a, b) => a - b);
    }
    return {
      label: second ? first.symbol + " − " + second.symbol : first.symbol,
      spread: Boolean(second),
      color: color(first.color),
      valueAt(ts) {
        const a = first.points.get(ts);
        const b = second?.points.get(ts);
        if (!second) return displayBasis(a);
        return Number.isFinite(a) && Number.isFinite(b) ? difference(b, a) : null;
      },
      samples, dates,
    };
  }

  function basisPercentile(values, current) {
    let rank = 0;
    for (const value of values) {
      if (value > current) break;
      rank += value === current ? .5 : 1;
    }
    return "P" + Math.round(rank / values.length * 100);
  }

  function basisQuantile(values, fraction) {
    const position = (values.length - 1) * fraction, lower = Math.floor(position);
    return values[lower] + (values[Math.ceil(position)] - values[lower]) * (position - lower);
  }

  function basisChart(idx, basis) {
    const chart = plot("basis-chart");
    const {ctx, w, h, left, right} = chart;
    const values = basis ? visible.map(basis.valueAt) : [];
    const finite = values.filter(Number.isFinite);
    const samples = basis?.samples ?? [];
    const qualified = samples.length >= minBasisSamples;
    const bounds = qualified ? [.1, .5, .9].map(p => basisQuantile(samples, p)) : null;
    put("basis-mode", basis?.spread ? basis.label + " · 近月基差减远月基差" : basis
      ? basis.label + " · 现货减期货" : "单选看基差 · 双选看两合约基差之差");
    const reference = $("basis-distribution");
    const note = bounds
      ? "历史收盘 P10–P90 " + signed(bounds[0], "", 1) + " 至 " + signed(bounds[2], " 点", 1) +
        " · 中位 " + signed(bounds[1], " 点", 1) + " · " + samples.length + " 日" +
        (samples.length < 20 ? "（样本较少）" : "")
      : "历史百分位暂不可用 · " + samples.length + " 个收盘样本，至少需 " + minBasisSamples + " 个";
    reference.hidden = !basis;
    if (reference.textContent !== note) reference.textContent = note;
    reference.title = basis?.dates.length
      ? basis.dates[0] + " 至 " + basis.dates.at(-1) + " · 前 60 个交易日的同合约收盘 · 左轴为历史百分位"
      : "按前 60 个交易日的同合约收盘计算";
    if (!finite.length) {
      const message = !series.length ? "等待期货和现货的同分钟收盘价"
        : !basis ? "选择合约以显示曲线" : "当前时段暂无已对齐数据";
      empty(ctx, w, h, message);
      return;
    }
    let [min, max] = extent(finite, 1);
    const margin = (max - min) * 0.15;
    if (min > 0 && min < margin) min = 0;
    if (max < 0 && max > -margin) max = 0;
    const {basis: [top, bottom]} = plotBands("basis-chart", h);
    const y = axis(chart, top, bottom, min, max, 4, n => fixed(n, 1), "basis",
      qualified ? n => basisPercentile(samples, n) : null);
    clipPanel(chart, top, bottom, () => {
      if (bounds) {
        ctx.fillStyle = basis.color;
        ctx.globalAlpha = .09;
        ctx.fillRect(left, y(bounds[2]), right - left, y(bounds[0]) - y(bounds[2]));
        ctx.globalAlpha = 1;
        ctx.setLineDash([4, 4]);
        line(ctx, left, y(bounds[1]), right, y(bounds[1]), color("guide"));
        ctx.setLineDash([]);
      }
      if (y(0) >= top && y(0) <= bottom) line(ctx, left, y(0), right, y(0), color("axis-zero"));
      trace(chart, values, y, basis.color);
      dot(chart, idx, y, values[idx], basis.color);
    });
    finish(chart, idx, top, bottom);
    const last = values.findLastIndex(Number.isFinite);
    const value = values[last];
    markLatest(chart, [{x: chart.x(last), y: y(value), text: signed(value, "", 1), color: basis.color}], top, bottom);
  }

  function showValues(ts, basis) {
    const bar = allBars.get(ts);
    const before = bar && allBars.get(visibleDateBefore(bar.ts));
    const priceChange = bar && before ? bar.close - before.close : null;
    const oiChange = oiChanges.get(ts);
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
    put("bar-iv", ivLabel + " " + ivKind +
      (ivValue == null ? "—" : fixed(ivValue, 2) + "%" + (ivTime === ts ? "" : " · " + readTime(ivTime))));
    put("bar-read", bar ? "开 " + fixed(bar.open) + " · 高 " + fixed(bar.high) +
      " · 低 " + fixed(bar.low) + " · VWAP " + fixed(bar.vwap) : "等待分钟线");
    const at = cursor || (basis && visible.findLast(time => Number.isFinite(basis.valueAt(time))));
    const value = at ? basis?.valueAt(at) : null;
    const rank = Number.isFinite(value) && basis.samples.length >= minBasisSamples
      ? " · 历史 " + basisPercentile(basis.samples, value) +
        " · 距中位 " + signed(value - basisQuantile(basis.samples, .5), " 点", 1) : "";
    const readout = at && basis ? readTime(at) + " · " + basis.label + " " + signed(value, " 点", 1) + rank
      : "按同一分钟收盘价计算";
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
    const basis = basisSelection();
    charts(i);
    basisChart(i, basis);
    showValues(visible[i] ?? visible.at(-1), basis);
  }

  function queueDraw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      draw();
    });
  }

  function applyRange(immediate = true) {
    const preset = typeof range === "number" && range > 0 ? range : Math.max(openingSlots, timestamps.length);
    slotCount = timeWindow?.count ?? preset;
    const count = Math.min(slotCount, timestamps.length);
    const lastStart = timestamps.length - count;
    const start = timeWindow?.first ? timestamps.findIndex(ts => ts >= timeWindow.first) : lastStart;
    firstVisible = start < 0 ? lastStart : Math.min(start, lastStart);
    visible = timestamps.slice(firstVisible, firstVisible + count);
    if (!visible.includes(cursor)) cursor = null;
    if (immediate) draw();
    else queueDraw();
  }

  function showWindow(start, count) {
    const lastStart = Math.max(0, timestamps.length - count);
    const index = clamp(Math.round(start), 0, lastStart);
    timeWindow = {count, first: index === lastStart ? null : timestamps[index]};
    applyRange(false);
  }

  function zoomTime(delta, ratio) {
    if (!visible.length || !delta) return false;
    const current = slotCount;
    const desired = current * Math.exp(clamp(delta, -350, 350) * .0025);
    const count = clamp(delta < 0 ? Math.floor(desired) : Math.ceil(desired), minimumSlots,
      Math.max(sessionSlots, timestamps.length));
    if (count === current) return false;
    showWindow(firstVisible + (current - count) * ratio, count);
    return true;
  }

  function resetChart() {
    timeWindow = null;
    axisZoom.clear();
    pricePan = null;
    applyRange();
  }

  function setupLegend() {
    const legend = $("basis-contracts");
    const buttons = series.map(row => {
      const button = document.createElement("button");
      button.type = "button";
      button.value = row.symbol;
      button.textContent = row.symbol;
      button.style.setProperty("--series-color", "var(--" + row.color + ")");
      button.addEventListener("click", () => {
        if (selected.has(row.symbol)) selected.delete(row.symbol);
        else if (selected.size < 2) selected.add(row.symbol);
        refreshButtons();
        draw();
      });
      return button;
    });
    function refreshButtons() {
      for (const button of buttons) {
        const active = selected.has(button.value);
        button.setAttribute("aria-pressed", active);
        button.disabled = !active && selected.size === 2;
        button.title = button.disabled ? "先取消一个已选合约" : "";
      }
    }
    refreshButtons();
    legend.replaceChildren(...buttons);
  }

  function holdingMinute(ts) {
    const at = Number(ts.slice(11, 13)) * 60 + Number(ts.slice(14, 16));
    if (at >= 571 && at <= 690) return at - 570;
    if (at >= 781 && at <= 900) return at - 660;
    return null;
  }

  function showHoldingChange(id, change, title) {
    const text = signed(change, " 手", 0);
    const output = $(id);
    if (output.textContent !== text) put(output.id, text, change);
    output.title = title;
  }

  function updateHoldings(view) {
    oiChanges = new Map();
    let prior;
    for (const ts of timestamps) {
      const bar = allBars.get(ts);
      if (!bar) continue;
      if (Number.isFinite(bar.oi) && Number.isFinite(prior?.oi) &&
          Date.parse(ts) - Date.parse(prior.ts) === 60_000) {
        oiChanges.set(ts, bar.oi - prior.oi);
      }
      prior = bar;
    }
    const latest = view.bars.at(-1);
    const day = latest?.ts.slice(0, 10);
    const end = latest ? holdingMinute(latest.ts) : null;
    const minutes = new Map();
    for (const bar of view.bars) {
      if (bar.ts.startsWith(day) && Number.isFinite(bar.oi)) minutes.set(holdingMinute(bar.ts), bar);
    }
    for (const window of oiLookbacks) {
      const context = view.state?.context;
      const reading = context?.windows[window];
      if (reading) {
        showHoldingChange("oi-change-" + window, reading.oi_delta,
          clock(reading.start) + "–" + clock(context.end) + " · " + window + " 个交易分钟");
        continue;
      }
      const start = end == null ? null : minutes.get(end - window);
      const complete = start && Array.from({length: window}, (_, i) => end - i).every(i => minutes.has(i));
      const change = complete ? latest.oi - start.oi : null;
      showHoldingChange("oi-change-" + window, change,
        complete ? clock(start.ts) + "–" + clock(latest.ts) + " · " + window + " 个交易分钟"
          : "等待 " + window + " 个连续交易分钟的持仓数据");
    }
    const daily = view.main?.oi_day;
    showHoldingChange("oi-change-day", daily, daily == null ? "等待昨收持仓"
      : "最新持仓较上一交易日收盘 · " + clock(view.main?.timestamp));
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
      selected = new Set((retained.length ? retained : series.slice(0, 1)).map(row => row.symbol));
      setupLegend();
    }
    const keys = new Set(allBars.keys());
    series.forEach(row => row.points.forEach((_, ts) => keys.add(ts)));
    timestamps = Array.from(keys).sort();
    updateHoldings(view);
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
      timeWindow = null;
      axisZoom.clear();
      pricePan = null;
    }
    if (range === "5d") loadHistory();
    rebuild(view);
  }

  document.getElementById("chart-ranges").addEventListener("click", event => {
    const button = event.target.closest("button[data-range]");
    if (!button) return;
    range = button.dataset.range === "5d" ? "5d" : Number(button.dataset.range);
    timeWindow = null;
    axisZoom.clear();
    pricePan = null;
    for (const other of document.querySelectorAll("#chart-ranges button[data-range]")) {
      other.setAttribute("aria-pressed", other === button);
    }
    if (lastView) update(lastView);
  });
  document.getElementById("chart-reset").addEventListener("click", resetChart);
  for (const button of document.querySelectorAll("#chart-ranges button[data-zoom]")) {
    button.addEventListener("click", () => zoomTime(Number(button.dataset.zoom), visible.length / slotCount / 2));
  }
  oiToolbar.addEventListener("click", event => {
    const button = event.target.closest("button[data-oi-view]");
    if (!button || oiMode === button.dataset.oiView) return;
    oiMode = button.dataset.oiView;
    axisZoom.delete("oi");
    for (const item of oiButtons) item.setAttribute("aria-pressed", item === button);
    queueDraw();
  });

  for (const id of ["candle", "basis-chart"]) {
    const element = document.getElementById(id);
    function pointer(event) {
      const rect = element.getBoundingClientRect();
      return {x: event.clientX - rect.left, y: event.clientY - rect.top};
    }
    function axisAt(point, bounds) {
      if (point.x < bounds.right - 2) return null;
      const hit = Object.entries(plotBands(id, element.clientHeight))
        .find(([, [top, bottom]]) => point.y >= top - 4 && point.y <= bottom + 4);
      return hit?.[0] ?? null;
    }
    function aim(x, bounds) {
      if (!visible.length) return;
      const index = Math.floor((x - bounds.left) / bounds.step);
      const timestamp = visible[index] ?? null;
      if (cursor !== timestamp) {
        cursor = timestamp;
        queueDraw();
      }
    }
    element.addEventListener("wheel", event => {
      if (event.ctrlKey || event.metaKey || drag || !visible.length) return;
      const point = pointer(event), bounds = plotBounds(element.clientWidth);
      if (point.x < bounds.left || point.x > bounds.right) return;
      const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientHeight : 1;
      const ratio = clamp((point.x - bounds.left) / (bounds.dataRight - bounds.left), 0, 1);
      event.preventDefault();
      if (zoomTime((event.deltaY || event.deltaX) * step, ratio)) aim(point.x, plotBounds(element.clientWidth));
    }, {passive: false});
    element.addEventListener("pointermove", event => {
      const point = pointer(event), bounds = plotBounds(element.clientWidth);
      if (drag?.pointer === event.pointerId) {
        if (drag.axis) {
          const [top, bottom] = plotBands(id, element.clientHeight)[drag.axis];
          const factor = Math.exp((point.y - drag.y) / Math.max(30, bottom - top));
          axisZoom.set(drag.axis, clamp(drag.zoom * factor, .2, 8));
          queueDraw();
        } else {
          const start = drag.first ? timestamps.indexOf(drag.first) : 0;
          const displacement = Math.round((point.x - drag.x) / drag.step);
          if (displacement !== 0 || drag.moved) {
            drag.moved = true;
            showWindow(Math.max(0, start) - displacement, drag.count);
          }
          if (drag.price) {
            const dy = point.y - drag.price.y;
            if (Math.abs(dy) >= 3 || drag.price.moved) {
              drag.price.moved = true;
              pricePan = {domain: drag.price.domain, offset: drag.price.offset + dy * drag.price.pointsPerPixel};
              queueDraw();
            }
          }
          aim(point.x, plotBounds(element.clientWidth));
        }
      } else if (!drag) {
        const axisName = axisAt(point, bounds);
        element.style.cursor = axisName ? "ns-resize" : "crosshair";
        if (!axisName) aim(point.x, bounds);
      }
    });
    element.addEventListener("pointerdown", event => {
      if (!visible.length || event.button !== 0 || drag) return;
      const point = pointer(event), bounds = plotBounds(element.clientWidth);
      const axisName = axisAt(point, bounds);
      if (!axisName) aim(point.x, bounds);
      if (event.pointerType !== "mouse" || point.x < bounds.left || point.x > bounds.right && !axisName) return;
      element.setPointerCapture(event.pointerId);
      if (axisName) {
        drag = {pointer: event.pointerId, axis: axisName, y: point.y, zoom: axisZoom.get(axisName) ?? 1};
      } else {
        drag = {pointer: event.pointerId, x: point.x, count: slotCount, first: visible[0], step: bounds.step};
        if (id === "candle" && priceDomain) {
          const [top, bottom] = plotBands(id, element.clientHeight).price;
          if (point.y >= top && point.y <= bottom) {
            const [low, high] = priceDomain;
            drag.price = {domain: priceDomain, offset: pricePan?.offset ?? 0, y: point.y,
              pointsPerPixel: (high - low) * (axisZoom.get("price") ?? 1) / (bottom - top)};
          }
        }
      }
      element.style.cursor = axisName ? "ns-resize" : "grabbing";
    });
    element.addEventListener("lostpointercapture", event => {
      if (drag?.pointer === event.pointerId) drag = null;
      element.style.cursor = axisAt(pointer(event), plotBounds(element.clientWidth)) ? "ns-resize" : "crosshair";
    });
    element.addEventListener("pointerleave", event => {
      if (event.pointerType !== "mouse" || drag) return;
      cursor = null;
      queueDraw();
    });
    element.addEventListener("dblclick", event => {
      const hit = axisAt(pointer(event), plotBounds(element.clientWidth));
      if (!hit) resetChart();
      else {
        axisZoom.delete(hit);
        if (hit === "price") pricePan = null;
        queueDraw();
      }
    });
    element.addEventListener("keydown", event => {
      if (!visible.length || !["ArrowLeft", "ArrowRight", "Escape", "Home", "+", "=", "-"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Home") return resetChart();
      if (["+", "=", "-"].includes(event.key)) {
        zoomTime(event.key === "-" ? 140 : -140, 0.5);
        return;
      }
      if (event.key === "Escape") cursor = null;
      else {
        const i = cursor ? visible.indexOf(cursor) : visible.length - 1;
        cursor = visible[Math.max(0, Math.min(visible.length - 1, i + (event.key === "ArrowLeft" ? -1 : 1)))];
      }
      queueDraw();
    });
  }
  return {update, draw, setGamma};
})();
