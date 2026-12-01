# mlionershow
Node.js 20.6+ app: storefront (`/`), admin (`/admin.html`), SQLite database, order emails via SMTP.
1. `npm install`   2. `cp .env.example .env` and fill it in (never commit `.env`)   3. `npm start`
Orders are saved in `data/shop.db` and emailed to `ORDER_EMAIL`. If an email fails, the order is still saved; use "resend" in Admin → Orders.
Deploy on any Node host with a persistent disk (Render, Railway, Fly.io, a VPS) over HTTPS; set `DATA_DIR` to the persistent disk. Back up `data/` regularly.
