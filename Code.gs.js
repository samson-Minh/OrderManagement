// Code.gs

// ================== CẤU HÌNH ==================
// Phiên bản code. PHẢI giống APP_VERSION trong JavaScript.html và <meta name="app-version"> trong Index.html.
// Lệch nhau = chưa dán đủ / chưa deploy bản mới -> màn hình báo đỏ ngay khi mở app.
const APP_VERSION = '2026-12-08.5';

const CFG = {
  PRINT_VEHICLES: ['XE_KHACH'],           // Loại xe cần in phiếu xuất hàng + giao người kiểm hàng
  // false = người kiểm TỰ CHỌN đơn trong danh sách chờ ở màn Kiểm Hàng (không tự giao, không email khi in phiếu).
  // true  = hệ thống tự giao đơn chờ cho người kiểm rảnh (cách cũ).
  AUTO_DISPATCH: false,
  ST_NEW_XE_NHA: 'Chờ Điều Phối',
  ST_NEW_XE_KHACH: 'Chờ IN Phiếu Xuất Hàng',
  ST_WAIT_LOAD: 'Chờ Xếp Hàng Lên Xe',
  ST_LOADING: 'Đang Lên Hàng',
  ST_LOADING_DONE: 'Bốc Xếp Xong',
  ST_DONE: 'Đã In Hóa Đơn',
  ST_CANCEL: 'Hủy',
  CHK_AVAILABLE: 'Available',
  CHK_OFF: 'Off',
  ORDER_DAYS: 30,                         // Báo Cáo: đơn đã đóng (Đã In Hóa Đơn / Hủy) cũ hơn số ngày này không tải (bật "Hiện cả đơn cũ" để xem)
  DEFAULT_COMPANY: 'Cơ Sở Phích Đạt'           // Hoặc thêm dòng [Company | Tên công ty] vào sheet Settings
};

// Cột sheet Orders (1-based). K, L, M là cột MỚI.
const OC = {
  ID: 1, CREATED: 2, CUSTOMER: 3, VEHICLE: 4, ADDRESS: 5, DELIV_DATE: 6, REMARKS: 7,
  STATUS: 8, UPDATED: 9, UPDATED_BY: 10,
  DAILY_NO: 11,     // K: Số thứ tự trong ngày
  CHECKER: 12,      // L: Email người kiểm hàng
  PRINT_COUNT: 13,  // M: Số lần in phiếu
  CREW_UP: 14,      // N: Bốc xếp lên (danh sách của lần in / in lại gần nhất)
  CREW_DOWN: 15,    // O: Bốc xếp xuống (danh sách của lần in / in lại gần nhất)
  TRIP: 16,         // P: Mã chuyến xe (ghép đơn XE_NHA...), trống = chưa ghép
  DRIVER: 17,       // Q: Tài xế của chuyến (đồng bộ khi Lưu chuyến)
  TRUCK: 18,        // R: Xe / biển số của chuyến (đồng bộ khi Lưu chuyến)
  // GIÁ — server tính và ghi lúc tạo đơn + lúc lưu sửa đơn (cho phần mềm tính tiền đọc)
  CUST_CODE: 19,    // S: Mã khách hàng
  REGION: 20,       // T: Khu vực (MA_KV) dùng để tính giá
  TOTAL_QTY: 21,    // U: Tổng số bao của đơn (quyết định bậc giá)
  TOTAL_GIFT: 22,   // V: Tổng bao tặng
  TOTAL_AMOUNT: 23  // W: Tổng tiền (VND). Trống = không tính được giá (khách chưa có khu vực...)
};
const ORDER_COLS = 23;
const ORDER_PRICE_HEADERS = ['Mã KH', 'Khu Vực', 'Tổng Số Bao', 'Bao Tặng', 'Tổng Tiền'];

// Sheet Products: A Mã | B Tên | C Mô tả | D ĐVT | E Kg/ĐVT
const PRODUCT_COLS = 5;
// Sheet Order_Items: A Mã đơn | B Mã SP | C Tên SP | D Số lượng | E Kg/ĐVT (chụp lại lúc tạo đơn)
//                   | F Đã Kiểm (email người kiểm đã đánh dấu dòng hàng này, trống = chưa kiểm)
//                   | G Đơn Giá | H Thành Tiền | I Bao Tặng   (server tính lúc tạo đơn / lưu sửa đơn; trống = không có giá)
const ITEM_COLS = 9;
const IC_CHECKED = 6;
const IC_PRICE = 7;
const ITEM_PRICE_HEADERS = ['Đơn Giá', 'Thành Tiền', 'Bao Tặng'];

/** Sheet Order_Items, bảo đảm đủ cột (sheet cũ chỉ có 5 cột) */
function itemsSheet_() {
  const sh = ss_().getSheetByName('Order_Items');
  ensureCols_(sh, ITEM_COLS);
  return sh;
}

// Sheet Checkers: A Email | B Tên | C Trạng Thái (Available/Off) | D Đơn Đang Giữ | E Lần Nhận Cuối
const CHECKER_SHEET = 'Checkers';

// Sheet BocXep: A Loại xe | B Nhóm (Lên/Xuống) | C Tên   (danh sách bốc xếp đang phân cho từng loại xe)
const CREW_SHEET = 'BocXep';
const CREW_UP = 'Lên';
const CREW_DOWN = 'Xuống';
// Sheet NhanVienBocXep: A Tên | B Ghi chú   (danh sách nhân viên để chọn)
const CREW_STAFF_SHEET = 'NhanVienBocXep';

// Sheet ChuyenXe: A Mã Chuyến | B Ngày Tạo | C Tài Xế | D Xe | E Bốc Xếp Lên | F Bốc Xếp Xuống | G Ghi Chú
//                 | H Cập Nhật | I Người Cập Nhật | J Số Lần In (phiếu xuất hàng gộp của chuyến)
const TRIP_SHEET = 'ChuyenXe';
const TC = { ID: 1, CREATED: 2, DRIVER: 3, TRUCK: 4, CREW_UP: 5, CREW_DOWN: 6, NOTE: 7, UPDATED: 8, UPDATED_BY: 9, PRINT_COUNT: 10 };
const TRIP_COLS = 10;
const TRIP_HEADERS = ['Mã Chuyến', 'Ngày Tạo', 'Tài Xế', 'Xe', 'Bốc Xếp Lên', 'Bốc Xếp Xuống', 'Ghi Chú', 'Cập Nhật', 'Người Cập Nhật', 'Số Lần In'];
// Sheet Customers: A Tên khách | B Mã khách | C SĐT | D Địa chỉ | ... | H Khu Vực (MA_KV, vd KV1 / NOIO / TV)
const CUST_COLS = 8;
const CUST_CODE_COL = 2;
const CUST_REGION_COL = 8;        // H
// Sheet KhuVuc: A MA_KV | B TEN_KV | C CAC_MOC_SO_LUONG
const REGION_SHEET = 'KhuVuc';
const REGION_HEADERS = ['MA_KV', 'TEN_KV', 'CAC_MOC_SO_LUONG'];
// Sheet BangGia: A MA_GIA | B MA_KV | C MA_SP | D MOC_SL | E SL_TU | F SL_DEN | G DON_GIA | H CHINH_SACH | I MUA_X_BAO | J TANG_Y_BAO
// MA_SP phải trùng Mã sản phẩm (cột A sheet Products). Bậc giá chọn theo TỔNG số bao của đơn: SL_TU <= tổng <= SL_DEN.
const PRICE_SHEET = 'BangGia';
const PRICE_HEADERS = ['MA_GIA', 'MA_KV', 'MA_SP', 'MOC_SL', 'SL_TU', 'SL_DEN', 'DON_GIA', 'CHINH_SACH', 'MUA_X_BAO', 'TANG_Y_BAO'];
// Sheet TaiXe: A Tên | B SĐT | C Ghi chú
const DRIVER_SHEET = 'TaiXe';
// Sheet Xe: A Biển số | B Tải trọng (kg) | C Ghi chú
const TRUCK_SHEET = 'Xe';

// ================== 1. WEB APP ==================
function doGet(e) {
  const allowed = ['dashboard', 'placeOrder', 'updateStatus', 'checker', 'crew', 'productKg'];
  const v = e && e.parameter && e.parameter.view;
  const t = HtmlService.createTemplateFromFile('Index');
  t.initialView = allowed.indexOf(v) > -1 ? v : 'dashboard';
  return t.evaluate()
    .setTitle('Order Management System')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

// ================== 2. TIỆN ÍCH ==================
function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function currentUser_() {
  return (Session.getActiveUser().getEmail() || '').trim().toLowerCase();
}

function sameEmail_(a, b) {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase() && !!a;
}

/** Admin = các dòng [Admin | email] trong sheet Settings */
function isAdmin_(email) {
  const e = String(email || currentUser_()).trim().toLowerCase();
  if (!e) return false;
  const sh = ss_().getSheetByName('Settings');
  if (sh.getLastRow() < 2) return false;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .some(r => String(r[0]).trim() === 'Admin' && String(r[1]).trim().toLowerCase() === e);
}

function requireAdmin_() {
  if (!isAdmin_()) throw new Error('Chỉ Admin mới được thực hiện thao tác này');
}

function isPrintVehicle_(v) {
  return CFG.PRINT_VEHICLES.indexOf(String(v || '').trim().toUpperCase()) > -1;
}

/** Số kg: chấp nhận số hoặc chuỗi "2,5" / "2.5". Trả về null nếu trống / không hợp lệ */
function parseKg_(v) {
  if (typeof v === 'number') return isFinite(v) && v >= 0 ? v : null;
  const s = String(v == null ? '' : v).trim().replace(',', '.');
  if (!s) return null;
  const n = Number(s);
  return isFinite(n) && n >= 0 ? n : null;
}

/** 1234.5 -> "1.234,5" (kiểu Việt Nam, tối đa 2 số lẻ) — giống fmtKg() trên phiếu in */
function fmtKg_(v) {
  const n = Math.round((Number(v) || 0) * 100) / 100;
  const [i, d] = String(Math.abs(n)).split('.');
  return (n < 0 ? '-' : '') + i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? ',' + d : '');
}

/** ISO / Date -> dd/MM/yyyy theo múi giờ script */
function fmtDateVN_(v) {
  const d = v instanceof Date ? v : new Date(v);
  return isNaN(d) ? String(v || '') : Utilities.formatDate(d, Session.getScriptTimeZone(), 'dd/MM/yyyy');
}

/** Bảo đảm sheet có ít nhất n cột (đọc/ghi vượt số cột thực có sẽ lỗi) */
function ensureCols_(sh, n) {
  if (sh && sh.getMaxColumns() < n) sh.insertColumnsAfter(sh.getMaxColumns(), n - sh.getMaxColumns());
}

/** Map mã SP -> {unit, kg} từ sheet Products */
function productMap_() {
  const sh = ss_().getSheetByName('Products');
  const map = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, PRODUCT_COLS).getValues().forEach(p => {
      if (p[0] !== '') map[String(p[0]).trim()] = { unit: p[3], kg: parseKg_(p[4]) };
    });
  }
  return map;
}

function toIso(v) {
  return v instanceof Date ? v.toISOString() : String(v || '');
}

function escHtml_(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function findOrderRow_(sheet, orderId) {
  if (sheet.getLastRow() < 2) return 0;
  const cell = sheet.getRange(2, 1, sheet.getLastRow() - 1, 1)
    .createTextFinder(String(orderId)).matchEntireCell(true).findNext();
  return cell ? cell.getRow() : 0;
}

function getCompanyName_() {
  const sh = ss_().getSheetByName('Settings');
  if (sh.getLastRow() < 2) return CFG.DEFAULT_COMPANY;
  const r = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().find(x => x[0] === 'Company');
  return r ? r[1] : CFG.DEFAULT_COMPANY;
}

/** Email chờ gửi: được xếp hàng khi đang giữ lock, gửi SAU khi nhả lock (gửi mail chậm, vài giây/mail) */
let pendingMails_ = [];

/** Chạy fn trong ScriptLock, trả về {success:false,error} nếu lỗi */
function withLock_(fn) {
  const lock = LockService.getScriptLock();
  let result;
  try {
    if (!lock.tryLock(30000)) {
      return { success: false, error: 'Hệ thống đang bận xử lý thao tác khác, vui lòng thử lại sau vài giây.' };
    }
    result = fn();
  } catch (e) {
    result = { success: false, error: e.message || e.toString() };
  } finally {
    lock.releaseLock();
  }
  sendPendingMails_(); // dữ liệu đã ghi xong -> gửi mail ngoài lock, không làm người khác phải chờ
  return result;
}

function sendPendingMails_() {
  const list = pendingMails_;
  pendingMails_ = [];
  list.forEach(m => m.tripId ? sendTripCheckerEmail_(m.checker, m.tripId, m.note) : sendCheckerEmail_(m.checker, m.orderId, m.note));
}

/**
 * Hiển thị STT kèm chữ loại xe để không nhầm giữa 2 dãy số: XE_KHACH -> "K-3" (nền vàng), XE_NHA -> "N-3" (nền trắng).
 * Giữ giống STT_STYLE trong JavaScript.html. Loại xe khác: chỉ hiện số.
 */
const STT_STYLE = {
  XE_KHACH: { prefix: 'K', bg: '#ffc107' },
  XE_NHA: { prefix: 'N', bg: '#ffffff' }
};
function sttText_(vehicle, no) {
  if (no === '' || no == null) return '';
  const s = STT_STYLE[vehKey_(vehicle)];
  return s ? s.prefix + '-' + no : String(no);
}
/** STT dạng ô màu cho email */
function sttHtml_(vehicle, no) {
  const s = STT_STYLE[vehKey_(vehicle)];
  return `<b style="display:inline-block;padding:1px 8px;border:1px solid #212529;border-radius:6px;` +
    `background:${s ? s.bg : '#212529'};color:${s ? '#000' : '#fff'}">${escHtml_(sttText_(vehicle, no))}</b>`;
}

/**
 * STT trong ngày, đánh RIÊNG cho từng loại xe (XE_KHACH 1, 2, 3...; XE_NHA 1, 2, 3...),
 * tự reset về 1 khi sang ngày mới (theo múi giờ của script). Gọi khi đang giữ lock.
 * Bộ đếm lưu ở Script Properties DAILY_NO_DATE_<LOẠI XE> / DAILY_NO_VAL_<LOẠI XE>.
 * Lấy max với STT lớn nhất hôm nay của loại xe đó trên sheet Orders -> không trùng số
 * (vd ngày chuyển từ bộ đếm chung sang bộ đếm riêng, hoặc Script Properties bị xóa).
 */
function nextDailyNo_(vehicle) {
  const tz = Session.getScriptTimeZone();
  const today = Utilities.formatDate(new Date(), tz, 'yyyyMMdd');
  const veh = vehKey_(vehicle) || 'KHAC';
  const kDate = 'DAILY_NO_DATE_' + veh, kVal = 'DAILY_NO_VAL_' + veh;
  const props = PropertiesService.getScriptProperties();
  const fromProps = props.getProperty(kDate) === today ? Number(props.getProperty(kVal) || 0) : 0;

  let fromSheet = 0;
  const sh = ss_().getSheetByName('Orders');
  const n = sh.getLastRow() - 1;
  if (n > 0) {
    // Chỉ đọc 200 dòng cuối: đơn hôm nay nằm cuối sheet (appendRow)
    const start = Math.max(2, sh.getLastRow() - 199);
    sh.getRange(start, 1, sh.getLastRow() - start + 1, OC.DAILY_NO).getValues().forEach(r => {
      const created = r[OC.CREATED - 1];
      if (!(created instanceof Date) || Utilities.formatDate(created, tz, 'yyyyMMdd') !== today) return;
      if (vehKey_(r[OC.VEHICLE - 1]) !== veh) return;
      fromSheet = Math.max(fromSheet, Number(r[OC.DAILY_NO - 1]) || 0);
    });
  }

  const next = Math.max(fromProps, fromSheet) + 1;
  props.setProperties({ [kDate]: today, [kVal]: String(next) });
  return next;
}

// ================== 3. DỮ LIỆU KHỞI TẠO ==================
/** Sheet Customers: A Tên khách | B Mã khách | C SĐT | D Địa chỉ | ... | H Khu Vực */
function readCustomers_() {
  const sh = ss_().getSheetByName('Customers');
  ensureCols_(sh, CUST_COLS);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, CUST_COLS).getValues()
    .map(c => ({ name: c[0], code: c[1], phone: c[2], address: c[3],
                 region: String(c[CUST_REGION_COL - 1] || '').trim().toUpperCase() }));
}

