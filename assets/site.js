"use strict";

const $ = id => document.getElementById(id);
const precision = value => value.toFixed(3);
const percent = value => (value * 100).toFixed(1) + "%";
const wholePercent = value => Math.round(value * 100) + "%";
const number = new Intl.NumberFormat("en-US");
const colors = ["var(--teal)", "var(--orange)", "#4b62a1"];
const sections = ["results", "features", "thresholds", "explore", "classifier"];
const partnerLabel = enabled => enabled ? "With crash partner" : "Without crash partner";
const fieldNames = {
  "SV Pre-Crash Movement": "ADS pre-crash movement",
  "CP movement": "Crash partner's pre-crash movement",
  "Speed bin": "ADS speed band",
  "Occupied": "ADS vehicle occupied",
  "Stopped": "ADS vehicle stopped",
  "SV front": "ADS front hit",
  "SV rear": "ADS rear hit",
  "SV side": "ADS side hit",
  "CP front": "Crash partner front hit",
  "CP rear": "Crash partner rear hit",
  "CP side": "Crash partner side hit",
  "Crash With group": "Grouped crash partner",
  "Crash With": "Reported crash partner",
  "SV Precrash Speed (MPH)": "ADS pre-crash speed (mph)",
  "Hour sin": "Cyclic local hour (sine)",
  "Hour cos": "Cyclic local hour (cosine)",
  "SV impact points": "ADS contact area count",
  "CP impact points": "Crash partner contact area count"
};

let data;
let catalogById;
let baseline;
let activeSection;
const overviewChoices = new Map();

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function populate(select, choices, selected) {
  select.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
  if (choices.some(([value]) => value === selected)) select.value = selected;
}

function table(headers, rows) {
  const container = element("div", "table-wrap");
  const node = element("table", "data-table");
  const headerRow = node.createTHead().insertRow();
  for (const label of headers) {
    const heading = element("th", "", label);
    heading.scope = "col";
    headerRow.append(heading);
  }
  const tbody = node.createTBody();
  for (const row of rows) {
    const tr = tbody.insertRow();
    const first = element("th", "", row[0]);
    first.scope = "row";
    tr.append(first);
    for (const value of row.slice(1)) tr.append(element("td", "", value));
  }
  container.append(node);
  return container;
}

function legend(host, entries) {
  host.replaceChildren(...entries.map(([name, shape, color]) => {
    const label = element("span", "legend-item");
    const symbol = element("span", "key " + shape);
    symbol.style.setProperty("--series", color || colors[0]);
    symbol.setAttribute("aria-hidden", "true");
    label.append(symbol, document.createTextNode(name));
    return label;
  }));
}

function drawTracks(host, groups, {max, divisions, guide, format = precision, tick, bars = false}) {
  const x = value => (100 * value / max) + "%";
  host.style.setProperty("--division", x(max / divisions));
  const rows = groups.map(group => {
    const row = element("div", "track-row" + (group.featured ? " featured" : ""));
    const label = element("div", "track-label", group.name);
    if (group.note) label.append(element("span", "", group.note));
    const lanes = element("div", "track-lanes");
    const values = element("div", "track-values");
    for (const series of group.series) {
      const {score, low, high, color, label: name, count, square} = series;
      const lane = element("div", "track-lane");
      lane.style.setProperty("--series", color || colors[0]);
      const ci = low !== undefined && high !== undefined ? " (95% interval " + format(low) + "–" + format(high) + ")" : "";
      const detail = [group.name, name, format(score) + ci, count].filter(Boolean).join(" · ");
      lane.setAttribute("role", "img");
      lane.setAttribute("aria-label", detail);
      if (guide !== undefined) {
        const reference = element("span", "track-baseline");
        reference.style.left = x(guide);
        lane.append(reference);
      }
      if (ci) {
        const interval = element("span", "track-interval");
        interval.style.left = x(low);
        interval.style.width = x(high - low);
        lane.append(interval);
      }
      const mark = element("span", bars ? "track-bar" : "track-pivot" + (square ? " square" : ""));
      if (bars) mark.style.width = x(score);
      else mark.style.left = x(score);
      mark.title = detail;
      lane.append(mark);
      lanes.append(lane);
      const readout = element("div", "track-value", format(score));
      if (count) readout.append(element("small", "", count));
      values.append(readout);
    }
    row.append(label, lanes, values);
    return row;
  });
  const axis = element("div", "track-axis");
  const ticks = element("div", "track-ticks");
  for (let i = 0; i <= divisions; i++) {
    const value = max * i / divisions;
    const mark = element("span", "", tick(value));
    mark.style.left = x(value);
    ticks.append(mark);
  }
  axis.append(element("span"), ticks, element("span"));
  host.replaceChildren(...rows, axis);
}

