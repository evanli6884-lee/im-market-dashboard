"use strict";

const moSurface = (() => {
  const colors = {today: "#d3a5ff", prior: "#9aaabf", forward: "#77cee9",
    call: "#ee8390", put: "#64cba9", grid: "#293a50", muted: "#a6b4c7"};
  const section = document.getElementById("mo-surface");
  const cards = document.getElementById("mo-surface-cards");
  const template = document.getElementById("mo-surface-template");
  const sourceTime = document.getElementById("mo-surface-time");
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

  function labelAt(ctx, text, x, y, align = "left", color = colors.muted) {
    ctx.fillStyle = color;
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
    const w = chart.clientWidth, h = chart.clientHeight, d = devicePixelRatio || 1;
    if (w < 120 || h < 100) return;
    chart.width = Math.round(w * d);
    chart.height = Math.round(h * d);
    const ctx = chart.getContext("2d");
    ctx.scale(d, d);
    ctx.font = "11px -apple-system,sans-serif";

    const xLeft = 40, xRight = w - 37;
    const minStrike = points[0].strike, maxStrike = points.at(-1).strike;
    const range = Math.max(maxStrike - minStrike, 1);
    const padX = range * 0.035;
    const x = strike => xLeft + (xRight - xLeft) * (strike - minStrike + padX) / (range + 2 * padX);
    model.x = x;
    const allIv = points.flatMap(point => [point.iv, point.prior_iv]).filter(value => value != null);
    if (!allIv.length) return;

    const maxOi = Math.max(0, ...points.map(point => Math.max(point.call_oi ?? 0, point.put_oi ?? 0)));
    const bottom = h - 20, ivTop = 16, ivBottom = maxOi ? h - 77 : bottom;
    const low = Math.min(...allIv), high = Math.max(...allIv), pad = Math.max(0.15, (high - low) * 0.08);
    const y = value => ivBottom - (value - low + pad) * (ivBottom - ivTop) / (high - low + 2 * pad);
    labelAt(ctx, "隐波", 2, 11);
    for (let i = 0; i < 4; i += 1) {
      const value = low - pad + (high - low + 2 * pad) * i / 3;
      const py = y(value);
      line(ctx, xLeft, py, xRight, py, colors.grid);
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
      line(ctx, xLeft, bottom, xRight, bottom, colors.grid);
      labelAt(ctx, "持仓", 2, oiTop - 3);
      labelAt(ctx, maxOi >= 1000 ? fixed(maxOi / 1000, 1) + "k" : fixed(maxOi, 0), xRight + 3, oiTop + 4);
      ctx.globalAlpha = 0.71;
      for (const point of points) {
        bar(point, "call_oi", -unit, colors.call);
        bar(point, "put_oi", 0, colors.put);
      }
      ctx.globalAlpha = 1;
    }

    if (row.forward != null && row.forward >= minStrike && row.forward <= maxStrike) {
      const forwardX = x(row.forward);
      ctx.setLineDash([3, 3]);
      line(ctx, forwardX, ivTop, forwardX, bottom, colors.forward);
      ctx.setLineDash([]);
    }
    strokeCurve(ctx, points, "prior_iv", x, y, colors.prior, [4, 3]);
    strokeCurve(ctx, points, "iv", x, y, colors.today, []);
    const indices = new Set([0, Math.round((points.length - 1) / 2), points.length - 1]);
    for (const i of indices) labelAt(ctx, fixed(points[i].strike, 0), x(points[i].strike), h - 4, "center");

    const point = points[model.active ?? nearest(points, row.forward)];
    if (model.active != null) {
      const px = x(point.strike);
      ctx.setLineDash([2, 3]);
      line(ctx, px, ivTop, px, bottom, "#c1d0e4");
      ctx.setLineDash([]);
      if (point.iv != null) mark(ctx, px, y(point.iv), colors.today);
      if (point.prior_iv != null) mark(ctx, px, y(point.prior_iv), colors.prior);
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

  function update(snapshot) {
    const vendor = snapshot.option_table;
    const surfaces = (vendor?.surfaces ?? []).filter(row => row.points?.length);
    section.hidden = !vendor || snapshot.mode === "demo";
    if (section.hidden) {
      if (views.length) cards.replaceChildren();
      views = [];
      signature = "";
      return;
    }
    if (!surfaces.length) {
      sourceTime.textContent = "等待 OpenVLab 曲面";
      if (views.length) cards.replaceChildren();
      views = [];
      signature = "";
      return;
    }
    const start = surfaces.map(row => row.asof).sort().at(-1);
    const prior = surfaces[0].prior_date;
    const old = Date.now() - Date.parse(start) > 10 * 60_000;
    sourceTime.textContent = (old ? "上一份曲面 " : "曲面 ") + start.slice(0, 10) + " " + start.slice(11, 19) +
      (prior ? " · 上日 " + prior : "");
    const main = snapshot.main?.symbol ?? "";
    const key = main + "|" + surfaces.map(row => row.exp + "/" + row.asof).join("|");
    if (key === signature) return;
    signature = key;
    views = surfaces.map(row => build(row, main));
    cards.replaceChildren(...views.map(view => view.card));
    views.forEach(draw);
  }

  return {update, resize: () => views.forEach(draw)};
})();