/**
 * Dữ liệu tính giá cho màn Đặt Hàng: khách hàng + khu vực + bảng giá MỚI NHẤT.
 * Client gọi mỗi lần mở màn Đặt Hàng, để sửa sheet xong không cần F5 web app.
 */
function getOrderFormData() {
  return { customers: readCustomers_(), regions: readRegions_(), prices: readPrices_() };
}

function getInitialData() {
  const ss = ss_();
  ensureCols_(ss.getSheetByName('Orders'), ORDER_COLS);
  itemsSheet_();
  ensureCols_(ss.getSheetByName('Products'), PRODUCT_COLS);

  const prodSheet = ss.getSheetByName('Products');
  const products = prodSheet.getLastRow() > 1 ? prodSheet.getRange(2, 1, prodSheet.getLastRow() - 1, PRODUCT_COLS).getValues() : [];

  const setSheet = ss.getSheetByName('Settings');
  const settingsData = setSheet.getLastRow() > 1 ? setSheet.getRange(2, 1, setSheet.getLastRow() - 1, 2).getValues() : [];

  return {
    customers: readCustomers_(),
    regions: readRegions_(),
    prices: readPrices_(),
    products: products.filter(p => p[0] !== '').map(p => ({ code: p[0], name: p[1], desc: p[2], unit: p[3], kg: parseKg_(p[4]) })),
    vehicles: settingsData.filter(r => r[0] === 'Vehicle').map(r => r[1]),
    statuses: settingsData.filter(r => r[0] === 'Status').map(r => r[1]),
    currentUser: currentUser_(),
    isAdmin: isAdmin_(),
    appVersion: APP_VERSION,
    cfg: {
      printVehicles: CFG.PRINT_VEHICLES,
      autoDispatch: CFG.AUTO_DISPATCH,
      stNewXeNha: CFG.ST_NEW_XE_NHA,
      stNewXeKhach: CFG.ST_NEW_XE_KHACH, stWaitLoad: CFG.ST_WAIT_LOAD, stLoading: CFG.ST_LOADING,
      stDone: CFG.ST_DONE, stCancel: CFG.ST_CANCEL
    }
  };
}

// ================== 4. TẠO ĐƠN ==================
function submitOrder(orderData) {
  return withLock_(() => {
    if (!orderData.items || !orderData.items.length) throw new Error('Đơn hàng chưa có sản phẩm');

    const ss = ss_();
    const ordersSheet = ss.getSheetByName('Orders');
    const itemsSheet = itemsSheet_();
    const user = Session.getActiveUser().getEmail() || 'Unknown User';
    const timestamp = new Date();

    // Order ID
    const lastRow = ordersSheet.getLastRow();
    let newIdNum = 1;
    if (lastRow > 1) {
      const match = ordersSheet.getRange(lastRow, 1).getValue().toString().match(/ORD-(\d+)/);
      if (match) newIdNum = parseInt(match[1], 10) + 1;
    }
    const orderId = 'ORD-' + String(newIdNum).padStart(5, '0');

    // XE_KHACH: chờ in phiếu. Người kiểm hàng chỉ được giao SAU KHI in phiếu (xem printOrder).
    const needPrint = isPrintVehicle_(orderData.vehicleType);
    const dailyNo = nextDailyNo_(orderData.vehicleType);   // STT riêng theo loại xe
    const status = needPrint ? CFG.ST_NEW_XE_KHACH : CFG.ST_NEW_XE_NHA;

    // Giá: server tự tính theo khu vực của khách (sheet Customers cột H) + bảng giá hiện tại
    const cust = findCustomer_(orderData.customerCode, orderData.customerName);
    const pc = calcOrderPrices_(cust ? cust.region : '',
      orderData.items.map(it => ({ code: it.productCode, qty: it.quantity })));
    ensurePriceHeaders_();

    ordersSheet.appendRow([
      orderId, timestamp, orderData.customerName, orderData.vehicleType,
      orderData.deliveryAddress, orderData.deliveryDate, orderData.remarks,
      status, timestamp, user,
      dailyNo, '', 0,                             // Số lần in = 0, tăng khi bấm In Phiếu
      '', '',                                     // Bốc xếp lên / xuống: điền lúc in phiếu lần đầu
      '', '', '',                                 // Chuyến / Tài xế / Xe: điền khi ghép chuyến
      cust ? asText_(cust.code) : '', pc.region, pc.totalQty, pc.gifts, pc.total   // S–W: giá
    ]);

    // Chụp lại kg/ĐVT hiện tại của sản phẩm -> đổi kg sau này không làm sai đơn cũ
    const pm = productMap_();
    const itemRows = orderData.items.map((item, k) => {
      const p = pm[String(item.productCode).trim()];
      const l = pc.lines[k];
      return [orderId, item.productCode, item.productName, item.quantity, p && p.kg != null ? p.kg : '', '',
              l.price, l.amount, l.gift];
    });
    itemsSheet.getRange(itemsSheet.getLastRow() + 1, 1, itemRows.length, ITEM_COLS).setValues(itemRows);

    recordStatusHistory(orderId, 'None', status, `Tạo đơn ${orderData.vehicleType} - STT ${sttText_(orderData.vehicleType, dailyNo)}`);

    return { success: true, orderId, dailyNo, vehicleType: orderData.vehicleType, needPrint,
             total: pc.total, region: pc.region, missingPrice: pc.missing };
  });
}

// ================== 5. IN / IN LẠI PHIẾU ==================
function getOrderItems_(orderId) {
  const sh = itemsSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ITEM_COLS).getValues()
    .filter(r => r[0] === orderId)
    .map(r => ({ code: r[1], name: r[2], qty: r[3], kgPerUnit: parseKg_(r[4]), checkedBy: String(r[IC_CHECKED - 1] || '').trim(),
                 gift: numOrNull_(r[IC_PRICE + 1]) }));   // cột I Bao Tặng (in trên phiếu xuất kho)
}

function readPrintData_(orderId) {
  const ss = ss_();
  const sh = ss.getSheetByName('Orders');
  const r = findOrderRow_(sh, orderId);
  if (!r) throw new Error('Không tìm thấy đơn ' + orderId);
  const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];

  const pm = productMap_();

  const checkerEmail = row[OC.CHECKER - 1];
  const chk = checkerEmail ? findChecker_(checkerEmail) : null;

  const tripId = String(row[OC.TRIP - 1] || '').trim();
  const trip = tripId ? readTrip_(tripId) : null;

  return {
    rowIndex: r,
    data: {
      orderId: orderId,
      companyName: getCompanyName_(),
      dailyNo: row[OC.DAILY_NO - 1],
      createdDate: toIso(row[OC.CREATED - 1]),
      customerName: String(row[OC.CUSTOMER - 1]),
      vehicleType: row[OC.VEHICLE - 1],
      deliveryAddress: row[OC.ADDRESS - 1],
      deliveryDate: toIso(row[OC.DELIV_DATE - 1]),
      remarks: row[OC.REMARKS - 1],
      status: row[OC.STATUS - 1],
      createdBy: row[OC.UPDATED_BY - 1],
      checkerEmail: checkerEmail,
      checkerName: chk ? chk.name : '',
      printCount: Number(row[OC.PRINT_COUNT - 1] || 0),
      crewUp: String(row[OC.CREW_UP - 1] || ''),
      crewDown: String(row[OC.CREW_DOWN - 1] || ''),
      tripId: trip ? tripId : '',
      driver: trip ? trip.driver : '',
      truck: trip ? trip.truck : '',
      tripCrew: trip ? { up: trip.crewUp, down: trip.crewDown } : null,
      items: getOrderItems_(orderId).map(i => {
        const p = pm[String(i.code).trim()] || {};
        // Ưu tiên kg đã chụp lúc tạo đơn; đơn cũ (chưa có) thì lấy kg hiện tại của sản phẩm
        const kgPerUnit = i.kgPerUnit != null ? i.kgPerUnit : (p.kg != null ? p.kg : null);
        const qty = Number(i.qty) || 0;
        return Object.assign(i, {
          unit: p.unit || '',
          kgPerUnit: kgPerUnit,
          kg: kgPerUnit != null ? Math.round(qty * kgPerUnit * 100) / 100 : null
        });
      })
    }
  };
}

/**
 * In / in lại phiếu xuất hàng: tăng bộ đếm in + ghi lịch sử.
 * Lần in đầu của đơn đang "Chờ IN Phiếu Xuất Hàng" -> tự chuyển sang "Chờ Xếp Hàng Lên Xe"
 * và giao người kiểm hàng (nếu có người rảnh, nếu không đơn nằm trong hàng chờ).
 */
function printOrder(orderId) {
  return withLock_(() => {
    const sh = ss_().getSheetByName('Orders');
    let p = readPrintData_(orderId);
    // Đơn đã ghép: chỉ in phiếu xuất hàng gộp của CẢ CHUYẾN (printTripSlip), không in riêng lẻ
    if (p.data.tripId) {
      throw new Error(`Đơn ${orderId} thuộc chuyến ${p.data.tripId}: hãy in phiếu xuất hàng của cả chuyến, không in riêng từng đơn.`);
    }
    const cnt = p.data.printCount + 1;
    sh.getRange(p.rowIndex, OC.PRINT_COUNT).setValue(cnt);

    // Mỗi lần in / in lại: lấy danh sách bốc xếp MỚI NHẤT của LOẠI XE của đơn và lưu vào đơn
    // (cột N, O = danh sách của lần in gần nhất). Đơn đã ghép chuyến -> dùng bốc xếp của chuyến.
    const tc = p.data.tripCrew;
    const crew = tc && (tc.up.length || tc.down.length) ? tc : crewForVehicle_(p.data.vehicleType);
    p.data.crewUp = crew.up.join(', ');
    p.data.crewDown = crew.down.join(', ');
    sh.getRange(p.rowIndex, OC.CREW_UP, 1, 2).setValues([[p.data.crewUp, p.data.crewDown]]);

    let checker = null;
    const firstPrint = p.data.status === CFG.ST_NEW_XE_KHACH;
    if (firstPrint) {
      sh.getRange(p.rowIndex, OC.STATUS, 1, 3).setValues([[CFG.ST_WAIT_LOAD, new Date(), currentUser_()]]);
      recordStatusHistory(orderId, CFG.ST_NEW_XE_KHACH, CFG.ST_WAIT_LOAD, `In phiếu xuất hàng (lần ${cnt})`);
      SpreadsheetApp.flush();
      checker = dispatchQueue_()[orderId] || null;
      p = readPrintData_(orderId);                 // đọc lại để phiếu có tên người kiểm hàng
    } else {
      recordStatusHistory(orderId, p.data.status, p.data.status,
        cnt > 1 ? `In lại phiếu (lần in thứ ${cnt})` : 'In phiếu (lần 1)');
      p.data.printCount = cnt;
    }
    return { success: true, firstPrint, checker, printData: p.data };
  });
}

// ================== 5b. DANH SÁCH BỐC XẾP ==================
/*
 * Bốc xếp được phân theo LOẠI XE (XE_KHACH, XE_NHA... = các dòng Vehicle trong Settings).
 * - Sheet NhanVienBocXep: danh sách nhân viên để chọn.
 * - Sheet BocXep: A Loại xe | B Nhóm (Lên/Xuống) | C Tên = danh sách đang phân cho từng loại xe.
 * - In phiếu: lấy danh sách của đúng loại xe của đơn.
 * Dữ liệu kiểu cũ (A Nhóm | B Tên, không có loại xe) vẫn đọc được: dùng chung cho mọi loại xe
 * cho đến khi Admin lưu danh sách cho loại xe đó.
 */
const CREW_ANY_VEHICLE = '*';

function vehKey_(v) { return String(v || '').trim().toUpperCase(); }

function uniqNames_(a) {
  return (a || []).map(s => String(s).trim()).filter(Boolean).filter((s, i, arr) => arr.indexOf(s) === i);
}

function crewSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(CREW_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CREW_SHEET);
    sh.getRange(1, 1, 1, 3).setValues([['Loại Xe', 'Nhóm (Lên/Xuống)', 'Tên']]).setFontWeight('bold');
  }
  ensureCols_(sh, 3);
  return sh;
}

/** Toàn bộ phân công: { VEHICLE_KEY: {vehicle, up:[], down:[]} }, key '*' = dữ liệu kiểu cũ */
function readCrewAll_() {
  const sh = crewSheet_();
  const map = {};
  const put = (veh, g, name) => {
    const k = veh === CREW_ANY_VEHICLE ? veh : vehKey_(veh);
    if (!map[k]) map[k] = { vehicle: veh, up: [], down: [] };
    const list = g === CREW_UP ? map[k].up : g === CREW_DOWN ? map[k].down : null;
    if (list && list.indexOf(name) < 0) list.push(name);
  };
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues().forEach(r => {
      const a = String(r[0]).trim(), b = String(r[1]).trim(), c = String(r[2]).trim();
      if (a === CREW_UP || a === CREW_DOWN) { if (b) put(CREW_ANY_VEHICLE, a, b); } // dòng kiểu cũ
      else if (a && c) put(a, b, c);
    });
  }
  return map;
}

/** Danh sách bốc xếp cho 1 loại xe: {up:[tên], down:[tên]} */
function crewForVehicle_(vehicle) {
  const all = readCrewAll_();
  const c = all[vehKey_(vehicle)] || all[CREW_ANY_VEHICLE];
  return c ? { up: c.up.slice(), down: c.down.slice() } : { up: [], down: [] };
}

