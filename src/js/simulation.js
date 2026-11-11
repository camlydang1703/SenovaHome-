// ============================================================================
// SIMULATION ENGINE (DAILY CONSUMPTION, REPLENISHMENT & ADVANCEMENT)
// ============================================================================

    // 2.3 DAILY SNAPSHOT TRACKER (Yêu cầu 8)
    // ----------------------------------------------------------------------------
    function recordDailySnapshot(dateStr) {
      let totalStockVal = 0;
      let trappedCapVal = 0;
      let lowCount = 0;
      let okCount = 0;
      let highCount = 0;

      const statusByWh = {};
      const stockByWhSku = {};
      WAREHOUSES.forEach(w => {
        statusByWh[w.code] = { low: 0, ok: 0, high: 0 };
      });

      SKUS.forEach(sku => {
        WAREHOUSES.forEach(wh => {
          const st = Store.stock[wh.code][sku.code];
          const p = calcSKUParams(sku.code, wh.code, dateStr, Store.history);
          const eff = st.on_hand + st.in_transit - st.committed;
          const status = getStatus(eff, p);

          totalStockVal += st.on_hand * sku.cogs;
          const trapped = st.on_hand > p.qmax ? (st.on_hand - p.qmax) * sku.cogs : 0;
          trappedCapVal += trapped;

          if (!stockByWhSku[wh.code]) stockByWhSku[wh.code] = {};
          stockByWhSku[wh.code][sku.code] = { on_hand: st.on_hand, value: st.on_hand * sku.cogs, trapped: trapped };

          if (status === 'LOW') {
            lowCount++;
            statusByWh[wh.code].low++;
          } else if (status === 'HIGH') {
            highCount++;
            statusByWh[wh.code].high++;
          } else {
            okCount++;
            statusByWh[wh.code].ok++;
          }
        });
      });

      const dayLost = Store.dailySales[dateStr] ? Store.dailySales[dateStr].lostSalesVal : 0;
      const dayRev  = Store.dailySales[dateStr] ? Store.dailySales[dateStr].revenue : 0;

      // Nhu cầu phát sinh trong ngày theo kho (không dùng cumulative tuần để tránh cộng trùng ở Chart B)
      const daySalesSnap = Store.dailySales[dateStr];
      const whDemand = {};
      WAREHOUSES.forEach(wh => {
        whDemand[wh.code] = (daySalesSnap && daySalesSnap.unitsByWh && daySalesSnap.unitsByWh[wh.code]) || 0;
      });

      Store.daily[dateStr] = {
        date: dateStr,
        totalStock: totalStockVal,
        trappedCap: trappedCapVal,
        holdingCost: Math.round(totalStockVal * (PARAMS.H / 365.0)),
        revenue: dayRev,
        lostSales: dayLost,
        lowCount: lowCount,
        okCount: okCount,
        highCount: highCount,
        statusByWh: statusByWh,
        whDemand: whDemand,
        stockByWhSku: stockByWhSku
      };
    }

    // ----------------------------------------------------------------------------
    // 2.4 PERIODIC INBOUND REPLENISHMENT (Yêu cầu 3.2)
    //    Lead NCC thật lấy từ hồ sơ NCC (lead_time_days + expected_delay) qua calcSKUParams().leadDays
    // ----------------------------------------------------------------------------
    function processInboundReplenishment(curDate, dayIdx) {
      const whDayInbound = {};
      WAREHOUSES.forEach(wh => { whDayInbound[wh.code] = { total: 0, cost: 0, skus: [] }; });

      SKUS.forEach(sku => {
        WAREHOUSES.forEach(wh => {
          const st = Store.stock[wh.code][sku.code];
          const p = calcSKUParams(sku.code, wh.code, curDate, Store.history);
          const f_next = p.f_next || (sku.base * wh.w);

          // Chu ky ra don theo nhom SKU: ban nhanh = 3 ngay, trung binh = 4 ngay, cham = 10 ngay.
          // Review ky ngắn (R << khoang dai dai MIN->MAX) de vi tri ton phan lon o giua dai,
          // chi LOW khi thuc su bi xao tron (su kien, don dot bien) - khong do nhieu roi MIN.
          let baseCycle;
          if (sku.slow) {
            baseCycle = 10;
          } else if (sku.base >= 350) {
            baseCycle = 3;
          } else {
            baseCycle = 4;
          }

          // Pha rieng tung kho + nhieu +-2 ngay theo h01 (dam bao khong dong bo tat ca kho)
          const whPhase = Math.floor(h01(sku.code, wh.code, 'inbound_phase') * baseCycle);
          const jitter = Math.floor(h01(sku.code, wh.code, 'inbound_jitter', Math.floor(dayIdx / baseCycle)) * 5) - 2;
          const effectiveCycle = Math.max(2, baseCycle + jitter);

          if ((dayIdx + whPhase) % effectiveCycle === 0) {
            // He so lap day NCC 0.88..1.10
            const supplierFill = 0.88 + 0.22 * h01(sku.sup, 'supplier_fill', curDate);
            // fill_rate cua su kien dang hieu luc (neu co)
            const cellImpact = (typeof getCellEventImpact === 'function')
              ? getCellEventImpact(sku.code, wh.code, curDate)
              : { fillRate: 1.0 };
            const eventFill = cellImpact.fillRate || 1.0;

            // Tinh ton kha dung hien tai
            const eff = st.on_hand + st.in_transit - st.committed;
            // Kho dang vuot MAX thi khong nhan them hang NCC dinh ky (chinh sach Min/Max)
            if (eff > p.qmax) return;

            // Muc tieu ton theo chinh sach Min/Max (R, s, S): vi tri <= ROP thi dat bu ve tran MAX,
            // ngung khac giu o giua dai an toan. Chinh sach "dat theo chu ky" cu khong du duong
            // ong cho lead 7-21 ngay -> toan mang thieu hang lien tuc.
            const targetLevel = (eff <= p.rop) ? p.qmax : (p.rop + 0.45 * f_next);
            const gap = Math.max(0, targetLevel - eff);

            // He so rieng theo SKU de bu dac tinh chuoi cung
            let skuMult = 1.0;
            if (sku.code === 'GCH-6060') skuMult = 1.12; // Bu lead time 21 ngay

            let inboundQty = Math.round(gap * supplierFill * eventFill * skuMult);

            // Hang cham: khong vuot qua muc muc tieu an toan
            if (sku.slow) {
              const targetSafe = p.rop + Math.max(1, Math.ceil(f_next * 0.9));
              const maxSafe = Math.max(1, targetSafe - eff);
              inboundQty = Math.min(maxSafe, inboundQty);
            }

            if (inboundQty <= 0 && eventFill > 0 && eff <= p.rop) inboundQty = 1;

            if (inboundQty > 0) {
              // NCC xuất hàng -> chứng từ "Hàng NCC đang về", kho bấm "Nhận hàng" khi hàng tới
              // Số ngày = lead NCC thật (lead_time_days + expected_delay + trễ sự kiện) — cùng nguồn với ROP
              const totalDays = p.leadDays || ((sku.lead || 0) + (sku.delay || 0));
              createSupplierShipment(sku.code, wh.code, inboundQty, curDate, totalDays);
              whDayInbound[wh.code].total += inboundQty;
              whDayInbound[wh.code].cost += inboundQty * sku.cogs;
              whDayInbound[wh.code].skus.push(`${sku.code} (+${inboundQty})`);
            }
          }
        });
      });

      // Hàng về định kỳ NCC không ghi nhật ký quản trị tồn kho (chỉ phản ánh qua tồn).
    }

    // ----------------------------------------------------------------------------
    // 2.5 DAILY CONSUMPTION & REVENUE (Yêu cầu 3.3, 0.10)
    // ----------------------------------------------------------------------------
    function processDailyDemandAndSales(curDate) {
      const m = getMonthFromDate(curDate);
      const dow = getDOW(curDate);

      // Trọng số ngày trong tuần (DOW pattern: CN = 0.45 thấp nhất, T7 = 1.17 cao điểm nhất)
      const dowMultipliers = [0.45, 1.10, 1.08, 1.05, 1.05, 1.10, 1.17]; // CN=0, T2=1,...
      const dowMult = dowMultipliers[dow] || 1.0;

      // Khởi tạo accumulator cho phần lẻ nhu cầu (cho hàng bán chậm)
      if (!Store.fractionalDemand) Store.fractionalDemand = {};

      let dayTotalRev = 0;
      let dayTotalLost = 0;
      const dayDemandByWh = {};
      // Ghi theo ô (SKU x kho) để biểu đồ B/C tính đúng khi lọc SKU hoặc đổi kho
      const dayCell = {};

      SKUS.forEach(sku => {
        const sm = (typeof SI[sku.code] === 'object' && SI[sku.code] !== null) ? (SI[sku.code][m] || 1.0) : (SI[m] || 1.0);

        WAREHOUSES.forEach(wh => {
          // Tác động sự kiện chỉ áp cho ô (SKU, kho) trong phạm vi
          const cellImpact = (typeof getCellEventImpact === 'function')
            ? getCellEventImpact(sku.code, wh.code, curDate)
            : { demandMult: 1.0, priceMult: 1.0 };
          const evtMult = cellImpact.demandMult || 1.0;

          // Kiểm tra chương trình khuyến mãi 2B đang chạy (nếu có)
          let promoMult = 1.0;
          let discountPct = 0;
          const activePromo = Store.promotions.find(pm =>
            pm.sku === sku.code && pm.wh === wh.code && pm.status === 'Đang chạy' && curDate <= pm.validUntil
          );
          if (activePromo) {
            promoMult = 1.6; // Kích cầu tăng 60%
            discountPct = activePromo.discountPct;
          }

          // Nhiễu xác định FNV-1a
          const noise = 0.85 + 0.30 * h01(sku.code, wh.code, 'demand', curDate);

          // Nhu cầu ngày: (base * w / 7) * sm * dow * evt * promo * noise
          const baseDaily = (sku.base * wh.w / 7.0);
          const exactDaily = baseDaily * sm * dowMult * evtMult * promoMult * noise;
          const exactBaseDaily = baseDaily * sm * dowMult * noise;

          // Sử dụng tích lũy phần lẻ để tránh làm tròn về 0 cho hàng bán chậm
          const key = `${sku.code}_${wh.code}`;
          Store.fractionalDemand[key] = Store.fractionalDemand[key] || { demand: 0, base: 0 };
          Store.fractionalDemand[key].demand += exactDaily;
          Store.fractionalDemand[key].base += exactBaseDaily;

          const dDaily = Math.floor(Store.fractionalDemand[key].demand);
          const dBaseDaily = Math.floor(Store.fractionalDemand[key].base);

          // Trừ phần đã dùng
          Store.fractionalDemand[key].demand -= dDaily;
          Store.fractionalDemand[key].base -= dBaseDaily;

          // Ghi nhận nhu cầu PHÁT SINH TRONG NGÀY theo kho (cho Chart B)
          dayDemandByWh[wh.code] = (dayDemandByWh[wh.code] || 0) + dDaily;

          const st = Store.stock[wh.code][sku.code];
          const sold = Math.min(st.on_hand, dDaily);
          const lost = dDaily - sold;

          st.on_hand -= sold;

          // Doanh thu theo giá đã trừ chiết khấu nếu có KM
          const effectivePrice = Math.round(sku.price * (1 - discountPct / 100.0));
          const rev = sold * effectivePrice;
          const lostVal = lost * sku.price;

          dayTotalRev += rev;
          dayTotalLost += lostVal;

          // Cập nhật tích lũy: sold = tiêu thụ thực tế, base = cơ bản (loại promo/event)
          Store.currentWeekDemand[sku.code][wh.code] += sold;
          Store.weekBaseDemand[sku.code][wh.code] += dBaseDaily;
          Store.lostSales[wh.code][sku.code] += lost;

          if (!dayCell[wh.code]) dayCell[wh.code] = {};
          dayCell[wh.code][sku.code] = { sold: sold, lost: lost, demand: dDaily };
        });
      });

      Store.dailySales[curDate] = {
        revenue: dayTotalRev,
        lostSalesVal: dayTotalLost,
        unitsByWh: dayDemandByWh,
        byWhSku: dayCell
      };
    }

    // ----------------------------------------------------------------------------
    // 2.6 WEEKLY HISTORY ROLLOVER (Yêu cầu 0.6, 0.7)
    // ----------------------------------------------------------------------------
    function updateWeeklyHistory(curDate) {
      const m = getMonthFromDate(curDate);
      SKUS.forEach(sku => {
        const sm = (typeof SI[sku.code] === 'object' && SI[sku.code] !== null) ? (SI[sku.code][m] || 1.0) : (SI[m] || 1.0);
        WAREHOUSES.forEach(wh => {
          const wDemand = Store.currentWeekDemand[sku.code][wh.code] || 0;
          const wBase = Store.weekBaseDemand[sku.code][wh.code] || 0;
          // Lượng thực tế đã bán + lượng bị mất (lost sales) = tổng nhu cầu thực tế
          // Dùng wBase (đã loại promo/event) để deseason: tránh dự báo giảm do KM ×1.6
          const totalDemand = wBase;
          // Giữ số thực (không Math.round) để không lệch dữ liệu seed
          const deseason = sm > 0 ? totalDemand / sm : totalDemand;
          Store.history[sku.code][wh.code].push({
            demand: totalDemand,
            sm: sm,
            deseason: deseason
          });
          Store.currentWeekDemand[sku.code][wh.code] = 0;
          Store.weekBaseDemand[sku.code][wh.code] = 0;
        });
      });
    }

    // ----------------------------------------------------------------------------
    // 2.7b EVENT LIFECYCLE TRACKER & ADVISORY (Yêu cầu 3.2 & 3.4d)
    // ----------------------------------------------------------------------------
    function formatWhEventImpact(ev, whCode) {
      const parts = [];
      if (ev.demand_mult !== undefined && ev.demand_mult !== null && ev.demand_mult !== 1.0) {
        const pct = Math.round((ev.demand_mult - 1.0) * 100);
        const sign = pct > 0 ? `+${pct}%` : `${pct}%`;
        parts.push(`Cầu ${sign}`);
      }
      if (ev.delay_days && ev.delay_days > 0) {
        parts.push(`Trễ giao +${ev.delay_days} ngày (${ev.delay_scope || 'Cung ứng'})`);
      }
      if (ev.fill_rate !== undefined && ev.fill_rate !== null && ev.fill_rate !== 1.0) {
        parts.push(`Lấp đầy ${Math.round(ev.fill_rate * 100)}%`);
      }
      if (ev.price_mult !== undefined && ev.price_mult !== null && ev.price_mult !== 1.0) {
        const pct = Math.round((ev.price_mult - 1.0) * 100);
        const sign = pct > 0 ? `+${pct}%` : `${pct}%`;
        parts.push(`Giá vốn ${sign}`);
      }
      const targetStr = (ev.scope_target && ev.scope_target !== 'ALL') ? ` (${ev.scope_target})` : '';
      return (parts.length > 0 ? parts.join(', ') : 'Điều chỉnh cục bộ') + targetStr;
    }

    function processEventLifecycle(curDate) {
      if (!Store.eventLifecycleTrack) Store.eventLifecycleTrack = {};
      if (typeof EVENTS === 'undefined' || !Array.isArray(EVENTS)) return;

      EVENTS.forEach(ev => {
        const advDays = ev.advisory_days !== undefined ? ev.advisory_days : 3;
        // known_days = số ngày phía vận hành THỰC SỰ biết trước. Sự cố đột xuất (0) không được
        // "dự báo" — chỉ bắn EVENT_START ngay ngày xảy ra.
        const knownDays = ev.known_days === undefined ? 3 : ev.known_days;
        const advDate = knownDays > 0 ? addDays(ev.start, -Math.min(advDays, knownDays)) : null;

        WAREHOUSES.forEach(wh => {
          if (!isEventMatchingWarehouse(ev.scope_wh, wh.code)) return;
          const impact = formatWhEventImpact(ev, wh.code);

          // 1. ADVISORY (Cảnh báo sớm)
          if (advDate && curDate === advDate) {
            const key = `ADV_${ev.id}_${wh.code}`;
            if (!Store.eventLifecycleTrack[key]) {
              Store.eventLifecycleTrack[key] = true;
              pushNotification('EVENT_ADVISORY', ev.id, `[Dự báo sự kiện] ${ev.title}: ${impact}. Bắt đầu từ ${fmtDateVN(ev.start)} tại ${wh.name}.`, wh.code);
            }
          }

          // 2. START (Bắt đầu sự kiện)
          if (curDate === ev.start) {
            const key = `START_${ev.id}_${wh.code}`;
            if (!Store.eventLifecycleTrack[key]) {
              Store.eventLifecycleTrack[key] = true;
              pushNotification('EVENT_START', ev.id, `[Sự kiện bắt đầu] ${ev.title}: ${impact}. Hiệu lực đến ${fmtDateVN(ev.end)} tại ${wh.name}.`, wh.code);
            }
          }

          // 3. END (Kết thúc sự kiện)
          const endPlus1 = addDays(ev.end, 1);
          if (curDate === endPlus1) {
            const key = `END_${ev.id}_${wh.code}`;
            if (!Store.eventLifecycleTrack[key]) {
              Store.eventLifecycleTrack[key] = true;
              pushNotification('EVENT_END', ev.id, `[Sự kiện kết thúc] ${ev.title} đã hết hiệu lực. Chuỗi cung ứng tại ${wh.name} trở lại bình thường.`, wh.code);
            }
          }
        });
      });
    }

