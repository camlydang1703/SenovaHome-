# SenNova Home — Quy trình xử lý & toàn bộ công thức

Tài liệu này ghi lại **đúng mã đang chạy** (không phải thiết kế mong muốn). Mỗi mục kèm `file:dòng` để mở ra đối chiếu.
Phạm vi: 5 kho × 11 SKU, mô phỏng 84 ngày `2026-08-01 → 2026-10-23`, chỉ RFQ (không PO), thời gian chỉ đi tới.

---

## 0. Nguồn sự thật và đường đóng gói

| Tầng | Nơi chứa | Ghi chú |
|---|---|---|
| Dữ liệu | `data/*.csv` (products, warehouses, suppliers_master, events, seasonal_parameters, opening_stock, ledger) | Nguồn duy nhất; sửa CSV là đổi hành vi engine |
| Biên dịch | `build.py` | sinh `src/js/csv_data.js` (biến `CSV_DATABASE`) rồi nối `src/index.template.html` + `src/js/**` → `dist/sennova_ims.html`, mirror `sennova_ims_v3.html` |
| Chạy | `dist/sennova_ims.html` (single file, không cần server) | `server.py` chỉ là tuỳ chọn: `/api/health`, `/api/get_csv`, `/api/save_csv`, `/api/ai_coef`, `/api/action` |
| Site công khai | `dist/index.html` = bản copy của `dist/sennova_ims.html` | **Mỗi lần build phải `cp` lại**, nếu không site ship bản cũ |