function crewStaffSheet_() {
  const ss = ss_();
  let sh = ss.getSheetByName(CREW_STAFF_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CREW_STAFF_SHEET);
    sh.getRange(1, 1, 1, 2).setValues([['Tên', 'Ghi Chú']]).setFontWeight('bold');
    // Lần đầu: lấy sẵn các tên đang có trong sheet BocXep
    const names = [];
    const all = readCrewAll_();
    Object.keys(all).forEach(k => names.push.apply(names, all[k].up.concat(all[k].down)));
    const rows = uniqNames_(names).map(n => [n, '']);
    if (rows.length) sh.getRange(2, 1, rows.length, 2).setValues(rows);
  }
  return sh;
}

/** Danh sách nhân viên bốc xếp (để chọn) */
function readCrewStaff_() {
  const sh = crewStaffSheet_();
  if (sh.getLastRow() < 2) return [];
  return uniqNames_(sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => r[0]));
}

function crewUpdatedInfo_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('CREW_UPDATED') || '{}'); }
  catch (e) { return {}; }
}

function vehicleList_() {
  const st = ss_().getSheetByName('Settings');
  if (st.getLastRow() < 2) return [];
  return st.getRange(2, 1, st.getLastRow() - 1, 2).getValues()
    .filter(r => String(r[0]).trim() === 'Vehicle' && String(r[1]).trim())
    .map(r => String(r[1]).trim());
}

/** Cho màn hình Bốc Xếp */
function getCrewList() {
  const all = readCrewAll_();
  const legacy = all[CREW_ANY_VEHICLE];
  const updated = crewUpdatedInfo_();
  const props = PropertiesService.getScriptProperties();
  const vehicles = vehicleList_();
  const crew = {};
  vehicles.forEach(v => {
    const c = all[vehKey_(v)];
    const u = updated[vehKey_(v)] || {};
    crew[v] = {
      up: c ? c.up : (legacy ? legacy.up : []),
      down: c ? c.down : (legacy ? legacy.down : []),
      legacy: !c && !!legacy,          // đang dùng danh sách chung kiểu cũ, chưa phân riêng
      updatedAt: u.at || (legacy && !c ? props.getProperty('CREW_UPDATED_AT') || '' : ''),
      updatedBy: u.by || (legacy && !c ? props.getProperty('CREW_UPDATED_BY') || '' : '')
    };
  });
  return { vehicles, staff: readCrewStaff_(), crew, isAdmin: isAdmin_() };
}

/**
 * ADMIN: lưu danh sách bốc xếp lên / xuống cho 1 loại xe (thay danh sách cũ của loại xe đó).
 * Chỉ ảnh hưởng các phiếu in SAU lúc lưu.
 */
function saveCrewList(vehicle, up, down) {
  return withLock_(() => {
    requireAdmin_();
    const veh = vehicleList_().find(v => vehKey_(v) === vehKey_(vehicle));
    if (!veh) throw new Error('Loại xe không hợp lệ: ' + vehicle);
    const u = uniqNames_(up), d = uniqNames_(down);

    // Giữ nguyên các loại xe khác. Dòng kiểu cũ được chuyển thành dòng riêng cho từng loại xe
    // chưa phân, để lưu loại xe này không làm mất danh sách đang dùng của loại xe khác.
    const all = readCrewAll_();
    const legacy = all[CREW_ANY_VEHICLE];
    delete all[CREW_ANY_VEHICLE];
    if (legacy) {
      vehicleList_().forEach(v => {
        if (!all[vehKey_(v)]) all[vehKey_(v)] = { vehicle: v, up: legacy.up.slice(), down: legacy.down.slice() };
      });
    }
    all[vehKey_(veh)] = { vehicle: veh, up: u, down: d };

    const rows = [];
    Object.keys(all).forEach(k => {
      const c = all[k];
      c.up.forEach(n => rows.push([c.vehicle, CREW_UP, n]));
      c.down.forEach(n => rows.push([c.vehicle, CREW_DOWN, n]));
    });
    const sh = crewSheet_();
    sh.getRange(1, 1, 1, 3).setValues([['Loại Xe', 'Nhóm (Lên/Xuống)', 'Tên']]).setFontWeight('bold');
    if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
    if (rows.length) sh.getRange(2, 1, rows.length, 3).setValues(rows);

    // Tên chưa có trong danh sách nhân viên -> thêm vào
    const staff = readCrewStaff_();
    const newStaff = uniqNames_(u.concat(d)).filter(n => staff.indexOf(n) < 0);
    if (newStaff.length) {
      const ssh = crewStaffSheet_();
      ssh.getRange(ssh.getLastRow() + 1, 1, newStaff.length, 2).setValues(newStaff.map(n => [n, '']));
    }

    const now = new Date().toISOString();
    const updated = crewUpdatedInfo_();
    updated[vehKey_(veh)] = { at: now, by: currentUser_() };
    PropertiesService.getScriptProperties().setProperty('CREW_UPDATED', JSON.stringify(updated));
    return { success: true, vehicle: veh, up: u, down: d, updatedAt: now, updatedBy: currentUser_() };
  });
}

/** ADMIN: thêm nhân viên bốc xếp vào danh sách để chọn */
function addCrewStaff(name) {
  return withLock_(() => {
    requireAdmin_();
    const n = String(name || '').trim().substring(0, 100);
    if (!n) throw new Error('Tên nhân viên trống');
    const staff = readCrewStaff_();
    if (staff.some(s => s.toLowerCase() === n.toLowerCase())) throw new Error('Nhân viên "' + n + '" đã có trong danh sách');
    const sh = crewStaffSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, 1, 2).setValues([[n, '']]);
    return { success: true, staff: staff.concat([n]) };
  });
}

// ================== 5c. KG SẢN PHẨM ==================
/** ADMIN: cập nhật Kg/ĐVT. list = [{code, kg}] (kg rỗng = xóa). Chỉ ảnh hưởng đơn tạo SAU lúc lưu. */
function saveProductKg(list) {
  return withLock_(() => {
    requireAdmin_();
    const sh = ss_().getSheetByName('Products');
    if (sh.getLastRow() < 2) throw new Error('Sheet Products chưa có sản phẩm');
    ensureCols_(sh, PRODUCT_COLS);
    const n = sh.getLastRow() - 1;
    const codes = sh.getRange(2, 1, n, 1).getValues().map(r => String(r[0]).trim());
    const kgCol = sh.getRange(2, 5, n, 1).getValues();

    let changed = 0;
    (list || []).forEach(x => {
      const i = codes.indexOf(String(x.code).trim());
      if (i < 0) return;
      const raw = String(x.kg == null ? '' : x.kg).trim();
      const kg = parseKg_(raw);
      if (raw && kg == null) throw new Error(`Kg không hợp lệ cho sản phẩm ${x.code}: "${raw}"`);
      kgCol[i][0] = kg == null ? '' : kg;
      changed++;
    });
    sh.getRange(2, 5, n, 1).setValues(kgCol);
    if (!String(sh.getRange(1, 5).getValue()).trim()) sh.getRange(1, 5).setValue('Kg/ĐVT').setFontWeight('bold');
    return { success: true, changed };
  });
}

// ================== 5c2. KHU VỰC + BẢNG GIÁ ==================
/** Danh sách khu vực từ sheet KhuVuc. Chưa có sheet -> [] (app vẫn chạy, chỉ không tính được giá) */
function readRegions_() {
  const sh = ss_().getSheetByName(REGION_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getDisplayValues()
    .filter(r => String(r[0]).trim())
    .map(r => ({ code: String(r[0]).trim().toUpperCase(), name: String(r[1]).trim(), tiers: String(r[2]).trim() }));
}

/** Bảng giá từ sheet BangGia (mọi giá trị là chữ / số, không có ô ngày -> gửi được qua google.script.run) */
function readPrices_() {
  const sh = ss_().getSheetByName(PRICE_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  // Ô số -> dùng luôn; ô chữ kiểu "38.000" (dấu chấm ngăn nghìn) -> bỏ dấu chấm
  const num = v => {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const n = Number(String(v == null ? '' : v).replace(/[.\s]/g, '').replace(',', '.'));
    return isFinite(n) ? n : 0;
  };
  return sh.getRange(2, 1, sh.getLastRow() - 1, PRICE_HEADERS.length).getValues()
    .filter(r => String(r[1]).trim() && String(r[2]).trim())
    .map(r => ({
      kv: String(r[1]).trim().toUpperCase(), sp: String(r[2]).trim().toUpperCase(), moc: String(r[3]).trim(),
      from: num(r[4]), to: num(r[5]), price: num(r[6]), policy: String(r[7] || '').trim(),
      buyX: num(r[8]), freeY: num(r[9])
    }));
}

/** Ô số -> số; ô trống / không phải số -> null */
function numOrNull_(v) {
  if (v === '' || v == null) return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[.\s]/g, '').replace(',', '.'));
  return isFinite(n) ? n : null;
}

/**
 * Tìm khách trong sheet Customers: theo mã (ưu tiên), không có mã thì theo tên (chỉ khi tên không trùng).
 * @return {{code, name, region}|null}
 */
function findCustomer_(code, name) {
  const sh = ss_().getSheetByName('Customers');
  if (!sh || sh.getLastRow() < 2) return null;
  ensureCols_(sh, CUST_COLS);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, CUST_COLS).getValues();
  const c = String(code == null ? '' : code).trim();
  const n = String(name == null ? '' : name).trim();
  let hit = c ? rows.filter(r => String(r[CUST_CODE_COL - 1]).trim() === c) : [];
  if (!hit.length && n) hit = rows.filter(r => String(r[0]).trim() === n);
  if (hit.length !== 1) return null;   // không có / trùng tên -> không đoán
  const r = hit[0];
  return { code: String(r[CUST_CODE_COL - 1]).trim(), name: String(r[0]).trim(),
           region: String(r[CUST_REGION_COL - 1] || '').trim().toUpperCase() };
}

/**
 * Tính giá đơn theo khu vực — CÙNG quy tắc với calcPrices() trong JavaScript.html:
 * bậc giá theo TỔNG số bao của đơn; thành tiền = SL × đơn giá; bao tặng = floor(SL / MUA_X_BAO) × TANG_Y_BAO.
 * Dòng không có giá -> ô trống. Không dòng nào có giá -> tổng tiền / bao tặng trống.
 * @param {Array<{code, qty}>} items
 */
function calcOrderPrices_(regionCode, items) {
  const kv = String(regionCode || '').trim().toUpperCase();
  const prices = kv ? readPrices_().filter(p => p.kv === kv) : [];
  const totalQty = items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
  let total = 0, gifts = 0, priced = 0;
  const lines = items.map(i => {
    const qty = Number(i.qty) || 0;
    const sp = String(i.code == null ? '' : i.code).trim().toUpperCase();
    const p = qty ? prices.find(x => x.sp === sp && x.from <= totalQty && totalQty <= x.to) : null;
    if (!p) return { price: '', amount: '', gift: '' };
    const amount = qty * p.price;
    const gift = p.buyX > 0 ? Math.floor(qty / p.buyX) * p.freeY : 0;
    total += amount;
    gifts += gift;
    priced++;
    return { price: p.price, amount: amount, gift: gift };
  });
  return { region: kv, totalQty: totalQty, total: priced ? total : '', gifts: priced ? gifts : '',
           lines: lines, missing: items.length - priced };
}

/** Ghi tiêu đề các cột giá (Orders S–W, Order_Items G–I) nếu đang trống — không đè tiêu đề đã có */
function ensurePriceHeaders_() {
  const osh = ss_().getSheetByName('Orders');
  ensureCols_(osh, ORDER_COLS);
  const oh = osh.getRange(1, OC.CUST_CODE, 1, ORDER_PRICE_HEADERS.length);
  if (oh.getValues()[0].every(v => !String(v).trim())) oh.setValues([ORDER_PRICE_HEADERS]).setFontWeight('bold');
  const ish = itemsSheet_();
  const ih = ish.getRange(1, IC_PRICE, 1, ITEM_PRICE_HEADERS.length);
  if (ih.getValues()[0].every(v => !String(v).trim())) ih.setValues([ITEM_PRICE_HEADERS]).setFontWeight('bold');
}

/** ADMIN: lưu khu vực cho 1 khách hàng (sheet Customers cột H) */
function setCustomerRegion(customerCode, regionCode) {
  return withLock_(() => {
    requireAdmin_();
    const code = String(customerCode == null ? '' : customerCode).trim();
    const kv = String(regionCode == null ? '' : regionCode).trim().toUpperCase();
    if (!code) throw new Error('Thiếu mã khách hàng');
    if (!readRegions_().some(r => r.code === kv)) throw new Error('Khu vực không hợp lệ: ' + kv);

    const sh = ss_().getSheetByName('Customers');
    ensureCols_(sh, CUST_COLS);
    if (sh.getLastRow() < 2) throw new Error('Sheet Customers chưa có khách hàng');
    const codes = sh.getRange(2, CUST_CODE_COL, sh.getLastRow() - 1, 1).getValues();
    const i = codes.findIndex(r => String(r[0]).trim() === code);
    if (i < 0) throw new Error('Không tìm thấy khách hàng mã ' + code);

    const cell = sh.getRange(i + 2, CUST_REGION_COL);
    const old = String(cell.getValue() || '').trim();
    cell.setValue(kv);
    if (!String(sh.getRange(1, CUST_REGION_COL).getValue()).trim()) {
      sh.getRange(1, CUST_REGION_COL).setValue('Khu Vực').setFontWeight('bold');
    }
    console.log(`setCustomerRegion: ${code} ${old || '(trống)'} -> ${kv} bởi ${currentUser_()}`);
    return { success: true, code: code, region: kv, old: old };
  });
}

// ================== 5d. CHUYẾN XE / GHÉP ĐƠN ==================
/*
 * Xe nhà (XE_NHA... = loại xe KHÔNG nằm trong CFG.PRINT_VEHICLES) có thể chở nhiều đơn của nhiều khách
 * trên cùng tuyến. Một "chuyến" gom các đơn đó lại, kèm tài xế, xe (biển số) và bốc xếp.
 * - Sheet ChuyenXe: thông tin chuyến.
 * - Orders cột P: mã chuyến của từng đơn (nguồn sự thật cho "đơn nào thuộc chuyến nào").
 * - In phiếu đơn trong chuyến: dùng bốc xếp của chuyến (nếu chuyến có chọn), thay vì danh sách theo loại xe.
 */
function simpleSheet_(name, headers) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  }
  ensureCols_(sh, headers.length);
  return sh;
}

function tripSheet_() {
  const sh = simpleSheet_(TRIP_SHEET, TRIP_HEADERS);
  // Sheet tạo từ bản trước chưa có cột J
  if (!String(sh.getRange(1, TC.PRINT_COUNT).getValue()).trim()) {
    sh.getRange(1, TC.PRINT_COUNT).setValue(TRIP_HEADERS[TC.PRINT_COUNT - 1]).setFontWeight('bold');
  }
  return sh;
}
function driverSheet_() { return simpleSheet_(DRIVER_SHEET, ['Tên', 'SĐT', 'Ghi Chú']); }
function truckSheet_() { return simpleSheet_(TRUCK_SHEET, ['Biển Số', 'Tải Trọng (kg)', 'Ghi Chú']); }

function splitNames_(s) { return uniqNames_(String(s || '').split(',')); }

function readDrivers_() {
  const sh = driverSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues()
    .filter(r => String(r[0]).trim())
    .map(r => ({ name: String(r[0]).trim(), phone: String(r[1] || '').trim() }));
}