function renderHeadline() {
  const models = data.models.filter(model => model.model === "Ensemble").sort((a, b) => Number(a.partner) - Number(b.partner));
  $("headline-results").replaceChildren(...models.map(model => {
    const card = element("div", "hero-reading");
    card.append(
      element("span", "variant", partnerLabel(model.partner)),
      element("strong", "value", precision(model.ap)),
      element("span", "metric-context", "PR-AUC · 95% interval " + precision(model.low) + "–" + precision(model.high))
    );
    return card;
  }));
  $("test-sample").textContent = number.format(data.test.n) + " crashes · " + data.test.positives +
    " injury cases · " + precision(baseline) + " PR-AUC baseline";
}

function renderModels() {
  const choice = $("model-partner").value;
  const selected = data.models.filter(model => choice === "both" || model.partner === (choice === "with"));
  const order = ["Logistic regression", "Random forest", "Gradient boosting", "Ensemble"];
  const groups = order.map(name => ({
    name, featured: name === "Ensemble", note: name === "Ensemble" ? "Selected final model" : "",
    series: selected.filter(model => model.model === name).sort((a,b) => Number(a.partner) - Number(b.partner)).map(model => ({
      score: model.ap, low: model.low, high: model.high, square: model.partner,
      color: colors[Number(model.partner)], label: partnerLabel(model.partner)
    }))
  }));
  const entries = [
    ...(choice === "with" ? [] : [[partnerLabel(false), "circle", colors[0]]]),
    ...(choice === "without" ? [] : [[partnerLabel(true), "square", colors[1]]]),
    ["Baseline " + precision(baseline), "baseline"]
  ];
  legend($("model-legend"), entries);
  drawTracks($("model-chart"), groups, {max: .5, divisions: 5, guide: baseline, tick: value => value.toFixed(1)});
}

function catalogLabel(entry) {
  return entry.name + " · " + entry.fields.length + " fields";
}

function populateCatalog(preferred) {
  const family = $("feature-family").value;
  const list = data.catalog.filter(entry => family === "all" || entry.family === family);
  populate($("feature-select"), list.map(entry => [entry.id, catalogLabel(entry)]), preferred);
}

function describeFields(entry, other) {
  const card = element("article", "feature-card");
  const list = element("ul", "field-list");
  const otherFields = new Set(other?.fields || []);
  for (const field of entry.fields) {
    const item = element("li", other && !otherFields.has(field) ? "different" : "", fieldNames[field] || field);
    item.title = field;
    if (other && !otherFields.has(field)) item.append(document.createTextNode(" · only in this set"));
    list.append(item);
  }
  card.append(element("h3", "", entry.name), element("p", "field-count", entry.fields.length + " input fields"), list);
  if (entry.note) card.append(element("p", "group-note", entry.note));
  return card;
}

function featurePlot(host, groups, testAP, apScale = testAP) {
  const upper = Math.max(...groups.flatMap(group => group.series.map(series => series.high ?? series.score)));
  const max = apScale ? Math.min(1, Math.max(.5, Math.ceil(upper * 10) / 10)) : 1;
  drawTracks(host, groups, {max, divisions: 5, guide: testAP ? baseline : undefined, tick: value => Number(value.toFixed(2))});
}

