"use strict";

const volatilityIndicators = (() => {
  let indicatorRows = [];
  let indicatorChoices = "";
  let choice = "auto";
  let mainSymbol;
  let heldSnapshot = false;
  let snapshotDay;
  const el = id => document.getElementById(id);
  const formatTime = value => value ? value.slice(0, 10) + " " + value.slice(11, 19) : "—";

  function recent(ts, reference = Date.now()) {
    const age = reference - Date.parse(ts);
    return age >= -90_000 && age <= 10 * 60_000;
  }

  function officialSurface(snapshot) {
    return (snapshot.option_table?.expiries ?? [])
      .filter(item => {
        const at = item.volatility?.asof;
        return at?.slice(0, 10) === snapshot.asof.slice(0, 10) &&
          (at.length === 10 ? snapshot.market_status === "closed" : recent(at, Date.parse(snapshot.asof)));
      })
      .map(item => ({
        expiry: item.expiry,
        atm: item.volatility.atm_iv / 100,
        put_skew: item.volatility.put_iv == null ? null : (item.volatility.put_iv - item.volatility.atm_iv) / 100,
        call_skew: item.volatility.call_iv == null ? null : (item.volatility.call_iv - item.volatility.atm_iv) / 100,
        rr: item.volatility.risk_reversal == null ? null : item.volatility.risk_reversal / 100
      }));
  }

  function automaticExpiry() {
    return indicatorRows.find(item => "IM" + item.exp.slice(2) === mainSymbol) ?? indicatorRows[0];
  }

  function formatPercent(value, precision) {
    return value == null ? "—" : fixed(value, precision) + "%";
  }

  function setPercentile(name, value) {
    el("ov-ind-" + name + "-pct").textContent = formatPercent(value, 1);
    const meter = el("ov-ind-" + name + "-meter");
    meter.hidden = value == null;
    if (value != null) meter.value = value;
  }

  function renderIndicators() {
    const automatic = automaticExpiry();
    const row = indicatorRows.find(item => item.exp === choice) ?? automatic;
    if (!row) return;
    const value = row.indicators;
    const times = value.field_times ?? {};
    const atmDay = (times.atm_iv ?? value.fetched_at)?.slice(0, 10);
    const priorDay = (times.prior_atm_iv ?? value.fetched_at)?.slice(0, 10);
    const delta = value.atm_iv == null || value.prior_atm_iv == null || atmDay !== priorDay
      ? null : value.atm_iv - value.prior_atm_iv;
    el("ov-ind-iv").textContent = formatPercent(value.atm_iv, 2);
    const diff = el("ov-ind-diff");
    diff.textContent = delta == null ? "" : "较上日 " + signed(delta, " pp");
    diff.classList.toggle("up", delta > 0);
    diff.classList.toggle("down", delta < 0);
    el("ov-ind-rv").textContent = formatPercent(value.rv22, 2);
    el("ov-ind-skew").textContent = signed(value.skew);
    setPercentile("iv", value.iv_percentile);
    setPercentile("skew", value.skew_percentile);
    for (const [id, field] of [["iv", "atm_iv"], ["rv", "rv22"], ["skew", "skew"],
      ["iv-pct", "iv_percentile"], ["skew-pct", "skew_percentile"]]) {
      el("ov-ind-" + id).title = value[field] == null ? "" : formatTime(times[field] ?? value.fetched_at) + " 北京时间";
    }
    const timeNote = atmDay && atmDay !== snapshotDay ? " · ATM 数据日 " + atmDay : "";
    el("ov-ind-time").textContent = "MO" + row.exp.slice(2) + " · " +
      (heldSnapshot || !recent(value.fetched_at) ? "最后有效读数 " : "读取 ") +
      formatTime(value.fetched_at) + " 北京时间" + timeNote;
  }

  function updateIndicators(snapshot) {
    mainSymbol = snapshot.main?.symbol;
    snapshotDay = snapshot.asof.slice(0, 10);
    heldSnapshot = !snapshot.eligible && Boolean(snapshot.main);
    indicatorRows = (snapshot.option_table?.expiries ?? []).filter(row => row.indicators);
    const panel = el("ov-indicators");
    panel.hidden = !indicatorRows.length || snapshot.mode === "demo";
    if (panel.hidden) return;
    const options = el("ov-ind-expiry");
    const automatic = automaticExpiry();
    const key = automatic.exp + "|" + indicatorRows.map(row => row.exp + ":" + row.expiry).join("|");
    if (key !== indicatorChoices) {
      indicatorChoices = key;
      if (!indicatorRows.some(row => row.exp === choice)) choice = "auto";
      const auto = "自动 · MO" + automatic.exp.slice(2);
      options.replaceChildren(new Option(auto, "auto"), ...indicatorRows.map(row =>
        new Option("MO" + row.exp.slice(2) + " · " + row.expiry, row.exp)));
      options.value = choice;
    }
    renderIndicators();
  }

  el("ov-ind-expiry").addEventListener("change", event => {
    choice = event.currentTarget.value;
    renderIndicators();
  });

  return {update: updateIndicators, officialSurface};
})();