function readTrucks_() {
  const sh = truckSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .filter(r => String(r[0]).trim())
    .map(r => ({ plate: String(r[0]).trim(), capacityKg: parseKg_(r[1]), note: String(r[2] || '').trim() }));
}

function readTrip_(tripId) {
  const id = String(tripId || '').trim();
  if (!id) return null;
  const sh = tripSheet_();
  if (sh.getLastRow() < 2) return null;
  const cell = sh.getRange(2, 1, sh.getLastRow() - 1, 1).createTextFinder(id).matchEntireCell(true).findNext();
  if (!cell) return null;
  const r = sh.getRange(cell.getRow(), 1, 1, TRIP_COLS).getValues()[0];
  return {
    row: cell.getRow(), tripId: id,
    driver: String(r[TC.DRIVER - 1] || '').trim(), truck: String(r[TC.TRUCK - 1] || '').trim(),
    crewUp: splitNames_(r[TC.CREW_UP - 1]), crewDown: splitNames_(r[TC.CREW_DOWN - 1]),
    note: String(r[TC.NOTE - 1] || ''),
    updatedAt: toIso(r[TC.UPDATED - 1]), updatedBy: String(r[TC.UPDATED_BY - 1] || ''),
    printCount: Number(r[TC.PRINT_COUNT - 1] || 0)
  };
}

/** Mã chuyến CX-00001... Không tái sử dụng mã của chuyến đã hủy. Gọi khi đang giữ lock. */
function nextTripId_(tsh) {
  let max = 0;
  if (tsh.getLastRow() > 1) {
    tsh.getRange(2, 1, tsh.getLastRow() - 1, 1).getValues().forEach(r => {
      const m = String(r[0]).match(/CX-(\d+)/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
  }
  const props = PropertiesService.getScriptProperties();
  const n = Math.max(max, Number(props.getProperty('TRIP_SEQ') || 0)) + 1;
  props.setProperty('TRIP_SEQ', String(n));
  return 'CX-' + String(n).padStart(5, '0');
}

/** Mã đơn thuộc chuyến, theo thứ tự trên sheet Orders */
function tripOrderIds_(tripId) {
  const osh = ss_().getSheetByName('Orders');
  if (osh.getLastRow() < 2) return [];
  return osh.getRange(2, 1, osh.getLastRow() - 1, ORDER_COLS).getValues()
    .filter(r => r[0] && String(r[OC.TRIP - 1] || '').trim() === tripId)
    .map(r => String(r[0]).trim());
}

/** Danh mục cho khung Chuyến Xe: tài xế, xe, nhân viên bốc xếp, bốc xếp mặc định theo loại xe */
function getTripMeta() {
  const all = readCrewAll_();
  const crewByVehicle = {};
  vehicleList_().forEach(v => {
    const c = all[vehKey_(v)] || all[CREW_ANY_VEHICLE];
    crewByVehicle[vehKey_(v)] = c ? { up: c.up.slice(), down: c.down.slice() } : { up: [], down: [] };
  });
  return { drivers: readDrivers_(), trucks: readTrucks_(), staff: readCrewStaff_(), crewByVehicle };
}

function getTrip(tripId) {
  const t = readTrip_(tripId);
  if (!t) return null;
  delete t.row;
  t.orderIds = tripOrderIds_(t.tripId);
  return t;
}

/**
 * Tạo / cập nhật chuyến. t = {tripId?, orderIds[], driver, truck, crewUp[], crewDown[], note}
 * - tripId trống: tạo chuyến mới.
 * - orderIds rỗng với chuyến đã có: hủy chuyến (bỏ mã chuyến khỏi các đơn, xóa dòng ChuyenXe).
 * Đơn mới thêm phải: còn mở, không phải loại xe in phiếu (XE_KHACH), chưa thuộc chuyến khác.
 */
function saveTrip(t) {
  return withLock_(() => {
    t = t || {};
    const ids = uniqNames_(t.orderIds);
    let tripId = String(t.tripId || '').trim();
    const trip = tripId ? readTrip_(tripId) : null;
    if (tripId && !trip) throw new Error('Không tìm thấy chuyến ' + tripId + ' (có thể đã bị hủy). Đóng và mở lại đơn.');
    if (!ids.length && !trip) throw new Error('Chuyến chưa có đơn nào');

    const osh = ss_().getSheetByName('Orders');
    ensureCols_(osh, ORDER_COLS);
    const data = osh.getLastRow() > 1 ? osh.getRange(2, 1, osh.getLastRow() - 1, ORDER_COLS).getValues() : [];
    const rowOf = {};
    data.forEach((r, i) => { if (r[0]) rowOf[String(r[0]).trim()] = i; });
    const tripOf = i => String(data[i][OC.TRIP - 1] || '').trim();
    const prevIds = tripId ? Object.keys(rowOf).filter(id => tripOf(rowOf[id]) === tripId) : [];

    ids.forEach(id => {
      const i = rowOf[id];
      if (i == null) throw new Error('Không tìm thấy đơn ' + id);
      if (prevIds.indexOf(id) > -1) return; // đã nằm trong chuyến này
      const r = data[i], st = r[OC.STATUS - 1], cur = tripOf(i);
      if (cur) throw new Error(`Đơn ${id} đã thuộc chuyến ${cur}. Bỏ đơn khỏi chuyến đó trước.`);
      if ([CFG.ST_DONE, CFG.ST_CANCEL].indexOf(st) > -1) throw new Error(`Đơn ${id} đã đóng ("${st}"), không ghép được`);
      if (isPrintVehicle_(r[OC.VEHICLE - 1])) {
        throw new Error(`Đơn ${id} đi ${r[OC.VEHICLE - 1]} (in phiếu + kiểm hàng), không ghép chuyến được`);
      }
    });

    const clip = (v, n) => String(v == null ? '' : v).trim().substring(0, n);
    const driver = clip(t.driver, 100), truck = clip(t.truck, 50), note = clip(t.note, 300);
    // Ghi tài xế / xe dạng CHỮ: biển số "50E-33252" bị Sheets hiểu là số khoa học (= 0)
    const txtDriver = asText_(driver), txtTruck = asText_(truck);
    const up = uniqNames_(t.crewUp).join(', '), down = uniqNames_(t.crewDown).join(', ');
    const now = new Date(), user = currentUser_() || 'Unknown User';
    const tsh = tripSheet_();
    // Cột P | Q | R = Mã chuyến | Tài xế | Xe — đồng bộ cho mọi đơn trong chuyến (đơn rời chuyến -> xóa trống)
    // Ghi lại cả các đơn KHÁC -> cũng phải giữ dạng chữ, kẻo biển số chuyến khác bị đổi thành 0
    const col = data.map(r => [r[OC.TRIP - 1], asText_(r[OC.DRIVER - 1]), asText_(r[OC.TRUCK - 1])]);
    const writeCols = () => { if (data.length) osh.getRange(2, OC.TRIP, data.length, 3).setValues(col); };
    const hist = (id, msg) => { const st = data[rowOf[id]][OC.STATUS - 1]; recordStatusHistory(id, st, st, msg); };

    if (!ids.length) { // hủy chuyến
      prevIds.forEach(id => { col[rowOf[id]] = ['', '', '']; hist(id, `Hủy chuyến ${tripId}`); });
      writeCols();
      tsh.deleteRow(trip.row);
      return { success: true, tripId: '', deleted: true };
    }

    const isNew = !trip;
    if (isNew) {
      tripId = nextTripId_(tsh);
      tsh.appendRow([tripId, now, txtDriver, txtTruck, up, down, note, now, user, 0]);
    } else {
      tsh.getRange(trip.row, TC.DRIVER, 1, 7).setValues([[txtDriver, txtTruck, up, down, note, now, user]]);
    }

    const info = [driver && 'Tài xế: ' + driver, truck && 'Xe: ' + truck].filter(Boolean).join(', ');
    const added = ids.filter(id => prevIds.indexOf(id) < 0);
    const removed = prevIds.filter(id => ids.indexOf(id) < 0);
    ids.forEach(id => { col[rowOf[id]] = [tripId, txtDriver, txtTruck]; });           // đồng bộ xe + tài xế cho cả chuyến
    added.forEach(id => hist(id, `Ghép vào chuyến ${tripId}` + (info ? ` (${info})` : '')));
    removed.forEach(id => { col[rowOf[id]] = ['', '', '']; hist(id, `Tách khỏi chuyến ${tripId}`); });
    if (!isNew && (trip.driver !== driver || trip.truck !== truck)) {
      ids.filter(id => added.indexOf(id) < 0)
        .forEach(id => hist(id, `Cập nhật chuyến ${tripId}: ${info || '(chưa có tài xế / xe)'}`));
    }
    writeCols();
    return { success: true, tripId, isNew, added, removed, synced: ids.length };
  });
}

/** Dữ liệu in của chuyến: thông tin chuyến + dữ liệu in từng đơn (theo thứ tự trên sheet Orders) */
function tripPrintData_(t) {
  const truck = readTrucks_().find(x => x.plate === t.truck);
  const driver = readDrivers_().find(x => x.name === t.driver);
  const orders = tripOrderIds_(t.tripId).map(id => readPrintData_(id).data);
  const withChecker = orders.find(o => o.checkerName);
  return {
    companyName: getCompanyName_(),
    printedBy: currentUser_(),
    trip: {
      tripId: t.tripId, driver: t.driver, driverPhone: driver ? driver.phone : '',
      truck: t.truck, capacityKg: truck ? truck.capacityKg : null,
      crewUp: t.crewUp.join(', '), crewDown: t.crewDown.join(', '), note: t.note,
      printCount: t.printCount,
      checkerName: withChecker ? withChecker.checkerName : ''   // cả chuyến do 1 người kiểm
    },
    orders: orders
  };
}

/** Phiếu giao hàng theo khách (cho tài xế). Chỉ đọc, không tăng bộ đếm in */
function getTripPrintData(tripId) {
  const t = readTrip_(tripId);
  if (!t) throw new Error('Không tìm thấy chuyến ' + tripId);
  return tripPrintData_(t);
}

/**
 * In / in lại PHIẾU XUẤT HÀNG GỘP của chuyến (giống phiếu XE_KHACH, nhưng cộng dồn số lượng
 * theo sản phẩm để bốc xếp lấy hàng 1 lần cho cả chuyến).
 * - Tăng bộ đếm in của chuyến (ChuyenXe cột J), ghi lịch sử vào từng đơn.
 * - Bốc xếp: của chuyến; chuyến chưa chọn -> lấy danh sách MỚI NHẤT theo loại xe (như in phiếu XE_KHACH).
 *   Danh sách dùng để in được lưu vào cột N, O của từng đơn trong chuyến.
 * - Không đổi trạng thái đơn (đơn xe nhà vẫn cập nhật trạng thái thủ công).
 */
function printTripSlip(tripId) {
  return withLock_(() => {
    const t = readTrip_(tripId);
    if (!t) throw new Error('Không tìm thấy chuyến ' + tripId + ' (có thể đã bị hủy)');
    const data = tripPrintData_(t);
    if (!data.orders.length) throw new Error('Chuyến ' + t.tripId + ' chưa có đơn nào');

    let up = t.crewUp, down = t.crewDown;
    if (!up.length && !down.length) {
      const c = crewForVehicle_(data.orders[0].vehicleType);
      up = c.up; down = c.down;
    }
    data.trip.crewUp = up.join(', ');
    data.trip.crewDown = down.join(', ');

    const cnt = t.printCount + 1;
    tripSheet_().getRange(t.row, TC.PRINT_COUNT).setValue(cnt);
    data.trip.printCount = cnt;

    const osh = ss_().getSheetByName('Orders');
    data.orders.forEach(o => {
      const r = findOrderRow_(osh, o.orderId);
      if (r) osh.getRange(r, OC.CREW_UP, 1, 2).setValues([[data.trip.crewUp, data.trip.crewDown]]);
      recordStatusHistory(o.orderId, o.status, o.status,
        `${cnt > 1 ? 'In lại' : 'In'} phiếu xuất hàng chuyến ${t.tripId} (lần ${cnt})`);
    });
    return { success: true, printData: data };
  });
}

/** Thêm tài xế vào sheet TaiXe */
function addDriver(name, phone) {
  return withLock_(() => {
    const n = String(name || '').trim().substring(0, 100);
    if (!n) throw new Error('Tên tài xế trống');
    const list = readDrivers_();
    if (list.some(d => d.name.toLowerCase() === n.toLowerCase())) throw new Error(`Tài xế "${n}" đã có trong danh sách`);
    const p = String(phone || '').trim().substring(0, 30);
    const sh = driverSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[n, p ? "'" + p : '', '']]); // ' giữ số 0 đầu
    return { success: true, name: n, drivers: list.concat([{ name: n, phone: p }]) };
  });
}

/**
 * Ép Sheets lưu giá trị dạng chữ (thêm ' ở đầu; dấu ' không hiện và không có trong getValues).
 * Cần cho biển số kiểu "50E-33252" (Sheets đọc thành 50×10^-33252 = 0) hay chuỗi toàn số.
 */
function asText_(v) {
  const s = String(v == null ? '' : v);
  return s ? "'" + s : '';
}

/** Thêm xe vào sheet Xe */
function addTruck(plate, capacityKg) {
  return withLock_(() => {
    const p = String(plate || '').trim().toUpperCase().substring(0, 50);
    if (!p) throw new Error('Biển số trống');
    const list = readTrucks_();
    if (list.some(x => x.plate.toUpperCase() === p)) throw new Error(`Xe "${p}" đã có trong danh sách`);
    const raw = String(capacityKg == null ? '' : capacityKg).trim();
    const cap = parseKg_(raw);
    if (raw && cap == null) throw new Error(`Tải trọng không hợp lệ: "${raw}"`);
    const sh = truckSheet_();
    sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[asText_(p), cap == null ? '' : cap, '']]);
    return { success: true, plate: p, trucks: list.concat([{ plate: p, capacityKg: cap, note: '' }]) };
  });
}

// ================== 6. NGƯỜI KIỂM HÀNG ==================
function checkerRows_() {
  const sh = ss_().getSheetByName(CHECKER_SHEET);
  if (!sh) throw new Error('Thiếu sheet "' + CHECKER_SHEET + '"');
  const data = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues() : [];
  return { sh, data };
}

function findChecker_(email) {
  const { data } = checkerRows_();
  const i = data.findIndex(r => sameEmail_(r[0], email));
  if (i < 0) return null;
  const r = data[i];
  return { row: i + 2, email: String(r[0]).trim(), name: r[1] || r[0], status: String(r[2]).trim(), holding: r[3] };
}

/*
 * QUẢN LÝ TRẠNG THÁI NGƯỜI KIỂM HÀNG
 * - Cột C (Available/Off): CHỈ do người kiểm tự đánh dấu. Hệ thống không ghi vào cột này.
 * - "Busy" KHÔNG lưu, mà tính từ sheet Orders: người kiểm đang giữ 1 đơn ở trạng thái
 *   Chờ Xếp Hàng Lên Xe / Đang Lên Hàng (cột L = email). Mỗi người giữ tối đa 1 đơn.
 * - Cột D (Đơn Đang Giữ) chỉ để xem, được ghi lại sau mỗi lần phân phối.
 */
