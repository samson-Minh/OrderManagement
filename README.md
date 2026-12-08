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
| **Checker** (Người kiểm hàng) | Email listed in the `Checkers` sheet | Picks one waiting order at a time from the *Kiểm Hàng* list, ticks off each line as it is checked, hands an unfinished order over to another checker if needed, marks it done, sets themselves Available/Off |
| **Admin** | Email listed as `Admin` in `Settings` | Everything above, plus: assign loading crews per vehicle type, edit product weights (kg), reassign an order to another checker |
| **Loading crew** (Bốc xếp lên / xuống) | Names in `NhanVienBocXep` | Not users of the app. Their names are printed on the slip and included in the checker's email |

### 2.2 Order statuses

| Status (as stored) | Meaning | Set by |
|---|---|---|
| `Chờ Điều Phối` | Waiting for dispatch (own vehicle, `XE_NHA`, etc.) | System, on create |
| `Chờ IN Phiếu Xuất Hàng` | Waiting for the dispatch slip to be printed (`XE_KHACH`) | System, on create |
| `Chờ Xếp Hàng Lên Xe` | Slip printed; waiting to be loaded. Listed on *Kiểm Hàng* for any checker to pick (or auto-assigned when `CFG.AUTO_DISPATCH` is on) | System, on first print |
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
    C --> L[Listed on 'Kiểm Hàng'<br/>for every checker]
    L -->|A free checker clicks 'Kiểm Hàng'| F[Đang Lên Hàng<br/>tick lines as checked]
    F -->|'Giao lại' to a checker<br/>ticks kept| F
    F -->|'Trả về danh sách chờ'<br/>ticks kept| L
    F -->|Checker clicks 'Đã Bốc Xếp Xong'| G[Bốc Xếp Xong]
    G -->|Manual update| H[Đã In Hóa Đơn]
    F -. Admin 'Giao lại' .-> C
