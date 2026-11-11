// ============================================================================
// VIEW 7: ANALYTICS & CANVAS CHARTS
// ============================================================================

    // 3.10 VIEW 7: ANALYTICS & CANVAS CHARTS (Yêu cầu 8)
    // ----------------------------------------------------------------------------
    function setupCanvasHiDPI(canvas) {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const w = Math.round(rect.width) || canvas.parentElement?.clientWidth || 500;
      const h = Math.round(rect.height) || canvas.parentElement?.clientHeight || 220;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (ctx.resetTransform) ctx.resetTransform();
      else ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.scale(dpr, dpr);
      return { ctx, w, h };
    }

    function renderAnalyticsView() {
      // 1. Populate SKU Filter dropdown
      const sel = document.getElementById('chartSkuFilter');
      if (sel && sel.children.length === 0) {
        sel.innerHTML = '<option value="ALL">Toàn bộ 11 SKU</option>' +
          SKUS.map(s => `<option value="${s.code}">${s.code} - ${s.name}</option>`).join('');
      }

      drawChartA();
      drawChartB();
      drawChartC();
    }

    // Chart A: Dự báo Nhu cầu vs Tiêu thụ Thực tế
    function drawChartA() {
      const canvas = document.getElementById('chartDemandForecast');
      if (!canvas) return;
      const { ctx, w, h } = setupCanvasHiDPI(canvas);
      ctx.clearRect(0, 0, w, h);

      const activeWh = (Store.ui && Store.ui.activeWh) || 'HCM';
      const whObj = WAREHOUSES.find(w => w.code === activeWh) || WAREHOUSES[0];

      const sel = document.getElementById('chartSkuFilter');
      const selectedSku = sel ? sel.value : 'ALL';

      const pad = { l: 48, r: 18, t: 20, b: 28 };
      const cw = w - pad.l - pad.r;
      const ch = h - pad.t - pad.b;
      if (cw <= 10 || ch <= 10) return;

      // 12 tuần gần nhất (không chỉ 12 tuần seed đầu tiên)
      const weeks = ['T-11', 'T-10', 'T-9', 'T-8', 'T-7', 'T-6', 'T-5', 'T-4', 'T-3', 'T-2', 'T-1', 'Tuần này'];
      const actuals = [];
      const forecasts = [];

      for (let wi = 0; wi < 12; wi++) {
        let actSum = 0;
        let fcSum = 0;

        SKUS.forEach(sku => {
          if (selectedSku !== 'ALL' && sku.code !== selectedSku) return;
          const wh = whObj;
          const h = Store.history[sku.code] && Store.history[sku.code][wh.code];
          const idx = h ? h.length - 12 + wi : -1;
          if (h && idx >= 0 && h[idx]) {
            actSum += h[idx].demand;
            // Dự báo AI: SMA4 khử mùa vụ của 4 tuần trước nhân hệ số mùa vụ tuần hiện tại
            const prevSlice = idx >= 4 ? h.slice(idx - 4, idx) : h.slice(0, Math.max(1, idx));
            const sma = prevSlice.length ? prevSlice.reduce((s, x) => s + x.deseason, 0) / prevSlice.length : 0;
            fcSum += Math.round(sma * h[idx].sm);
          } else {
            actSum += Math.round(sku.base * wh.w);
            fcSum  += Math.round(sku.base * wh.w * 0.98);
          }
        });

        actuals.push(actSum);
        forecasts.push(fcSum);
      }

      const maxVal = Math.max(...actuals, ...forecasts) * 1.15 || 3000;
      const minVal = 0;

      // Draw Y-Grid
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#64748B';
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'right';

      for (let i = 0; i <= 4; i++) {
        const yVal = minVal + ((maxVal - minVal) / 4) * i;
        const y = pad.t + ch - (ch / 4) * i;
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + cw, y);
        ctx.stroke();
        ctx.fillText(fmtNum(Math.round(yVal)), pad.l - 6, y + 3);
      }

      // Draw X labels
      ctx.textAlign = 'center';
      const xStep = cw / (weeks.length - 1);
      weeks.forEach((wk, i) => {
        const x = pad.l + i * xStep;
        ctx.fillText(wk, x, h - 8);
      });

      // Draw Forecast Line (Orange Dashed)
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      forecasts.forEach((f, i) => {
        const x = pad.l + i * xStep;
        const y = pad.t + ch - ((f - minVal) / (maxVal - minVal)) * ch;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // Draw Actual Demand Line (Blue Solid)
      ctx.strokeStyle = '#2563EB';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      actuals.forEach((a, i) => {
        const x = pad.l + i * xStep;
        const y = pad.t + ch - ((a - minVal) / (maxVal - minVal)) * ch;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Draw dots
      actuals.forEach((a, i) => {
        const x = pad.l + i * xStep;
        const y = pad.t + ch - ((a - minVal) / (maxVal - minVal)) * ch;
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(x, y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2563EB';
        ctx.lineWidth = 2;
        ctx.stroke();
      });

      // Legend
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#2563EB';
      ctx.fillRect(pad.l + 10, pad.t - 12, 14, 4);
      ctx.fillStyle = '#334155';
      ctx.fillText('Tiêu thụ thực tế', pad.l + 30, pad.t - 8);

      ctx.fillStyle = '#F59E0B';
      ctx.fillRect(pad.l + 130, pad.t - 12, 14, 4);
      ctx.fillStyle = '#334155';
      ctx.fillText('Dự báo AI (F_next)', pad.l + 150, pad.t - 8);
    }

    // Chart B: Tỷ lệ Đáp ứng Dịch vụ theo Kho
    function drawChartB() {
      const canvas = document.getElementById('chartServiceLevel');
      if (!canvas) return;
      const { ctx, w, h } = setupCanvasHiDPI(canvas);
      ctx.clearRect(0, 0, w, h);

      const pad = { l: 40, r: 16, t: 20, b: 28 };
      const cw = w - pad.l - pad.r;
      const ch = h - pad.t - pad.b;
      if (cw <= 10 || ch <= 10) return;

      const activeWh = (Store.ui && Store.ui.activeWh) || 'HCM';
      const skuSel = document.getElementById('chartSkuFilter');
      const selectedSku = skuSel ? skuSel.value : 'ALL';
      const skuList = selectedSku === 'ALL' ? SKUS.map(s => s.code) : [selectedSku];

      // Cộng dồn theo ô (kho x SKU) từ Store.dailySales[*].byWhSku — chỉ tính SKU đang lọc
      const cum = {};
      WAREHOUSES.forEach(wh => { cum[wh.code] = { sold: 0, lost: 0 }; });
      const salesDates = Object.keys(Store.dailySales || {}).sort();
      salesDates.forEach(d => {
        const snap = Store.dailySales[d];
        const cells = snap && snap.byWhSku;
        if (!cells) return;
        WAREHOUSES.forEach(wh => {
          const perWh = cells[wh.code];
          if (!perWh) return;
          skuList.forEach(code => {
            const c = perWh[code];
            if (!c) return;
            cum[wh.code].sold += c.sold || 0;
            cum[wh.code].lost += c.lost || 0;
          });
        });
      });

      const hasData = WAREHOUSES.some(wh => (cum[wh.code].sold + cum[wh.code].lost) > 0);
      const scopeEl = document.getElementById('chartBScope');
      if (scopeEl) {
        scopeEl.textContent = hasData
          ? `${selectedSku === 'ALL' ? 'Toàn bộ 11 SKU' : selectedSku} · cộng dồn ${salesDates.length} ngày · kho đang xem: ${activeWh}`
          : 'Chưa có dữ liệu — bấm "Ngày sau" để mô phỏng';
      }
      if (!hasData) {
        ctx.fillStyle = '#64748B';
        ctx.font = '12px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Chưa phát sinh giao dịch nào — tiến hành mô phỏng để xem Service Level.', w / 2, h / 2);
        return;
      }

      const whRates = WAREHOUSES.map(wh => {
        const c = cum[wh.code];
        const asked = c.sold + c.lost;
        // asked = 0 → chưa có cầu nào trong phạm vi lọc, không được tính là 100%
        const rate = asked > 0 ? parseFloat(((c.sold / asked) * 100).toFixed(1)) : null;
        return { wh: wh.code, rate: rate, sold: c.sold, lost: c.lost, isActive: wh.code === activeWh };
      });

      // Trục Y động theo dữ liệu thật (không kẹp 80-100 nữa)
      const measured = whRates.filter(r => r.rate !== null).map(r => r.rate);
      const minRate = measured.length ? Math.min(...measured) : 80;
      const axisLo = Math.max(0, Math.floor((minRate - 4) / 5) * 5);
      const axisHi = 100;
      const span = Math.max(1, axisHi - axisLo);
      const yOf = v => pad.t + ch - ((v - axisLo) / span) * ch;

      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#64748B';
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'right';

      for (let i = 0; i <= 4; i++) {
        const val = axisLo + (span / 4) * i;
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + cw, y);
        ctx.stroke();
        ctx.fillText(Math.round(val) + '%', pad.l - 6, y + 3);
      }

      // Bars (kho đang xem viền đậm để không nhầm với 4 kho còn lại)
      const barCount = whRates.length;
      const barW = Math.min(42, (cw / barCount) * 0.55);
      const gap = cw / barCount;

      whRates.forEach((item, i) => {
        const x = pad.l + i * gap + (gap - barW) / 2;

        ctx.fillStyle = item.isActive ? '#1E3A8A' : '#64748B';
        ctx.font = (item.isActive ? 'bold ' : '') + '10.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.wh, x + barW / 2, h - 8);

        if (item.rate === null) {
          ctx.fillStyle = '#94A3B8';
          ctx.font = '10.5px Inter, sans-serif';
          ctx.fillText('chưa có cầu', x + barW / 2, pad.t + ch - 6);
          return;
        }

        const barH = Math.max(1, (pad.t + ch) - yOf(item.rate));
        const y = pad.t + ch - barH;

        ctx.fillStyle = item.rate >= 95 ? '#059669' : '#F59E0B';
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, [4, 4, 0, 0]);
        ctx.fill();

        if (item.isActive) {
          ctx.strokeStyle = '#1E3A8A';
          ctx.lineWidth = 2;
          ctx.stroke();
        }

        ctx.fillStyle = item.isActive ? '#1E3A8A' : '#1E293B';
        ctx.font = (item.isActive ? 'bold ' : '') + '10.5px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(item.rate + '%', x + barW / 2, y - 5);
      });

      // Benchmark Target Line (95%)
      const targetY = yOf(Math.min(axisHi, Math.max(axisLo, 95)));
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(pad.l, targetY);
      ctx.lineTo(pad.l + cw, targetY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#EF4444';
      ctx.font = 'bold 10px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('Mục tiêu SLA: 95%', pad.l + 6, targetY - 5);
    }

    // Chart C: Diễn biến Giá trị Tồn kho & Vốn Ứ đọng (theo kho đang xem + SKU đang lọc)
    function drawChartC() {
      const canvas = document.getElementById('chartStockTrajectory');
      if (!canvas) return;
      const { ctx, w, h } = setupCanvasHiDPI(canvas);
      ctx.clearRect(0, 0, w, h);

      const pad = { l: 56, r: 24, t: 24, b: 28 };
      const cw = w - pad.l - pad.r;
      const ch = h - pad.t - pad.b;
      if (cw <= 10 || ch <= 10) return;

      const activeWh = (Store.ui && Store.ui.activeWh) || 'HCM';
      const skuSel = document.getElementById('chartSkuFilter');
      const selectedSku = skuSel ? skuSel.value : 'ALL';
      const skuList = selectedSku === 'ALL' ? SKUS.map(s => s.code) : [selectedSku];

      const dates = Object.keys(Store.daily).sort();

      const scopeEl = document.getElementById('chartCScope');
      if (scopeEl) {
        scopeEl.textContent = dates.length < 2
          ? 'Chưa đủ dữ liệu — bấm "Ngày sau" để mô phỏng'
          : `${selectedSku === 'ALL' ? 'Toàn bộ 11 SKU' : selectedSku} · kho ${activeWh} · ${dates.length} ngày snapshot`;
      }

      if (dates.length < 2) {
        // Draw single day state or placeholder
        ctx.fillStyle = '#64748B';
        ctx.font = '12px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Tiến hành mô phỏng các ngày tiếp theo để hiển thị đường xu hướng tích lũy.', w / 2, h / 2);
        return;
      }

      // Cộng dồn theo ô (kho đang xem x SKU đang lọc) từ snapshot mỗi ngày
      const series = dates.map(d => {
        const perWh = (Store.daily[d].stockByWhSku || {})[activeWh];
        let value = 0;
        let trapped = 0;
        if (perWh) {
          skuList.forEach(code => {
            const c = perWh[code];
            if (c) { value += c.value; trapped += c.trapped; }
          });
        }
        return { value: value / 1000000.0, trapped: trapped / 1000000.0 };
      });

      const totalVals = series.map(s => s.value); // Triệu VNĐ
      const trapVals  = series.map(s => s.trapped);

      const maxVal = Math.max(1, Math.max(...totalVals, ...trapVals) * 1.15);
      const yOf = v => pad.t + ch - (v / maxVal) * ch;
      const fmtTr = v => (v >= 100 ? Math.round(v) : Math.round(v * 10) / 10) + ' tr';

      // Draw Grid Y
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.fillStyle = '#64748B';
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'right';

      for (let i = 0; i <= 4; i++) {
        const val = (maxVal / 4) * i;
        const y = yOf(val);
        ctx.beginPath();
        ctx.moveTo(pad.l, y);
        ctx.lineTo(pad.l + cw, y);
        ctx.stroke();
        ctx.fillText(fmtTr(val), pad.l - 6, y + 3);
      }

      const xStep = cw / (dates.length - 1);

      // Draw Total Inventory Curve (Navy)
      ctx.strokeStyle = '#1E3A8A';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      totalVals.forEach((v, i) => {
        const x = pad.l + i * xStep;
        const y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Draw Trapped Capital Curve (Red)
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2;
      ctx.beginPath();
      trapVals.forEach((v, i) => {
        const x = pad.l + i * xStep;
        const y = yOf(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // X Labels
      ctx.fillStyle = '#64748B';
      ctx.font = '10px Inter, sans-serif';
      ctx.textAlign = 'center';
      const labelInterval = Math.max(1, Math.floor(dates.length / 6));
      dates.forEach((d, i) => {
        if (i % labelInterval === 0 || i === dates.length - 1) {
          const x = pad.l + i * xStep;
          ctx.fillText(fmtDateVN(d).slice(0, 5), x, h - 8);
        }
      });

      // Legend
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E3A8A';
      ctx.fillRect(pad.l + 10, pad.t - 14, 14, 4);
      ctx.fillStyle = '#334155';
      ctx.fillText(`Giá trị tồn kho ${activeWh} (Triệu VNĐ)`, pad.l + 30, pad.t - 10);

      ctx.fillStyle = '#EF4444';
      ctx.fillRect(pad.l + 210, pad.t - 14, 14, 4);
      ctx.fillStyle = '#334155';
      ctx.fillText('Vốn ứ đọng vượt MAX (Triệu VNĐ)', pad.l + 230, pad.t - 10);
    }

    // ----------------------------------------------------------------------------