const HOLDING_STATUSES = [CFG.ST_WAIT_LOAD, CFG.ST_LOADING];

function normEmail_(e) { return String(e || '').trim().toLowerCase(); }

function isOff_(statusCell) { return String(statusCell || '').trim() === CFG.CHK_OFF; }

/** email -> đơn đang giữ (mã chuyến nếu đơn thuộc chuyến), tính từ Orders (nguồn sự thật duy nhất) */
function checkerLoad_(orders) {
  const load = {};
  orders.forEach(o => {
    const e = normEmail_(o[OC.CHECKER - 1]);
    if (e && HOLDING_STATUSES.indexOf(o[OC.STATUS - 1]) > -1) load[e] = String(o[OC.TRIP - 1] || '').trim() || o[OC.ID - 1];
  });
  return load;
}

/**
 * Giao các đơn "Chờ Xếp Hàng Lên Xe" chưa có người kiểm cho người kiểm KHÔNG Off và KHÔNG đang giữ đơn.
 * Đơn cũ được giao trước; người lâu chưa nhận đơn nhất được ưu tiên. Gọi khi đang giữ lock.
 * CHUYẾN XE (đơn ghép) = 1 đơn: mọi đơn của chuyến đang chờ xếp hàng được giao CÙNG 1 người kiểm, 1 email.
 * Nếu chuyến đã có đơn đang được người kiểm giữ, các đơn còn lại của chuyến giao tiếp cho chính người đó.
 * @param {Object=} skip map orderId -> email: không giao đơn đó cho người đó (dùng khi Admin giao lại)
 * @return {Object} map orderId -> {email, name}
 */
function dispatchQueue_(skip) {
  skip = skip || {};
  const assigned = {};
  const osh = ss_().getSheetByName('Orders');
  if (osh.getLastRow() < 2) return assigned;
  const orders = osh.getRange(2, 1, osh.getLastRow() - 1, ORDER_COLS).getValues();
  const { sh: csh, data: chk } = checkerRows_();
  const load = checkerLoad_(orders);
  const t = v => (v instanceof Date ? v.getTime() : 0);
  const tripOf = k => String(orders[k][OC.TRIP - 1] || '').trim();
  const waiting = k => orders[k][OC.STATUS - 1] === CFG.ST_WAIT_LOAD && !orders[k][OC.CHECKER - 1];

  const tripRows = {};
  orders.forEach((o, k) => { const tr = tripOf(k); if (tr) (tripRows[tr] = tripRows[tr] || []).push(k); });
  const handled = {};

  for (let i = 0; i < orders.length; i++) {
    if (handled[i] || !waiting(i)) continue;
    const tripId = tripOf(i);
    const group = tripId ? tripRows[tripId].filter(waiting) : [i];
    group.forEach(k => { handled[k] = true; });

    // Chuyến đã có người kiểm đang giữ 1 phần -> giao phần còn lại cho đúng người đó
    let email = '';
    if (tripId) {
      const held = tripRows[tripId].find(k => orders[k][OC.CHECKER - 1] && HOLDING_STATUSES.indexOf(orders[k][OC.STATUS - 1]) > -1);
      if (held != null) email = String(orders[held][OC.CHECKER - 1]).trim();
    }
    // Chế độ tự chọn: đơn nằm trong danh sách chờ, người kiểm tự nhận ở màn Kiểm Hàng (claimOrder)
    if (!email && !CFG.AUTO_DISPATCH) continue;
    if (!email) {
      const skipped = group.map(k => normEmail_(skip[orders[k][OC.ID - 1]])).filter(Boolean);
      let best = -1;
      chk.forEach((c, k) => {
        const e = normEmail_(c[0]);
        if (!e || isOff_(c[2]) || load[e] || skipped.indexOf(e) > -1) return;
        if (best < 0 || t(c[4]) < t(chk[best][4])) best = k;
      });
      if (best < 0) continue; // không có ai rảnh -> đơn / chuyến nằm trong hàng chờ
      email = String(chk[best][0]).trim();
      const now = new Date();
      chk[best][4] = now;
      csh.getRange(best + 2, 5).setValue(now);               // E: Lần Nhận Cuối
    }

    const ci = chk.findIndex(c => sameEmail_(c[0], email));
    const checker = { email: email, name: ci > -1 ? (chk[ci][1] || email) : email };
    load[normEmail_(email)] = tripId || orders[i][OC.ID - 1];
    group.forEach(k => {
      const id = orders[k][OC.ID - 1];
      orders[k][OC.CHECKER - 1] = email;
      osh.getRange(k + 2, OC.CHECKER).setValue(email);
      assigned[id] = checker;
      recordStatusHistory(id, CFG.ST_WAIT_LOAD, CFG.ST_WAIT_LOAD,
        'Phân công kiểm hàng: ' + checker.name + (tripId ? ` (cả chuyến ${tripId})` : ''));
    });
    // 1 email cho cả chuyến; gửi sau khi nhả lock (xem withLock_)
    pendingMails_.push({ checker, orderId: orders[i][OC.ID - 1], tripId });
  }

  // D: Đơn Đang Giữ — chỉ để xem trên sheet
  if (chk.length) csh.getRange(2, 4, chk.length, 1).setValues(chk.map(c => [load[normEmail_(c[0])] || '']));
  return assigned;
}

/** Kg thực xuất của 1 dòng hàng = (SL + bao tặng) × kg/ĐVT; chưa khai báo kg -> null */
function shipKg_(i) {
  if (i.kg == null) return null;
  return Math.round((Number(i.kg) + (Number(i.gift) || 0) * (Number(i.kgPerUnit) || 0)) * 100) / 100;
}

/** Ô số lượng trong email kiểm hàng: SỐ PHẢI XUẤT = bán + tặng, kèm "(20 + 2 tặng)" nếu có hàng tặng */
function shipQtyHtml_(qty, gift) {
  const q = Number(qty) || 0, g = Number(gift) || 0;
  return `<b>${fmtKg_(q + g)}</b>` + (g ? `<br><small style="color:#198754">(${fmtKg_(q)} + ${fmtKg_(g)} tặng)</small>` : '');
}

/** @param {string=} note dòng thêm vào đầu email (vd: "Được giao lại từ ..., đã kiểm 3/5 dòng") */
function sendCheckerEmail_(checker, orderId, note) {
  try {
    const p = readPrintData_(orderId).data;
    const url = ScriptApp.getService().getUrl() + '?view=checker';
    // Bảng hàng giống phiếu in: không có mã hàng, có Số kg từng dòng + dòng tổng. SL và kg đã gồm hàng tặng.
    const totalQty = p.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const totalGift = p.items.reduce((s, i) => s + (Number(i.gift) || 0), 0);
    const totalKg = p.items.reduce((s, i) => s + (shipKg_(i) || 0), 0);
    const missingKg = p.items.some(i => i.kg == null);
    const td = 'style="border:1px solid #999;padding:6px"';
    const rows = p.items.map((it, i) =>
      `<tr><td ${td} align="center">${i + 1}</td><td ${td}>${escHtml_(it.name)}</td>` +
      `<td ${td} align="center">${escHtml_(it.unit)}</td><td ${td} align="right">${shipQtyHtml_(it.qty, it.gift)}</td>` +
      `<td ${td} align="right">${it.kg != null ? fmtKg_(shipKg_(it)) : '—'}</td></tr>`).join('');
    MailApp.sendEmail({
      to: checker.email,
      subject: `[Kiểm hàng] STT ${sttText_(p.vehicleType, p.dailyNo)} - ${orderId} - ${p.customerName}`,
      htmlBody:
        `<p>Chào ${escHtml_(checker.name)},</p>` +
        `<p>Bạn được phân công kiểm hàng cho đơn <b>${orderId}</b> (STT trong ngày: ${sttHtml_(p.vehicleType, p.dailyNo)}).</p>` +
        (note ? `<p style="background:#fff3cd;padding:8px">${escHtml_(note)}</p>` : '') +
        `<p>Khách hàng: <b>${escHtml_(p.customerName)}</b><br>Địa chỉ giao: ${escHtml_(p.deliveryAddress)}<br>` +
        `Ngày giao: ${escHtml_(fmtDateVN_(p.deliveryDate))}<br>Loại xe: ${escHtml_(p.vehicleType)}<br>` +
        `Bốc xếp lên: ${escHtml_(p.crewUp || '—')}<br>Bốc xếp xuống: ${escHtml_(p.crewDown || '—')}<br>` +
        `Ghi chú: ${escHtml_(p.remarks)}</p>` +
        `<table cellspacing="0" style="border-collapse:collapse">` +
        `<tr style="background:#eee"><th ${td}>#</th><th ${td}>Tên hàng</th><th ${td}>ĐVT</th><th ${td}>SL</th><th ${td}>Số kg</th></tr>` +
        rows +
        `<tr><td ${td} colspan="3" align="right"><b>Tổng cộng</b></td><td ${td} align="right">${shipQtyHtml_(totalQty, totalGift)}</td>` +
        `<td ${td} align="right"><b>${fmtKg_(totalKg)}</b></td></tr></table>` +
        (missingKg ? '<p style="font-size:12px;font-style:italic">(—) Sản phẩm chưa khai báo kg, không tính vào tổng kg.</p>' : '') +
        `<p><a href="${url}" style="background:#0d6efd;color:#fff;padding:10px 16px;text-decoration:none;border-radius:6px">` +
        `Mở màn hình Kiểm Hàng</a></p>`
    });
  } catch (e) {
    console.error('Gửi email kiểm hàng thất bại: ' + e);
  }
}

/** Cộng dồn số lượng theo sản phẩm (cùng mã + ĐVT) trên nhiều đơn — giống phiếu xuất hàng gộp */
function aggregateItems_(orders) {
  const map = {}, keys = [];
  orders.forEach(o => o.items.forEach(i => {
    const key = String(i.code).trim() + '|' + (i.unit || '');
    if (!map[key]) { map[key] = { name: i.name, unit: i.unit || '', qty: 0, gift: 0, kg: 0, hasKg: false }; keys.push(key); }
    map[key].qty += Number(i.qty) || 0;
    map[key].gift += Number(i.gift) || 0;
    if (i.kg != null) { map[key].kg += shipKg_(i); map[key].hasKg = true; }   // kg đã gồm hàng tặng
  }));
  return keys.map(k => map[k]).sort((a, b) => String(a.name).localeCompare(String(b.name), 'vi'));
}

/** Email phân công kiểm hàng cho CẢ CHUYẾN (1 email): khách trên chuyến + hàng đã cộng dồn */
function sendTripCheckerEmail_(checker, tripId, note) {
  try {
    const t = readTrip_(tripId);
    if (!t) return;
    const d = tripPrintData_(t);
    const url = ScriptApp.getService().getUrl() + '?view=checker';
    const td = 'style="border:1px solid #999;padding:6px"';
    const items = aggregateItems_(d.orders);
    const totalQty = items.reduce((s, a) => s + a.qty, 0);
    const totalGift = items.reduce((s, a) => s + a.gift, 0);
    const totalKg = items.reduce((s, a) => s + a.kg, 0);
    const custRows = d.orders.map((o, k) =>
      `<tr><td ${td} align="center">KH${k + 1}</td><td ${td}><b>${escHtml_(o.customerName)}</b><br>` +
      `<small>${escHtml_(o.orderId)} · STT ${sttHtml_(o.vehicleType, o.dailyNo)}</small></td><td ${td}>${escHtml_(o.deliveryAddress)}</td></tr>`).join('');
    const itemRows = items.map((a, k) =>
      `<tr><td ${td} align="center">${k + 1}</td><td ${td}>${escHtml_(a.name)}</td><td ${td} align="center">${escHtml_(a.unit)}</td>` +
      `<td ${td} align="right">${shipQtyHtml_(a.qty, a.gift)}</td><td ${td} align="right">${a.hasKg ? fmtKg_(a.kg) : '—'}</td></tr>`).join('');
    MailApp.sendEmail({
      to: checker.email,
      subject: `[Kiểm hàng] Chuyến ${tripId} - ${d.orders.length} đơn - ${d.trip.truck || 'chưa chọn xe'}`,
      htmlBody:
        `<p>Chào ${escHtml_(checker.name)},</p>` +
        `<p>Bạn được phân công kiểm hàng cho <b>chuyến ${escHtml_(tripId)}</b> (đơn ghép ${d.orders.length} khách).</p>` +
        (note ? `<p style="background:#fff3cd;padding:8px">${escHtml_(note)}</p>` : '') +
        `<p>Xe: <b>${escHtml_(d.trip.truck || '—')}</b> · Tài xế: <b>${escHtml_(d.trip.driver || '—')}</b>` +
        `${d.trip.driverPhone ? ' · ' + escHtml_(d.trip.driverPhone) : ''}<br>` +
        `Bốc xếp lên: ${escHtml_(d.trip.crewUp || '—')}<br>Bốc xếp xuống: ${escHtml_(d.trip.crewDown || '—')}` +
        `${d.trip.note ? '<br>Ghi chú chuyến: ' + escHtml_(d.trip.note) : ''}</p>` +
        `<p><b>Khách hàng trên chuyến</b></p><table cellspacing="0" style="border-collapse:collapse">${custRows}</table>` +
        `<p><b>Hàng xuất (đã cộng dồn)</b></p><table cellspacing="0" style="border-collapse:collapse">` +
        `<tr style="background:#eee"><th ${td}>#</th><th ${td}>Tên hàng</th><th ${td}>ĐVT</th><th ${td}>Tổng SL</th><th ${td}>Số kg</th></tr>` +
        itemRows +
        `<tr><td ${td} colspan="3" align="right"><b>Tổng cộng</b></td><td ${td} align="right">${shipQtyHtml_(totalQty, totalGift)}</td>` +
        `<td ${td} align="right"><b>${fmtKg_(totalKg)}</b></td></tr></table>` +
        `<p><a href="${url}" style="background:#0d6efd;color:#fff;padding:10px 16px;text-decoration:none;border-radius:6px">` +
        `Mở màn hình Kiểm Hàng</a></p>`
    });
  } catch (e) {
    console.error('Gửi email kiểm hàng chuyến thất bại: ' + e);
  }
}

/**
 * Dữ liệu cho màn hình Kiểm Hàng của người đang đăng nhập.
 * - tasks: đơn mình đang giữ (Chờ Xếp Hàng Lên Xe / Đang Lên Hàng).
 * - pool: danh sách chờ = mọi đơn "Chờ Xếp Hàng Lên Xe" của người khác / chưa ai nhận
 *   + đơn "Đang Lên Hàng" được trả về (không có người kiểm), cũ nhất trước.
 * - checkers: người kiểm khác (để chọn khi giao lại), kèm Off / đang giữ đơn nào.
 */