function featureChart(label) {
  const chart = element("div", "track-chart feature-chart");
  chart.setAttribute("role", "group");
  chart.setAttribute("aria-label", label);
  chart.setAttribute("aria-live", "polite");
  return chart;
}

function scoreSeries(row, key, series = {}) {
  const interval = key === "ap" ? {low: row.low, high: row.high} : {};
  return {score: row[key], ...interval, ...series};
}

function renderFeatureOverviews(primary, compare) {
  const familyFilter = $("feature-family").value;
  const entries = new Map();
  for (const entry of data.catalog) {
    if (familyFilter !== "all" && entry.family !== familyFilter) continue;
    if (!entries.has(entry.family)) entries.set(entry.family, []);
    entries.get(entry.family).push(entry);
  }
  const figures = [...entries].map(([family, configurations]) => {
    const report = family === "Report classifier";
    const extension = family === "Ensemble extensions";
    const runRows = entry => family === "Feature engineering"
      ? entry.metrics.filter(row => row.run === "Feature experiment") : entry.metrics;
    const modelNames = [...new Set(configurations.flatMap(entry => runRows(entry).map(row => row.model)))];
    const validationNames = [...new Set(configurations.flatMap(entry => entry.metrics
      .filter(row => row.sample === "Validation").map(row => row.model)))];
    const choices = report ? [
      ["test", "Test · Random Forest"],
      ...validationNames.map(model => [model, "Validation · " + model])
    ] : extension ? [
      ["ap", "2026 test"], ["validation", "2025 validation"], ["v2024", "2024 validation"]
    ] : modelNames.map(model => [model, model]);
    const preferred = overviewChoices.get(family) ?? (report ? "test" : extension ? "ap"
      : family === "Final model" ? "Ensemble" : "Random forest");

    const figure = element("article");
    const header = element("div", "feature-chart-head");
    const heading = element("div");
    const subtitle = element("p");
    heading.append(element("h3", "", family), subtitle);
    header.append(heading);
    const control = element("label", "field", report ? "Split and model" : extension ? "Split" : "Model");
    const select = element("select");
    select.setAttribute("aria-label", family + " " + control.textContent.toLowerCase());
    populate(select, choices, preferred);
    control.append(select);
    if (choices.length > 1) header.append(control);
    const key = element("div", "legend");
    const chart = featureChart(family + " feature-set comparison");

    function drawOverview() {
      const selected = select.value;
      const testAP = !report && (!extension || selected === "ap");
      subtitle.textContent = (report ? "Macro-F1" : (testAP ? "2026 test PR-AUC" : "Validation PR-AUC")) +
        " · " + configurations.length + " configurations";
      const groups = configurations.map(entry => {
        const row = report ? entry.metrics.find(item => selected === "test"
          ? item.sample === "Test" : item.sample === "Validation" && item.model === selected)
          : extension ? entry.metrics[0] : runRows(entry).find(item => item.model === selected);
        const partner = entry.fields.includes("Crash With") || entry.fields.includes("Crash With group");
        return {
          name: entry.name, note: entry.fields.length + " fields", featured: entry === primary || entry === compare,
          series: [scoreSeries(row, report ? "f1" : extension ? selected : "ap", {
            color: colors[Number(partner)], square: partner, label: partnerLabel(partner)
          })]
        };
      });
      const keys = [[partnerLabel(false), "circle", colors[0]], [partnerLabel(true), "square", colors[1]]];
      if (testAP) keys.push(["Baseline " + precision(baseline), "baseline"]);
      if (groups.some(group => group.series.some(series => series.low !== undefined))) {
        keys.push(["95% bootstrap interval", "interval", colors[0]]);
      }
      legend(key, keys);
      featurePlot(chart, groups, testAP, !report);
    }

    select.addEventListener("change", () => { overviewChoices.set(family, select.value); drawOverview(); });
    figure.append(header, key, chart);
    drawOverview();
    return figure;
  });
  $("feature-overviews").replaceChildren(...figures);
}

