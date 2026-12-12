# Restaurant Ordering Dashboard by yogesh

A full-stack, real-time restaurant table ordering and kitchen management web application for a 10-table restaurant. Built with **React + Vite + Tailwind CSS**, **Node.js + Express**, **PostgreSQL (hosted, e.g. Supabase)**, and **Socket.IO**.

---

## Features

### Customer Experience (`/`, `/table/1` – `/table/10`)
- **Table Selection & QR Direct Links**: View real-time availability of Tables 1–10 or scan a direct QR code (`/table/:number`). One active session per table; persists across page refreshes via `localStorage` and server validation.
- **Categorized Menu & Cart**: Browse dishes by category (`Starters`, `Main Course`, `Drinks`, `Desserts`), search dishes, view estimated prep times, add/adjust quantities, and attach special kitchen notes (e.g., `"less spicy"`).
- **Multiple Rounds**: Place additional order rounds during the same dining session; all rounds roll up into one final invoice.
- **Live Kitchen Tracking**: Real-time 5-step progress (`Order Placed → Received by Kitchen → Preparing → Ready → Served`) with instant Socket.IO updates, `"Your order has reached the kitchen"` confirmation, and a live ticking preparation timer.
- **Instant Invoice & PDF**: Clicking **Finish** closes the table session, frees the table back to `Available`, and generates an itemized invoice with **Print** and **Download PDF** actions.

### Admin & Kitchen Portal (`/admin`)
- **Passcode Protection & First-Run Setup**: Protected by a bcrypt-hashed passcode and `httpOnly` JWT cookie. Includes rate limiting (5 failed attempts trigger a 5-minute lockout).
- **Live Orders Board**: 10-table floor overview + 4-column kitchen workflow (`New → Preparing → Ready → Served`) with one-click status progression, live elapsed timers, table drill-down modal, and audible/visual new-order alerts.
- **Invoices & Daily Summary**: Search/filter invoices by table number and date, inspect itemized details, print/download PDFs, and view daily revenue, invoice count, and top-ordered dishes.
- **Menu Management**: Add, edit, toggle availability, or remove dishes (with image URL or file upload). Menu changes sync to customer devices instantly, and past invoices remain unaffected via item snapshots.
- **Settings & Printable QR Codes**: Configure restaurant name, tax percentage, currency symbol, update the admin passcode, and print QR code cards for Tables 1–10.

---

## Folder Structure

```text
├── .env.example
├── package.json              # Root scripts using concurrently (`npm run dev`)
├── README.md
├── server/
│   ├── package.json
│   ├── uploads/              # Uploaded dish images
│   └── src/
│       ├── config/env.js
│       ├── db/index.js       # PostgreSQL pool + startup init (schema.sql, seedData.js)
│       ├── middleware/       # JWT auth cookie & login rate limiting
│       ├── routes/           # Public customer API & protected admin API
│       ├── services/         # Shared query & formatting helpers
│       ├── sockets/          # Socket.IO room & event setup
│       ├── utils/            # Input sanitization & money rounding
│       └── index.js
└── client/
    ├── package.json
    ├── public/dishes/        # Local SVG dish category illustrations
    └── src/
        ├── components/       # InvoiceView, OrderTracker, ConfirmModal, ThemeToggle
        ├── context/          # Theme, Socket, Toast, Settings providers
        ├── lib/              # API client, formatting, PDF generator
        └── pages/
            ├── customer/     # TableSelectPage, TableOrderPage
            └── admin/        # AdminAuthGate, AdminLayout, LiveOrdersPage, InvoicesPage, MenuManagePage, SettingsPage
```

---

## Setup & Running Locally

### Prerequisites
- **Node.js 22+**
- A **PostgreSQL** database (free: Supabase). Put its connection string in `DATABASE_URL`
- **npm**

### 1. Environment Variables
Copy `.env.example` to `.env` in the project root (a `.env` file is already preconfigured for local development):

```env
PORT=4000
JWT_SECRET=change-this-to-a-long-random-secret-string-in-production
CLIENT_ORIGIN=http://localhost:5173
DATABASE_URL=postgresql://postgres.PROJECTREF:YOUR_DB_PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres
NODE_ENV=development
```

### 2. Install Dependencies
From the workspace root:

```bash
npm run install:all
```

*(On Windows PowerShell if script execution policy blocks `npm`, use `npm.cmd run install:all`.)*

### 3. Run Development Mode (Client + Server)
Start both the Express/Socket.IO backend (`http://localhost:4000`) and the Vite React frontend (`http://localhost:5173`) with a single command from the root:

```bash
npm run dev
```

- Customer UI: `http://localhost:5173/`
- Admin Portal: `http://localhost:5173/admin`

### 4. Production Build
```bash
npm run build
NODE_ENV=production npm start
```

---