function getCheckerBoard() {
  const me = currentUser_();
  const { data: chk } = checkerRows_();
  const nameOf = {};
  chk.forEach(r => { const e = normEmail_(r[0]); if (e) nameOf[e] = String(r[1] || r[0]).trim(); });
  const c = me ? chk.find(r => sameEmail_(r[0], me)) : null;

  const open = getOrders().filter(o => HOLDING_STATUSES.indexOf(o.status) > -1);
  const holding = {};
  open.forEach(o => {
    const e = normEmail_(o.checker);
    if (e) holding[e] = o.tripId || o.orderId;
    o.checkerName = e ? (nameOf[e] || String(o.checker)) : '';
  });

  const tasks = open.filter(o => sameEmail_(o.checker, me));
  const pool = open
    .filter(o => !sameEmail_(o.checker, me) && (o.status === CFG.ST_WAIT_LOAD || !o.checker))
    .sort((a, b) => timeOf_(a.createdDate) - timeOf_(b.createdDate));
  const checkers = chk.filter(r => normEmail_(r[0]) && !sameEmail_(r[0], me)).map(r => {
    const e = normEmail_(r[0]);
    return { email: String(r[0]).trim(), name: nameOf[e], off: isOff_(r[2]), holding: holding[e] || '' };
  });
  return {
    me: me,
    isChecker: !!c,
    name: c ? String(c[1] || c[0]).trim() : '',
    off: c ? isOff_(c[2]) : false,       // do người kiểm tự đánh dấu
    busy: tasks.length > 0,              // tính từ Orders
    tasks: tasks,
    pool: pool,
    checkers: checkers,
    autoDispatch: CFG.AUTO_DISPATCH
  };
}

/**
 * Đơn (và các đơn cùng chuyến) mà `me` đang giữ ở một trong các trạng thái `statuses`.
 * Báo lỗi nếu chính đơn orderId không do `me` giữ hoặc sai trạng thái.
 * @return {{sh, tripId, list: Array<{r:number, row:Array, id:string}>}}
 */
function heldGroup_(orderId, me, statuses) {
  const sh = ss_().getSheetByName('Orders');
  const r = findOrderRow_(sh, orderId);
  if (!r) throw new Error('Không tìm thấy đơn ' + orderId);
  const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];
  if (!sameEmail_(row[OC.CHECKER - 1], me)) throw new Error('Đơn ' + orderId + ' không do bạn đang kiểm');
  if (statuses.indexOf(row[OC.STATUS - 1]) < 0) {
    throw new Error(`Đơn ${orderId} đang ở trạng thái "${row[OC.STATUS - 1]}"`);
  }
  const tripId = String(row[OC.TRIP - 1] || '').trim();
  const list = [{ r: r, row: row, id: String(orderId) }];
  if (tripId) {
    tripOrderIds_(tripId).forEach(id => {
      if (id === String(orderId)) return;
      const rr = findOrderRow_(sh, id);
      if (!rr) return;
      const rw = sh.getRange(rr, 1, 1, ORDER_COLS).getValues()[0];
      if (sameEmail_(rw[OC.CHECKER - 1], me) && statuses.indexOf(rw[OC.STATUS - 1]) > -1) list.push({ r: rr, row: rw, id: id });
    });
  }
  return { sh, tripId, list };
}

/** Số dòng hàng đã kiểm / tổng số dòng của các đơn trong idSet {orderId:true} */
function checkProgress_(idSet) {
  const ish = itemsSheet_();
  let done = 0, total = 0;
  if (ish.getLastRow() > 1) {
    ish.getRange(2, 1, ish.getLastRow() - 1, IC_CHECKED).getValues().forEach(v => {
      if (!idSet[String(v[0]).trim()]) return;
      total++;
      if (String(v[IC_CHECKED - 1] || '').trim()) done++;
    });
  }
  return { done, total };
}

/**
 * Nút "Kiểm Hàng" ở danh sách chờ: người kiểm TỰ CHỌN đơn và bắt đầu kiểm.
 * - Chỉ nhận được đơn chưa có người kiểm, hoặc đơn đã giao cho chính mình.
 * - "Chờ Xếp Hàng Lên Xe" -> "Đang Lên Hàng". Đơn đang dở (người trước trả về) giữ "Đang Lên Hàng"
 *   và giữ nguyên các dòng hàng đã đánh dấu kiểm.
 * - Chuyến xe = 1 đơn: nhận cả chuyến.
 * - Mỗi người giữ tối đa 1 đơn / 1 chuyến; đang Off thì không nhận được.
 * Kiểm tra trong lock -> 2 người bấm cùng lúc thì chỉ 1 người nhận được.
 */
function claimOrder(orderId) {
  return withLock_(() => {
    const me = currentUser_();
    if (!me) throw new Error('Không xác định được email người dùng');
    const c = findChecker_(me);
    if (!c) throw new Error('Email ' + me + ' chưa có trong sheet ' + CHECKER_SHEET);
    if (isOff_(c.status)) throw new Error('Bạn đang Off. Bấm "Làm việc lại" trước khi nhận đơn.');

    const sh = ss_().getSheetByName('Orders');
    const orders = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, ORDER_COLS).getValues() : [];
    const k = orders.findIndex(r => String(r[OC.ID - 1]).trim() === String(orderId).trim());
    if (k < 0) throw new Error('Không tìm thấy đơn ' + orderId);
    const row = orders[k];
    const status = row[OC.STATUS - 1];
    if (HOLDING_STATUSES.indexOf(status) < 0) throw new Error(`Đơn ${orderId} đang ở "${status}", không còn chờ kiểm hàng`);
    const owner = String(row[OC.CHECKER - 1] || '').trim();
    if (owner && !sameEmail_(owner, me)) {
      const o = findChecker_(owner);
      throw new Error(`Đơn ${orderId} đã được ${o ? o.name : owner} nhận kiểm`);
    }
    const tripId = String(row[OC.TRIP - 1] || '').trim();
    const mine = checkerLoad_(orders)[me];
    if (mine && String(mine) !== (tripId || String(orderId).trim())) {
      throw new Error(`Bạn đang kiểm ${mine}. Hoàn tất hoặc giao lại đơn đó trước khi nhận đơn mới.`);
    }

    const now = new Date();
    const changed = [];
    orders.forEach((r, i) => {
      if (i !== k && (!tripId || String(r[OC.TRIP - 1] || '').trim() !== tripId)) return;
      const st = r[OC.STATUS - 1], ow = String(r[OC.CHECKER - 1] || '').trim();
      if (HOLDING_STATUSES.indexOf(st) < 0 || (ow && !sameEmail_(ow, me))) return;
      const id = String(r[OC.ID - 1]).trim();
      sh.getRange(i + 2, OC.STATUS, 1, 3).setValues([[CFG.ST_LOADING, now, me]]);
      sh.getRange(i + 2, OC.CHECKER).setValue(me);
      recordStatusHistory(id, st, CFG.ST_LOADING,
        (st === CFG.ST_LOADING ? 'Nhận kiểm tiếp đơn đang dở: ' : 'Nhận kiểm hàng, bắt đầu bốc xếp lên: ') +
        c.name + (tripId ? ` (cả chuyến ${tripId})` : ''));
      changed.push(id);
    });
    ss_().getSheetByName(CHECKER_SHEET).getRange(c.row, 5).setValue(now);  // E: Lần Nhận Cuối
    SpreadsheetApp.flush();
    dispatchQueue_(); // cập nhật cột "Đơn Đang Giữ"
    return { success: true, changed, tripId };
  });
}

/**
 * Đánh dấu / bỏ đánh dấu dòng hàng đã kiểm (Order_Items cột F = email người đánh dấu).
 * Chỉ người đang kiểm đơn, đơn ở "Đang Lên Hàng". Chuyến xe: áp dụng cho dòng hàng cùng mã
 * của mọi đơn trong chuyến mà người này đang giữ (khớp với hàng đã cộng dồn trên thẻ chuyến).
 * @param {string[]} codes mã sản phẩm
 * @param {boolean} checked
 * @return {{success, changed, done, total}}
 */
function setItemsChecked(orderId, codes, checked) {
  return withLock_(() => {
    const me = currentUser_();
    if (!me) throw new Error('Không xác định được email người dùng');
    const g = heldGroup_(orderId, me, [CFG.ST_LOADING]);
    const idSet = {};
    g.list.forEach(x => { idSet[x.id] = true; });
    const codeSet = {};
    (codes || []).forEach(c => { codeSet[String(c).trim()] = true; });

    const ish = itemsSheet_();
    const n = ish.getLastRow() - 1;
    if (n < 1) return { success: true, changed: 0, done: 0, total: 0 };
    const vals = ish.getRange(2, 1, n, IC_CHECKED).getValues();
    const col = vals.map(v => [v[IC_CHECKED - 1]]);
    let changed = 0, done = 0, total = 0;
    vals.forEach((v, i) => {
      if (!idSet[String(v[0]).trim()]) return;
      if (codeSet[String(v[1]).trim()]) {
        // Đã có người đánh dấu thì giữ tên người đó (ai kiểm dòng nào)
        if (checked && !String(col[i][0] || '').trim()) { col[i][0] = me; changed++; }
        else if (!checked && String(col[i][0] || '').trim()) { col[i][0] = ''; changed++; }
      }
      total++;
      if (String(col[i][0] || '').trim()) done++;
    });
    if (changed) ish.getRange(2, IC_CHECKED, n, 1).setValues(col);
    return { success: true, changed, done, total };
  });
}

/**
 * Người kiểm giao lại đơn (hoặc cả chuyến) mình đang giữ cho người khác làm tiếp.
 * Trạng thái và dấu "đã kiểm" của từng dòng hàng được giữ nguyên -> người nhận làm tiếp phần còn lại.
 * @param {string} toEmail email người nhận (phải có trong Checkers, không Off, không đang giữ đơn khác);
 *   trống = trả về danh sách chờ, ai cũng nhận tiếp được
 * @param {string=} note ghi chú cho người nhận (ghi vào lịch sử + email)
 */
function handoverOrder(orderId, toEmail, note) {
  return withLock_(() => {
    const me = currentUser_();
    if (!me) throw new Error('Không xác định được email người dùng');
    const g = heldGroup_(orderId, me, HOLDING_STATUSES);
    const from = findChecker_(me);
    const fromName = from ? from.name : me;
    const text = String(note == null ? '' : note).trim().substring(0, 300);

    let to = null;
    if (String(toEmail || '').trim()) {
      to = findChecker_(toEmail);
      if (!to) throw new Error('Không tìm thấy người kiểm ' + toEmail + ' trong sheet ' + CHECKER_SHEET);
      if (sameEmail_(to.email, me)) throw new Error('Không thể giao lại cho chính mình');
      if (isOff_(to.status)) throw new Error(`${to.name} đang Off, không nhận được đơn`);
      const all = g.sh.getRange(2, 1, g.sh.getLastRow() - 1, ORDER_COLS).getValues();
      const busy = checkerLoad_(all)[normEmail_(to.email)];
      if (busy) throw new Error(`${to.name} đang kiểm ${busy}, chưa nhận thêm được`);
    }

    const idSet = {};
    g.list.forEach(x => { idSet[x.id] = true; });
    const p = checkProgress_(idSet);
    const progress = `đã kiểm ${p.done}/${p.total} dòng hàng`;
    const now = new Date();
    g.list.forEach(x => {
      const st = x.row[OC.STATUS - 1];
      g.sh.getRange(x.r, OC.UPDATED, 1, 2).setValues([[now, me]]);
      g.sh.getRange(x.r, OC.CHECKER).setValue(to ? to.email : '');
      recordStatusHistory(x.id, st, st,
        `${fromName} giao lại ${to ? 'cho ' + to.name : 'về danh sách chờ'} (${progress})` +
        (g.tripId ? ` (cả chuyến ${g.tripId})` : '') + (text ? ' — ' + text : ''));
    });

    if (to) {
      ss_().getSheetByName(CHECKER_SHEET).getRange(to.row, 5).setValue(now);
      pendingMails_.push({
        checker: { email: to.email, name: to.name }, orderId: g.list[0].id, tripId: g.tripId,
        note: `Được ${fromName} giao lại để kiểm tiếp (${progress}).` + (text ? ' Ghi chú: ' + text : '')
      });
    }
    SpreadsheetApp.flush();
    const skip = {};
    g.list.forEach(x => { skip[x.id] = me; });   // tự giao (nếu bật) không giao ngược lại cho mình
    dispatchQueue_(skip);
    return { success: true, to: to ? { email: to.email, name: to.name } : null, tripId: g.tripId, done: p.done, total: p.total };
  });
}

/**
 * Người kiểm tự đánh dấu Off / làm việc lại.
 * Đang giữ đơn vẫn được Off: vẫn phải hoàn tất đơn đó, chỉ là không nhận đơn mới.
 */
function setMyAvailability(available) {
  return withLock_(() => {
    const me = currentUser_();
    if (!me) throw new Error('Không xác định được email người dùng');
    const c = findChecker_(me);
    if (!c) throw new Error('Email ' + me + ' chưa có trong sheet ' + CHECKER_SHEET);
    ss_().getSheetByName(CHECKER_SHEET).getRange(c.row, 3).setValue(available ? CFG.CHK_AVAILABLE : CFG.CHK_OFF);
    SpreadsheetApp.flush();
    if (available) dispatchQueue_();
    return { success: true };
  });
}

/** Nút "Kiểm Hàng": Chờ xếp hàng lên xe -> Đang Lên Hàng */
function startLoading(orderId) {
  return checkerTransition_(orderId, CFG.ST_WAIT_LOAD, CFG.ST_LOADING, 'Bắt đầu bốc xếp lên', false);
}

/** Nút "Đã Bốc Xếp Xong": Đang Lên Hàng -> Bốc Xếp Xong, giải phóng người kiểm hàng */
function finishLoading(orderId) {
  return checkerTransition_(orderId, CFG.ST_LOADING, CFG.ST_LOADING_DONE, 'Đã bốc xếp xong', true);
}

function checkerTransition_(orderId, fromStatus, toStatus, note, release) {
  return withLock_(() => {
    const me = currentUser_();
    if (!me) throw new Error('Không xác định được email người dùng');
    const sh = ss_().getSheetByName('Orders');
    const r = findOrderRow_(sh, orderId);
    if (!r) throw new Error('Không tìm thấy đơn ' + orderId);
    const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];

    if (!sameEmail_(row[OC.CHECKER - 1], me)) throw new Error('Đơn ' + orderId + ' không được phân công cho bạn');
    if (row[OC.STATUS - 1] !== fromStatus) {
      throw new Error(`Đơn đang ở trạng thái "${row[OC.STATUS - 1]}", không phải "${fromStatus}"`);
    }

    // Chuyến xe = 1 đơn: chuyển luôn các đơn khác của chuyến mà người này đang giữ ở cùng trạng thái
    const tripId = String(row[OC.TRIP - 1] || '').trim();
    const ids = [orderId];
    if (tripId) tripOrderIds_(tripId).forEach(id => { if (id !== orderId) ids.push(id); });
    const changed = [];
    ids.forEach(id => {
      const rr = id === orderId ? r : findOrderRow_(sh, id);
      if (!rr) return;
      const rw = id === orderId ? row : sh.getRange(rr, 1, 1, ORDER_COLS).getValues()[0];
      if (id !== orderId && (!sameEmail_(rw[OC.CHECKER - 1], me) || rw[OC.STATUS - 1] !== fromStatus)) return;
      sh.getRange(rr, OC.STATUS, 1, 3).setValues([[toStatus, new Date(), me]]);
      recordStatusHistory(id, fromStatus, toStatus, note + (tripId ? ` (chuyến ${tripId})` : ''));
      changed.push(id);
    });

    if (release) {
      SpreadsheetApp.flush();
      dispatchQueue_(); // người kiểm hết giữ đơn -> nhận ngay đơn tiếp theo trong hàng chờ (nếu không Off)
    }
    return { success: true, changed, tripId };
  });
}