function featureMetrics(entry) {
  const node = element("article");
  const headings = [
    ["ap", "Test PR-AUC"], ["low", "95% interval"], ["v2024", "2024 validation AP"],
    ["validation", "Validation AP"], ["roc", "Test ROC-AUC"], ["f1", "Macro-F1"]
  ].filter(([key]) => entry.metrics.some(row => row[key] !== undefined));
  const hasRun = entry.metrics.some(row => row.run);
  const values = entry.metrics.map(row => [
    row.model, ...(hasRun ? [row.run || row.sample] : [row.sample]),
    ...headings.map(([key]) => {
      if (row[key] === undefined) return "—";
      return key === "low" ? precision(row.low) + "–" + precision(row.high) : precision(row[key]);
    })
  ]);
  const report = entry.family === "Report classifier";
  const extension = entry.family === "Ensemble extensions";
  const charts = headings.filter(([key]) => key !== "low" && (!extension || key === "ap"));
  const header = element("div", "feature-chart-head");
  const heading = element("div");
  const subtitle = element("p");
  heading.append(element("h3", "", entry.name), subtitle);
  header.append(heading);
  const field = element("label", "field", "Metric");
  const select = element("select");
  select.setAttribute("aria-label", entry.name + " metric");
  populate(select, charts, report ? "f1" : "ap");
  field.append(select);
  if (charts.length > 1) header.append(field);
  const key = element("div", "legend");
  const chart = featureChart(entry.name + " performance");

  function drawConfiguration() {
    const metric = select.value;
    const testAP = metric === "ap" && !report && !extension;
    subtitle.textContent = extension ? "Average precision across evaluation splits"
      : charts.find(([id]) => id === metric)[1];
    const rows = entry.metrics.filter(row => row[metric] !== undefined);
    const groups = extension ? [
      {name: "2024 validation", series: [scoreSeries(rows[0], "v2024")]},
      {name: "2025 validation", series: [scoreSeries(rows[0], "validation")]},
      {name: "2026 test", series: [scoreSeries(rows[0], "ap", {color: colors[1], square: true})]}
    ] : [...new Set(rows.map(row => row.model))].map(model => ({
      name: model, featured: model === "Ensemble",
      series: rows.filter(row => row.model === model).map(row => {
        const secondary = row.sample === "Test" || row.run === "Core injury models";
        return scoreSeries(row, metric, {label: row.run || row.sample, color: colors[Number(secondary)], square: secondary});
      })
    }));
    const keys = [];
    if (testAP) keys.push(["Baseline " + precision(baseline), "baseline"]);
    if (rows.some(row => row[metric] !== undefined && metric === "ap" && row.low !== undefined)) {
      keys.push(["95% bootstrap interval", "interval", colors[0]]);
    }
    if (report && metric === "f1") keys.push(["Validation", "circle", colors[0]], ["Test", "square", colors[1]]);
    if (hasRun) {
      if (rows.some(row => row.run === "Feature experiment")) keys.push(["Feature experiment", "circle", colors[0]]);
      if (rows.some(row => row.run === "Core injury models")) keys.push(["Core injury models", "square", colors[1]]);
    }
    key.hidden = keys.length === 0;
    legend(key, keys);
    featurePlot(chart, groups, testAP, !report && ["ap", "validation", "v2024"].includes(metric));
  }

  select.addEventListener("change", drawConfiguration);
  const details = element("details");
  details.append(element("summary", "", "Exact values"), table(
    ["Model", hasRun ? "Experiment" : "Split", ...headings.map(([, label]) => label)],
    values
  ));
  node.append(header, key, chart, details);
  drawConfiguration();
  return node;
}

