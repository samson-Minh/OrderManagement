# Order Management System (OrderSys)

A Google Apps Script web app for taking customer orders, printing dispatch slips, assigning warehouse checkers, and tracking each order through loading. All data lives in one Google Spreadsheet; the UI is a single-page Bootstrap 5 app served by `doGet`.

The UI, status names and sheet names are in Vietnamese. This README uses English with the Vietnamese terms shown as they appear in the app.

---

## Contents

1. [Files](#1-files)
2. [Business process](#2-business-process)
3. [Screens](#3-screens)
4. [Spreadsheet structure](#4-spreadsheet-structure)
5. [Configuration](#5-configuration)
6. [Installation and deployment](#6-installation-and-deployment)
7. [Server functions (API)](#7-server-functions-api)
8. [Technical notes](#8-technical-notes)
9. [Known limitations](#9-known-limitations)

---

## 1. Files

| Local file | Apps Script file | Role |
|---|---|---|
| [Code.gs.js](Code.gs.js) | `Code.gs` | Server: config, sheet access, order logic, checker dispatch, email, history |
| [index.html](index.html) | `Index` | Page layout: sidebar, all views, modals, print area |
| [JavaScript.html](JavaScript.html) | `JavaScript` | Client logic: views, pickers, printing, calls to `google.script.run` |
| [css.html](css.html) | `CSS` | Styles: status badge colours, picker, crew lists, A5 print slip |

> In the Apps Script editor the files must be named exactly `Index`, `JavaScript` and `CSS`, because `doGet()` calls `createTemplateFromFile('Index')` and `index.html` calls `include('CSS')` and `include('JavaScript')`.

---

## 2. Business process

### 2.1 Roles

| Role | Who | What they do |
|---|---|---|
| **Sales / order taker** | Anyone with access to the web app | Creates orders, prints slips, edits remarks, changes status |
| **Checker** (Người kiểm hàng) | Email listed in the `Checkers` sheet | Receives one order at a time, supervises loading, marks it done, sets themselves Available/Off |
| **Admin** | Email listed as `Admin` in `Settings` | Everything above, plus: assign loading crews per vehicle type, edit product weights (kg), reassign an order to another checker |
| **Loading crew** (Bốc xếp lên / xuống) | Names in `NhanVienBocXep` | Not users of the app. Their names are printed on the slip and included in the checker's email |

### 2.2 Order statuses

| Status (as stored) | Meaning | Set by |
|---|---|---|
| `Chờ Điều Phối` | Waiting for dispatch (own vehicle, `XE_NHA`, etc.) | System, on create |
| `Chờ IN Phiếu Xuất Hàng` | Waiting for the dispatch slip to be printed (`XE_KHACH`) | System, on create |
| `Chờ Xếp Hàng Lên Xe` | Slip printed; waiting to be loaded. A checker is assigned now or when one becomes free | System, on first print |
| `Đang Lên Hàng` | Loading in progress | Checker, "Kiểm Hàng" button |
| `Bốc Xếp Xong` | Loading finished; checker is released | Checker, "Đã Bốc Xếp Xong" button |
| `Đã In Hóa Đơn` | Invoice printed. Order is closed | Manual status update |
| `Hủy` | Cancelled. Order is closed | Manual status update |

### 2.3 Flow for customer-vehicle orders (`XE_KHACH`)

This is the main automated flow. Vehicle types that follow it are listed in `CFG.PRINT_VEHICLES`.

```mermaid
flowchart TD
    A[Sales creates order<br/>vehicle = XE_KHACH] --> B[Chờ IN Phiếu Xuất Hàng<br/>daily number assigned]
    B -->|Click 'In Phiếu'<br/>first print| C[Chờ Xếp Hàng Lên Xe]
    C --> D{Free checker?<br/>not Off, not holding an order}
    D -->|Yes| E[Assign checker with the<br/>oldest 'last assigned' time<br/>+ send email]
    D -->|No| Q[Order waits in queue<br/>oldest order first]
    Q -->|A checker finishes, comes back<br/>from Off, or status changes| D
    E -->|Checker clicks 'Kiểm Hàng'| F[Đang Lên Hàng]
    F -->|Checker clicks 'Đã Bốc Xếp Xong'| G[Bốc Xếp Xong]
    G -->|Checker released;<br/>next queued order dispatched| D
    G -->|Manual update| H[Đã In Hóa Đơn]
    C -. Admin 'Giao lại' .-> C
    F -. Admin 'Giao lại' .-> C
```

Step by step:

1. **Create the order** (screen *Đặt Hàng*). Sales picks a customer (the delivery address is filled in from the `Customers` sheet), adds products and quantities, the delivery date (default today), the vehicle type and remarks.
   - The system gives the order an ID (`ORD-00001`, …) and a **daily number** (STT) that starts again at 1 each day.
   - The current kg per unit of each product is saved with the order line, so later weight changes do not alter old orders.
   - Status becomes `Chờ IN Phiếu Xuất Hàng`.
   - On a computer the app asks whether to print the slip now. On a phone it does not ask; print later with "In Phiếu".
2. **Print the dispatch slip** ("In Phiếu").
   - The print counter goes up by one.
   - The **current loading crew for that vehicle type** (loading and unloading) is copied onto the order and onto the slip.
   - Because this is the first print, status changes to `Chờ Xếp Hàng Lên Xe` and dispatch runs.
3. **Dispatch to a checker** (automatic).
   - Eligible checkers: listed in `Checkers`, status not `Off`, and not currently holding an order. **Each checker holds at most one order.**
   - Queued orders are handled oldest first (sheet order). Among eligible checkers, the one who has gone longest without an assignment (column E, *Lần Nhận Cuối*) gets it.
   - The assigned checker gets an email with the order details, items, kg totals, crew names and a button to open the *Kiểm Hàng* screen.
   - If nobody is free, the order stays in the queue. It is assigned automatically when a checker finishes an order, switches from Off back to Available, or a status change frees someone.
4. **Checker starts loading.** On *Kiểm Hàng* the checker sees their order with its large daily number and clicks **"Kiểm Hàng"**. Status changes to `Đang Lên Hàng`.
5. **Checker finishes loading.** The checker clicks **"Đã Bốc Xếp Xong"** and confirms. Status changes to `Bốc Xếp Xong`, the checker is free, and the next queued order is assigned straight away (unless the checker is Off).
6. **Invoice / close.** Someone sets the status to `Đã In Hóa Đơn` manually (dashboard modal or *Cập Nhật Trạng Thái* screen). Closed orders can no longer have their remarks edited.

### 2.4 Flow for other vehicle types (e.g. `XE_NHA`)

1. Order is created with status `Chờ Điều Phối`. No checker is assigned.
2. A slip can still be printed at any time. Printing records the crew and increments the counter but **does not change the status**.
3. All later status changes are manual.

### 2.5 Exceptions

| Situation | What to do | What the system does |
|---|---|---|
| Printer jammed / slip lost | Click **"In Lại"** | Prints again with "(BẢN IN LẠI - lần N)" on the slip, refreshes the crew list, logs a history entry. Status and checker do not change |
| Checker is absent or busy elsewhere | Admin opens the order and clicks **"Giao lại"** | Order goes back to `Chờ Xếp Hàng Lên Xe`, the old checker is removed, and it is assigned to a **different** free checker. Admin can also choose to set the old checker to Off |
| Checker going on break / leaving | Checker clicks **"Đánh dấu Off"** | No new orders are assigned. An order they already hold must still be finished |
| Checker back at work | Checker clicks **"Làm việc lại"** | Becomes Available and immediately picks up the oldest queued order, if any |
| Order needs to go back before printing | Set status to `Chờ IN Phiếu Xuất Hàng` or `Chờ Điều Phối` | Checker is cleared; the next first print dispatches it again |
| Cancel an order | Set status to `Hủy` (with confirmation) | If the order was held by a checker, that checker is freed and the queue is dispatched |
| Remarks change | "Sửa" next to Ghi Chú in the order modal | Saves the new text and logs old → new in the history |

### 2.6 Daily admin tasks

- **Loading crew** (*Bốc Xếp*): for each vehicle type, tick who is loading (Lên) and unloading (Xuống) and click *Lưu Danh Sách*. The screen warns in red if a vehicle's list was **not updated today**. Changes affect only slips printed after saving.
- **Product weights** (*Sản Phẩm (Kg)*): enter kg per unit (accepts `2,5` or `2.5`; empty clears it). Changes affect only orders created after saving. Products without a weight show "—" on the slip and are left out of the total kg.

### 2.7 Audit trail

Every create, print, reprint, assignment, status change, reassignment and remarks edit is written to `Status_History` with a timestamp and the user's email. It is shown under *Lịch Sử Thay Đổi* in the order details modal.

---

## 3. Screens

Open a screen directly with `?view=<name>` (the checker email links to `?view=checker`).

| Menu | `view` | Who | Purpose |
|---|---|---|---|
| Báo Cáo | `dashboard` | All | Count per status (click a card to filter), search, order table, details modal, print / reprint |
| Đặt Hàng | `placeOrder` | All | New order form with search pickers (accent-insensitive: "dat trong" finds "Đất trồng") |
| Cập Nhật Trạng Thái Đơn | `updateStatus` | All | Card view for quick status changes on mobile; closed orders are hidden by default |
| Kiểm Hàng | `checker` | Checkers | My current order, Start / Finish buttons, Available / Off toggle, reprint |
| Bốc Xếp | `crew` | Admin | Loading crew per vehicle type, add staff |
| Sản Phẩm (Kg) | `productKg` | Admin | Kg per unit for each product |

Admin menu items are hidden for other users, and every admin function also checks permission on the server.

### Dispatch slip

Printed on **A5 portrait** from the browser's print dialog. It contains: company name, created by, large daily number, order ID and time, reprint marker, customer, address, delivery date, vehicle, checker (or "(đang chờ phân công)" if still queued), loading/unloading crew, remarks, an item table (name, unit, quantity, kg) with totals, and three signature boxes (slip maker, checker, driver). Edit `buildSlipHtml()` in [JavaScript.html](JavaScript.html) to match your company's form.

---

## 4. Spreadsheet structure

Row 1 of every sheet is a header; data starts on row 2.

### `Orders`

| Col | Field | Notes |
|---|---|---|
| A | Order ID | `ORD-00001` |
| B | Created | Timestamp |
| C | Customer | Customer name |
| D | Vehicle | e.g. `XE_KHACH`, `XE_NHA` |
| E | Delivery address | |
| F | Delivery date | |
| G | Remarks | Editable until the order is closed |
| H | Status | See [2.2](#22-order-statuses) |
| I | Last updated | |
| J | Updated by | Email |
| K | STT Ngày | Daily number |
| L | Người Kiểm Hàng | Assigned checker's email |
| M | Số Lần In | Print count |
| N | Bốc Xếp Lên | Loading crew at the last print |
| O | Bốc Xếp Xuống | Unloading crew at the last print |

### `Order_Items`
A Order ID · B Product code · C Product name · D Quantity · E Kg/ĐVT (copied when the order is created)

### `Products`
A Code · B Name · C Description · D Unit (ĐVT) · E Kg/ĐVT

### `Customers`
A Code · B Name · C Phone · D Address

### `Settings` (key / value pairs)

| A (key) | B (value) | Example |
|---|---|---|
| `Admin` | Admin email (one row per admin) | `boss@company.vn` |
| `Vehicle` | Vehicle type shown in the order form | `XE_KHACH`, `XE_NHA` |
| `Status` | Status shown in filters, KPI cards and status pickers | `Chờ Điều Phối` |
| `CheckStatus` | Reference values for checker status | `Available`, `Off` |
| `Company` | Company name printed on the slip | `Cơ Sở Phúc Đạt` |

### `Checkers`
A Email · B Name · C Status (`Available` / `Off`, **set only by the checker**) · D Current order (written automatically, for viewing only) · E Last assigned (used for fair rotation)

"Busy" is not stored. It is calculated from `Orders`: a checker is busy while column L holds their email and the order is `Chờ Xếp Hàng Lên Xe` or `Đang Lên Hàng`.

### `BocXep` (crew per vehicle)
A Vehicle type · B Group (`Lên` / `Xuống`) · C Name

Old-format rows (`A = Lên/Xuống`, `B = Name`, no vehicle) still work as a shared list for every vehicle until an admin saves a list for that vehicle. On the first save, the shared list is copied to each vehicle that does not have its own.

### `NhanVienBocXep` (crew staff)
A Name · B Note

### `Status_History`
A History ID · B Order ID · C Old status · D New status · E Timestamp · F User · G Remarks

---

## 5. Configuration

At the top of [Code.gs.js](Code.gs.js):

```js
const CFG = {
  PRINT_VEHICLES: ['XE_KHACH'],   // vehicle types that use the print + checker flow
  ST_NEW_XE_NHA: 'Chờ Điều Phối',
  ST_NEW_XE_KHACH: 'Chờ IN Phiếu Xuất Hàng',
  ST_WAIT_LOAD: 'Chờ Xếp Hàng Lên Xe',
  ST_LOADING: 'Đang Lên Hàng',
  ST_LOADING_DONE: 'Bốc Xếp Xong',
  ST_DONE: 'Đã In Hóa Đơn',
  ST_CANCEL: 'Hủy',
  CHK_AVAILABLE: 'Available',
  CHK_OFF: 'Off',
  DEFAULT_COMPANY: 'Cơ Sở Phúc Đạt'
};
```

If you rename a status, also:
- update the `STATUS_KEY` map in [JavaScript.html](JavaScript.html) (controls badge colours),
- update the existing values in the `Status` column of `Orders` and the `Status` rows in `Settings`.

Badge colours are the `.status-*` classes in [css.html](css.html).

---

## 6. Installation and deployment

1. Create a Google Spreadsheet with at least these sheets: `Orders`, `Order_Items`, `Products`, `Customers`, `Settings`, `Status_History` (header row in each, columns as in [section 4](#4-spreadsheet-structure)).
2. Open **Extensions → Apps Script** and add the four files with the names from [section 1](#1-files).
3. In the editor, run **`setupXeKhachFeature`** once. It:
   - creates `Checkers` (with an Available/Off dropdown), `BocXep` and `NhanVienBocXep`,
   - writes headers for `Orders` K–O and the `Kg/ĐVT` columns,
   - adds any missing `Status`, `CheckStatus` and `Company` rows to `Settings` (via `syncSettingsFromConfig`, which is safe to run again after changing `CFG`).
4. Fill in `Settings` with your `Admin` and `Vehicle` rows, then fill `Customers`, `Products` and `Checkers`.
5. **Deploy → New deployment → Web app.** The app identifies users by `Session.getActiveUser().getEmail()`, so users must be signed in with Google accounts whose email the script can read (typically users in the same Google Workspace domain). With the wrong settings the user email is blank, the *Kiểm Hàng* screen shows "Không xác định được email đăng nhập", and admin features are unavailable.
6. Share the web app URL. Checkers can bookmark `…/exec?view=checker`.

After changing code, update the existing deployment (**Manage deployments → Edit → New version**) so the URL stays the same.

---

## 7. Server functions (API)

Functions called from the client with `google.script.run`. Write operations run inside a script lock and return `{ success: true, … }` or `{ success: false, error }`.

| Function | Admin only | Purpose |
|---|---|---|
| `getInitialData()` | | Customers, products, vehicles, statuses, current user, admin flag, config |
| `submitOrder(orderData)` | | Create order + items, assign daily number |
| `printOrder(orderId)` | | Increment print count, store crew, first print moves to `Chờ Xếp Hàng Lên Xe` and dispatches; returns slip data |
| `getOrders()` | | All orders with items, newest first |
| `updateOrderStatus(orderId, status, remarks)` | | Manual status change; redispatches when needed |
| `updateOrderRemarks(orderId, remarks)` | | Edit remarks (max 500 chars) on open orders |
| `getOrderHistory(orderId)` | | Status history entries |
| `getCheckerBoard()` | | Current user's checker status and orders |
| `setMyAvailability(available)` | | Checker sets themselves Available / Off |
| `startLoading(orderId)` | | `Chờ Xếp Hàng Lên Xe` → `Đang Lên Hàng` (assigned checker only) |
| `finishLoading(orderId)` | | `Đang Lên Hàng` → `Bốc Xếp Xong`, release and redispatch |
| `reassignOrder(orderId, setOldOff)` | ✔ | Remove the checker and assign to another free checker |
| `getCrewList()` | | Vehicles, staff, crew per vehicle and when it was last updated |
| `saveCrewList(vehicle, up, down)` | ✔ | Replace the crew list for one vehicle |
| `addCrewStaff(name)` | ✔ | Add a crew member to the staff list |
| `saveProductKg(list)` | ✔ | Update kg per unit for products |

Editor-only: `setupXeKhachFeature()`, `syncSettingsFromConfig()`.

---

## 8. Technical notes

- **Concurrency.** All writes go through `withLock_()` (script lock, 30 s wait). If the lock is busy the user sees "Hệ thống đang bận…" and can retry.
- **Email outside the lock.** Assignment emails are queued in `pendingMails_` and sent after the lock is released, so slow `MailApp` calls do not block other users. A failed email is logged with `console.error` and does not undo the assignment.
- **Daily number** is stored in Script Properties (`DAILY_NO_DATE`, `DAILY_NO_VAL`) and resets at midnight in the script's time zone (**Project Settings → Time zone**; set it to `Asia/Ho_Chi_Minh`).
- **Crew update time** is stored in the Script Property `CREW_UPDATED` (JSON per vehicle).
- **Weights** are copied onto each order line when the order is created. Old orders without a copied weight fall back to the product's current weight.
- **Mobile.** The customer/product pickers are full-screen modals instead of `<datalist>`, and listen to several input events so Vietnamese Telex/VNI keyboards on Android work. If data does not load on a phone, the usual cause is Chrome signed in to several Google accounts; use an incognito tab or sign out of the extra accounts.
- **Printing** uses `window.print()` on the hidden `#printArea`; the `@media print` rules hide everything else.

---

## 9. Known limitations

- **Order ID** is the last row's ID + 1. Sorting `Orders` or deleting its last row can produce a duplicate ID. Do not sort the sheet in place; use a filter view.
- **Manual status changes are open to every user** and allow any jump (e.g. straight to `Đã In Hóa Đơn`). Only admin functions check permissions.
- **`setupXeKhachFeature` does not create** `Orders`, `Order_Items`, `Products`, `Customers`, `Settings` or `Status_History`; they must already exist.
- **Full-sheet reads.** `getOrders()` and `getOrderHistory()` read whole sheets on every call. With many thousands of rows, consider archiving old orders.
- **Email quota.** `MailApp` has a daily send limit per account (lower for consumer Gmail than Workspace).
- **Checker Off and dispatch.** Setting a checker to `Off` directly in the sheet works, but does not trigger dispatch. Use the app's toggle, or any later action will dispatch.