/**
 * ADMIN: Giao lại đơn cho người kiểm khác (người cũ vắng, bận việc khác...).
 * Đơn quay về "Chờ Xếp Hàng Lên Xe", bỏ người kiểm cũ, rồi phân phối cho người rảnh KHÁC.
 * @param {boolean} setOldOff true = chuyển người kiểm cũ sang Off (vắng mặt) để không nhận đơn mới
 */
function reassignOrder(orderId, setOldOff) {
  return withLock_(() => {
    requireAdmin_();
    const sh = ss_().getSheetByName('Orders');
    const r = findOrderRow_(sh, orderId);
    if (!r) throw new Error('Không tìm thấy đơn ' + orderId);
    const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];
    const status = row[OC.STATUS - 1];
    const oldEmail = String(row[OC.CHECKER - 1] || '').trim();
    if (HOLDING_STATUSES.indexOf(status) < 0) {
      throw new Error(`Chỉ giao lại được đơn đang ở "${CFG.ST_WAIT_LOAD}" hoặc "${CFG.ST_LOADING}"`);
    }

    // Chuyến xe = 1 đơn: giao lại CẢ CHUYẾN (các đơn đang được giữ của chuyến)
    const tripId = String(row[OC.TRIP - 1] || '').trim();
    const ids = [orderId];
    if (tripId) tripOrderIds_(tripId).forEach(id => { if (id !== orderId) ids.push(id); });
    const skip = {};
    ids.forEach(id => {
      const rr = id === orderId ? r : findOrderRow_(sh, id);
      if (!rr) return;
      const rw = id === orderId ? row : sh.getRange(rr, 1, 1, ORDER_COLS).getValues()[0];
      const st = rw[OC.STATUS - 1];
      if (HOLDING_STATUSES.indexOf(st) < 0) return;
      const old = String(rw[OC.CHECKER - 1] || '').trim();
      sh.getRange(rr, OC.STATUS, 1, 3).setValues([[CFG.ST_WAIT_LOAD, new Date(), currentUser_()]]);
      sh.getRange(rr, OC.CHECKER).setValue('');
      recordStatusHistory(id, st, CFG.ST_WAIT_LOAD,
        'Admin giao lại, bỏ phân công: ' + (old || '(chưa có)') + (tripId ? ` (cả chuyến ${tripId})` : ''));
      if (old || oldEmail) skip[id] = old || oldEmail;
    });

    if (oldEmail && setOldOff) {
      const c = findChecker_(oldEmail);
      if (c) ss_().getSheetByName(CHECKER_SHEET).getRange(c.row, 3).setValue(CFG.CHK_OFF);
    }
    SpreadsheetApp.flush();

    const checker = dispatchQueue_(skip)[orderId] || null;
    return { success: true, checker, tripId };
  });
}

// ================== 7. DASHBOARD ==================
/** Giá trị ô -> kiểu gửi được qua google.script.run (Date trong kết quả làm cả kết quả thành null) */
function plain_(v) { return v instanceof Date ? v.toISOString() : v; }

function timeOf_(v) {
  if (v instanceof Date) return v.getTime();
  const t = new Date(v).getTime();
  return isNaN(t) ? 0 : t;
}

/** Danh sách đơn (dùng nội bộ, vd màn hình Kiểm Hàng): mặc định bỏ đơn đã đóng cũ */
function getOrders(opts) {
  return getOrdersData(opts).orders;
}

/**
 * ADMIN: đơn đang "Chờ IN Phiếu Xuất Hàng" — để báo đơn mới cần in (client gọi định kỳ ~25 giây).
 * Chỉ đọc sheet Orders (không đọc Order_Items) cho nhẹ. Không phải Admin -> [].
 * @return {Array<{orderId, createdDate, customerName, vehicleType, dailyNo, totalQty, gifts, createdBy}>} cũ nhất trước
 */
function getPrintQueue() {
  if (!isAdmin_()) return [];
  const sh = ss_().getSheetByName('Orders');
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ORDER_COLS).getValues()
    .filter(r => r[OC.ID - 1] !== '' && r[OC.STATUS - 1] === CFG.ST_NEW_XE_KHACH)
    .map(r => ({
      orderId: String(r[OC.ID - 1]), createdDate: toIso(r[OC.CREATED - 1]),
      customerName: String(r[OC.CUSTOMER - 1]), vehicleType: plain_(r[OC.VEHICLE - 1]),
      dailyNo: plain_(r[OC.DAILY_NO - 1]),
      totalQty: numOrNull_(r[OC.TOTAL_QTY - 1]), gifts: numOrNull_(r[OC.TOTAL_GIFT - 1]),
      createdBy: String(plain_(r[OC.UPDATED_BY - 1]) || '')   // lúc chờ in = người tạo đơn
    }))
    .sort((a, b) => timeOf_(a.createdDate) - timeOf_(b.createdDate));
}

/**
 * Cho màn hình Báo Cáo / Cập Nhật Trạng Thái.
 * opts.all = false (mặc định): chỉ tải đơn còn mở + đơn đã đóng cập nhật trong CFG.ORDER_DAYS ngày gần đây.
 * Trả về {orders, hidden (số đơn cũ không tải), total, ms}
 */
function getOrdersData(opts) {
  opts = opts || {};
  const t0 = Date.now();
  const ss = ss_();
  const ordersSheet = ss.getSheetByName('Orders');
  const itemsSheet = itemsSheet_();
  if (ordersSheet.getLastRow() <= 1) return { orders: [], hidden: 0, total: 0, ms: 0 };

  const ordersData = ordersSheet.getRange(2, 1, ordersSheet.getLastRow() - 1, ORDER_COLS).getValues();
  const itemsData = itemsSheet.getLastRow() > 1 ? itemsSheet.getRange(2, 1, itemsSheet.getLastRow() - 1, ITEM_COLS).getValues() : [];
  const pm = productMap_();
  const tRead = Date.now();

  const closed = [CFG.ST_DONE, CFG.ST_CANCEL];
  const cutoff = Date.now() - CFG.ORDER_DAYS * 86400000;
  const all = ordersData.filter(row => row[0]);
  const keep = opts.all ? all : all.filter(row =>
    closed.indexOf(row[OC.STATUS - 1]) < 0 ||
    timeOf_(row[OC.UPDATED - 1] || row[OC.CREATED - 1]) >= cutoff);
  const keepIds = {};
  keep.forEach(row => { keepIds[String(row[0])] = true; });

  const itemsMap = {};
  itemsData.forEach(row => {
    if (!keepIds[String(row[0])]) return;         // chỉ dựng dòng hàng của đơn được tải
    if (!itemsMap[row[0]]) itemsMap[row[0]] = [];
    const p = pm[String(row[1]).trim()] || {};
    // Ưu tiên kg đã chụp lúc tạo đơn; đơn cũ (chưa có) thì lấy kg hiện tại của sản phẩm
    const snap = parseKg_(row[4]);
    const kgPerUnit = snap != null ? snap : (p.kg != null ? p.kg : null);
    const qty = Number(row[3]) || 0;
    itemsMap[row[0]].push({
      code: plain_(row[1]), name: plain_(row[2]), qty: plain_(row[3]), unit: plain_(p.unit || ''), kgPerUnit: kgPerUnit,
      kg: kgPerUnit != null ? Math.round(qty * kgPerUnit * 100) / 100 : null,
      checkedBy: String(plain_(row[IC_CHECKED - 1]) || '').trim(),  // trống = chưa kiểm
      // Giá đã lưu (null = không có giá / đơn chưa lưu giá)
      unitPrice: numOrNull_(row[IC_PRICE - 1]), amount: numOrNull_(row[IC_PRICE]), gift: numOrNull_(row[IC_PRICE + 1])
    });
  });

  const orders = keep.map(row => {
    const oId = String(row[0]);
    const items = itemsMap[row[0]] || [];
    const totalKg = items.reduce((s, i) => s + (i.kg != null ? i.kg : 0), 0);
    return {
      orderId: oId, createdDate: toIso(row[1]), customerName: String(row[2]), vehicleType: plain_(row[3]),
      deliveryAddress: plain_(row[4]), deliveryDate: toIso(row[5]), remarks: plain_(row[6]), status: plain_(row[7]),
      lastUpdated: toIso(row[8]), updatedBy: plain_(row[9]),
      dailyNo: plain_(row[OC.DAILY_NO - 1]), checker: plain_(row[OC.CHECKER - 1]), printCount: Number(row[OC.PRINT_COUNT - 1] || 0),
      totalItems: items.reduce((sum, item) => sum + Number(item.qty), 0),
      productSummary: items.map(i => `${i.name} (x${i.qty})`).join(', '),
      totalKg: Math.round(totalKg * 100) / 100,
      missingKg: items.some(i => i.kg == null),
      tripId: String(row[OC.TRIP - 1] || '').trim(),
      driver: String(plain_(row[OC.DRIVER - 1]) || '').trim(),
      truck: String(plain_(row[OC.TRUCK - 1]) || '').trim(),
      customerCode: String(plain_(row[OC.CUST_CODE - 1]) || '').trim(),
      region: String(plain_(row[OC.REGION - 1]) || '').trim().toUpperCase(),
      priceTotal: numOrNull_(row[OC.TOTAL_AMOUNT - 1]),      // null = đơn chưa lưu giá
      giftTotal: numOrNull_(row[OC.TOTAL_GIFT - 1]),
      items: items
    };
  }).reverse();

  const ms = Date.now() - t0;
  // Xem ở Apps Script > Executions để biết chậm do đọc sheet hay do số lượng đơn
  console.log(`getOrdersData: ${ordersData.length} dòng Orders, ${itemsData.length} dòng Order_Items, ` +
    `tải ${orders.length}/${all.length} đơn, đọc sheet ${tRead - t0}ms, tổng ${ms}ms`);
  return { orders, hidden: all.length - keep.length, total: all.length, ms };
}

// ================== 8. CẬP NHẬT TRẠNG THÁI (thủ công) ==================
/**
 * Đổi trạng thái thủ công.
 * @param {boolean=} wholeTrip true + đơn thuộc chuyến (Orders cột P) -> đổi luôn các đơn khác trong chuyến.
 *   Đơn khác đã đóng (Đã In Hóa Đơn / Hủy) hoặc đã ở đúng trạng thái mới thì bỏ qua.
 * @return {{success, changed:string[], skipped:string[], tripId:string}}
 */
function updateOrderStatus(orderId, newStatus, remarks, wholeTrip) {
  return withLock_(() => {
    const sh = ss_().getSheetByName('Orders');
    const r = findOrderRow_(sh, orderId);
    if (!r) throw new Error('Order not found');
    const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];
    const user = Session.getActiveUser().getEmail() || 'Unknown User';
    const tripId = String(row[OC.TRIP - 1] || '').trim();
    const closed = [CFG.ST_DONE, CFG.ST_CANCEL];

    const targets = [orderId];
    if (wholeTrip && tripId) tripOrderIds_(tripId).forEach(id => { if (id !== orderId) targets.push(id); });

    const changed = [], skipped = [];
    let redispatch = false;
    targets.forEach(id => {
      const rr = id === orderId ? r : findOrderRow_(sh, id);
      if (!rr) return;
      const rw = id === orderId ? row : sh.getRange(rr, 1, 1, ORDER_COLS).getValues()[0];
      const oldStatus = rw[OC.STATUS - 1];
      if (id !== orderId && (oldStatus === newStatus || closed.indexOf(oldStatus) > -1)) { skipped.push(id); return; }

      sh.getRange(rr, OC.STATUS, 1, 3).setValues([[newStatus, new Date(), user]]);
      const note = id === orderId ? remarks : `[Theo chuyến ${tripId}, đổi từ đơn ${orderId}] ${remarks || ''}`.trim();
      recordStatusHistory(id, oldStatus, newStatus, note);

      // Lùi về trước bước in phiếu -> bỏ người kiểm, để khi in lại sẽ được phân phối mới
      if ([CFG.ST_NEW_XE_KHACH, CFG.ST_NEW_XE_NHA].indexOf(newStatus) > -1) sh.getRange(rr, OC.CHECKER).setValue('');

      // Chỉ phân phối lại khi việc đổi trạng thái có thể làm thay đổi hàng chờ / người rảnh
      const wasHolding = HOLDING_STATUSES.indexOf(oldStatus) > -1;
      const nowHolding = HOLDING_STATUSES.indexOf(newStatus) > -1;
      if (wasHolding !== nowHolding || newStatus === CFG.ST_WAIT_LOAD) redispatch = true;
      changed.push(id);
    });

    let assigned = {};
    if (redispatch) {
      SpreadsheetApp.flush();
      assigned = dispatchQueue_();
    }
    // Người kiểm vừa được giao cho đơn này (chuyến xe: cả chuyến cùng 1 người)
    return { success: true, changed, skipped, tripId, checker: assigned[orderId] || null };
  });
}

/** Sửa ghi chú đơn hàng (Orders cột G). Không đổi trạng thái; ghi lịch sử nội dung cũ -> mới. */
function updateOrderRemarks(orderId, remarks) {
  return withLock_(() => {
    const text = String(remarks == null ? '' : remarks).trim().substring(0, 500);
    const sh = ss_().getSheetByName('Orders');
    const r = findOrderRow_(sh, orderId);
    if (!r) throw new Error('Không tìm thấy đơn ' + orderId);
    const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];
    const oldText = String(row[OC.REMARKS - 1] || '').trim();
    if ([CFG.ST_DONE, CFG.ST_CANCEL].indexOf(row[OC.STATUS - 1]) > -1) {
      throw new Error(`Đơn đã đóng ("${row[OC.STATUS - 1]}"), không thể sửa ghi chú`);
    }
    if (oldText === text) return { success: true, remarks: text };

    sh.getRange(r, OC.REMARKS).setValue(text);
    sh.getRange(r, OC.UPDATED, 1, 2).setValues([[new Date(), currentUser_() || 'Unknown User']]);
    const status = row[OC.STATUS - 1];
    recordStatusHistory(orderId, status, status, `Sửa ghi chú: "${oldText || '(trống)'}" → "${text || '(trống)'}"`);
    return { success: true, remarks: text };
  });
}

/** "yyyy-MM-dd" (từ <input type=date>) -> Date theo múi giờ script. null nếu sai định dạng */
function parseDateInput_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

/** Xóa toàn bộ dòng Order_Items của 1 đơn rồi ghi danh sách mới. Gọi khi đang giữ lock. */
function replaceOrderItems_(orderId, newRows) {
  const sh = itemsSheet_();
  const id = String(orderId);
  if (sh.getLastRow() > 1) {
    const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0]));
    // Xóa từ dưới lên, gom các dòng liền nhau để xóa 1 lần
    let i = ids.length - 1;
    while (i >= 0) {
      if (ids[i] !== id) { i--; continue; }
      let j = i;
      while (j > 0 && ids[j - 1] === id) j--;
      sh.deleteRows(j + 2, i - j + 1);
      i = j - 1;
    }
  }
  if (newRows.length) sh.getRange(sh.getLastRow() + 1, 1, newRows.length, ITEM_COLS).setValues(newRows);
}