function renderCatalog(updateLocation = false) {
  const primary = catalogById.get($("feature-select").value);
  const secondary = catalogById.get($("feature-compare").value);
  const compare = secondary?.id !== primary.id ? secondary : null;
  renderFeatureOverviews(primary, compare);
  $("feature-fields").replaceChildren(describeFields(primary, compare), ...(compare ? [describeFields(compare, primary)] : []));
  $("feature-performance").replaceChildren(featureMetrics(primary), ...(compare ? [featureMetrics(compare)] : []));
  if (updateLocation) history.replaceState(null, "", "#features/" + primary.id + (compare ? "/" + compare.id : ""));
}

function fromMatrix(matrix) {
  const total = matrix.tp + matrix.fp + matrix.fn + matrix.tn;
  return {
    recall: matrix.tp / (matrix.tp + matrix.fn),
    precision: matrix.tp + matrix.fp ? matrix.tp / (matrix.tp + matrix.fp) : null,
    flagged: (matrix.tp + matrix.fp) / total
  };
}

function matrixAt(scenario, cutoff) {
  let tp = 0;
  let fp = 0;
  for (const [score, positives, negatives] of scenario.bins) {
    if (score < cutoff) break;
    tp += positives;
    fp += negatives;
  }
  return {tp, fp, fn: data.test.positives - tp, tn: data.test.n - data.test.positives - fp};
}

function createSvg(host, label, large = false) {
  const width = Math.max(285, host.clientWidth);
  const height = large ? 280 : 230;
  const attrs = {"viewBox": "0 0 " + width + " " + height, role: "img", "aria-label": label};
  const svg = svgElement("svg", attrs);
  host.replaceChildren(svg);
  return {svg, width, height};
}

function svgElement(name, attributes, content) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (content !== undefined) node.textContent = content;
  return node;
}

function addYAxis(svg, x, y, ticks, label, formatter) {
  svg.append(svgElement("text", {x: x(0), y: 13}, label));
  for (const value of ticks) {
    svg.append(
      svgElement("line", {x1: x(0), x2: x(1), y1: y(value), y2: y(value), stroke: "var(--grid)"}),
      svgElement("text", {x: x(0) - 6, y: y(value) + 4, "text-anchor": "end"}, formatter(value))
    );
  }
}

function addLine(svg, points, x, y, color) {
  const path = points.map(([a,b], index) => (index ? "L" : "M") + x(a).toFixed(2) + " " + y(b).toFixed(2)).join(" ");
  svg.append(svgElement("path", {d: path, fill: "none", stroke: color, "stroke-width": 2.05}));
}

function drawPR(scenario, current) {
  const {svg, width, height} = createSvg($("pr-chart"), "Test precision–recall curve and current operating point");
  const x = value => 47 + value * (width - 61);
  const y = value => height - 43 - value * (height - 68);
  const ticks = [0,.25,.5,.75,1];
  addYAxis(svg, x, y, ticks, "Precision", wholePercent);
  for (const value of ticks) {
    svg.append(svgElement("text", {x: x(value), y: y(0) + 17, "text-anchor": value === 1 ? "end" : "middle"}, wholePercent(value)));
  }
  svg.append(svgElement("text", {x: x(.5), y: height - 5, "text-anchor": "middle"}, "Recall"));
  svg.append(svgElement("line", {x1: x(0), x2: x(1), y1: y(baseline), y2: y(baseline), stroke: "#748594", "stroke-dasharray": "4 4"}));
  const curve = [[0,1]];
  let tp = 0;
  let fp = 0;
  for (const [, positives, negatives] of scenario.bins) {
    tp += positives;
    fp += negatives;
    curve.push([tp / data.test.positives, tp / (tp + fp)]);
  }
  addLine(svg, curve, x, y, colors[0]);
  if (current.precision !== null) {
    svg.append(svgElement("circle", {cx: x(current.recall), cy: y(current.precision), r: 5,
      fill: colors[1], stroke: "white", "stroke-width": 2}));
  }
}

