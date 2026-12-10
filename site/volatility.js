"use strict";

const openvlabVolatility = (() => {
  let indicatorRows = [];
  let indicatorChoices = "";
  let choice = "auto";
  let mainSymbol;
  const el = id => document.getElementById(id);
  const formatTime = value => value ? value.slice(0, 10) + " " + value.slice(11, 19) : "—";

  function recent(ts) {
    const age = Date.now() - Date.parse(ts);
    return age >= -90_000 && age <= 10 * 60_000;
  }

  function officialSurface(snapshot) {
    return (snapshot.option_table?.expiries ?? []).filter(item => recent(item.volatility?.fetched_at))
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
    const delta = value.atm_iv == null || value.prior_atm_iv == null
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
    el("ov-ind-time").textContent = "OpenVLab · MO" + row.exp.slice(2) + " · " +
      (recent(value.fetched_at) ? "读取 " : "上次读取 ") + formatTime(value.fetched_at) + " 北京时间";
  }

  function updateIndicators(snapshot) {
    mainSymbol = snapshot.main?.symbol;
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

  function update(snapshot) {
    updateIndicators(snapshot);
    const symbol = snapshot.main?.symbol;
    el("ov-gex-link").href = /^IM[0-9]{4}$/.test(symbol || "")
      ? "https://www.openvlab.cn/gex/lens/" + symbol
      : "https://www.openvlab.cn/volatility/analysis/IM";
  }
  return {update, officialSurface};
})();
