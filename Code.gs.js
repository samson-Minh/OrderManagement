// Code.gs

// ================== CẤU HÌNH ==================
const CFG = {
  PRINT_VEHICLES: ['XE_KHACH'],           // Loại xe cần in phiếu xuất hàng + giao người kiểm hàng
  ST_NEW_XE_NHA: 'Chờ Điều Phối',
  ST_NEW_XE_KHACH: 'Chờ IN Phiếu Xuất Hàng',
  ST_WAIT_LOAD: 'Chờ Xếp Hàng Lên Xe',
  ST_LOADING: 'Đang Lên Hàng',
  ST_LOADING_DONE: 'Bốc Xếp Xong',
  ST_DONE: 'Đã In Hóa Đơn',
  ST_CANCEL: 'Hủy',
  CHK_AVAILABLE: 'Available',
  CHK_OFF: 'Off',
  DEFAULT_COMPANY: 'Cơ Sở Phúc Đạt'           // Hoặc thêm dòng [Company | Tên công ty] vào sheet Settings
};

// Cột sheet Orders (1-based). K, L, M là cột MỚI.
const OC = {
  ID: 1, CREATED: 2, CUSTOMER: 3, VEHICLE: 4, ADDRESS: 5, DELIV_DATE: 6, REMARKS: 7,
  STATUS: 8, UPDATED: 9, UPDATED_BY: 10,
  DAILY_NO: 11,     // K: Số thứ tự trong ngày
  CHECKER: 12,      // L: Email người kiểm hàng
  PRINT_COUNT: 13,  // M: Số lần in phiếu
  CREW_UP: 14,      // N: Bốc xếp lên (danh sách của lần in / in lại gần nhất)
  CREW_DOWN: 15     // O: Bốc xếp xuống (danh sách của lần in / in lại gần nhất)
};
const ORDER_COLS = 15;

// Sheet Products: A Mã | B Tên | C Mô tả | D ĐVT | E Kg/ĐVT
const PRODUCT_COLS = 5;
// Sheet Order_Items: A Mã đơn | B Mã SP | C Tên SP | D Số lượng | E Kg/ĐVT (chụp lại lúc tạo đơn)
const ITEM_COLS = 5;

// Sheet Checkers: A Email | B Tên | C Trạng Thái (Available/Off) | D Đơn Đang Giữ | E Lần Nhận Cuối
const CHECKER_SHEET = 'Checkers';

// Sheet BocXep: A Loại xe | B Nhóm (Lên/Xuống) | C Tên   (danh sách bốc xếp đang phân cho từng loại xe)
const CREW_SHEET = 'BocXep';
const CREW_UP = 'Lên';
const CREW_DOWN = 'Xuống';
// Sheet NhanVienBocXep: A Tên | B Ghi chú   (danh sách nhân viên để chọn)
const CREW_STAFF_SHEET = 'NhanVienBocXep';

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
  list.forEach(m => sendCheckerEmail_(m.checker, m.orderId));
}

/** STT trong ngày, tự reset về 1 khi sang ngày mới (theo múi giờ của script). Gọi khi đang giữ lock. */
function nextDailyNo_() {
  const props = PropertiesService.getScriptProperties();
  const today = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd');
  const n = props.getProperty('DAILY_NO_DATE') === today
    ? Number(props.getProperty('DAILY_NO_VAL') || 0) + 1
    : 1;
  props.setProperties({ DAILY_NO_DATE: today, DAILY_NO_VAL: String(n) });
  return n;
}