/**
 * Sửa đơn (dùng khi điều chỉnh để ghép chuyến): địa chỉ giao, ngày giao, sản phẩm + số lượng.
 * d = {deliveryAddress, deliveryDate:'yyyy-MM-dd', items:[{productCode, productName, quantity}]}
 * Kg/ĐVT: sản phẩm đã có trong đơn giữ kg đã chụp; sản phẩm mới lấy kg hiện tại. Ghi lịch sử thay đổi.
 */
function updateOrderDetails(orderId, d) {
  return withLock_(() => {
    d = d || {};
    const items = (d.items || []).map(it => ({
      code: String(it.productCode == null ? '' : it.productCode).trim(),
      name: String(it.productName == null ? '' : it.productName).trim(),
      qty: Number(it.quantity)
    }));
    if (!items.length) throw new Error('Đơn hàng phải có ít nhất 1 sản phẩm');
    items.forEach(it => {
      if (!it.code) throw new Error('Có dòng chưa chọn sản phẩm');
      if (!isFinite(it.qty) || it.qty <= 0) throw new Error(`Số lượng không hợp lệ cho sản phẩm ${it.code}`);
    });

    const sh = ss_().getSheetByName('Orders');
    const r = findOrderRow_(sh, orderId);
    if (!r) throw new Error('Không tìm thấy đơn ' + orderId);
    const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];
    const status = row[OC.STATUS - 1];
    if ([CFG.ST_DONE, CFG.ST_CANCEL].indexOf(status) > -1) {
      throw new Error(`Đơn đã đóng ("${status}"), không thể sửa`);
    }

    const changes = [];
    const oldAddr = String(row[OC.ADDRESS - 1] || '').trim();
    const addr = d.deliveryAddress == null ? oldAddr : String(d.deliveryAddress).trim().substring(0, 300);
    if (!addr) throw new Error('Địa chỉ giao trống');
    if (addr !== oldAddr) changes.push(`Địa chỉ: "${oldAddr}" → "${addr}"`);

    let dateVal = row[OC.DELIV_DATE - 1];
    if (d.deliveryDate) {
      const nd = parseDateInput_(d.deliveryDate);
      if (!nd) throw new Error('Ngày giao không hợp lệ: ' + d.deliveryDate);
      const oldTxt = fmtDateVN_(dateVal), newTxt = fmtDateVN_(nd);
      if (oldTxt !== newTxt) { changes.push(`Ngày giao: ${oldTxt} → ${newTxt}`); dateVal = nd; }
    }

    // So sánh số lượng theo mã SP
    const oldItems = getOrderItems_(orderId);
    const sumBy = list => list.reduce((m, i) => { const c = String(i.code).trim(); m[c] = (m[c] || 0) + (Number(i.qty) || 0); return m; }, {});
    const oldQ = sumBy(oldItems), newQ = sumBy(items);
    const nameOf = {};
    oldItems.forEach(i => { nameOf[String(i.code).trim()] = i.name; });
    items.forEach(i => { nameOf[i.code] = i.name || nameOf[i.code]; });
    const itemChanges = [];
    Object.keys(newQ).forEach(c => {
      if (!(c in oldQ)) itemChanges.push(`+${nameOf[c]} x${newQ[c]}`);
      else if (oldQ[c] !== newQ[c]) itemChanges.push(`${nameOf[c]}: ${oldQ[c]} → ${newQ[c]}`);
    });
    Object.keys(oldQ).forEach(c => { if (!(c in newQ)) itemChanges.push(`-${nameOf[c]}`); });
    const sameOrder = oldItems.length === items.length &&
      oldItems.every((o, k) => String(o.code).trim() === items[k].code && String(o.name) === items[k].name);
    if (itemChanges.length) changes.push('Hàng: ' + itemChanges.join(', '));
    // Đơn chưa có giá (tạo trước khi có tính năng lưu giá): bấm Lưu dù không sửa gì cũng ghi giá
    const oldTotal = numOrNull_(row[OC.TOTAL_AMOUNT - 1]);
    if (!changes.length && sameOrder && oldTotal != null) return { success: true, unchanged: true };

    // Giá: khu vực đã lưu trên đơn (lúc tạo); đơn cũ chưa có -> lấy khu vực hiện tại của khách.
    // Luôn tính lại TẤT CẢ dòng: đổi số lượng 1 dòng có thể đổi tổng số bao -> đổi bậc giá mọi dòng.
    let custCode = String(row[OC.CUST_CODE - 1] || '').trim();
    let region = String(row[OC.REGION - 1] || '').trim().toUpperCase();
    if (!region) {
      const c = findCustomer_(custCode, row[OC.CUSTOMER - 1]);
      if (c) { custCode = c.code; region = c.region; }
    }
    const pc = calcOrderPrices_(region, items);
    ensurePriceHeaders_();

    const pm = productMap_();
    const oldKg = {}, oldChecked = {};
    oldItems.forEach(i => {
      const c = String(i.code).trim();
      if (i.kgPerUnit != null) oldKg[c] = i.kgPerUnit;
      if (i.checkedBy) oldChecked[c] = i.checkedBy;
    });
    const rows = items.map((it, k) => {
      const p = pm[it.code];
      const kg = it.code in oldKg ? oldKg[it.code] : (p && p.kg != null ? p.kg : '');
      // Giữ dấu "đã kiểm" nếu số lượng sản phẩm đó không đổi; đổi số lượng -> phải kiểm lại
      const chk = oldChecked[it.code] && oldQ[it.code] === newQ[it.code] ? oldChecked[it.code] : '';
      const l = pc.lines[k];
      return [orderId, it.code, it.name, it.qty, kg, chk, l.price, l.amount, l.gift];
    });
    replaceOrderItems_(orderId, rows);

    sh.getRange(r, OC.ADDRESS, 1, 2).setValues([[addr, dateVal]]);
    sh.getRange(r, OC.UPDATED, 1, 2).setValues([[new Date(), currentUser_() || 'Unknown User']]);
    sh.getRange(r, OC.CUST_CODE, 1, 5)
      .setValues([[custCode ? asText_(custCode) : '', pc.region, pc.totalQty, pc.gifts, pc.total]]);

    const newTotal = pc.total === '' ? null : pc.total;
    if (oldTotal !== newTotal) {
      changes.push(`Tổng tiền: ${oldTotal == null ? '(chưa có)' : fmtKg_(oldTotal)} → ${newTotal == null ? '(không tính được)' : fmtKg_(newTotal)} đ`);
    }
    recordStatusHistory(orderId, status, status, ('Sửa đơn: ' + (changes.join('; ') || 'sắp xếp lại dòng hàng')).substring(0, 1000));
    return { success: true, total: pc.total, region: pc.region, missingPrice: pc.missing };
  });
}

// ================== 9. LỊCH SỬ ==================
function recordStatusHistory(orderId, oldStatus, newStatus, remarks) {
  const sheet = ss_().getSheetByName('Status_History');
  const historyId = 'HST-' + Utilities.getUuid().substring(0, 8).toUpperCase();
  const user = Session.getActiveUser().getEmail() || 'Unknown User';
  sheet.appendRow([historyId, orderId, oldStatus, newStatus, new Date(), user, remarks]);
}

function getOrderHistory(orderId) {
  const sheet = ss_().getSheetByName('Status_History');
  if (sheet.getLastRow() <= 1) return [];
  const data = sheet.getRange(2, 1, sheet.getLastRow() - 1, 7).getValues();
  return data.filter(row => row[1] === orderId).map(row => ({
    oldStatus: row[2], newStatus: row[3], date: toIso(row[4]), user: row[5], remarks: row[6]
  }));
}

// ================== 9b. DEBUG ==================
/** Tìm Date đầu tiên trong kết quả (Date làm google.script.run trả về null). Trả về đường dẫn hoặc '' */
function findDate_(v, path, depth) {
  if (v instanceof Date) return path || '(gốc)';
  if (!v || typeof v !== 'object' || (depth || 0) > 6) return '';
  const keys = Array.isArray(v) ? v.map((_, i) => i) : Object.keys(v);
  for (let k = 0; k < keys.length; k++) {
    const p = findDate_(v[keys[k]], (path || '') + '[' + keys[k] + ']', (depth || 0) + 1);
    if (p) return p;
  }
  return '';
}

/**
 * CHẠY TAY trong trình soạn thảo Apps Script: chọn hàm "debugStartup" > Run, rồi xem Execution log.
 * Kiểm tra từng bước khởi động web app: sheet nào thiếu, bước nào lỗi / chậm, dữ liệu có Date gây null không.
 */
function debugStartup() {
  const step = (name, fn) => {
    const t = Date.now();
    try {
      const r = fn();
      console.log(`OK   ${name}: ${Date.now() - t}ms${r !== undefined ? ' — ' + r : ''}`);
    } catch (e) {
      console.error(`LỖI ${name} (${Date.now() - t}ms): ${e && e.stack || e}`);
    }
  };
  console.log(`APP_VERSION ${APP_VERSION} | user: "${currentUser_()}" | admin: ${isAdmin_()} | timezone: ${Session.getScriptTimeZone()}`);
  ['Orders', 'Order_Items', 'Products', 'Customers', 'Settings', 'Status_History', CHECKER_SHEET].forEach(n =>
    step('sheet ' + n, () => {
      const sh = ss_().getSheetByName(n);
      if (!sh) throw new Error('THIẾU sheet "' + n + '"');
      return `${sh.getLastRow()} dòng có dữ liệu, ${sh.getLastColumn()} cột (sheet có ${sh.getMaxRows()} dòng)`;
    }));
  step('getInitialData', () => {
    const d = getInitialData();
    const bad = findDate_(d);
    return `${d.customers.length} khách, ${d.products.length} SP, ${d.vehicles.length} loại xe, ` +
      `${Math.round(JSON.stringify(d).length / 1024)} KB` + (bad ? ` — CÓ Ô KIỂU NGÀY tại ${bad} (sẽ làm app treo)` : '');
  });
  step('getOrdersData', () => {
    const d = getOrdersData({});
    const bad = findDate_(d);
    return `tải ${d.orders.length}/${d.total} đơn, ${Math.round(JSON.stringify(d).length / 1024)} KB` +
      (bad ? ` — CÓ Ô KIỂU NGÀY tại ${bad}` : '');
  });
  step('getCheckerBoard', () => getCheckerBoard().tasks.length + ' đơn đang kiểm của bạn');
}

// ================== 10. CÀI ĐẶT 1 LẦN ==================
/** Chạy 1 lần từ trình soạn thảo: tạo sheet Checkers, header cột mới, thêm trạng thái mới vào Settings */
function setupXeKhachFeature() {
  const ss = ss_();
  let c = ss.getSheetByName(CHECKER_SHEET);
  if (!c) {
    c = ss.insertSheet(CHECKER_SHEET);
    c.getRange(1, 1, 1, 5).setValues([['Email', 'Tên', 'Trạng Thái', 'Đơn Đang Giữ', 'Lần Nhận Cuối']]).setFontWeight('bold');
  }
  // Cột C chỉ còn Available / Off (Busy được tính tự động từ Orders)
  c.getRange('C2:C200').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList([CFG.CHK_AVAILABLE, CFG.CHK_OFF]).build());
  c.getRange(1, 4).setValue('Đơn Đang Giữ (tự động)');
  const osh = ss.getSheetByName('Orders');
  ensureCols_(osh, ORDER_COLS);
  osh.getRange(1, OC.DAILY_NO, 1, 8)
    .setValues([['STT Ngày', 'Người Kiểm Hàng', 'Số Lần In', 'Bốc Xếp Lên', 'Bốc Xếp Xuống', 'Mã Chuyến', 'Tài Xế', 'Xe']])
    .setFontWeight('bold');
  ensurePriceHeaders_();   // Orders S–W, Order_Items G–I (chỉ ghi nếu đang trống)

  const ish = itemsSheet_();
  ish.getRange(1, 5, 1, 2).setValues([['Kg/ĐVT', 'Đã Kiểm']]).setFontWeight('bold');

  const psh = ss.getSheetByName('Products');
  ensureCols_(psh, PRODUCT_COLS);
  psh.getRange(1, 5).setValue('Kg/ĐVT').setFontWeight('bold');

  crewSheet_();
  crewStaffSheet_();
  tripSheet_();
  driverSheet_();
  truckSheet_();
  simpleSheet_(REGION_SHEET, REGION_HEADERS);   // dán dữ liệu KHU_VUC vào đây
  simpleSheet_(PRICE_SHEET, PRICE_HEADERS);     // dán dữ liệu BANG_GIA vào đây
  const csh = ss.getSheetByName('Customers');
  ensureCols_(csh, CUST_COLS);
  if (!String(csh.getRange(1, CUST_REGION_COL).getValue()).trim()) {   // giữ tiêu đề đang có
    csh.getRange(1, CUST_REGION_COL).setValue('Khu Vực').setFontWeight('bold');
  }

  const st = ss.getSheetByName('Settings');
  const existing = st.getLastRow() > 1 ? st.getRange(2, 1, st.getLastRow() - 1, 2).getValues() : [];

 syncSettingsFromConfig();

  
}

function syncSettingsFromConfig(){
  //Danh sách trạng thái Status lấy từ khóa ST_* trong CFG
  const statuses = [
    CFG.ST_NEW_XE_NHA, 
    CFG.ST_NEW_XE_KHACH,
    CFG.ST_WAIT_LOAD, 
    CFG.ST_LOADING,
    CFG.ST_LOADING_DONE,
    CFG.ST_DONE,
    CFG.ST_CANCEL
  ];

  const st = ss_().getSheetByName('Settings');
  const existing = st.getLastRow() > 1 ? st.getRange(2, 1, st.getLastRow() - 1, 2).getValues() : [];

 statuses.forEach(s => {
    if (s && !existing.some(r => String(r[0]).trim() === 'Status' && String(r[1]).trim() === String(s))) 
    {
      st.appendRow(['Status', s]);
      existing.push(['Status', s]); // Cập nhật mảng tạm để tránh trùng trong cùng 1 lần chạy
    }
  });

// 2. Danh sách trạng thái kiểm tra / sẵn sàng (CheckStatus) lấy từ CHK_*
  const checkStatuses = [          // Busy không lưu, được tính từ Orders
    CFG.CHK_AVAILABLE,
    CFG.CHK_OFF
  ];

  checkStatuses.forEach(c => {
    if (c && !existing.some(r => String(r[0]).trim() === 'CheckStatus' && String(r[1]).trim() === String(c))) {
      st.appendRow(['CheckStatus', c]);
      existing.push(['CheckStatus', c]);
    }
  });

  // 3. Công ty mặc định (Company) - chỉ thêm nếu chưa có dòng Company nào
  if (CFG.DEFAULT_COMPANY && !existing.some(r => String(r[0]).trim() === 'Company')) {
    st.appendRow(['Company', CFG.DEFAULT_COMPANY]);
    existing.push(['Company', CFG.DEFAULT_COMPANY]);
  }
}