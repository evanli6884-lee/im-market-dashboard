"use strict";

const moSurface = (() => {
  const color = deskTheme.color;
  const section = document.getElementById("mo-surface");
  const cards = document.getElementById("mo-surface-cards");
  const template = document.getElementById("mo-surface-template");
  const sourceTime = document.getElementById("mo-surface-time");
  const slider = document.getElementById("mo-replay-slider");
  const liveButton = document.getElementById("mo-replay-live");
  const replayPanel = document.getElementById("mo-replay");
  const priceStrip = document.getElementById("mo-replay-price");
  const replayLabel = document.getElementById("mo-replay-label");
  const minute = value => value.slice(11, 16);
  // The opening replay can carry a 100% placeholder at every strike.
  const displayIv = value => Number.isFinite(value) && value > 0 && value < 100 ? value : null;
  let lastView, timeline = [], domains = new Map(), replayKey = "", chosenTime = null;
  let priorCurves = new Map(), baselineDay = null;
  let prices = [], pending = 0;
  let views = [];
  let signature = "";

  function write(node, name, value) {
    node.querySelector('[data-surface="' + name + '"]').textContent = value;
  }

  function nearest(points, strike) {
    if (!Number.isFinite(strike)) return Math.floor(points.length / 2);
    return points.reduce((best, row, i) =>
      Math.abs(row.strike - strike) < Math.abs(points[best].strike - strike) ? i : best, 0);
  }

  function labelAt(ctx, text, x, y, align = "left", ink = color("dim")) {
    ctx.fillStyle = ink;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
    ctx.textAlign = "left";
  }

  function strokeCurve(ctx, points, field, x, y, color, dash) {
    ctx.strokeStyle = color;
    ctx.lineWidth = field === "iv" ? 1.9 : 1.4;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let active = false;
    for (const point of points) {
      if (point[field] == null) {
        active = false;
      } else {
        if (active) ctx.lineTo(x(point.strike), y(point[field]));
        else ctx.moveTo(x(point.strike), y(point[field]));
        active = true;
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
  }

  function mark(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw(model) {
    if (section.hidden) return;
    const {chart, row, card} = model;
    const {points} = row;
    const baseline = row.baseline ?? points;
    const w = chart.clientWidth, h = chart.clientHeight, d = devicePixelRatio || 1;
    if (w < 120 || h < 100) return;
    chart.width = Math.round(w * d);
    chart.height = Math.round(h * d);
    const ctx = chart.getContext("2d");
    ctx.scale(d, d);
    ctx.font = "11px -apple-system,sans-serif";

    const xLeft = 40, xRight = w - 37;
    const minStrike = row.domain?.minStrike ?? points[0].strike;
    const maxStrike = row.domain?.maxStrike ?? points.at(-1).strike;
    const range = Math.max(maxStrike - minStrike, 1);
    const padX = range * 0.035;
    const x = strike => xLeft + (xRight - xLeft) * (strike - minStrike + padX) / (range + 2 * padX);
    model.x = x;
    const currentIv = points.map(point => point.iv).filter(value => value != null);
    const allIv = [...currentIv, ...baseline.map(point => point.prior_iv).filter(value => value != null)];
    const hasScale = allIv.length > 0 || row.domain?.minIv != null;

    const maxOi = row.domain?.maxOi ?? Math.max(0, ...points.map(point => Math.max(point.call_oi ?? 0, point.put_oi ?? 0)));
    const bottom = h - 20, ivTop = 16, ivBottom = maxOi ? h - 77 : bottom;
    const low = hasScale ? row.domain?.minIv ?? Math.min(...allIv) : 0;
    const high = hasScale ? row.domain?.maxIv ?? Math.max(...allIv) : 1;
    const pad = Math.max(0.15, (high - low) * 0.08);
    const y = value => ivBottom - (value - low + pad) * (ivBottom - ivTop) / (high - low + 2 * pad);
    labelAt(ctx, "隐波", 2, 11);
    for (let i = 0; hasScale && i < 4; i += 1) {
      const value = low - pad + (high - low + 2 * pad) * i / 3;
      const py = y(value);
      line(ctx, xLeft, py, xRight, py, color("grid-line"));
      labelAt(ctx, fixed(value, 1) + "%", xLeft - 4, py + 4, "right");
    }

    if (maxOi) {
      const oiTop = ivBottom + 21;
      const unit = Math.min(7, (xRight - xLeft) / points.length * 0.39);
      const bar = (point, field, shift, color) => {
        const value = point[field];
        if (!(value > 0)) return;
        const hp = (bottom - oiTop) * value / maxOi;
        ctx.fillStyle = color;
        ctx.fillRect(x(point.strike) + shift, bottom - hp, unit, hp);
      };
      line(ctx, xLeft, bottom, xRight, bottom, color("grid-line"));
      labelAt(ctx, "持仓", 2, oiTop - 3);
      labelAt(ctx, maxOi >= 1000 ? fixed(maxOi / 1000, 1) + "k" : fixed(maxOi, 0), xRight + 3, oiTop + 4);
      ctx.globalAlpha = 0.71;
      for (const point of points) {
        bar(point, "call_oi", -unit, color("oi-call"));
        bar(point, "put_oi", 0, color("oi-put"));
      }
      ctx.globalAlpha = 1;
    }

    if (row.forward != null && row.forward >= minStrike && row.forward <= maxStrike) {
      const forwardX = x(row.forward);
      ctx.setLineDash([3, 3]);
      line(ctx, forwardX, ivTop, forwardX, bottom, color("forward"));
      ctx.setLineDash([]);
    }
    strokeCurve(ctx, baseline, "prior_iv", x, y, color("prior"), [4, 3]);
    strokeCurve(ctx, points, "iv", x, y, color("iv"), []);
    if (!currentIv.length) labelAt(ctx, "该时刻暂无有效隐波", (xLeft + xRight) / 2, ivTop + 14, "center");
    const ticks = row.domain ? row.domain.ticks : [minStrike, points[Math.round((points.length - 1) / 2)].strike, maxStrike];
    for (const tick of new Set(ticks)) labelAt(ctx, fixed(tick, 0), x(tick), h - 4, "center");

    const point = points[model.active ?? nearest(points, row.forward)];
    if (model.active != null) {
      const px = x(point.strike);
      ctx.setLineDash([2, 3]);
      line(ctx, px, ivTop, px, bottom, color("guide"));
      ctx.setLineDash([]);
      if (point.iv != null) mark(ctx, px, y(point.iv), color("iv"));
      if (point.prior_iv != null) mark(ctx, px, y(point.prior_iv), color("prior"));
    }
    const pp = point.iv != null && point.prior_iv != null ? point.iv - point.prior_iv : null;
    write(card, "strike", fixed(point.strike, 0));
    write(card, "today", point.iv == null ? "—" : fixed(point.iv, 2) + "%");
    write(card, "prior", point.prior_iv == null ? "—" : fixed(point.prior_iv, 2) + "%");
    write(card, "change", signed(pp, " pp"));
    write(card, "oi", "认购 " + fixed(point.call_oi, 0) + " / 认沽 " + fixed(point.put_oi, 0));
  }

  function build(row, main) {
    const card = template.content.firstElementChild.cloneNode(true);
    const chart = card.querySelector("canvas");
    const code = "MO" + row.exp.slice(2);
    card.classList.toggle("surface-current", main === "IM" + row.exp.slice(2));
    write(card, "name", code);
    write(card, "expiry", row.expiry + (row.days == null ? "" : " · " + row.days + " 天"));
    write(card, "forward", "远期 " + fixed(row.forward));
    const dayChange = row.atm != null && row.prior_atm != null ? row.atm - row.prior_atm : null;
    write(card, "atm", row.atm == null ? "—" : fixed(row.atm, 2) + "%");
    card.querySelector('[data-surface="atm"]').title = row.replay ? "最靠近远期价的行权价隐波" : "平值隐波";
    write(card, "daychange", signed(dayChange, " pp"));
    chart.setAttribute("aria-label", code + " 理论隐波曲线与持仓。用左右方向键切换行权价");
    const model = {card, chart, row, active: null};
    function aim(event) {
      if (!model.x) return;
      const pos = event.clientX - chart.getBoundingClientRect().left;
      const index = row.points.reduce((best, point, i) =>
        Math.abs(model.x(point.strike) - pos) < Math.abs(model.x(row.points[best].strike) - pos) ? i : best, 0);
      if (index !== model.active) {
        model.active = index;
        draw(model);
      }
    }
    chart.addEventListener("pointermove", aim);
    chart.addEventListener("pointerdown", aim);
    chart.addEventListener("pointerleave", event => {
      if (event.pointerType === "mouse") {
        model.active = null;
        draw(model);
      }
    });
    chart.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Escape") model.active = null;
      else {
        const center = model.active ?? nearest(row.points, row.forward);
        const offset = event.key === "ArrowLeft" ? -1 : 1;
        model.active = Math.max(0, Math.min(row.points.length - 1, center + offset));
      }
      draw(model);
    });
    return model;
  }

  function rememberPrior(surfaces, day) {
    if (day !== baselineDay) {
      baselineDay = day;
      priorCurves = new Map();
    }
    for (const row of surfaces) {
      const points = row.points.filter(point => displayIv(point.prior_iv) != null)
        .map(({strike, prior_iv}) => ({strike, prior_iv}));
      if (!priorCurves.has(row.exp) && points.length >= 2) {
        priorCurves.set(row.exp, {date: row.prior_date, points,
          atStrike: new Map(points.map(point => [point.strike, point.prior_iv]))});
      }
    }
  }

  function rebuildDomains(surfaces) {
    const bounds = new Map(), groups = new Map();

    function add(exp, strike, iv, call, put) {
      if (!groups.has(exp)) groups.set(exp, {strikes: new Set(), minIv: Infinity, maxIv: 0, maxOi: 0});
      const group = groups.get(exp);
      const allowed = bounds.get(exp);
      if (allowed && (strike < allowed[0] || strike > allowed[1])) return;
      group.strikes.add(strike);
      const valid = displayIv(iv);
      if (valid != null) {
        group.minIv = Math.min(group.minIv, valid);
        group.maxIv = Math.max(group.maxIv, valid);
      }
      group.maxOi = Math.max(group.maxOi, call ?? 0, put ?? 0);
    }

    for (const row of surfaces) {
      const prior = priorCurves.get(row.exp)?.points ?? row.points;
      bounds.set(row.exp, [Math.min(row.points[0].strike, prior[0].strike),
        Math.max(row.points.at(-1).strike, prior.at(-1).strike)]);
      for (const point of row.points) add(row.exp, point.strike, point.iv, point.call_oi, point.put_oi);
      for (const point of prior) add(row.exp, point.strike, point.prior_iv);
    }
    for (const [, months] of timeline) {
      for (const [exp, , points] of months) {
        for (const [strike, iv, call, put] of points) add(exp, strike, iv, call, put);
      }
    }

    domains = new Map();
    for (const [exp, group] of groups) {
      const strikes = Array.from(group.strikes).sort((a, b) => a - b);
      if (strikes.length < 2) continue;
      const minStrike = strikes[0], maxStrike = strikes.at(-1);
      domains.set(exp, {minStrike, maxStrike,
        minIv: Number.isFinite(group.minIv) ? group.minIv : null, maxIv: group.maxIv || null, maxOi: group.maxOi,
        ticks: [minStrike, strikes[Math.floor(strikes.length / 2)], maxStrike]});
    }
  }

  function prepareRow(row) {
    const baseline = priorCurves.get(row.exp);
    return {...row, baseline: baseline?.points, prior_date: baseline?.date ?? row.prior_date,
      atm: displayIv(row.atm), prior_atm: displayIv(row.prior_atm),
      points: row.points.map(point => ({...point, iv: displayIv(point.iv),
        prior_iv: displayIv(baseline ? baseline.atStrike.get(point.strike) : point.prior_iv)}))};
  }

  function replayRows(frame) {
    const vendor = lastView.option_table;
    const shells = new Map([...(vendor.expiries ?? []), ...(vendor.surfaces ?? [])].map(row => [row.exp, row]));
    return frame[1].flatMap(([exp, forward, strikes]) => {
      const domain = domains.get(exp);
      if (!domain) return [];
      const shell = shells.get(exp);
      const points = strikes.filter(point => point[0] >= domain.minStrike && point[0] <= domain.maxStrike)
        .map(([strike, iv, call_oi, put_oi]) => ({strike, iv, call_oi, put_oi}));
      if (points.length < 2) return [];
      const atm = points[nearest(points, forward)].iv;
      return [prepareRow({exp, expiry: shell?.expiry ?? exp, days: shell?.days, forward, atm, points, domain, replay: true})];
    });
  }

  function priceAt(stamp) {
    const time = Date.parse(stamp);
    const point = lastView.bars.findLast(bar => Date.parse(bar.ts) <= time);
    return point && time - Date.parse(point.ts) <= 120_000 ? point.close : null;
  }

  function drawPriceStrip(index) {
    const w = priceStrip.clientWidth, h = priceStrip.clientHeight;
    if (!w || !h) return;
    const d = devicePixelRatio || 1;
    priceStrip.width = Math.round(w * d);
    priceStrip.height = Math.round(h * d);
    const ctx = priceStrip.getContext("2d");
    ctx.scale(d, d);
    const sampled = prices.filter(price => price != null);
    if (!sampled.length) return;
    const low = Math.min(...sampled), high = Math.max(...sampled);
    const x = i => 8 + i * (w - 16) / Math.max(timeline.length - 1, 1);
    const y = v => h - 3 - (v - low) / Math.max(high - low, 1) * (h - 6);
    ctx.strokeStyle = color("forward");
    ctx.beginPath();
    prices.forEach((price, i) => {
      if (price == null) return;
      if (i && prices[i - 1] != null && Date.parse(timeline[i][0]) - Date.parse(timeline[i - 1][0]) <= 12 * 60_000) {
        ctx.lineTo(x(i), y(price));
      } else {
        ctx.moveTo(x(i), y(price));
      }
    });
    ctx.stroke();
    if (prices[index] != null) mark(ctx, x(index), y(prices[index]), color("iv"));
  }

  function updateControls() {
    replayPanel.hidden = timeline.length < 2;
    if (replayPanel.hidden) return;
    const index = chosenTime == null ? timeline.length - 1 : timeline.findIndex(frame => frame[0] === chosenTime);
    const current = timeline[index];
    const market = chosenTime == null ? lastView.main?.last : prices[index];
    slider.max = timeline.length - 1;
    slider.value = index;
    slider.setAttribute("aria-valuetext", (chosenTime == null ? "最新曲面" : minute(current[0])) +
      "，IM " + fixed(market));
    liveButton.disabled = chosenTime == null;
    replayLabel.textContent = (chosenTime == null ? "最新曲面" : "回放 " + current[0].slice(11, 19)) +
      "  ·  " + (lastView.main?.symbol ?? "IM") + " " + fixed(market);
    document.getElementById("mo-replay-first").textContent = minute(timeline[0][0]);
    document.getElementById("mo-replay-last").textContent = minute(timeline.at(-1)[0]);
    document.getElementById("mo-replay-count").textContent = timeline.length + " 个采样点";
    drawPriceStrip(index);
  }

  function display() {
    const vendor = lastView.option_table;
    const live = (vendor?.surfaces ?? []).filter(row => row.points?.length);
    const frame = timeline.find(item => item[0] === chosenTime);
    const surfaces = frame ? replayRows(frame) : live.map(row => prepareRow({...row, domain: domains.get(row.exp)}));
    section.classList.toggle("surface-playing", Boolean(frame));
    document.getElementById("mo-replay-legend").textContent = frame ? "归档隐波" : "当日理论隐波";
    updateControls();
    if (!surfaces.length) {
      sourceTime.textContent = frame ? "该时刻没有可用的曲面切片" : "等待曲面数据";
      if (views.length) cards.replaceChildren();
      views = [];
      signature = "";
      return;
    }
    if (frame) {
      const prior = surfaces.find(row => row.prior_date)?.prior_date;
      sourceTime.textContent = "曲面回放 · " + frame[0].slice(0, 10) + " " + frame[0].slice(11, 19) +
        (prior ? " · 上日 " + prior : "");
    } else {
      const start = surfaces.map(row => row.asof).sort().at(-1);
      const prior = surfaces[0].prior_date;
      const old = Date.now() - Date.parse(start) > 10 * 60_000;
      sourceTime.textContent = (old ? "上一份曲面 " : "曲面 ") + start.slice(0, 10) + " " + start.slice(11, 19) +
        (prior ? " · 上日 " + prior : "");
    }
    const main = lastView.main?.symbol ?? "";
    const key = frame ? main + "|replay|" + frame[0] + "|" + replayKey
      : main + "|" + replayKey + "|" + surfaces.map(row => row.exp + "/" + row.asof).join("|");
    if (key === signature) return;
    signature = key;
    views = surfaces.map(row => build(row, main));
    cards.replaceChildren(...views.map(view => view.card));
    views.forEach(draw);
  }

  function update(snapshot) {
    const vendor = snapshot.option_table;
    section.hidden = !vendor || snapshot.mode === "demo";
    if (section.hidden) {
      if (views.length) cards.replaceChildren();
      views = [];
      timeline = [];
      replayKey = signature = "";
      priorCurves = new Map();
      baselineDay = null;
      chosenTime = null;
      return;
    }
    lastView = snapshot;
    timeline = vendor.surface_replay?.frames ?? [];
    if (chosenTime && !timeline.some(frame => frame[0] === chosenTime)) chosenTime = null;
    const curves = (vendor.surfaces ?? []).filter(row => row.points?.length);
    rememberPrior(curves, timeline[0]?.[0].slice(0, 10) ?? snapshot.asof?.slice(0, 10));
    const key = timeline.map(frame => frame[0]).join("|") + "|" +
      curves.map(row => row.exp + "/" + row.asof).join("|");
    if ((!chosenTime || !domains.size) && key !== replayKey) {
      replayKey = key;
      rebuildDomains(curves);
    }
    prices = timeline.map(frame => priceAt(frame[0]));
    display();
  }

  function redrawReplay() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (lastView && !section.hidden) display();
    });
  }
  slider.addEventListener("input", () => {
    chosenTime = timeline[Number(slider.value)]?.[0] ?? null;
    redrawReplay();
  });
  liveButton.addEventListener("click", () => {
    chosenTime = null;
    if (lastView) update(lastView);
  });

  return {update, resize: () => {
    views.forEach(draw);
    if (lastView && !section.hidden) updateControls();
  }};
})();
