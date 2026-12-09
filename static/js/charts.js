/* Chart.js theme bridge: reads design tokens so charts follow light/dark mode. */
(function () {
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const registry = new Set();

  function palette() {
    return { text: css('--text-2'), grid: css('--border'), accent: css('--accent'), soft: css('--accent-soft'),
             surface: css('--surface'), border: css('--border-strong'), muted: css('--text-3'), strong: css('--text') };
  }

  function applyTheme(chart) {
    const p = palette();
    const o = chart.options;
    Object.values(o.scales || {}).forEach((s) => {
      s.ticks = Object.assign(s.ticks || {}, { color: p.text });
      s.grid = Object.assign(s.grid || {}, { color: p.grid });
      s.border = Object.assign(s.border || {}, { color: p.grid });
      if (s.title) s.title.color = p.text;
    });
    if (o.plugins.legend && o.plugins.legend.labels) o.plugins.legend.labels.color = p.text;
    Object.assign(o.plugins.tooltip, { backgroundColor: p.surface, titleColor: p.strong, bodyColor: p.text, borderColor: p.border, borderWidth: 1 });
  }

  const Charts = {
    palette,
    /* build(canvas, factory): factory(palette) returns a Chart.js config; it is re-run on theme change. */
    build(canvas, factory) {
      const make = () => {
        const cfg = factory(palette());
        cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false }, cfg.options);
        cfg.options.plugins = Object.assign({ legend: { display: false } }, cfg.options.plugins);
        cfg.options.plugins.tooltip = Object.assign({ padding: 10, cornerRadius: 6, displayColors: false }, cfg.options.plugins.tooltip);
        const chart = new Chart(canvas, cfg);
        applyTheme(chart);
        chart.update('none');
        return chart;
      };
      const handle = { chart: make(), rebuild() { this.chart.destroy(); this.chart = make(); }, destroy() { this.chart.destroy(); registry.delete(this); } };
      registry.add(handle);
      return handle;
    },
    replay(handle) { handle.chart.reset(); handle.chart.update(); },
  };

  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.font.size = 12;
  if (ES.reduceMotion.matches) Chart.defaults.animation = false;
  else { Chart.defaults.animation.duration = 450; Chart.defaults.animation.easing = 'easeOutQuart'; }

  window.addEventListener('themechange', () => registry.forEach((h) => h.rebuild()));
  window.Charts = Charts;
})();