// ================== 3. DỮ LIỆU KHỞI TẠO ==================
function getInitialData() {
  const ss = ss_();
  ensureCols_(ss.getSheetByName('Orders'), ORDER_COLS);
  ensureCols_(ss.getSheetByName('Order_Items'), ITEM_COLS);
  ensureCols_(ss.getSheetByName('Products'), PRODUCT_COLS);

  const custSheet = ss.getSheetByName('Customers');
  const customers = custSheet.getLastRow() > 1 ? custSheet.getRange(2, 1, custSheet.getLastRow() - 1, 4).getValues() : [];

  const prodSheet = ss.getSheetByName('Products');
  const products = prodSheet.getLastRow() > 1 ? prodSheet.getRange(2, 1, prodSheet.getLastRow() - 1, PRODUCT_COLS).getValues() : [];

  const setSheet = ss.getSheetByName('Settings');
  const settingsData = setSheet.getLastRow() > 1 ? setSheet.getRange(2, 1, setSheet.getLastRow() - 1, 2).getValues() : [];

  return {
    customers: customers.map(c => ({ code: c[0], name: c[1], phone: c[2], address: c[3] })),
    products: products.filter(p => p[0] !== '').map(p => ({ code: p[0], name: p[1], desc: p[2], unit: p[3], kg: parseKg_(p[4]) })),
    vehicles: settingsData.filter(r => r[0] === 'Vehicle').map(r => r[1]),
    statuses: settingsData.filter(r => r[0] === 'Status').map(r => r[1]),
    currentUser: currentUser_(),
    isAdmin: isAdmin_(),
    cfg: {
      printVehicles: CFG.PRINT_VEHICLES,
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
    const itemsSheet = ss.getSheetByName('Order_Items');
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
    const dailyNo = nextDailyNo_();
    const status = needPrint ? CFG.ST_NEW_XE_KHACH : CFG.ST_NEW_XE_NHA;

    ordersSheet.appendRow([
      orderId, timestamp, orderData.customerName, orderData.vehicleType,
      orderData.deliveryAddress, orderData.deliveryDate, orderData.remarks,
      status, timestamp, user,
      dailyNo, '', 0,                             // Số lần in = 0, tăng khi bấm In Phiếu
      '', ''                                      // Bốc xếp lên / xuống: điền lúc in phiếu lần đầu
    ]);

    // Chụp lại kg/ĐVT hiện tại của sản phẩm -> đổi kg sau này không làm sai đơn cũ
    const pm = productMap_();
    const itemRows = orderData.items.map(item => {
      const p = pm[String(item.productCode).trim()];
      return [orderId, item.productCode, item.productName, item.quantity, p && p.kg != null ? p.kg : ''];
    });
    itemsSheet.getRange(itemsSheet.getLastRow() + 1, 1, itemRows.length, ITEM_COLS).setValues(itemRows);

    recordStatusHistory(orderId, 'None', status, `Tạo đơn ${orderData.vehicleType} - STT ${dailyNo}`);

    return { success: true, orderId, dailyNo, needPrint };
  });
}

// ================== 5. IN / IN LẠI PHIẾU ==================
function getOrderItems_(orderId) {
  const sh = ss_().getSheetByName('Order_Items');
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, ITEM_COLS).getValues()
    .filter(r => r[0] === orderId)
    .map(r => ({ code: r[1], name: r[2], qty: r[3], kgPerUnit: parseKg_(r[4]) }));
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
    const cnt = p.data.printCount + 1;
    sh.getRange(p.rowIndex, OC.PRINT_COUNT).setValue(cnt);

    // Mỗi lần in / in lại: lấy danh sách bốc xếp MỚI NHẤT của LOẠI XE của đơn và lưu vào đơn
    // (cột N, O = danh sách của lần in gần nhất)
    const crew = crewForVehicle_(p.data.vehicleType);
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

/** email -> orderId đang giữ, tính từ Orders (nguồn sự thật duy nhất) */
function checkerLoad_(orders) {
  const load = {};
  orders.forEach(o => {
    const e = normEmail_(o[OC.CHECKER - 1]);
    if (e && HOLDING_STATUSES.indexOf(o[OC.STATUS - 1]) > -1) load[e] = o[OC.ID - 1];
  });
  return load;
}