function renderThreshold() {
  const scenario = data.thresholds[$("threshold-model").value];
  const slider = $("threshold-range");
  const cutoff = Number(slider.value);
  const matrix = scenario.bins ? matrixAt(scenario, cutoff) : scenario.matrix;
  const rates = fromMatrix(matrix);
  $("threshold-value").value = cutoff.toFixed(4);
  $("threshold-info").textContent = scenario.published
    ? "Final ensemble · operating point chosen on 2025 validation" + (scenario.bins ? "" : " · choose a scored experiment to explore cutoffs")
    : "2026 held-out predictions · the reset button restores the cutoff selected on 2025";
  $("threshold-stats").replaceChildren(...[
    ["Injury crashes detected", matrix.tp + " / " + data.test.positives],
    ["Precision", rates.precision === null ? "—" : percent(rates.precision)],
    ["All crashes flagged", percent(rates.flagged)],
    ["Test PR-AUC", precision(scenario.ap)]
  ].map(([label, value]) => {
    const node = element("div", "summary-stat");
    node.append(element("strong", "", value), element("span", "", label));
    return node;
  }));
  $("confusion").replaceChildren(
    element("h3", "", "Confusion matrix"),
    table(["Actual outcome", "Flagged", "Not flagged"], [
      ["Injury", matrix.tp, matrix.fn],
      ["No injury", matrix.fp, matrix.tn]
    ])
  );
  if (scenario.bins) drawPR(scenario, rates);
}

function setScenario() {
  const scenario = data.thresholds[$("threshold-model").value];
  $("pr-chart").hidden = $("threshold-controls").hidden = !scenario.bins;
  const slider = $("threshold-range");
  slider.value = scenario.cutoff ?? 0;
  renderThreshold();
}

function renderRecallMatch() {
  const target = Number($("recall-target").value);
  const requested = Math.ceil(target * data.test.positives);
  const rows = ["recall-a","recall-b"].map(id => {
    const scenario = data.thresholds[$(id).value];
    let tp = 0;
    let fp = 0;
    for (const [, positives, negatives] of scenario.bins) {
      tp += positives;
      fp += negatives;
      if (tp >= requested) break;
    }
    return [scenario.name, tp + " / " + data.test.positives, data.test.positives - tp, fp, tp + fp];
  });
  $("recall-results").replaceChildren(table(["Model", "Injuries detected", "Missed injuries", "False positives", "Crashes flagged"], rows));
}

function drawTimeline(rows) {
  const host = $("eda-timeline");
  const {svg, width, height} = createSvg(host, "Monthly reported crash counts for ADS and Level 2", true);
  const top = Math.ceil(Math.max(...rows.flatMap(row => [row.ads, row.level2])) / 100) * 100;
  const x = value => 48 + value * (width - 62);
  const y = value => height - 39 - value / top * (height - 65);
  addYAxis(svg, x, y, [0,.25,.5,.75,1].map(value => value * top), "Count", value => number.format(value));
  for (const key of ["ads","level2"]) {
    addLine(svg, rows.map((row,i) => [i / (rows.length - 1), row[key]]), x, y, colors[key === "ads" ? 0 : 1]);
  }
  for (const [index, row] of rows.entries()) {
    if (!row.name.endsWith("-01")) continue;
    svg.append(svgElement("text", {x: x(index / (rows.length - 1)), y: y(0) + 19,
      "text-anchor": "middle"}, row.name.slice(0,4)));
  }
  if (rows.at(-1).partial) {
    svg.append(svgElement("line", {x1: x(1), x2: x(1), y1: y(0), y2: y(top), stroke: "#748594", "stroke-dasharray": "4 4"}));
  }
}

