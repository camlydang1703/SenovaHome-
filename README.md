# 🏗️ SenNova Home IMS — Hệ thống Quản trị & Điều phối Tồn kho Đa kho Động

> **Đồ án môn học:** Hệ thống Thông tin Quản lý (Management Information Systems — `261BIM501302`)  
> **Đơn vị:** Trường Đại học Kinh tế - Luật, ĐHQG-HCM (UEL) — Khoa Hệ thống Thông tin  
> **Giảng viên hướng dẫn:** TS. Lê Thị Kim Hiền  
> **Nhóm thực hiện:** Nhóm 6 (Lớp K25406H)

---

## 📌 1. Tổng quan Dự án

**SenNova Home Inventory Management System (IMS)** là hệ thống hỗ trợ ra quyết định (DSS) quản trị và điều phối tồn kho đa kho động, được xây dựng dựa trên sự kế thừa mô hình vận hành, chuỗi giá trị và kiến trúc dữ liệu cốt lõi của **Tập đoàn Hoa Sen (Hoa Sen Group — HSG)**.

Trong thực tế vận hành mạng lưới phân phối vật liệu xây dựng & trang trí nội thất quy mô lớn, việc sử dụng các ngưỡng tồn kho tĩnh (`Min/Max` cố định) trên ERP truyền thống dễ dẫn đến tình trạng **mất cân bằng cung – cầu cục bộ**: kho khu vực chịu thiên tai hoặc vào mùa cao điểm xây dựng thì đứt hàng (Stockout), trong khi kho khác lại dư thừa gây ứ đọng vốn lưu động. **SenNova Home IMS** giải quyết bài toán này bằng cơ chế tự động cập nhật định mức tồn kho động theo thời gian thực, kết hợp phân tích chi phí biên và trợ lý AI để đề xuất phương án **điều chuyển nội bộ giữa 5 kho vùng** hoặc **đặt mua mới từ nhà cung cấp (RFQ)**.

---

## 🗺️ 2. Mạng lưới 5 Kho Vùng & Quy mô Dữ liệu Mô phỏng

Hệ thống vận hành trên bộ dữ liệu mô phỏng gồm **11 mã sản phẩm (SKU)** thuộc 5 nhóm ngành hàng chủ lực (Tôn lạnh/Tôn mạ, Ống thép mạ kẽm, Ống nhựa PPR, Gạch men/Gạch trang trí, Sơn & Thiết bị vệ sinh), **15 nhà cung cấp**, **20 tuyến vận chuyển nội bộ** và **86 sự kiện chuỗi cung ứng** diễn ra từ `01/08/2026` đến `27/10/2026`.

| Mã kho | Tên kho vùng | Vai trò trong mạng lưới | Tỷ trọng nhu cầu |
| :--- | :--- | :--- | :---: |
| **HCM** | Kho TP. Hồ Chí Minh | Tổng kho trung tâm khu vực kinh tế trọng điểm phía Nam | **35%** |
| **HN** | Kho Hà Nội | Trung tâm phân phối chính cho Hà Nội và các tỉnh phía Bắc | **30%** |
| **BD** | Kho Bình Dương | Kho vệ tinh chiến lược giảm tải cho HCM, tối ưu vận chuyển KCN | **15%** |
| **DN** | Kho Đà Nẵng | Mắt xích trung chuyển giữ ổn định nguồn cung khu vực miền Trung | **12%** |
| **HG** | Kho Hà Giang | Điểm tựa phục vụ vùng núi phía Bắc (tuyến vận chuyển phức tạp, lead time dài) | **8%** |

---

## ⚙️ 3. Tính năng & Thuật toán Cốt lõi