/**
 * Giao các đơn "Chờ Xếp Hàng Lên Xe" chưa có người kiểm cho người kiểm KHÔNG Off và KHÔNG đang giữ đơn.
 * Đơn cũ được giao trước; người lâu chưa nhận đơn nhất được ưu tiên. Gọi khi đang giữ lock.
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

  for (let i = 0; i < orders.length; i++) {
    const o = orders[i];
    if (o[OC.STATUS - 1] !== CFG.ST_WAIT_LOAD || o[OC.CHECKER - 1]) continue;
    const orderId = o[OC.ID - 1];

    let best = -1;
    chk.forEach((c, k) => {
      const e = normEmail_(c[0]);
      if (!e || isOff_(c[2]) || load[e] || e === normEmail_(skip[orderId])) return;
      if (best < 0 || t(c[4]) < t(chk[best][4])) best = k;
    });
    if (best < 0) continue; // không có ai rảnh cho đơn này -> nằm trong hàng chờ

    const now = new Date();
    const email = String(chk[best][0]).trim();
    chk[best][4] = now;
    load[normEmail_(email)] = orderId;
    csh.getRange(best + 2, 5).setValue(now);                 // E: Lần Nhận Cuối
    osh.getRange(i + 2, OC.CHECKER).setValue(email);

    const checker = { email: email, name: chk[best][1] || email };
    assigned[orderId] = checker;
    recordStatusHistory(orderId, CFG.ST_WAIT_LOAD, CFG.ST_WAIT_LOAD, 'Phân công kiểm hàng: ' + checker.name);
    pendingMails_.push({ checker, orderId }); // gửi sau khi nhả lock (xem withLock_)
  }

  // D: Đơn Đang Giữ — chỉ để xem trên sheet
  if (chk.length) csh.getRange(2, 4, chk.length, 1).setValues(chk.map(c => [load[normEmail_(c[0])] || '']));
  return assigned;
}

function sendCheckerEmail_(checker, orderId) {
  try {
    const p = readPrintData_(orderId).data;
    const url = ScriptApp.getService().getUrl() + '?view=checker';
    // Bảng hàng giống phiếu in: không có mã hàng, có Số kg từng dòng + dòng tổng
    const totalQty = p.items.reduce((s, i) => s + (Number(i.qty) || 0), 0);
    const totalKg = p.items.reduce((s, i) => s + (i.kg != null ? Number(i.kg) : 0), 0);
    const missingKg = p.items.some(i => i.kg == null);
    const td = 'style="border:1px solid #999;padding:6px"';
    const rows = p.items.map((it, i) =>
      `<tr><td ${td} align="center">${i + 1}</td><td ${td}>${escHtml_(it.name)}</td>` +
      `<td ${td} align="center">${escHtml_(it.unit)}</td><td ${td} align="right"><b>${escHtml_(it.qty)}</b></td>` +
      `<td ${td} align="right">${it.kg != null ? fmtKg_(it.kg) : '—'}</td></tr>`).join('');
    MailApp.sendEmail({
      to: checker.email,
      subject: `[Kiểm hàng] STT ${p.dailyNo} - ${orderId} - ${p.customerName}`,
      htmlBody:
        `<p>Chào ${escHtml_(checker.name)},</p>` +
        `<p>Bạn được phân công kiểm hàng cho đơn <b>${orderId}</b> (STT trong ngày: <b>${p.dailyNo}</b>).</p>` +
        `<p>Khách hàng: <b>${escHtml_(p.customerName)}</b><br>Địa chỉ giao: ${escHtml_(p.deliveryAddress)}<br>` +
        `Ngày giao: ${escHtml_(fmtDateVN_(p.deliveryDate))}<br>Loại xe: ${escHtml_(p.vehicleType)}<br>` +
        `Bốc xếp lên: ${escHtml_(p.crewUp || '—')}<br>Bốc xếp xuống: ${escHtml_(p.crewDown || '—')}<br>` +
        `Ghi chú: ${escHtml_(p.remarks)}</p>` +
        `<table cellspacing="0" style="border-collapse:collapse">` +
        `<tr style="background:#eee"><th ${td}>#</th><th ${td}>Tên hàng</th><th ${td}>ĐVT</th><th ${td}>SL</th><th ${td}>Số kg</th></tr>` +
        rows +
        `<tr><td ${td} colspan="3" align="right"><b>Tổng cộng</b></td><td ${td} align="right"><b>${totalQty}</b></td>` +
        `<td ${td} align="right"><b>${fmtKg_(totalKg)}</b></td></tr></table>` +
        (missingKg ? '<p style="font-size:12px;font-style:italic">(—) Sản phẩm chưa khai báo kg, không tính vào tổng kg.</p>' : '') +
        `<p><a href="${url}" style="background:#0d6efd;color:#fff;padding:10px 16px;text-decoration:none;border-radius:6px">` +
        `Mở màn hình Kiểm Hàng</a></p>`
    });
  } catch (e) {
    console.error('Gửi email kiểm hàng thất bại: ' + e);
  }
}

/** Dữ liệu cho màn hình Kiểm Hàng của người đang đăng nhập */
function getCheckerBoard() {
  const me = currentUser_();
  const c = me ? findChecker_(me) : null;
  const tasks = getOrders().filter(o =>
    sameEmail_(o.checker, me) && HOLDING_STATUSES.indexOf(o.status) > -1);
  return {
    me: me,
    isChecker: !!c,
    name: c ? c.name : '',
    off: c ? isOff_(c.status) : false,   // do người kiểm tự đánh dấu
    busy: tasks.length > 0,              // tính từ Orders
    tasks: tasks
  };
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

    sh.getRange(r, OC.STATUS, 1, 3).setValues([[toStatus, new Date(), me]]);
    recordStatusHistory(orderId, fromStatus, toStatus, note);

    if (release) {
      SpreadsheetApp.flush();
      dispatchQueue_(); // người kiểm hết giữ đơn -> nhận ngay đơn tiếp theo trong hàng chờ (nếu không Off)
    }
    return { success: true };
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

    sh.getRange(r, OC.STATUS, 1, 3).setValues([[CFG.ST_WAIT_LOAD, new Date(), currentUser_()]]);
    sh.getRange(r, OC.CHECKER).setValue('');
    recordStatusHistory(orderId, status, CFG.ST_WAIT_LOAD, 'Admin giao lại, bỏ phân công: ' + (oldEmail || '(chưa có)'));

    if (oldEmail && setOldOff) {
      const c = findChecker_(oldEmail);
      if (c) ss_().getSheetByName(CHECKER_SHEET).getRange(c.row, 3).setValue(CFG.CHK_OFF);
    }
    SpreadsheetApp.flush();

    const skip = {};
    if (oldEmail) skip[orderId] = oldEmail;
    const checker = dispatchQueue_(skip)[orderId] || null;
    return { success: true, checker };
  });
}