function advanceOneDay() {
      if (Store.currentDate >= Store.endDate) {
        if (Store.autoPilot) toggleAutoPilot();
        showToast('Đã đạt đến ngày kết thúc mô phỏng (23/10/2026)', 'info');
        return false;
      }

      Store.currentDate = addDays(Store.currentDate, 1);
      const curDate = Store.currentDate;
      const dayIdx = diffDays(Store.startDate, curDate);

      // Bước 1: Lô hàng tới ngày -> 'Đã đến kho' chờ bấm Nhận hàng (quá 1 ngày tự nhập kho)
      processShipmentArrivals(curDate);

      // Bước 2: Bổ sung định kỳ từ Nhà cung cấp & Theo dõi vòng đời sự kiện
      processEventLifecycle(curDate);
      processInboundReplenishment(curDate, dayIdx);

      // Bước 3: Tiêu thụ hàng ngày và ghi nhận doanh thu
      processDailyDemandAndSales(curDate);

      // Bước 4: Hết hạn các yêu cầu báo giá quá ngày hiệu lực
      Store.rfqs.forEach(rfq => {
        if (rfq.status === 'Đã gửi NCC' && curDate > rfq.validUntil) {
          rfq.status = 'Quá hạn';
          pushNotification('RFQ_EXPIRED', rfq.id,
            `Yêu cầu báo giá ${rfq.id} (${rfq.sku} - ${rfq.qty}) gửi ${rfq.sup} đã hết hiệu lực báo giá.`
          );
        }
      });

      // Bước 5: Cập nhật lịch sử hàng tuần (cứ mỗi 7 ngày)
      if (dayIdx % 7 === 0) {
        updateWeeklyHistory(curDate);
        if (typeof invalidateParamCache === 'function') invalidateParamCache();
      }

      // Bước 7: Quét và cập nhật danh sách đề xuất
      scanAndGenerateProposals(curDate);

      // Bước 8: Ghi nhận snapshot dữ liệu ngày
      recordDailySnapshot(curDate);

      return true;
    }