* **Dự báo nhu cầu & Định mức Min/Max động:** Áp dụng phân rã chuỗi thời gian (khử yếu tố mùa vụ $S_m$), trung bình trượt 4 tuần ($D_{\text{SMA4}}$) và tồn kho an toàn ($SS = z \cdot \sigma \cdot \sqrt{L}$ với mức cam kết dịch vụ SLA 95%, $z = 1.65$) để tự động tính lại điểm đặt hàng lại (**ROP**) và trần tồn kho (**$Q_{\max}$**) mỗi ngày.
* **Cảnh báo sớm 7 ngày (7-Day Lookahead):** Tính toán số ngày cung ứng còn lại ($DOS$) dựa trên tồn kho khả dụng ($I_{\text{effective}} = \text{On-hand} + \text{In-transit} - \text{Committed}$) để cảnh báo nguy cơ thiếu hàng trước 7 ngày.
* **So sánh chi phí biên (Điều chuyển nội bộ vs. Đặt mua mới RFQ):** Tự động đối chiếu cước vận tải, chi phí vốn trên đường đi, chi phí cơ hội mất đơn hàng (Stockout) và lợi ích giải phóng mặt bằng kho để đề xuất phương án tối ưu kinh tế nhất, đồng thời bảo vệ mức tồn kho an toàn ($T_{\text{safe}}$) của kho xuất.
* **Xử lý tồn kho vượt trần ($> Q_{\max}$):** Tự động xếp hạng các kho đang thiếu hàng để điều chuyển san tải (**Phương án 2A**) hoặc kích hoạt chiến dịch Flash Sale 7 ngày giải phóng vốn ứ đọng (**Phương án 2B**).
* **Trợ lý AI phân tích ngữ cảnh (Google Gemini API):** Đánh giá tác động của thời tiết, mùa vụ, tắc nghẽn cảng hoặc biến động giá để đề xuất hệ số điều chỉnh nhu cầu trong biên độ an toàn `[0.80 – 1.50]` kèm giải trình minh bạch (hỗ trợ tự động chuyển sang chế độ `OFFLINE` tính toán tất định nếu không cấu hình API key).
* **Nhật ký kiểm toán bất biến (Append-only Ledger):** Toàn bộ giao dịch được ghi nhận nối tiếp vào `data/ledger.csv` giúp truy vết đầy đủ và khôi phục trạng thái hệ thống chính xác.

---

## 🖥️ 4. Giao diện Chức năng (7 Phân hệ)

1. **Dashboard Điều hành:** Thẻ KPI tổng quan, cảnh báo sự kiện chuỗi cung ứng sắp tới, hàng đợi đề xuất điều phối và hàng đợi xuất chuyển kho.
2. **Ma trận Tồn kho (5 Kho × 11 SKU):** Theo dõi trực quan trạng thái từng ô kho (`Dưới MIN`, `An toàn`, `Vượt MAX`), tồn vật lý, hàng đang về và hàng giữ chỗ.
3. **Lệnh Chuyển kho (STO):** Quản lý phiếu điều chuyển nội bộ tự động và tạo lệnh điều chuyển thủ công có kiểm tra điều kiện an toàn.
4. **Yêu cầu Báo giá (RFQ):** Theo dõi tiến độ gửi báo giá tới 15 nhà cung cấp và tự động đánh dấu quá hạn.
5. **Nhập / Xuất kho nhanh:** Ghi nhận các biến động kho phát sinh đột xuất và kiểm kê bù trừ trong ngày.
6. **Tham số & Công thức AI:** Minh họa từng bước công thức tính toán cho 55 ô SKU–Kho (loại bỏ tính chất "hộp đen") và bảng điều khiển hệ số AI.
7. **Báo cáo Phân tích:** Biểu đồ so sánh Dự báo vs. Tiêu thụ thực tế, Tỷ lệ đáp ứng dịch vụ (Service Level %) theo kho và Diễn biến vốn ứ đọng vượt MAX.

---

## 📂 5. Cấu trúc Thư mục Dự án

```text
├── data/                     # Cơ sở dữ liệu CSV (Single Source of Truth)
│   ├── products_master.csv   # Danh mục 11 SKU, giá vốn, giá bán, nhu cầu cơ sở
│   ├── suppliers_master.csv  # Danh sách 15 nhà cung cấp và lead time
│   ├── warehouses_master.csv # Cấu hình 5 kho vùng và tỷ trọng nhu cầu
│   ├── routes.csv            # 20 tuyến vận chuyển nội bộ và cước phí
│   ├── seasonal_parameters.csv # Chỉ số mùa vụ 12 tháng (0.60 - 1.25)
│   ├── inventory_opening.csv # Tồn kho đầu kỳ (55 ô SKU x Kho)
│   ├── events.csv            # 86 sự kiện mô phỏng tác động cung - cầu
│   └── ledger.csv            # Nhật ký giao dịch append-only & audit trail
├── src/                      # Mã nguồn giao diện và các module thuật toán JS
├── tests/                    # Bộ kiểm thử logic tính toán
├── build.py                  # Script đóng gói dữ liệu CSV & UI thành file HTML độc lập
├── server.py                 # Local backend server (Python http.server) xử lý Ledger & Gemini API
├── sennova_ims_v3.html       # Phiên bản ứng dụng web đã đóng gói
└── MIS - Build Firm & Demo.docx # Tài liệu đặc tả và kịch bản vận hành