## Setting the Admin Passcode

1. Open `http://localhost:5173/admin` (note: `/admin` is intentionally not linked from the customer UI).
2. On first run, you will see **"Set your secret admin passcode"**.
3. Enter a passcode of **at least 6 characters**, confirm it, and submit. Only the bcrypt hash is stored in PostgreSQL.
4. To change the passcode later, log in to `/admin`, open the **Settings & QR** tab, and use the **Change Admin Passcode** form (requires your current passcode).

---

## Default Seeded Data

On initial startup, the PostgreSQL database automatically creates its tables and seeds (only once, data is never reset):
- **10 Tables**: `Table 1` through `Table 10` (`available`).
- **Default Settings**: Restaurant name `"Saffron & Hearth Bistro"`, tax `5%`, currency `"$"`.
- **14 Menu Items across 4 Categories**:
  - **Starters**: Truffle Bruschetta ($9.50), Crispy Calamari ($12.00), Roasted Tomato Basil Soup ($8.00), Burrata Caprese Salad ($11.50)
  - **Main Course**: Herb-Crusted Salmon ($24.00), Wood-Fired Margherita Pizza ($16.50), Wild Mushroom Risotto ($19.00), Grilled Ribeye Steak ($32.00), Creamy Pesto Tagliatelle ($17.50)
  - **Drinks**: Fresh Mint Lemonade ($5.00), Iced Caramel Latte ($5.50), Sparkling Berry Cooler ($6.00)
  - **Desserts**: Classic Tiramisu ($9.00), Warm Chocolate Lava Cake ($10.50)

---

## Printing QR Codes per Table

1. Sign in to `http://localhost:5173/admin`.
2. Navigate to the **Settings & QR** tab.
3. Scroll to **Table QR Codes (Tables 1–10)** — each card encodes `<origin>/table/1` through `<origin>/table/10`.
4. Click **Print QR Sheet** to print or save all 10 table tent QR cards as PDF.

---

## REST API & Socket.IO Reference

### Public / Customer Endpoints
| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Server health check |
| `GET` | `/api/settings` | Restaurant name, tax %, currency |
| `GET` | `/api/tables` | List all 10 tables & status |
| `POST` | `/api/tables/:number/session` | Start or resume a table session |
| `GET` | `/api/sessions/:sessionId` | Validate session & fetch orders/invoice |
| `GET` | `/api/menu` | List all menu items |
| `POST` | `/api/sessions/:sessionId/orders` | Place a new order round |
| `POST` | `/api/sessions/:sessionId/finish` | Close session, free table, generate invoice |

### Admin Auth & Protected Endpoints (`/api/admin/*`)
| Method | Endpoint | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/admin/auth/status` | Public | Check if passcode exists & cookie valid |
| `POST` | `/api/admin/auth/setup` | Public (first-run only) | Set initial admin passcode |
| `POST` | `/api/admin/auth/login` | Public (rate-limited) | Verify passcode & set `httpOnly` JWT cookie |
| `POST` | `/api/admin/auth/logout` | Public | Clear auth cookie |
| `POST` | `/api/admin/change-passcode` | Admin JWT | Change admin passcode |
| `GET` | `/api/admin/dashboard` | Admin JWT | Tables overview + active orders |
| `GET` | `/api/admin/tables/:number` | Admin JWT | Full session & round details for a table |
| `PATCH` | `/api/admin/orders/:orderId/status` | Admin JWT | Advance order status (`new → preparing → ready → served`) |
| `GET` | `/api/admin/invoices` | Admin JWT | Filterable invoices list + daily summary |
| `GET` | `/api/admin/invoices/:id` | Admin JWT | Single invoice detail |
| `GET` | `/api/admin/menu` | Admin JWT | All menu items |
| `POST` | `/api/admin/menu` | Admin JWT | Create dish (JSON or multipart image upload) |
| `PUT` | `/api/admin/menu/:id` | Admin JWT | Update dish |
| `PATCH` | `/api/admin/menu/:id/availability` | Admin JWT | Toggle dish availability |
| `DELETE` | `/api/admin/menu/:id` | Admin JWT | Remove dish (invoices remain intact) |
| `PUT` | `/api/admin/settings` | Admin JWT | Update restaurant name, tax %, currency |

### Socket.IO Events
- `order:new`: Emitted to admin and table session when a new order is placed.
- `order:status-updated`: Emitted to admin and table session when kitchen updates order status.
- `menu:updated`: Broadcast to all clients whenever dishes are added, edited, toggled, or deleted.
- `table:status-changed`: Broadcast when a table switches between `available` and `occupied`.
- `invoice:created`: Emitted to admin when a table finishes and generates an invoice.
- `session:finished`: Emitted to the table's session room with the generated invoice.
- `settings:updated`: Broadcast when restaurant settings change.