function renderEDA() {
  const key = $("eda-select").value;
  const rows = data.eda[key];
  const timeline = key.startsWith("Monthly");
  const pairs = key === "Occupancy × crash partner" || key === "Operator over time";
  const interval = rows.some(row => row.lo !== undefined);
  $("eda-timeline").hidden = !timeline;
  $("eda-tracks").hidden = timeline;
  $("eda-title").textContent = timeline ? key : "Injury proportion · " + key.toLowerCase();
  $("eda-context").textContent = timeline ? "July 2021 – August 2026"
    : key === "Occupancy × crash partner" ? "ADS crashes in 2021–2025" : "Reported ADS crashes with known injury outcomes";
  if (timeline) {
    legend($("eda-legend"), [["ADS", "circle", colors[0]], ["Level 2 ADAS", "square", colors[1]]]);
    $("eda-note").textContent = "August 2026 counts are potentially incomplete.";
    drawTimeline(rows);
    return;
  }

  const groupNames = [...new Set(rows.map(row => row.group).filter(Boolean))];
  const labels = key === "Occupancy × crash partner" ? {
    "big vehicle": "Large vehicle", "car": "Car", "motorcycle": "Motorcycle", "object": "Object",
    "other": "Other", "person": "Pedestrian / cyclist / other non-motorist"
  } : {};
  const byName = new Map();
  for (const row of rows) {
    if (!byName.has(row.name)) byName.set(row.name, []);
    byName.get(row.name).push(row);
  }
  const groups = [...byName.values()].map(group => ({
    name: labels[group[0].name] || group[0].name, note: !pairs ? group[0].note : "",
    series: group.map(row => ({
      score: row.rate, low: row.lo, high: row.hi, color: colors[groupNames.indexOf(row.group)] || colors[0],
      label: row.group, square: groupNames.indexOf(row.group) > 0,
      count: "n=" + number.format(row.n) + (row.n < 30 ? "*" : "")
    }))
  }));
  const top = Math.max(...rows.map(row => row.hi ?? row.rate));
  const max = Math.max(.15, Math.ceil(top * 10) / 10);
  const entries = pairs ? groupNames.map((name,i) => [name, i ? "square" : "circle", colors[i]])
    : [["Overall 9.8% injury proportion", "baseline"]];
  legend($("eda-legend"), entries);
  drawTracks($("eda-tracks"), groups, {max, divisions: max <= .2 ? 4 : 5, guide: pairs ? undefined : 281 / 2878,
    format: percent, tick: wholePercent, bars: !interval});
  $("eda-note").textContent = [interval ? "Horizontal bars show 95% Wilson confidence intervals." : "",
    rows.some(row => row.n < 30) ? "* Fewer than 30 crashes." : ""].filter(Boolean).join(" ");
}

function renderClassifier() {
  const available = data.classifier;
  const selected = available.find(entry => entry.partner === ($("classifier-partner").value === "with"));
  const modelNames = ["Majority Baseline", "Logistic Regression", "Extra Trees", "Random Forest"];
  const groups = modelNames.map(name => ({
    name, featured: name === "Random Forest",
    series: available.map(entry => ({
      score: entry.validation.find(row => row.model === name).f1, label: partnerLabel(entry.partner),
      color: colors[Number(entry.partner)], square: entry.partner
    }))
  }));
  legend($("classifier-legend"), [[partnerLabel(false), "circle", colors[0]], [partnerLabel(true), "square", colors[1]]]);
  drawTracks($("classifier-chart"), groups, {max: 1, divisions: 5, tick: value => value.toFixed(1)});
  $("classifier-results").replaceChildren(
    element("h3", "", selected.test.model + " · test set · " + partnerLabel(selected.partner).toLowerCase()),
    table(["Metric", "Test score"], [
      ["Macro-F1", precision(selected.test.f1)],
      ["PR-AUC", precision(selected.test.ap) + " (" + precision(selected.test.low) + "–" + precision(selected.test.high) + ")"],
      ["ROC-AUC", precision(selected.test.roc)]
    ]),
    table(["Class", "Precision", "Recall", "F1", "Test reports"], selected.classes.map(row => [
      row.class === "Level2" ? "Level 2" : row.class, percent(row.precision), percent(row.recall),
      precision(row["f1-score"]), number.format(row.support)
    ]))
  );
  $("classifier-results").nextElementSibling.href = "#features/classifier-" + (selected.partner ? "with" : "without");
}

