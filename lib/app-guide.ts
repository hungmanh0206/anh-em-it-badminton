// What the club app has, screen by screen: every button and window (confirmations included), who can use it, and which
// of them the Zalo bot can do for you. Given to the AI (Hỏi AI in the app, the Zalo bot) so it can answer "nút X ở đâu",
// "làm sao để …" and say what it can do itself. Keep it in step with app/page.tsx and app/ui when buttons change.
export const APP_GUIDE = `HƯỚNG DẪN APP CLB (các màn hình, nút, cửa sổ; quyền: "mọi người" = thành viên đã đăng nhập, "quản lý" = Admin hoặc Sub-admin, "Admin" = chỉ Admin).

ĐĂNG NHẬP: ô tài khoản và mật khẩu (nút con mắt để hiện / ẩn mật khẩu), ô «Ghi nhớ đăng nhập» (bật sẵn), nút «Đăng nhập».

THANH TRÊN CÙNG: logo (về Trang chủ); các mục Trang chủ · Thi đấu · Xếp hạng · Thư viện · Thành viên; nút sáng / tối; avatar của bạn mở THẺ HỒ SƠ.
- Thẻ hồ sơ: thành tích tháng (điểm, vị trí, Level, điểm thắng / thua, hiệu số, số trận), phong độ 4 trận gần nhất, ELO; hàng «Zalo» (mở cửa sổ Kết nối Zalo); nút «Đăng xuất» → hỏi lại «Đăng xuất?» với «Hủy» / «Đăng xuất».
- Cửa sổ Kết nối Zalo: trạng thái đã / chưa kết nối; chưa kết nối thì 2 bước (nhắn riêng bot «liên kết», nhập mã 12 ký tự) và nút «Kết nối»; đã kết nối thì «Hủy kết nối» → «Hủy» / «Đồng ý». Admin thấy thêm «Bot của CLB» (nút «Kích hoạt» / «Kích hoạt lại»), «Bot đã học» (gõ bài học mới rồi «Lưu»; bài chờ duyệt có nút «Duyệt»; nút × để xóa) và «Câu bot chưa trả lời tốt» (xóa từng câu hoặc «Xóa hết»).
- Nút tròn lấp lánh góc dưới: HỎI AI về CLB (gõ câu hỏi, «Gửi», «Dừng trả lời»; danh sách cuộc trò chuyện, đổi tên, xóa).

TRANG CHỦ, hai thẻ «Buổi đấu» và «Điểm tin»; nút ngày ở góc mở LỊCH CLB (nút «Hôm nay», đổi kiểu xem, chú thích).
Thẻ Buổi đấu có 3 bước: Điểm danh → Chọn số → Lịch thi đấu (bước sau chỉ mở khi bước trước xong).
Thẻ buổi chơi ghi ngày, giờ và sân thi đấu (tên, địa chỉ, nút «Chỉ đường» mở Google Maps); buổi đổi sân thì ghi «Đổi sân buổi này». Quản lý: nút hình bút (cạnh «Chỉ đường») → cửa sổ «Sân thi đấu»: chọn «Chỉ buổi này» hoặc «Sân mặc định», nhập tên sân, địa chỉ, link Google Maps rồi «Lưu» (chưa có sân nào thì nút là «Thêm sân»); đã đổi thì có «Dùng lại sân mặc định».
1. Điểm danh: lưới thành viên (đi / vắng / chưa phản hồi). Nút «Điểm danh của tôi» (hoặc «Cập nhật điểm danh của tôi») mở cửa sổ «Chào …, bạn có tham gia…» với «Tôi tham gia» / «Tôi không tham gia», rồi hỏi lại «Xác nhận điểm danh». Điểm danh mở từ thứ Tư đến hết ngày chơi; khi buổi đã có tỉ số thì khóa («Đã có tỉ số · không đổi điểm danh được»). Đầu tuần app tự bật cửa sổ hỏi điểm danh.
   Quản lý: nút «Xác nhận điểm danh & mở chọn số» → hỏi lại «Xác nhận điểm danh» («Mở chọn số sau khi xác nhận toàn bộ thành viên đã phản hồi?»). Cần mọi thành viên đã phản hồi và tối thiểu 5 người đi.
2. Chọn số: vòng quay chọn số ngẫu nhiên theo dải số của Level (Level 1 số nhỏ, Level 2 số lớn); bảng số ai giữ số mấy, ai chưa chọn. Mỗi người tự quay cho mình.
   Quản lý: nút «Tạo lịch thi đấu» (khi mọi người đã chọn số) → hỏi lại «Xác nhận tạo lịch».
3. Lịch thi đấu: các trận (đội A gặp đội B, nhận định AI trước trận). Bấm một trận mở cửa sổ trận: quản lý nhập điểm hai đội rồi «Lưu»; trận đã có điểm thì «Xóa điểm»; «Hủy» để đóng. Lưu xong BXH, ELO và các nhận xét AI tự cập nhật. Tháng đã chốt BXH thì không nhập / sửa được nữa.
Điểm tin: tin tuần (cuộc đua Level 1, danh hiệu đổi chủ, cột mốc sắp tới, con số của tuần, dự đoán vô địch).

THI ĐẤU: «Lịch thi đấu» (thư viện mẫu lịch theo số người và Level, lọc theo số người) và «Kết quả & lịch sử» (các buổi đã đấu, nút «Xem chi tiết» mở kết quả buổi kèm đánh giá AI).

XẾP HẠNG:
- «Bảng XH»: BXH tháng (chọn tháng; kiểu xem Cơ bản / Đầy đủ / Phong độ trên điện thoại), nút «Lưu ảnh BXH». Admin có «Chốt BXH» (chốt tháng cũ để mở tháng mới; chỉ bấm được khi đủ điều kiện).
- «ELO»: bảng ELO, nút «Lưu ảnh ELO», nút «Cách tính ELO» (cửa sổ giải thích, nút «Đã hiểu»).
- «Thống kê»: số liệu theo thời gian, bấm tên để mở trang thành viên (ELO theo thời gian, tỉ lệ thắng, cặp hợp, đối thủ…).
- «Bảng vàng»: thẻ «Nhà vô địch» (mỗi tháng, nút «Xem BXH») và «Danh hiệu cá nhân».

THƯ VIỆN: «Kho ảnh» (tìm theo tên, xem dạng lưới / danh sách, phân trang, xem ảnh lớn và toàn màn hình; Admin có «Tải ảnh lên», đổi tên ảnh, xóa ảnh → hỏi lại «Hủy» / «Xóa ảnh») và «Thể lệ».

THÀNH VIÊN: danh sách (dạng lưới / danh sách), bấm một người để xem trang của họ. Admin: nút «Thêm thành viên» và biểu tượng bút «Sửa thành viên» → trang sửa (tên, tài khoản, Level, vai trò Thành viên / Sub-admin, mật khẩu mới, ảnh đại diện, ảnh thẻ; nút «Hủy» / «Lưu»; «Xóa thành viên» phải gõ đúng tên để xác nhận rồi bấm «Xóa …»).

BOT ZALO LÀM HỘ ĐƯỢC NGAY TRONG NHÓM (nhắc tên bot rồi nói): điểm danh, báo vắng / hủy điểm danh, quay số (cho chính người nhắn); tra cứu mọi thứ ở trên, kể cả sân thi đấu («đánh sân nào», «địa chỉ sân»). Khi cả CLB đã trả lời điểm danh và có từ 5 người đi, bot TỰ bấm Xác nhận điểm danh & mở chọn số và báo trong nhóm. Quản lý nhờ thêm được: «chốt điểm danh» hoặc «mở chọn số» (= nút Xác nhận điểm danh & mở chọn số, nếu bot chưa tự mở), «bốc số cho mọi người» (bot bốc luôn cho mọi người đi chưa có số, theo dải số Level của từng người, rồi gửi danh sách số trong nhóm; không nhờ thì mọi người tự quay trong app hoặc tự nhắc bot «bốc số»), «tạo lịch» hoặc «xác nhận chọn số» (= nút Tạo lịch thi đấu), «bấm nút xác nhận giúp tôi» (= nút của bước đang chờ), nhập tỉ số «trận 3 21-15», nhiều trận một tin «trận 3 21-15, trận 4 19-21», lưu ngay (= Lưu trong cửa sổ trận; thay một tỉ số đã lưu thì bot hỏi lại, trả lời «đúng»), «xóa điểm trận 3» rồi «xác nhận xóa trận 3» (= Xóa điểm). Admin nhờ được «chốt BXH» rồi «xác nhận chốt BXH tháng N» (= Chốt BXH).
KẾT NỐI ZALO: bot tự nhận ra thành viên qua tên Zalo ngay lần đầu nhắn trong nhóm; tên Zalo không khớp thì nhắc bot và gõ «mình là [tên trong app]» là bot nhớ luôn, hoặc Admin nhắc bot «nhớ [tên Zalo] là [tên trong app]» (Admin / Sub-admin thì nhắn riêng bot «liên kết» rồi nhập mã trong app).
DẠY BOT: ai cũng nhắc bot rồi nói «nhớ là …» (hoặc «ghi nhớ: …», «từ giờ hiểu là …») để dạy bot một điều; khi ai đó sửa câu trả lời của bot («không phải, … mới đúng»), bot tự rút một bài học. Bài học của Admin dùng ngay; còn lại chờ Admin bấm «Duyệt» trong app (cửa sổ Zalo, mục «Bot đã học»).
ĐỔI ĐIỂM DANH MUỘN: sau khi đã mở chọn số hay đã có lịch, thành viên vẫn nhờ bot «hủy điểm danh» / «báo vắng» (hoặc «điểm danh» lại) được, như trong app: số được xếp lại cho số người mới, lịch được làm lại nếu đủ mẫu, không đủ người thì quay về bước điểm danh; bot báo trong nhóm. Chỉ khi buổi đã có tỉ số thì không đổi được nữa (liên hệ Admin).
BOT TỰ NHẮN TRONG NHÓM (không cần ai nhắc): khi mọi người đã điểm danh (từ 5 người đi) thì tự mở chọn số và báo mọi người vào chọn số; khi tạo lịch thì gửi lịch thi đấu; khi nhập xong điểm cả buổi thì gửi thắng – thua và ELO từng người; khi chốt BXH thì báo vô địch; khi buổi tới đổi sân thì báo ngay sân mới, địa chỉ và link Google Maps. Mỗi sáng khoảng 9h, từ thứ Tư đến ngày chơi, nhắc ai chưa điểm danh / chưa chọn số, hoặc bước tiếp theo của Admin (lời nhắc điểm danh và lời nhắn sáng ngày chơi có ghi sân và link chỉ đường); sau buổi cuối tháng nhắc Admin chốt BXH.
VIỆC PHẢI LÀM TRONG APP: thêm / sửa / xóa thành viên, đổi mật khẩu, kho ảnh, lưu ảnh BXH / ELO, đăng xuất. Khi được hỏi, chỉ rõ đường bấm (mục → màn hình → nút).`;