// ================== 7. DASHBOARD ==================
function getOrders() {
  const ss = ss_();
  const ordersSheet = ss.getSheetByName('Orders');
  const itemsSheet = ss.getSheetByName('Order_Items');
  if (ordersSheet.getLastRow() <= 1) return [];

  const ordersData = ordersSheet.getRange(2, 1, ordersSheet.getLastRow() - 1, ORDER_COLS).getValues();
  const itemsData = itemsSheet.getLastRow() > 1 ? itemsSheet.getRange(2, 1, itemsSheet.getLastRow() - 1, 4).getValues() : [];

  const itemsMap = {};
  itemsData.forEach(row => {
    if (!itemsMap[row[0]]) itemsMap[row[0]] = [];
    itemsMap[row[0]].push({ code: row[1], name: row[2], qty: row[3] });
  });

  return ordersData.filter(row => row[0]).map(row => {
    const oId = row[0];
    const items = itemsMap[oId] || [];
    return {
      orderId: oId, createdDate: toIso(row[1]), customerName: String(row[2]), vehicleType: row[3],
      deliveryAddress: row[4], deliveryDate: toIso(row[5]), remarks: row[6], status: row[7],
      lastUpdated: toIso(row[8]), updatedBy: row[9],
      dailyNo: row[OC.DAILY_NO - 1], checker: row[OC.CHECKER - 1], printCount: Number(row[OC.PRINT_COUNT - 1] || 0),
      totalItems: items.reduce((sum, item) => sum + Number(item.qty), 0),
      productSummary: items.map(i => `${i.name} (x${i.qty})`).join(', '),
      items: items
    };
  }).reverse();
}

// ================== 8. CẬP NHẬT TRẠNG THÁI (thủ công) ==================
function updateOrderStatus(orderId, newStatus, remarks) {
  return withLock_(() => {
    const sh = ss_().getSheetByName('Orders');
    const r = findOrderRow_(sh, orderId);
    if (!r) throw new Error('Order not found');
    const row = sh.getRange(r, 1, 1, ORDER_COLS).getValues()[0];
    const oldStatus = row[OC.STATUS - 1];
    const user = Session.getActiveUser().getEmail() || 'Unknown User';

    sh.getRange(r, OC.STATUS, 1, 3).setValues([[newStatus, new Date(), user]]);
    recordStatusHistory(orderId, oldStatus, newStatus, remarks);

    // Lùi về trước bước in phiếu -> bỏ người kiểm, để khi in lại sẽ được phân phối mới
    if ([CFG.ST_NEW_XE_KHACH, CFG.ST_NEW_XE_NHA].indexOf(newStatus) > -1) sh.getRange(r, OC.CHECKER).setValue('');

    // Chỉ phân phối lại khi việc đổi trạng thái có thể làm thay đổi hàng chờ / người rảnh
    const wasHolding = HOLDING_STATUSES.indexOf(oldStatus) > -1;
    const nowHolding = HOLDING_STATUSES.indexOf(newStatus) > -1;
    if (wasHolding !== nowHolding || newStatus === CFG.ST_WAIT_LOAD) {
      SpreadsheetApp.flush();
      dispatchQueue_();
    }
    return { success: true };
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
  osh.getRange(1, OC.DAILY_NO, 1, 5)
    .setValues([['STT Ngày', 'Người Kiểm Hàng', 'Số Lần In', 'Bốc Xếp Lên', 'Bốc Xếp Xuống']]).setFontWeight('bold');

  const ish = ss.getSheetByName('Order_Items');
  ensureCols_(ish, ITEM_COLS);
  ish.getRange(1, 5).setValue('Kg/ĐVT').setFontWeight('bold');

  const psh = ss.getSheetByName('Products');
  ensureCols_(psh, PRODUCT_COLS);
  psh.getRange(1, 5).setValue('Kg/ĐVT').setFontWeight('bold');

  crewSheet_();
  crewStaffSheet_();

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