```

Step by step:

1. **Create the order** (screen *Đặt Hàng*). Sales picks a customer (the delivery address is filled in from the `Customers` sheet), adds products and quantities, the delivery date (default today), the vehicle type and remarks. The vehicle type is chosen from large option cards (**Xe nhà** / **Xe khách**, one card per `Vehicle` row in `Settings`; display names and descriptions are in `VEHICLE_INFO` in [JavaScript.html](JavaScript.html)). Nothing is pre-selected: the order cannot be submitted until a vehicle type is chosen, and the form clears the choice after each order.
   - The system gives the order an ID (`ORD-00001`, …) and a **daily number** (STT) that starts again at 1 each day, counted separately for each vehicle type.
   - The current kg per unit of each product is saved with the order line, so later weight changes do not alter old orders.
   - Status becomes `Chờ IN Phiếu Xuất Hàng`.
   - On a computer the app asks whether to print the slip now. On a phone it does not ask; print later with "In Phiếu".
2. **Print the dispatch slip** ("In Phiếu").
   - The print counter goes up by one.
   - The **current loading crew for that vehicle type** (loading and unloading) is copied onto the order and onto the slip.
   - Because this is the first print, status changes to `Chờ Xếp Hàng Lên Xe` and dispatch runs.
3. **Checker picks an order** (default, `CFG.AUTO_DISPATCH: false`).
   - *Kiểm Hàng* lists **every** order in `Chờ Xếp Hàng Lên Xe` (oldest first, a trip is one card), with a search box (daily number, order ID, customer, trip, truck…).
   - The checker clicks **"Kiểm Hàng"** on the order they want. The order is assigned to them and status changes to `Đang Lên Hàng` in one step. If two people click at the same time, only the first gets it; the other sees "đã được … nhận kiểm".
   - **Each checker holds at most one order (or one trip).** Checkers who are Off or already holding an order cannot pick; orders already given to someone else are shown greyed out.
   - With `CFG.AUTO_DISPATCH: true` the old behaviour returns: on first print the order goes to the free checker who has waited longest (column E, *Lần Nhận Cuối*) and that checker gets an email.
4. **Checker checks the goods.** The order card shows a checklist: one tick box per line (for a trip, per product summed over the trip). Each tick is saved immediately to `Order_Items` column F with the checker's email, and a progress bar shows *đã kiểm x/y dòng*. "Đánh dấu tất cả" ticks the remaining lines.
5. **Hand over (optional).** "Giao lại cho người khác" opens a picker: choose a free checker (they get an email saying who handed it over and how many lines are already checked, plus an optional note), or **Trả về danh sách chờ** so anyone can pick it up. Status and ticks stay as they are, so the next checker continues where the first stopped. A returned in-progress order appears in the list with "Đang kiểm dở — đã kiểm x/y" and a **"Nhận kiểm tiếp"** button. Every handover is logged in the history.
6. **Checker finishes loading.** The checker clicks **"Đã Bốc Xếp Xong"** and confirms (with a warning if some lines are not ticked). Status changes to `Bốc Xếp Xong` and the checker is free to pick the next order.
7. **Invoice / close.** Someone sets the status to `Đã In Hóa Đơn` manually (dashboard modal or *Cập Nhật Trạng Thái* screen). Closed orders can no longer have their remarks edited.

### 2.4 Flow for other vehicle types (e.g. `XE_NHA`)

1. Order is created with status `Chờ Điều Phối`. No checker is assigned.
2. A slip can still be printed at any time. Printing records the crew and increments the counter but **does not change the status**.
3. All later status changes are manual.

### 2.4a Trips: combining orders on one own-vehicle run (Chuyến Xe / Ghép Đơn)

An own vehicle (`XE_NHA`, or any vehicle type **not** in `CFG.PRINT_VEHICLES`) can carry orders for several customers on the same route. In the order details modal ("View") such orders show a **Chuyến Xe / Ghép Đơn** panel:

1. **Start a trip.** A new trip starts with the order being viewed. The loading crew is pre-filled from that vehicle type's list (*Bốc Xếp*) and can be changed for this trip only.
2. **Pick the driver and the truck** (sheets `TaiXe` and `Xe`; the **+** buttons add a new one). The truck's capacity (kg) is used for the weight check.
3. **Add other customers' orders.** The list below shows open, own-vehicle orders that are not in another trip, filtered to the same delivery date by default (switch off "Cùng ngày giao" to see all). Each one shows its kg and the trip total if it were added (red if over capacity).
4. **Adjust orders.** The pencil button on any order in the trip (or "Sửa đơn" for the order being viewed) opens an editor for address, delivery date, products and quantities. Kg is recalculated as you type, and the trip total and capacity bar update live. "Lưu đơn" saves the order and logs the changes.
5. **Save the trip** ("Lưu chuyến"). The trip gets an ID (`CX-00001`, …), each order stores it in `Orders` column P, and every added or removed order gets a history entry. Saving warns if the total is over capacity or if the driver or truck is missing.
6. **Print the trip dispatch slip** ("In phiếu xuất hàng"), the trip's equivalent of the `XE_KHACH` slip, for the loading crew. It shows the truck, driver and phone, loading/unloading crew, a numbered list of **all customers** on the trip (KH1, KH2, … with order ID, daily number, address, remarks and kg), and the goods **summed per product** (same code + unit) with a per-customer split under each line (e.g. `KH1: 5 · KH2: 3`), total quantity and total kg, plus four signature boxes. Each print increments the trip's counter (`ChuyenXe` column J), so later prints say "(BẢN IN LẠI - lần N)". The crew used is copied to `Orders` N–O of every order in the trip, and each order gets a history entry. If the trip has no crew selected, the current crew list for the vehicle type is used. Order statuses do not change.
7. **Print the delivery sheet per customer** ("Phiếu giao theo khách") for the driver: one row per customer with address, goods and kg. Read-only, no counter.
8. **No single-order slips for orders in a trip.** The print button of an order in a trip is labelled **"In phiếu chuyến"** (dashboard and order modal). It lists every order in the trip, asks for confirmation and prints the combined trip dispatch slip (same as step 6). The server (`printOrder`) also refuses to print one order of a trip on its own. Remove the order from the trip first if it really must be printed alone.

**Finding trips on the dashboard.** The *Chuyến xe* filter next to the status filter offers: all orders; *Chỉ đơn ghép chuyến* (all orders in a trip, grouped under a header row per trip with order count, total kg, customers and an "Mở chuyến" button); *Xe nhà còn mở, chưa ghép* (open own-vehicle orders not yet in a trip, i.e. candidates to combine); or one specific trip. A summary line shows the number of trips/orders and total kg. Clicking the green trip badge in the *Vehicle* column filters to that trip. Like the rest of the dashboard, it only covers loaded orders (closed orders older than `CFG.ORDER_DAYS` days need "Hiện cả đơn cũ đã đóng").

**Saving a trip syncs the truck.** "Lưu chuyến" writes the trip ID, driver and truck to `Orders` P, Q, R of every order in the trip (and clears them for orders removed from it or when the trip is dissolved). The dashboard shows the truck and driver under the trip badge, and the order modal shows them next to the vehicle.

**A trip is checked as one order.** When a trip moves to `Chờ Xếp Hàng Lên Xe`, dispatch assigns **all** its waiting orders to **one** checker and sends **one** email (customers on the trip + goods summed per product). A checker holding a trip counts as busy, exactly like holding one order. If part of a trip is already held by a checker, the rest goes to the same person. On *Kiểm Hàng* the trip appears as a single card (truck, driver, customers KH1…, summed goods with per-customer split) with "Kiểm Hàng cả chuyến" / "Đã Bốc Xếp Xong cả chuyến" and a reprint button for the trip dispatch slip; those buttons move every order of the trip held by that checker. Admin "Giao lại" on any order of a trip reassigns the whole trip, never to the previous checker. The trip dispatch slip prints the checker's name.

**Status changes apply to the whole trip.** Changing the status of an order that is in a trip (order modal or *Cập Nhật Trạng Thái* screen) lists all orders of the trip and, on confirmation, moves every one of them to the new status. Orders that are already closed (`Đã In Hóa Đơn`, `Hủy`) or already in that status are skipped. Each order gets its own history entry (`[Theo chuyến CX-…, đổi từ đơn ORD-…]`). To change one order on its own, remove it from the trip first.

Removing every order and saving, or clicking "Hủy chuyến", dissolves the trip. The orders themselves are kept. `XE_KHACH` orders cannot join a trip, and closed orders (`Đã In Hóa Đơn`, `Hủy`) cannot be added or edited.

### 2.5 Exceptions

| Situation | What to do | What the system does |
|---|---|---|
| Printer jammed / slip lost | Click **"In Lại"** | Prints again with "(BẢN IN LẠI - lần N)" on the slip, refreshes the crew list, logs a history entry. Status and checker do not change |
| Checker must stop mid-way (break, other task) | Checker clicks **"Giao lại cho người khác"** on *Kiểm Hàng* | Order (or whole trip) goes to the chosen checker, or back to the waiting list. Status and ticked lines are kept |
| Checker is absent or busy elsewhere | Admin opens the order and clicks **"Giao lại"** | Order goes back to `Chờ Xếp Hàng Lên Xe` and the old checker is removed. It returns to the waiting list (or, with auto-dispatch on, goes to a **different** free checker). Ticked lines are kept. Admin can also choose to set the old checker to Off |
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
| Kiểm Hàng | `checker` | Checkers | My current order with line checklist, Finish / Hand over buttons, Available / Off toggle, reprint; below it the list of all orders waiting to be loaded, to pick from |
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
| P | Mã Chuyến | Trip ID (`CX-00001`) if the order is in a trip, otherwise empty |
| Q | Tài Xế | Trip driver, synced on "Lưu chuyến" |
| R | Xe | Trip truck (plate), synced on "Lưu chuyến" |

### `ChuyenXe` (trips)
A Trip ID · B Created · C Driver · D Truck (plate) · E Loading crew · F Unloading crew · G Note · H Last updated · I Updated by · J Print count (trip dispatch slip)

Which orders belong to a trip is stored only in `Orders` column P.

### `TaiXe` (drivers)
A Name · B Phone · C Note

### `Xe` (trucks)
A Plate · B Capacity (kg) · C Note

### `Order_Items`
A Order ID · B Product code · C Product name · D Quantity · E Kg/ĐVT (copied when the order is created) · F Đã Kiểm (email of the checker who ticked the line on *Kiểm Hàng*; empty = not checked yet. Kept when an order is edited, unless that product's quantity changes)

### `Products`
A Code · B Name · C Description · D Unit (ĐVT) · E Kg/ĐVT

### `Customers`
A Name · B Code · C Phone · D Address · H Region (`MA_KV`, e.g. `KV1`, `NOIO`, `TV` — only Admin can set it from the order form)

### `KhuVuc` (regions)
A MA_KV · B TEN_KV · C CAC_MOC_SO_LUONG (quantity tiers, display only)

### `BangGia` (price list)
A MA_GIA · B MA_KV · C MA_SP · D MOC_SL · E SL_TU · F SL_DEN · G DON_GIA · H CHINH_SACH · I MUA_X_BAO · J TANG_Y_BAO

`MA_SP` must equal the product code in `Products` column A. The order form picks the price row where
`SL_TU <= total bags of the whole order <= SL_DEN`, line amount = qty × DON_GIA, free bags = floor(qty / MUA_X_BAO) × TANG_Y_BAO.
The server computes prices with the same rule and **saves them** when an order is created and every time an edited
order is saved (an old order without prices gets them on its next "Lưu đơn", even with no changes). Prices are never printed on the slip.

Saved price columns (for invoicing software):

| Sheet | Column | Content |
|---|---|---|
| `Orders` | S | Customer code |
| `Orders` | T | Region (`MA_KV`) used for pricing — fixed at creation; edits re-price with this region |
| `Orders` | U | Total bags of the order (decides the price tier) |
| `Orders` | V | Total free bags |
| `Orders` | W | Total amount (VND). Empty = could not price (no region / no price list) |
| `Order_Items` | G | Unit price (VND/bag). Empty = no price for that product in that region |
| `Order_Items` | H | Line amount = qty × unit price |
| `Order_Items` | I | Free bags of that line |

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
  AUTO_DISPATCH: false,           // false = checkers pick orders themselves; true = auto-assign on print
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
   - creates `Checkers` (with an Available/Off dropdown), `BocXep`, `NhanVienBocXep`, `ChuyenXe`, `TaiXe` and `Xe`,
   - writes headers for `Orders` K–P and the `Kg/ĐVT` columns,
   - adds any missing `Status`, `CheckStatus` and `Company` rows to `Settings` (via `syncSettingsFromConfig`, which is safe to run again after changing `CFG`).
4. Fill in `Settings` with your `Admin` and `Vehicle` rows, then fill `Customers`, `Products` and `Checkers`.
5. **Deploy → New deployment → Web app.** The app identifies users by `Session.getActiveUser().getEmail()`, so users must be signed in with Google accounts whose email the script can read (typically users in the same Google Workspace domain). With the wrong settings the user email is blank, the *Kiểm Hàng* screen shows "Không xác định được email đăng nhập", and admin features are unavailable.
6. Share the web app URL. Checkers can bookmark `…/exec?view=checker`.

After changing code, update the existing deployment (**Manage deployments → Edit → New version**) so the URL stays the same.

**Version check.** `APP_VERSION` in [Code.gs.js](Code.gs.js), `APP_VERSION` in [JavaScript.html](JavaScript.html) and `<meta name="app-version">` in [index.html](index.html) must be identical. On start-up the app compares them and shows a red bar listing each file's version if one of them is out of date (for example only some files were pasted, or the deployment was not given a new version). Bump all three together whenever you change the code. The same red bar also shows any JavaScript error, so the app never hangs silently on "Loading...".

---

### Debugging a page that hangs on "Loading orders..."

"Loading orders..." (plain text, no spinner) and no email in the top-right corner mean the start-up call `getInitialData()` never finished.

1. **Wait 20 seconds.** A yellow bar at the bottom says which side failed: the JavaScript file did not run, or the server did not answer `getInitialData`.
2. **Browser console (F12 → Console).** In the context drop-down at the top of the Console, pick the `userHtmlFrame` frame (the app runs in nested iframes). Look for red errors and the `[OrderSys]` lines. `SyntaxError` means the `JavaScript` file was pasted incompletely. `ScriptError` or "server error" means the server failed.
3. **Run `debugStartup` in the editor.** Select it in the function drop-down, click **Run**, and read the Execution log. It checks each sheet (missing sheets, real vs. allocated rows), times `getInitialData`, `getOrdersData` and `getCheckerBoard`, prints the user email and admin flag, and reports any date-typed cell that would make `google.script.run` return `null`.
4. **Apps Script → Executions.** Every call from the page is listed with its status (Completed / Failed / Timed out), duration, error and `console.log` output.
5. **Test the latest code without redeploying:** **Deploy → Test deployments** gives a `/dev` URL that always runs the last saved code. The `/exec` URL runs the deployed version only.

Admin menus (*Bốc Xếp*, *Sản Phẩm (Kg)*) appear only when start-up succeeded **and** the signed-in email matches an `Admin` row in `Settings`. `debugStartup` prints both values. An empty email means the deployment cannot read the user's address (see step 5 of installation).

## 7. Server functions (API)

Functions called from the client with `google.script.run`. Write operations run inside a script lock and return `{ success: true, … }` or `{ success: false, error }`.

| Function | Admin only | Purpose |
|---|---|---|
| `getInitialData()` | | Customers, products, vehicles, statuses, current user, admin flag, config |
| `submitOrder(orderData)` | | Create order + items, assign daily number |
| `printOrder(orderId)` | | Increment print count, store crew, first print moves to `Chờ Xếp Hàng Lên Xe` and dispatches; returns slip data |
| `getOrdersData(opts)` | | Orders with items, newest first, as `{orders, hidden, total, ms}`. By default skips closed orders not updated in the last `CFG.ORDER_DAYS` days; `{all: true}` loads everything |
| `getOrders(opts)` | | Same as `getOrdersData(opts).orders` (used by the checker screen) |
| `updateOrderStatus(orderId, status, remarks, wholeTrip)` | | Manual status change; with `wholeTrip` also changes the other open orders of the same trip; redispatches when needed. Returns `{changed, skipped, tripId}` |
| `updateOrderRemarks(orderId, remarks)` | | Edit remarks (max 500 chars) on open orders |
| `getOrderHistory(orderId)` | | Status history entries |
| `getCheckerBoard()` | | Current user's checker status and orders (`tasks`), all orders waiting to be loaded (`pool`), other checkers (`checkers`) |
| `setMyAvailability(available)` | | Checker sets themselves Available / Off |
| `claimOrder(orderId)` | | Checker picks a waiting order (whole trip if in one): assigns it to them and moves it to `Đang Lên Hàng`. Fails if already taken, the checker is Off, or already holds another order |
| `setItemsChecked(orderId, codes, checked)` | | Tick / untick lines as checked (`Order_Items` F). Holder only, `Đang Lên Hàng` only; trip = same product on every order of the trip. Returns `{done, total}` |
| `handoverOrder(orderId, toEmail, note)` | | Holder hands the order (whole trip) to another free checker, or back to the waiting list when `toEmail` is empty. Keeps status and ticks; emails the new checker |
| `startLoading(orderId)` | | `Chờ Xếp Hàng Lên Xe` → `Đang Lên Hàng` (assigned checker only; the UI now uses `claimOrder`) |
| `finishLoading(orderId)` | | `Đang Lên Hàng` → `Bốc Xếp Xong`, release and redispatch |
| `reassignOrder(orderId, setOldOff)` | ✔ | Remove the checker and assign to another free checker |
| `getCrewList()` | | Vehicles, staff, crew per vehicle and when it was last updated |
| `saveCrewList(vehicle, up, down)` | ✔ | Replace the crew list for one vehicle |
| `addCrewStaff(name)` | ✔ | Add a crew member to the staff list |
| `saveProductKg(list)` | ✔ | Update kg per unit for products |
| `updateOrderDetails(orderId, data)` | | Edit address, delivery date, products and quantities of an open order; logs the changes |
| `getTripMeta()` | | Drivers, trucks, crew staff and default crew per vehicle type |
| `getTrip(tripId)` | | Trip details and its order IDs |
| `saveTrip(trip)` | | Create / update a trip (orders, driver, truck, crew, note); empty order list dissolves it |
| `printTripSlip(tripId)` | | Print / reprint the combined trip dispatch slip: increments the trip print count, stores the crew on each order, logs history |
| `getTripPrintData(tripId)` | | Data for the per-customer delivery sheet (read-only) |
| `addDriver(name, phone)` | | Add a driver to `TaiXe` |
| `addTruck(plate, capacityKg)` | | Add a truck to `Xe` |

Editor-only: `setupXeKhachFeature()`, `syncSettingsFromConfig()`.

---

## 8. Technical notes

- **Concurrency.** All writes go through `withLock_()` (script lock, 30 s wait). If the lock is busy the user sees "Hệ thống đang bận…" and can retry.
- **Email outside the lock.** Assignment emails are queued in `pendingMails_` and sent after the lock is released, so slow `MailApp` calls do not block other users. A failed email is logged with `console.error` and does not undo the assignment.
- **Daily number** is counted **separately per vehicle type** (`XE_KHACH` 1, 2, 3…; `XE_NHA` 1, 2, 3…), so two orders of different types can share the same number on the same day. To tell them apart, the number is always shown with a letter and colour: **`K-3` on yellow** for `XE_KHACH`, **`N-3` on white** for `XE_NHA` (dashboard, order modal, *Kiểm Hàng*, dispatch slip, emails, history; searching `k3`, `k-3` or `3` all work). The mapping is `STT_STYLE` in both [Code.gs.js](Code.gs.js) and [JavaScript.html](JavaScript.html) (keep them identical; colours are `.stt-k` / `.stt-n` in [css.html](css.html)). Other vehicle types show the plain number. The sheet still stores only the number. It is stored in Script Properties (`DAILY_NO_DATE_<VEHICLE>`, `DAILY_NO_VAL_<VEHICLE>`); the next number is also never lower than today's highest number for that type in the last 200 rows of `Orders`, so clearing the properties does not cause duplicates. It resets at midnight in the script's time zone (**Project Settings → Time zone**; set it to `Asia/Ho_Chi_Minh`).
- **Crew update time** is stored in the Script Property `CREW_UPDATED` (JSON per vehicle).
- **Weights** are copied onto each order line when the order is created. Old orders without a copied weight fall back to the product's current weight.
- **Mobile.** The customer/product pickers are full-screen modals instead of `<datalist>`, and listen to several input events so Vietnamese Telex/VNI keyboards on Android work. If data does not load on a phone, the usual cause is Chrome signed in to several Google accounts; use an incognito tab or sign out of the extra accounts.
- **Printing** uses `window.print()` on the hidden `#printArea`; the `@media print` rules hide everything else.
- **Never write `/*` or `*/` inside a string in `JavaScript.html` or `Index.html`.** HtmlService strips comments from served scripts without regard to strings. A `/*` inside a string (e.g. `'(—/*)'`) makes it delete everything up to the next `*/`, and the page fails with `SyntaxError: Invalid or unexpected token`. Likewise avoid `//` inside strings (e.g. URLs). Build them with string concatenation if needed (`'/' + '/'`).

---

## 9. Known limitations

- **Order ID** is the last row's ID + 1. Sorting `Orders` or deleting its last row can produce a duplicate ID. Do not sort the sheet in place; use a filter view.
- **Manual status changes are open to every user** and allow any jump (e.g. straight to `Đã In Hóa Đơn`). Only admin functions check permissions.
- **`setupXeKhachFeature` does not create** `Orders`, `Order_Items`, `Products`, `Customers`, `Settings` or `Status_History`; they must already exist.
- **Full-sheet reads.** `getOrdersData()` and `getOrderHistory()` read whole sheets on every call. The dashboard only *sends* open orders plus closed orders from the last `CFG.ORDER_DAYS` days (KPI counts cover only those), but the sheets are still read in full. With many thousands of rows, consider archiving old orders. Each call logs its row counts and timings to **Apps Script → Executions**.
- **Email quota.** `MailApp` has a daily send limit per account (lower for consumer Gmail than Workspace).
- **Checker Off and dispatch.** Setting a checker to `Off` directly in the sheet works, but does not trigger dispatch. Use the app's toggle, or any later action will dispatch.
