# Shoot server

The backend for the customer app and the seller app: accounts, cafés and menus, orders with payment, and live updates over a WebSocket (no push notifications). Node with Hono and SQLite. Node 24+ runs the TypeScript files directly, so there's no build step.

## Run it

```bash
npm run dev -w @shoot/server     # from the repo root; restarts when you save a file
npm run reset -w @shoot/server   # deletes the database and photos (needed after an existing column changes)
npm run check -w @shoot/server   # types, formatting and tests
npm run format:fix -w @shoot/server  # formats the code with Prettier
```

The terminal prints the address your phone can use, the development SMS code, the seller sign-in, whether payments are real, and every request.

### Settings

Put them in `server/.env.local` (git ignores it) or on the command line.

| Setting | Default | What it does |
|---|---|---|
| `PORT` | `4000` | The port. |
| `DATA_DIR` | `server/data` | The database file and uploaded photos. |
| `SMS_CODE` | `123456` | The code every number gets, in development. Empty gives random codes, printed in the terminal. Production always uses random codes. |
| `SEED_SELLER_PASSWORD` | `1234` | The test sellers' password, in development. Every start applies it, so changing it needs no reset. `npm run tunnel` and a hosted server (`ON_INTERNET=1`) refuse `1234` or anything shorter than 8 characters. |
| `DEV_ROUTES` | | `1` turns on the `/dev` routes, which need no sign-in. Never in production; the tunnel and a hosted server refuse it. |
| `STRIPE_SECRET_KEY` | | A Stripe test key (`sk_test_…`). Without it, payments are fake and every payment from the app goes through. |
| `STRIPE_PUBLISHABLE_KEY` | | The matching `pk_test_…` key. `GET /config` hands it to the app for Stripe's payment sheet. |
| `NODE_ENV` | | `production`: no test sellers, no fixed SMS code, no `/dev` routes. The server won't start without both Stripe keys. |
| `ON_INTERNET` | | `1` on a hosted server anyone can reach (`fly.toml` sets it). It won't start with the test password `1234` or `DEV_ROUTES=1`. |
| `TUNNEL_URL` | | The fixed ngrok address for `npm run tunnel` (one is free: dashboard.ngrok.com → Domains). Without it, ngrok picks a random address. |

### Accounts for testing

- **Customer.** Any phone number, code `123456`.
- **Seller.** `seller@shoot.com` (Casablanca), `seller2@shoot.com` (BlueBell), `seller3@shoot.com` (SantaMonica). Password: `SEED_SELLER_PASSWORD`, or `1234` without it. The terminal prints it when the server starts.
- **More sellers.** `npm run create-seller -w @shoot/server -- --cafe saaripaahtimo --email anna@example.com --name Anna --password 'a long password'`
- **A new café.** `npm run create-invite -w @shoot/server` prints an invite code (add `-- --days 30` for longer than 14 days). The café's owner signs up with it in the seller app, sets up the café, and goes live.

### Test data

The first time anyone asks for cafés, the three test cafés are placed around that position (45 m, 80 m and 350 m away). Spot sticker codes: `shoot-spot:saari-table-4`, `shoot-spot:saari-bench-fountain`, `shoot-spot:kampus-table-12`.

`bash server/scripts/smoke.sh` plays an order through from both sides against a running server. Add `--with-expiry` to also wait for one to expire.

## Hosting (Fly.io)

One machine in Stockholm with a 1 GB disk (a "volume") for the database and photos, about €3–5 a month. [`fly.toml`](../fly.toml) and [`Dockerfile`](Dockerfile) describe it. Fly builds the image on its own computers, so you don't need Docker.

It runs like the laptop: test sellers, SMS code `123456`, Stripe test keys, BlueBell on fake payments. It's for testing with the team; `NODE_ENV=production` waits for real SMS (see "Not built yet"). It starts with its own empty database: nothing moves over from your laptop.

Once, from the repo root:

