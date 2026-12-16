# DailyBikri Billing & POS System

A high-performance Point of Sale (POS), GST Billing, Inventory Management, and Udhaar (Khata) platform for the **DailyBikri** retail ecosystem.

---

## 🚀 Key Features

1. **⚡ Fast POS Counter Checkout:**
   - Real-time USB HID & wireless barcode scanner support (instant item add).
   - Category filtering and instant keyword search.
   - Dual-tax mode support (Tax Inclusive and Tax Exclusive calculations).
   - Item-level and bill-level discount management.
   - Registered or optional customer selection on sales.

2. **🧾 58mm / 80mm ESC/POS Thermal Receipt Engine:**
   - Compliant thermal receipt formatting (pixel-perfect print preview).
   - Itemized GST tax split (CGST, SGST, IGST) with HSN codes.
   - Dynamic **NPCI UPI QR Code** printed on the receipt for instant Scan & Pay.
   - Direct one-click **WhatsApp Bill Sharing** (`wa.me` integration).
   - Native browser print driver compatibility (`window.print()`).

3. **📦 Inventory & Stock Ledger:**
   - Real-time stock decrement upon invoice generation.
   - Low stock threshold indicators and automated refill alerts.
   - HSN/SAC codes, GST rate slabs (0%, 5%, 12%, 18%, 28%).
   - Cost price vs. selling price margin tracking.

4. **📒 Customer & Khata (Udhaar) Passbook:**
   - Customer-level credit/debit transaction log.
   - Automated WhatsApp payment reminder generator with pre-filled UPI VPA.
   - Jama (Payment received) entry recording with auto-balance adjustment.

5. **📊 Executive Dashboard & Analytics:**
   - Real-time total daily revenue and bill counts.
   - Market credit (Udhaar) receivables summary.
   - Low stock warning list.

---

## 🛠️ Tech Stack

- **Frontend:** React 18, Tailwind CSS v4, Lucide Icons, QRCode.react, Vite 6
- **Backend:** Node.js, Express, RESTful APIs, CORS
- **Printing:** ESC/POS Thermal Driver emulation & CSS Print Styles
- **Deployment:** Zero-config local development with Concurrently

---

## 📥 Installation & Running

From the project root:

```bash
# 1. Install dependencies
npm install

# 2. Run both Backend API and Frontend in parallel
npm run dev
```

* **Frontend:** Accessible at `http://localhost:3000` (or `http://localhost:5173`)
* **Backend API:** Accessible at `http://localhost:5001`

---

## 🌐 API Overview

| Method | Route | Description |
|---|---|---|
| `GET` | `/api/products` | Retrieve catalog & stock levels |
| `POST` | `/api/products` | Create new inventory item |
| `GET` | `/api/invoices` | List historical invoices |
| `POST` | `/api/invoices` | Checkout bill, compute taxes & decrement stock |
| `GET` | `/api/customers` | Retrieve customers & credit balances |
| `POST` | `/api/customers/:id/payment` | Record payment towards customer Udhaar |
| `GET` | `/api/dashboard/stats` | Retrieve sales and stock KPIs |
| `GET` / `PUT` | `/api/settings` | Get or update store profile & UPI VPA |