function route() {
  const [page, primary, compare] = location.hash.slice(1).split("/");
  if (page === "main" && activeSection) return;
  activeSection = sections.includes(page) ? page : "results";
  for (const id of sections) $(id).hidden = id !== activeSection;
  document.querySelectorAll(".nav-inner a").forEach(link => {
    if (link.hash === "#" + activeSection) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (activeSection === "features" && catalogById.has(primary)) {
    $("feature-family").value = catalogById.get(primary).family;
    populateCatalog(primary);
    $("feature-compare").value = catalogById.has(compare) ? compare : "none";
    renderCatalog();
  }
  if (activeSection === "thresholds") renderThreshold();
  if (activeSection === "explore") renderEDA();
}

function start(payload) {
  data = payload;
  baseline = data.test.positives / data.test.n;
  catalogById = new Map(data.catalog.map(entry => [entry.id, entry]));
  $("project-source").href = data.attribution;
  renderHeadline();
  renderModels();

  const families = [...new Set(data.catalog.map(entry => entry.family))];
  populate($("feature-family"), [["all", "All experiments"], ...families.map(name => [name, name])], "Final model");
  populateCatalog("final-without");
  populate($("feature-compare"), [["none", "One configuration"], ...data.catalog.map(entry => [entry.id, catalogLabel(entry)])], "final-with");
  renderCatalog();

  const thresholdOptions = Object.entries(data.thresholds).map(([key, scenario]) => [key, scenario.name]);
  const curveOptions = thresholdOptions.filter(([key]) => data.thresholds[key].bins);
  populate($("threshold-model"), thresholdOptions, "final-without");
  setScenario();
  const cityLogistic = curveOptions.find(([, name]) => name === "City, without crash partner · Logistic regression");
  const cityXgb = curveOptions.find(([, name]) => name === "City, without crash partner · XGBoost");
  populate($("recall-a"), curveOptions, cityLogistic?.[0]);
  populate($("recall-b"), curveOptions, cityXgb?.[0]);
  renderRecallMatch();

  populate($("eda-select"), Object.keys(data.eda).map(key => [key, key]), "Occupancy × crash partner");
  renderEDA();
  renderClassifier();

  $("model-partner").addEventListener("change", renderModels);
  $("feature-family").addEventListener("change", () => { populateCatalog(); renderCatalog(true); });
  $("feature-select").addEventListener("change", () => renderCatalog(true));
  $("feature-compare").addEventListener("change", () => renderCatalog(true));
  $("threshold-model").addEventListener("change", setScenario);
  $("threshold-reset").addEventListener("click", setScenario);
  $("threshold-range").addEventListener("input", renderThreshold);
  for (const id of ["recall-target", "recall-a", "recall-b"]) $(id).addEventListener("change", renderRecallMatch);
  $("eda-select").addEventListener("change", renderEDA);
  $("classifier-partner").addEventListener("change", renderClassifier);
  window.addEventListener("hashchange", route);
  window.addEventListener("resize", () => {
    if (activeSection === "thresholds" && !$("pr-chart").hidden) renderThreshold();
    if (activeSection === "explore" && !$("eda-timeline").hidden) renderEDA();
  });
  route();
  $("load-status").hidden = true;
}

fetch("./data/results.json")
  .then(response => {
    if (!response.ok) throw new Error("Results data could not be loaded");
    return response.json();
  })
  .then(start)
  .catch(error => {
    $("load-status").textContent = "The results could not load. Refresh this page to try again.";
    console.error(error);
  });