1. Install Fly's tool: `powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"` (macOS: `brew install flyctl`). Then `fly auth login`. Fly asks for a card.
2. Pick a name; it becomes the address, `https://<name>.fly.dev`. Run `fly apps create <name>` and put the name in `app = '…'` in `fly.toml`.
3. The disk: `fly volumes create shoot_data --region arn --size 1`
4. The secrets, which never go in `fly.toml` (it's in git): `fly secrets set SEED_SELLER_PASSWORD='<8+ characters>' STRIPE_SECRET_KEY=sk_test_… STRIPE_PUBLISHABLE_KEY=pk_test_…`
5. `fly deploy --ha=false` (one machine only: SQLite lives on its disk).

Then:

- **A new version:** `fly deploy` from the repo root.
- **The apps:** `EXPO_PUBLIC_API_URL=https://<name>.fly.dev` in `apps/customer/.env.local` and `apps/seller/.env.local`, then `npx expo start -c`.
- **Logs:** `fly logs`
- **An invite code:** `fly ssh console -C "env DATA_DIR=/data node /app/server/scripts/create-invite.ts"`
- **Backups:** Fly copies the disk every day and keeps the copies 5 days (`fly volumes snapshots list shoot_data`).

## How the code is laid out

- `src/app.ts` builds the API from `Deps` (database, payments, live connections, clock). `src/main.ts` passes the real ones; tests pass fakes and run without a network.
- `src/domain/orders.ts` has every order rule. Routes only check who is asking and call it.
- `src/routes/` has one file per area. `src/payments/` and `src/realtime/` have the side effects.
- `src/db/schema.ts` has the tables. A new table goes in `SCHEMA`; a new column of an existing table goes in `ADDED_COLUMNS`, and the server adds it to existing databases on start. Only changing an existing column needs `npm run reset`.
- `test/` runs with Node's built-in test runner.

## API

JSON in, JSON out. Prices are in cents, times are ISO strings, positions are `{ "latitude", "longitude" }`, and image fields are full URLs.

Customer routes need `Authorization: Bearer <token>` from customer sign-in, and seller routes the token from seller sign-in. A customer token doesn't work on seller routes, or the other way round.

An error has a status code and a body like this. The apps use `error`, people read `message`, and some errors add fields:

```json
{ "error": "out_of_range", "message": "Casablanca delivers within 100 m.", "distanceM": 140, "radiusM": 100 }
```

### Customer sign-in

| Request | Answer |
|---|---|
| `POST /auth/code` `{ phone }` | 204. Texts a code (here: always `123456`). `phone` like `+358401234567`. Error: 429 `too_many_codes` after 5 codes in an hour. |
| `POST /auth/verify` `{ phone, code }` | `{ token, user }`. Creates the account the first time. Errors: `wrong_code`, `code_expired` (also after 5 wrong tries), 429 `too_many_attempts` after 10 wrong tries in an hour, whatever the number of codes. |
| `POST /auth/sign-out` | 204. |
| `GET /me` | `{ id, phone, createdAt }` |
| `POST /me/phone` `{ phone, code }` | The user with the new number. Send `/auth/code` to the new number first. Error: `phone_taken`. |
| `DELETE /me` | 204. Deletes the account. Its orders stay, without the user. |

The limits count per phone number for an hour, and a successful sign-in starts a fresh hour. A 429 has `retryAfterS`, the seconds to wait.

### Cafés (no sign-in needed)

| Request | Answer |
|---|---|
| `GET /config` | `{ payments: 'stripe' \| 'fake', stripePublishableKey }`. No sign-in. The key comes from `STRIPE_PUBLISHABLE_KEY`; null without Stripe or when it's missing. |
| `GET /cafes?latitude=&longitude=` | Live cafés: `id, name, image, coverImage, coordinates, radiusM, openUntil, isOpen, openingHours, isPaused, readyInMin, deliveryFeeCents, categories, phone, status, takesPayments` |
| `GET /cafes/:id` | One café. |

`isOpen` comes from the café's `openingHours` (`{ mon: { opens: "07:30", closes: "18:00" } | null, …, sun }`), in the café's time zone, so the phone's clock doesn't matter. `openUntil` is today's closing time while the café is open, and `""` when it's closed. The test cafés have no opening hours (`null`) and are always open. A café that is still setting up (`status: "draft"`) isn't listed and is 404 everywhere a customer looks.
| `GET /cafes/:id/menu` | Items: `id, cafeId, name, description, priceCents, image?, section, soldOut` |
| `GET /menu-items?cafeIds=a,b` | Items of several cafés, for search. |
| `GET /cafes/:id/spot?code=` | `{ id, cafeId, label, code }`, or 404 `not_a_spot`. |

### Photos

`POST /uploads` with the photo's bytes as the body and `Content-Type: image/jpeg` (or `image/png`). Answers 201 `{ url, path }`. Put `path` in the order.

A photo belongs to the customer who uploaded it, and to one order. An order with someone else's photo, a photo another order uses, or the same photo twice is 400 `invalid_field`. Photos are deleted when the order ends, and a photo no order takes within 30 minutes is deleted too.

### Orders: the customer

Placing an order takes two calls, because the customer pays in between:

1. `POST /orders` checks the order and reserves the money. It answers 201 `{ order, payment: { clientSecret, stripeAccountId } }`, with the order in status `pending-payment`.
2. The app shows Stripe's payment sheet with `clientSecret`, on the café's Stripe account when `stripeAccountId` isn't null (see "Cafés: payments"). With fake payments `clientSecret` is `null` and there's no sheet.
3. `POST /orders/:id/confirm` checks that the money is held and sends the order to the café. The order becomes `received`, with `acceptBy` five minutes ahead.

```json
{
  "cafeId": "saaripaahtimo",
  "lines": [{ "itemId": "saari-cappuccino", "quantity": 2 }],
  "note": "No sugar",
  "coordinates": { "latitude": 60.45, "longitude": 22.27 },
  "delivery": { "kind": "photos", "selfie": "/uploads/….jpg", "spot": "/uploads/….jpg" },
  "payment": { "methodId": "wallet", "label": "Apple Pay" }
}
```

`delivery` can also be `{ "kind": "spot", "spotCode": "shoot-spot:saari-table-4" }`. The app sends ids and quantities only; names and prices come from the menu.

`POST /orders` checks in this order, before reserving anything:

| Error | Status | When |
|---|---|---|
| `cafe_closed` | 409 | The café is closed. |
| `cafe_paused` | 409 | The seller paused orders. |
| `cafe_not_ready` | 409 | The café's Stripe account can't take payments yet (only with Stripe, see below). |
| `price_changed` | 409 | `expectedTotalCents` (optional in `POST /orders`) isn't the total at today's prices. Has `totalCents`. |
| `out_of_range` | 422 | `coordinates` are farther than `radiusM`. Adds `distanceM`, `radiusM`. |
| `sold_out` | 409 | An item is sold out or not on the menu. Adds `itemIds`. |
| `not_a_spot` | 422 | The spot code isn't this café's. |

`POST /orders/:id/confirm` answers 402 `payment_declined` if the money isn't held. With fake payments that only happens for `"methodId": "card-0002"`, which the app never sends: test a decline with curl or the server tests.

| Request | Answer |
|---|---|
| `POST /orders/:id/cancel` | The order, `cancelled`. Only while `received`; the money is released. |
| `GET /orders` | Your orders, newest first. Unpaid ones are left out. |
| `GET /orders/:id` | One of your orders. Someone else's gives 404. |

An order: `id, number, cafeId, cafeName, cafeImage, lines, note, subtotalCents, deliveryFeeCents, serviceFeeCents, totalCents, delivery, deliverTo, cafePhone, customerPhone, paymentLabel, status, createdAt, acceptBy, acceptedAt, readyAt, declineReason, updatedAt`.

`deliverTo` is the delivery spot: the coordinates the customer paid from, for every kind of delivery. `cafePhone` and `customerPhone` are copied when the order is placed, for the Call buttons.

### Order statuses

```
pending-payment ──confirm──► received ──accept──► preparing ──on-my-way──► on-the-way ──delivered──► delivered
       │                        ├─ decline ──► declined
       └─ 30 min unpaid ──►     ├─ 5 min, no answer ──► expired
          abandoned             └─ customer cancels ──► cancelled
```

- Statuses only move forward. Anything else answers 409 `status_conflict`.
- The money is taken at accept. Declined, expired, cancelled and abandoned orders release it.
- `readyAt` is set at accept: accept time plus the café's `readyInMin`.
- The server checks every 15 seconds for orders to expire or abandon. An accept after the 5 minutes answers 409 `expired`, even between two checks.

### Orders: the seller

| Request | Answer |
|---|---|
| `POST /seller/auth/sign-in` `{ email, password }` | `{ token, seller: { id, name, email, cafe } }`. Wrong email or password: 401 `wrong_credentials`. |
| `POST /seller/auth/sign-out` | 204. |
| `GET /seller/me` | The seller with their café. |
| `GET /seller/orders` | The café's live orders, oldest first, then the last 20 finished ones. |
| `POST /seller/orders/:id/accept` | `preparing`. Errors: 409 `expired`, 409 `status_conflict`, 402 `payment_failed` (the money couldn't be taken; the order stays `received`). |
| `POST /seller/orders/:id/decline` `{ reason }` | `declined`. `reason`: `sold-out`, `too-busy`, `closing-soon`, `other`. |
| `POST /seller/orders/:id/on-my-way` | `on-the-way`. |
| `POST /seller/orders/:id/delivered` | `delivered`. |

Another café's order gives 404 `order_not_found`.

### Cafés: signing up and setting up (seller)

A new café gets an invite code from Shoot (`npm run create-invite`). It signs up as a draft, which customers don't see, fills in its profile and menu, and goes live.

| Request | Answer |
|---|---|
| `POST /seller/auth/sign-up` `{ code, email, password, name, cafeName }` | 201 `{ token, seller }`, signed in. Creates the café as a draft and its owner's account. The code works once, in upper or lower case, with or without the dash. Errors: 400 `invalid_invite` (unknown, used or expired), 409 `email_taken`, 400 for a password under 8 characters. |
| `GET /seller/me` | The seller with their café, and `missingToGoLive`: what a draft café still needs (`phone`, `location`, `image`, `cover`, `openingHours`, `menu`, `payments`). Empty once live. |
| `PATCH /seller/cafe` `{ name?, phone?, readyInMin?, radiusM?, deliveryFeeCents?, categories?, openingHours?, isPaused?, coordinates? }` | The café. Only the fields sent change, and a bad field changes nothing. `radiusM`: 20 to 500. `deliveryFeeCents`: 0 to 500, the café's own fee for bringing the order; placed orders keep theirs. `categories`: some of `coffee`, `pastry`, `lunch`. `coordinates` is "Sell from here": the new selling point. 409 `cafe_busy` while an order is received, preparing or on the way. |
| `POST /seller/cafe/photos/image`, `POST /seller/cafe/photos/cover` | The café with its new photo: the photo's bytes as the body, like `POST /uploads`. |
| `POST /seller/cafe/publish` | The café, now `live`. 409 `not_ready` with `missing` while something is missing; it asks Stripe about `payments` again first. A café that is already live answers as it is. |
| `GET /seller/menu` | Every item of the café, in menu order, sold-out ones too. |
| `POST /seller/menu-items` `{ name, priceCents, section, description? }` | 201, the new item, at the end of the menu. `section`: `coffee`, `tea`, `pastry`, `lunch`. |
| `PATCH /seller/menu-items/:id` `{ soldOut?, name?, priceCents?, description?, section? }` | The item. Orders already placed keep their name and price. |
| `POST /seller/menu-items/:id/photo` | The item with its new photo. |
| `DELETE /seller/menu-items/:id` | 204. Off the menu for good; past orders keep their copy, and a cart that still has it gets 409 `sold_out`. |

Another café's item gives 404 `item_not_found`. Café and menu photos are served from `/media/…`, are public, and stay when replaced, because past orders still show them.

### Cafés: payments (Stripe Connect)

Each café that signs up gets its own Stripe account. Customers pay the café directly, Stripe pays the café out, and Shoot takes €0.10 per order (Stripe's "application fee"). The café gets the full Stripe Dashboard with its own login, Stripe bills the café for its card fees, and Stripe carries any losses a café can't pay back, so Shoot pays no Connect fees.

A café takes orders only once Stripe lets its own account take payments. Before that, cafés show `takesPayments: false` (the customer app shows "Setting up" and doesn't open them), and `POST /orders` is 409 `cafe_not_ready`, because the money would otherwise land on Shoot's account. That includes the test cafés, which have no account: to order from one with Stripe on, sign in as its seller and set up payments (in test mode Stripe accepts test values, like `000-000` for the SMS code). With fake payments (no Stripe key) every café has a pretend account, so everything works without Stripe. In development with Stripe on, BlueBell still takes fake payments (`FAKE_PAYMENTS_CAFE_ID` in `db/seed.ts`), so you can order from one café without Stripe while the others use it. Never in production.

| Request | Answer |
|---|---|
| `GET /seller/payments` | `{ status }`: `not_started` (no Stripe account yet), `pending` (Stripe still needs details) or `ready`. Asks Stripe each time. |
| `POST /seller/payments/onboarding` | `{ url, status }`. Creates the café's Stripe account the first time. `url` is Stripe's own form, where the owner fills in their business, identity and bank details; open it in the phone's browser. A link works once and expires within minutes, so ask for a new one on every tap. With fake payments `url` is `null` and the café is ready at once. |
| `GET /stripe/onboarding/return`, `GET /stripe/onboarding/refresh` | Where Stripe's form sends the browser back (done, or the link expired). A small page that opens `shootseller://payments?state=done` (or `expired`); the app then checks the status or asks for a new link. |

Every order costs its items and delivery fee plus a **service fee**: Stripe's fee and Shoot's, so that after Stripe takes 1.5% + €0.25 the café keeps exactly its prices (`serviceFeeCents` in `@shoot/shared`: €2.00 becomes €2.39). Orders show `serviceFeeCents`, and `POST /orders` answers `payment.stripeAccountId`, the café's account, which the app's payment sheet must be set up with. On premium cards or cards from outside Europe, Stripe's fee is a few cents higher, and the café gets those few cents less.

### Live updates

Open a WebSocket to `/ws?token=<token>` with a customer or seller token. The token is in the address because React Native can't reliably send headers with a WebSocket on iOS. A bad token closes the socket with code 4401.

Each change to an order arrives as:

```json
{ "type": "order.updated", "order": { …the same as GET /orders/:id… } }
```

A customer gets their own orders, and a seller gets their café's paid orders. Nobody gets anything else. Every 20 s each connection also gets `{ type: 'ping' }`; an app that hears nothing for 45 s reconnects.

### Moved to a different seat (E10)

`POST /orders/:id/spot` `{ coordinates, delivery }` → the updated order. `delivery` is `{ "kind": "spot", "spotCode": "…" }` or `{ "kind": "photo", "spot": "/uploads/….jpg" }` (a new spot photo; the selfie stays). Only while the order is live. `deliverTo` becomes the new coordinates, the café gets `order.updated`, and a replaced photo is deleted.

Errors: 404 `order_not_found`, 409 `status_conflict` (the order ended), 422 `out_of_range` `{ distanceM, radiusM }`, 422 `not_a_spot`, 422 `needs_selfie` (a photo for an order placed with a spot code).

### Positions during the walk

Only while an order is `on-the-way`. The server keeps the latest position per side in memory and never writes it to the database. "Delivered" forgets it.

| Request | Answer |
|---|---|
| `POST /seller/orders/:id/position` `{ latitude, longitude }` | 204. The customer gets `{ type: 'seller.position', orderId, position: { latitude, longitude, at } }`. |
| `POST /orders/:id/position` `{ latitude, longitude }` | 204. The café's sellers get `{ type: 'customer.position', … }`. |
| `GET /orders/:id/track`, `GET /seller/orders/:id/track` | `{ seller, customer }`: the latest positions, or null. Both null unless on the way. |

Errors: 404 `order_not_found` for an order that isn't yours, 409 `status_conflict` when it isn't on the way, 400 for bad coordinates. Positions go in over HTTP, not the WebSocket, because the seller's phone sends them from a background task while the app's live connection is closed.

### Development only

Only with `DEV_ROUTES=1`, never in production. They need no sign-in, so anyone who can reach the server could use them.

| Request | What it does |
|---|---|
| `POST /dev/anchor` `{ coordinates }` | Places the test cafés around a new position. |
| `POST /dev/sell-out` `{ itemId }` | Marks an item as sold out (E6). |

## Not built yet

- Real SMS (an SMS service) and real money (Stripe live mode).
- Stripe webhooks: the server asks Stripe about a café's account when the seller looks or goes live; Stripe doesn't tell it on its own yet.
- Staff roles: everyone signed in for a café can change its profile, menu and payments.
- Photo privacy beyond random names: anyone with a photo's URL can open it until the order ends.
- HTTPS. Phones allow plain HTTP to a computer on the same Wi-Fi during development only.