Hằng số kinh tế dùng chung ([src/js/config.js:162-177](file:///D:/PythonProject1/src/js/config.js#L162)):

```
z = 1.65 (mức dịch vụ 95%)      holdingRate/H = 0.20/năm    orderCostFixed = 500.000 đ
dailyHoldingWaitRate = 0.0005/ngày   stockoutPenaltyMult = 1.5   freightMarginCap = 0.8
slowMovingWeeks = 30              aiCoefMin = 0.80, aiCoefMax = 1.50
DOW = [0.45, 1.10, 1.08, 1.05, 1.05, 1.10, 1.17]  (CN=0 … T7=6)
```

Hệ số mùa vụ theo tháng `SI` lấy từ `seasonal_parameters.csv`, phần dự phòng: T1 1.15, T2 0.60, T3 1.10, T4 1.15, T5 0.90, T6 0.80, T7 0.80, T8 0.85, T9 0.90, T10 1.05, T11 1.20, T12 1.25 ([config.js:43-45](file:///D:/PythonProject1/src/js/config.js#L43)).

---

## 1. Khởi động

1. `CSV_DATABASE` nạp từ `csv_data.js` → dựng `SKUS`, `WAREHOUSES`, `SUPPLIERS`, `EVENTS`, `SI`.
2. `initSeededHistory()` tạo **12 tuần lịch sử nhân tạo** trước 01/08/2026 bằng RNG seed cứng `20260801` ([forecast.js:82-106](file:///D:/PythonProject1/src/js/forecast.js#L82)). Mỗi tuần: `demand = base·w·Sm·noise(±12%)`, `deseason = demand / Sm`.
3. `Store.stock` khởi tạo từ `opening_stock.csv`; `Store.daily` / `Store.dailySales` rỗng.
4. `runSelfTests()` **không** chạy tự động — nằm sau nút "Kiểm tra hệ thống".

---

## 2. Vòng lặp một ngày — `advanceOneDay()`

[src/js/simulation.js:349-393](file:///D:/PythonProject1/src/js/simulation.js#L349). Thứ tự cố định, **không lùi ngày**:

| Bước | Hàm | Việc xảy ra |
|---|---|---|
| 1 | `processShipmentArrivals` | Lô đến nơi → "Đã đến kho" chờ bấm Nhận hàng (quá 1 ngày tự nhập) |
| 2 | `processEventLifecycle` ([simulation.js:303](file:///D:/PythonProject1/src/js/simulation.js#L303)) | Bắn thông báo EVENT_START/END + advisory theo `known_days` |
| 2 | `processInboundReplenishment` ([simulation.js:77](file:///D:/PythonProject1/src/js/simulation.js#L77)) | RFQ đã chốt → hàng về sau `leadDays` |
| 3 | `processDailyDemandAndSales` ([simulation.js:158](file:///D:/PythonProject1/src/js/simulation.js#L158)) | Sinh cầu, bán, ghi thiếu hàng |
| 4 | — | RFQ quá hạn `validUntil` → "Quá hạn" |
| 5 | `updateWeeklyHistory` (mỗi 7 ngày, [simulation.js:255](file:///D:/PythonProject1/src/js/simulation.js#L255)) | Push 1 tuần mới vào `Store.history` + `invalidateParamCache()` |
| 7 | `scanAndGenerateProposals` ([proposals.js:126](file:///D:/PythonProject1/src/js/proposals.js#L126)) | Đổi trạng thái → sinh đề xuất RFQ/TRANSFER |
| 8 | `recordDailySnapshot` ([simulation.js:7](file:///D:/PythonProject1/src/js/simulation.js#L7)) | Kho KPI ngày vào `Store.daily[date]` |

### 2.1 Công thức cầu trong ngày

[simulation.js:197-215](file:///D:/PythonProject1/src/js/simulation.js#L197):

```
noise       = 0.85 + 0.30 · h01(sku, wh, 'demand', date)        // FNV-1a, tất định
baseDaily   = sku.base · wh.w / 7
exactDaily  = baseDaily · Sm · DOW · evtMult · promoMult · noise // cầu có sự kiện/KM
exactBase   = baseDaily · Sm · DOW · noise                       // cầu NỀN (không sự kiện/KM)
dDaily      = floor(tích luỹ exactDaily)   //dBaseDaily = floor(tích luỹ exactBaseDaily)
```

`promoMult = 1.6` khi có khuyến mãi 2B "Đang chạy" ([simulation.js:188-194](file:///D:/PythonProject1/src/js/simulation.js#L188)); `evtMult` là tích hệ số cầu của mọi sự kiện khớp ô ([config.js:101-103](file:///D:/PythonProject1/src/js/config.js#L101)).

```
sold = min(on_hand, dDaily);  lost = dDaily − sold
doanh thu   = sold · price · (1 − discount%)
thiếu hàng  = lost · price
```

**Điểm hay bị đọc sai:** lịch sử tuần lưu `dBaseDaily` (cầu nền), **không phải** lượng bán — [simulation.js:236](file:///D:/PythonProject1/src/js/simulation.js#L236) và [:264](file:///D:/PythonProject1/src/js/simulation.js#L264). Vì vậy UI ghi "Cầu 4 tuần qua", không ghi "Bán".

---

## 3. Engine Min/Max — `calcSKUParams(sku, wh, date, history, coefOverride)`

[src/js/forecast.js:111-193](file:///D:/PythonProject1/src/js/forecast.js#L111). Cache theo `(sku|wh|date|độ dài history|thế hệ AI|coefOverride)`.

**Bước 1 — D_SMA4 (quá khứ, 4 tuần đã đóng)**
```
D_SMA4 = trung bình( deseason của 4 tuần cuối cùng trong Store.history[sku][wh] )
```
[forecast.js:122-124](file:///D:/PythonProject1/src/js/forecast.js#L122). `slice(-4)` ⇒ 4 tuần **liền trước**, không gồm tuần chưa đóng, không phải 2+2.

**Bước 2 — F (dự báo tuần kế tiếp)**
```
F = D_SMA4 · Sm(tháng hiện tại) · eventMult · aiCoef
```
[forecast.js:150](file:///D:/PythonProject1/src/js/forecast.js#L150). Khử mùa vụ ở đầu vào, mặc lại áo mùa vụ ở đầu ra.

**Bước 3 — L (thời gian đặt hàng, tính bằng tuần)**
```
leadDays = sku.lead (hồ sơ NCC 7–21 ngày) + sku.delay (trễ thường lệ) + Σ trễ sự kiện đang diễn ra
L        = leadDays / 7
```
[forecast.js:133-137](file:///D:/PythonProject1/src/js/forecast.js#L133). `Sm cửa sổ chờ`:
```
smLead = trung bình SI[tháng] tại các mốc +7, +14, +21 … ngày  (d = 7; d ≤ leadDays; d += 7)
```
[forecast.js:139-144](file:///D:/PythonProject1/src/js/forecast.js#L139) — đây là phần **nhìn về tương lai** trong công thức gốc.

**Bước 4 — D_lead (cầu trong lúc chờ)**
```
D_lead = (D_SMA4 / 7) · smLead · eventMult · aiCoef · leadDays
```
[forecast.js:151](file:///D:/PythonProject1/src/js/forecast.js#L151).

**Bước 5 — σ và SS**
```
với mỗi i thuộc 8 tuần cuối (bắt đầu từ index 4):
    forecast_i = trung bình(deseason[i−4..i−1]) · Sm_i
    error_i    = demand_i − forecast_i
σ      = max( stddev(error), 0.08 · F )          // sàn 8% chống σ≈0
SS     = z · σ · √L  =  1.65 · σ · √L
```
[forecast.js:153-169](file:///D:/PythonProject1/src/js/forecast.js#L153).

**Bước 6 — Ngưỡng**
```
MIN (ROP)  = ceil( D_lead + SS )
MAX (Qmax) = ceil( ROP + F )
```
[forecast.js:171-173](file:///D:/PythonProject1/src/js/forecast.js#L171).

**Ví dụ thật** (TLM-045 @ HCM, ngày 01/08/2026 — panel "Minh họa Tính toán Từng bước", [params.js:292](file:///D:/PythonProject1/src/js/views/params.js#L292)):

```
D_SMA4 = 202.1   Sm8 = 0.85   →  F      = 202.1 × 0.85            = 171.8 sp/tuần
leadDays = 7 + 2 + 0 = 9      →  L      = 9/7 = 1.29 tuần
D_lead   = (202.1/7) × 0.85 × 9                                  = 220.9 sp
σ = 13.7  →  SS = 1.65 × 13.7 × √1.29 = 1.65 × 13.7 × 1.14       = 25.7 sp
ROP = ceil(220.9 + 25.7) = 247      Qmax = ceil(247 + 171.8) = 419
```

**Phân loại ô** ([forecast.js:70](file:///D:/PythonProject1/src/js/forecast.js#L70)):
```
eff    = on_hand + in_transit − committed
eff ≤ ROP   → LOW      eff > Qmax → HIGH      còn lại → OK
```

**Mức an toàn khi điều chuyển** ([forecast.js:78](file:///D:/PythonProject1/src/js/forecast.js#L78)):
```
SafeTarget = max(ROP + 1, ceil(ROP + 0.5 · max(0, Qmax − ROP)))
```
Điều chuyển chỉ bù tới SafeTarget (giữa dải ROP–MAX); RFQ mới bù tới MAX.

---

## 4. Đề xuất bổ sung — `scanAndGenerateProposals`

[proposals.js:126-246](file:///D:/PythonProject1/src/js/proposals.js#L126):

1. Quét 55 ô, so trạng thái mới với `Store.lastStatusMap` → đẩy notification `ALERT_LOW` / `ALERT_HIGH` khi **đổi** trạng thái.
2. Xoá đề xuất TRANSFER/OVERSTOCK cũ + `recalcCommittedStock()` để không giữ chỗ hai lần.
3. Gom các ô LOW, sắp theo `ratio = eff / ROP` (nguy cấp nhất trước), với mỗi ô gọi `evaluateReplenishmentOptions`.
4. Ô HIGH: san tải phần vượt MAX.

### 4.1 `evaluateReplenishmentOptions` — chọn RFQ hay điều chuyển

[transfers.js:449-544](file:///D:/PythonProject1/src/js/transfers.js#L449).

```
qNeed  = max(1, SafeTarget − eff)          // nhu cầu để điều chuyển
rfqQty = max(1, Qmax − eff)                // nhu cầu để đặt NCC
dstRoom = floor(SafeTarget − eff − plannedInbound)   // sức chứa kho nhận

// ---- CHI PHÍ BIÊN của một lệnh điều chuyển từ kho w ----
margin        = price − cogs
shortMargin   = margin × 1.5                       // mất bán = biên LN + thiệt hại giữ khách
dailyDemand   = F / 7
dailyHolding  = 0.20 / 365
shortage(d)   = max(0, ceil(dailyDemand·d) − eff)
freight       = calcFreightCost(w → to, sku, qty)  // gồm phí chuyến
tripFee       = freight − qty · unitFreight
transitCapital= qty · cogs · 0.0005 · days         // vốn nằm trên xe
clearDays     = clamp(excessOverMax / (F_src/7), 7, 90)
capitalBenefit= min(qty, excessOverMax) · cogs · dailyHolding · clearDays
shortCost     = shortage(days) · shortMargin
totalTransfer = freight + transitCapital + shortCost − capitalBenefit
unitCostTr    = totalTransfer / qty
coverCost     = totalTransfer + (reqQty − qty) · rfq.unitCost   // phần thiếu bù bằng RFQ

// ---- CHI PHÍ BIÊN của RFQ ----
purchaseValue = rfqQty · cogs        // tiền hàng — HIỂN THỊ, không dùng để so sánh
waitCapital   = purchaseValue · 0.0005 · supLead
rfqBudget     = 500.000 + waitCapital + shortage(supLead) · shortMargin
rfq.unitCost  = rfqBudget / rfqQty

// ---- CHỌN ----
best = (unitCostTransfer ≤ rfq.unitCost) ? transfer : RFQ
savingVsRfq = max(0, round(rfq.unitCost · qty − totalTransfer))
```

Điều chuyển bị loại (`eligible = false`) khi: kho nguồn không còn tồn dư an toàn; **cước thực tế/đơn vị > 80% biên LN gộp**; kho nhận đã trên mức an toàn ([transfers.js:501-503](file:///D:/PythonProject1/src/js/transfers.js#L501)).

Lượng được rút khỏi kho nguồn ([transfers.js:68-75](file:///D:/PythonProject1/src/js/transfers.js#L68)):
```
transferable = max(0, min(on_hand − committed, floor(eff − ROP − 1)))
```
tức kho xuất **không được rơi xuống dưới ROP**.

### 4.2 Duyệt — flow 2 bước

| Bấm ở | Hàm | Trạng thái lệnh |
|---|---|---|
| Kho nhận: "Duyệt" | `createTransferRequest` ([transfers.js:246](file:///D:/PythonProject1/src/js/transfers.js#L246)) | `Chờ kho nguồn xác nhận` |
| Kho nguồn: "Xác nhận gửi hàng" | `confirmTransferOutbound` / `confirmAllTransferOutbound` | `Đang chuyển` → `Đã nhận` |

`isAwaitingCounterpart` ([transfers.js:106](file:///D:/PythonProject1/src/js/transfers.js#L106)) là điều kiện để một lệnh **chưa** được tính vào KPI tiết kiệm; `confirmAllTransferOutbound` chỉ xử lý lệnh có `srcWh == kho đang xem`.

### 4.3 RFQ

`getRfqTargetSuppliers` (nhiều NCC cùng ngành hàng, [rfq.js:74](file:///D:/PythonProject1/src/js/rfq.js#L74)) → `createRfqRecords` ([rfq.js:80](file:///D:/PythonProject1/src/js/rfq.js#L80)) → `sendRfqOrder` ([rfq.js:123](file:///D:/PythonProject1/src/js/rfq.js#L123)). **RFQ không được trừ tồn khả dụng trước khi ký** (self-test số 8).

---

## 5. Sự kiện: quá khứ · hiện tại · tương lai

| Thì | Cơ chế | Mã |
|---|---|---|
| Quá khứ | `evtMult`/`delay` đã ngấm vào `demand` lịch sử → tự phản ánh trong D_SMA4 và σ | forecast.js:122, 153 |
| Hiện tại | `getCellEventImpact(sku, wh, curDate)` chỉ lấy `curDate ∈ [start, end]`, nhân `demand_mult`, cộng `delay_days` theo `delay_scope` (SUPPLY/TRANSFER/BOTH), `fill_rate`, `price_mult` | [config.js:86-116](file:///D:/PythonProject1/src/js/config.js#L86) |
| Tương lai | (a) `smLead` quét mùa vụ +7/+14/+21 ngày; (b) `aiCoef` nhìn trước sóng sự kiện; (c) advisory `EVENT_START` | forecast.js:139, aicoef.js:59 |

Advisory ([simulation.js:308-312](file:///D:/PythonProject1/src/js/simulation.js#L308)):
```
knownDays = ev.known_days (mặc định 3)
advDate   = knownDays > 0 ? ev.start − min(ev.advisory_days, knownDays) : null
```
Sự cố đột xuất (`known_days = 0`) không được báo trước.

---

## 6. "Hệ số cầu AI" (P6) — cổng duy nhất để tương lai vào Min/Max

**Tất định, không phụ thuộc mạng.** `aiCoef = biasCoef × lookAhead`, kẹp trong `[0.80, 1.50]` ([aicoef.js:25-29](file:///D:/PythonProject1/src/js/aicoef.js#L25)).

```
bias      = Σ(cầu nền 4 tuần cuối, 5 kho) / Σ(dự báo SMA4 cho đúng 4 tuần đó)
lookAhead = min(1.50, 1 + Σ_sóng (demand_mult − 1) · overlapDays / windowDays)
windowDays = leadDays + 14                                   // AI_LOOKAHEAD_HORIZON
```

Điều kiện một sóng được tính trước ([aicoef.js:65-78](file:///D:/PythonProject1/src/js/aicoef.js#L65)): `demand_mult > 1`, `start > curDate`, `start ≤ curDate + windowDays`, `ngày còn lại ≤ known_days`, khớp `scope_wh` và `scope_target`. Sóng đã bắt đầu **không** tính hai lần vì `eventMult` đã nhân. Cấp mạng lưới: `factor = 1 + (maxFactor − 1) · (số kho bị ảnh hưởng / 5)` ([aicoef.js:88-111](file:///D:/PythonProject1/src/js/aicoef.js#L88)).

Vòng đời đề xuất: `buildAiCoefBrief` → `requestAiCoefProposals` (gọi `/api/ai_coef`; lỗi/không server thì `fallback()` tất định, nhãn "Hệ thống chốt") → `validateAiCoefResponse` (kẹp guardrail, lệch ≤0.10 so với sàn tất định) → người dùng bấm **"Áp dụng vào Min/Max"** = `applyAiCoefProposals` ([aicoef.js:253](file:///D:/PythonProject1/src/js/aicoef.js#L253)) → `getAiDemandCoef` trả hệ số, `calcSKUParams` nhân vào F và D_lead. **"Hoàn tác"** = `resetAiCoefs()` → ×1.00.

UI bảng kiến nghị: cột "Tín hiệu sự kiện tác động đến cung cầu" ([params.js:229](file:///D:/PythonProject1/src/js/views/params.js#L229), [params.js:246](file:///D:/PythonProject1/src/js/views/params.js#L246)) và hàm dịch bias `biasPhrase()` ([params.js:179](file:///D:/PythonProject1/src/js/views/params.js#L179)).

**Ví dụ thật** (OTK-060 @ 01/08/2026): `actual 529 / expected 538 → bias 0.98`, `lookAhead 1.34`, `floorCoef 1.32`, `2/5 ô dưới MIN`.

---

## 7. KPI và snapshot ngày

[recordDailySnapshot, simulation.js:7-61](file:///D:/PythonProject1/src/js/simulation.js#L7):

```
giá trị tồn kho   = Σ on_hand · cogs
vốn ứ đọng        = Σ max(0, on_hand − Qmax) · cogs        // chỉ phần VƯỢT MAX
chi phí lưu kho   = giá trị tồn kho · (0.20 / 365)
```
Mỗi ngày lưu `Store.daily[date] = { totalStock, trappedCap, holdingCost, stockByWhSku{on_hand,value,trapped}, … }` và `Store.dailySales[date] = { revenue, lostSalesVal, unitsByWh, byWhSku{sold,lost,demand} }` — ô theo (kho, SKU) cộng dồn đúng bằng tổng toàn mạng lưới.

KPI "Tiết kiệm nhờ chuyển kho" ([dashboard.js](file:///D:/PythonProject1/src/js/views/dashboard.js)): cộng `savingVsRfq` **chỉ** cho lệnh `kind = TRANSFER`, đã thoát trạng thái chờ bên đối diện, và `dstWh == kho đang xem`; dòng phụ nêu số lệnh chờ và số tiền toàn mạng lưới để không hiển thị 0 mà không giải thích.

---

## 8. Biểu đồ

- **B — Fill rate theo kho** ([analytics.js:164](file:///D:/PythonProject1/src/js/views/analytics.js#L164)): cộng `sold`/`demand` trong `Store.dailySales[d].byWhSku` theo kho đang xem + bộ lọc SKU; trục `axisLo = max(0, floor((min−4)/5)·5)`, `axisHi = 100`; ô chưa có cầu hiển thị "chưa có cầu" chứ không vẽ 0%.
- **C — Giá trị tồn kho & vốn ứ đọng** ([analytics.js:302](file:///D:/PythonProject1/src/js/views/analytics.js#L302)): chuỗi `value/1e6` và `trapped/1e6` của `Store.daily[d].stockByWhSku[activeWh]`, đơn vị "tr" (triệu đ).
- Đường dự báo 12 tuần: `SMA4(h.slice(idx−4, idx)) × Sm[idx]` ([analytics.js:69-71](file:///D:/PythonProject1/src/js/views/analytics.js#L69)) — cùng luật với engine.

---

## 9. Nghiệm thu

`runSelfTests()` — 15 tiêu chí, kỳ vọng "ĐẠT 15/15" ([modals.js:608-918](file:///D:/PythonProject1/src/js/ui/modals.js#L608)):

1 Hệ số mùa vụ Sm · 2 Công thức ROP/Qmax/SS · 3 Vòng đời createTransfer bảo toàn tồn · 4 Nhất quán getStatus trên 55 ô · 5 Badge chuông · 6 Triệt tiêu PO · 7 Ràng buộc cứng điều chuyển · 8 RFQ không trừ tồn trước ký kết · 9 Đề xuất TRANSFER khả thi · 10 Bản ghi đề xuất đủ SKU/kho/số lượng · 11 Cước ≤ 80% biên LN · 12 Tồn kho không âm · 13 Khớp `<th>`/`<td>` · 14 Toàn vẹn CSS · 15 Guardrail hệ số AI.

Python: `tests/sim_test.py`, `test_phase_b.py` (6/6), `test_phase_c.py` (6/6), `test_phase_d.py` (5/5), `test_phase_3.py` (5/5).

---

## 10. Giới hạn cần nói thẳng khi bị hỏi

- **12 tuần lịch sử lúc 01/08 là dữ liệu nền sinh bằng RNG**, không phải log bán thật ⇒ bias 4 tuần luôn xấp xỉ 1.00 (98–102%). Tín hiệu bias chỉ bắt đầu có nghĩa từ tuần mô phỏng thứ 5 (≈ 05/09/2026), khi `Store.history` chứa tuần bán thật.
- `aiCoef` lưu theo **SKU** (`Store.aiCoefs.items[sku]`), không theo ô SKU×kho ⇒ duyệt một kiến nghị là cả 5 kho cùng đổi hệ số, dù lookahead tính riêng từng kho.
- `eventMult` trong công thức gốc chỉ nhìn sự kiện **đang diễn ra**; sự kiện tương lai chỉ vào được MIN/MAX sau khi bấm "Áp dụng vào Min/Max". Đây là lựa chọn thiết kế (giữ bản gốc tất định để đối soát), không phải thiếu sót.
- Gemini key chỉ nằm server-side (`.env`, đã gitignore); `dist/sennova_ims.html` **không** chứa key — CI chặn bằng `! grep -q "AIza" dist/sennova_ims.html`.
