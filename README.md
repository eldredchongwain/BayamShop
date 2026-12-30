# Boutikwat shop kit

> Called **Bayam** until December 2026. The old name stays in places that saved data depends on: the browser storage keys (`bayam.*`), `BAYAM_CONFIG`, the database, this repo's name and the Supabase project.

A WhatsApp shop kit for young sellers in Cameroon, in French and English.

This repo holds two things:

| Folder | What it is |
| --- | --- |
| `app/` | **The real app.** Sellers sign up, add products, make product cards, take orders. Buyers order from a shop link and track their order. Runs on Supabase. |
| `index.html` (root) | The clickable prototype with sample data, for demos and seller interviews. No backend. |
| `supabase/migrations/` | The database: tables, security rules and server functions, in the order they were applied. |

## The real app

**Anyone** (`/`): the home page is for buyers. Search (forgives typos and swapped letters, ignores accents, and knows French/English/Cameroonian words for the same thing, e.g. jupe = skirt, pagne = ankara), filter by city, neighbourhood, category and price, sort, see drops coming up, top sellers this week and new shops. Only in-stock products with a photo from shops that allow listing appear. Each product has its own page (`/?p=<id>`) with Order, Share on WhatsApp and Copy link; product cards made in the Card maker link straight to it. Buyers can report a shop; once 3 different people report a shop within 30 days it leaves the home page until reviewed (it still works by link). Boutikwat's rules list what can't be sold.

Sellers reach their area with **Start selling / My shop** in the header (`/?sell`).

**Sellers** (`/?sell`)
- Sign in with an email code (no password), then create a shop: name, link, WhatsApp number, city, neighbourhood.
- **Products:** add with photo (resized on the phone before upload), price and stock. Free plan: 10 products.
- **Cards:** draws a 1080 × 1920 card for Status or TikTok in four styles. "Download" saves a PNG. On phones that support it, "Share" sends the card straight to WhatsApp.
- **Orders:** Waiting for deposit → Deposit received → Packed → Rider booked → Delivered, or Cancelled (stock goes back). One tap to message the buyer on WhatsApp with their tracking link.
- **Finances:** sales, cost of goods (from each product's optional cost price, saved with every sale), riders the seller paid, expenses and profit for this or last week, month, quarter or year, compared with the period before; history by week, month, quarter or year; deposits vs cash on delivery; CSV download.
- **Drops**, **neighbourhood leaderboard**, **sales streak** with the Hot seller badge at 7 days, **referral codes**, plan calculator and settings.

**Buyers** (no account needed, from any country)
- Buyers in Cameroon use their mobile number. Buyers abroad (diaspora ordering for family) use their number with its country code and must add the name and Cameroon number of the person receiving it; the rider calls that person. They get a note on paying the deposit through a money-transfer app that sends to MoMo or Orange Money.
- Shop page: `/?s=<shop-link>`. Shows products, rating, reviews, the next drop with "Remind me".
- Ordering gives a tracking code and tells the buyer to send the deposit (each seller picks 10%, 20%, 30%, 50% or full payment; default 20%) to the seller's MoMo or Orange Money number. Boutikwat never holds the money (see the payments plan).
- Tracking page: `/?t=<code>` plus the buyer's phone number. After delivery, it shows their referral code and lets them review.

**Protection against fake orders:** a phone number can hold at most 2 unconfirmed orders per shop and place 5 orders an hour; one network address can place 10 orders an hour. Orders without a confirmed deposit expire after 4 hours (checked every 10 minutes) and their stock comes back; a seller can restore one if the deposit arrives late. Sellers can block a number from their shop.

**Rules enforced in the database, not the browser:** prices, deposits and discounts are worked out on the server; order steps can only move forward; only the shop owner sees their orders; sellers can't make themselves verified or Pro; 10-product free limit; one review per delivered order; phone numbers match with or without +237; seller numbers must be Cameroon mobiles (9 digits starting with 6).

## Setup still needed (about 15 minutes, in the Supabase dashboard)

Project: **BayamShop** (`tkgeuzmchtypmmpbyjkx`, region eu-west-3 Paris).

1. **Host the `app/` folder.** It is plain HTML, CSS and JS with no build step. Because this repo is private, use Cloudflare Pages or Netlify (free), connect this repo and set the publish folder to `app`.
2. **Auth → URL Configuration:** set the Site URL to your hosted address, and add it to Redirect URLs. The email sign-in links won't work until this is done.
3. **Auth → Email Templates → Magic Link:** add `{{ .Token }}` to the message so sellers get a 6-digit code as well as a link. Typing the code is easier on phones where email opens in another app.
4. **Auth → SMTP:** Supabase's built-in email only sends a few messages an hour. Before real sellers sign up, connect your own email sender (for example Resend or Brevo).
5. **Verified badge and Pro plan:** set `verified` or `plan = 'pro'` on a shop in the Table Editor. Sellers can't change these themselves.

## Before launch

- Get the French reviewed by a native speaker (terms like "Top vendeur", "moto-taxi").
- Phone sign-in by SMS instead of email needs an SMS provider (paid).
- Automatic MoMo and Orange Money confirmation: see the payments plan doc. Needs a licensed provider.

## Sizes, colours, favourites and gifts

- **Sizes and colours.** On a product, tap *Add sizes / colours*, type sizes (S, M, L) and colours (Red, Blue) and a stock for each combination. Product stock becomes the total. Buyers must pick one before ordering, sold-out combinations fade out, and cancelling, expiry or blocking puts the stock back on the right size.
- **Tell me when it's back.** On a sold-out product or size, buyers leave their number. The seller sees *Waiting for restock: N* on the product and messages each buyer on WhatsApp in one tap.
- **Favourites.** Buyers tap ♡ on a product; saved on their phone, listed at `?fav`.
- **Delivery cost up front.** Sellers set fares in Settings (same neighbourhood / elsewhere in the city / other cities). Shown on the product page and in the order form.
- **QR poster.** In the Cards tab, each seller can download or print an A4 poster with their shop's QR code (French, English or both). The QR code is made in the browser by `app/qrcode.js` (qrcode-generator, MIT licence, by Kazuhiko Arase).
- **Send a gift home** (`?gift`). For people abroad ordering for family in Cameroon: 4 simple steps, and the order form opens with *Delivering to someone else* already ticked.

## Plans

| | Free | Pro | Premium |
|---|---|---|---|
| Price per month | 0 FCFA | 2,500 FCFA | 5,000 FCFA |
| Products | 10 | 50 | Unlimited |
| Upcoming drops at once | 1 | 3 | 10 |
| Finances | Week and month | + quarter, year, full history, spreadsheet | Same as Pro |
| Search | Normal | Before Free shops | First |
| Home page and gift page | Listed | Listed | Featured strip |
| Badge | none | Pro | Premium + priority WhatsApp support |

A seller taps *Choose Pro / Premium* in the Grow tab. That saves a request in `plan_requests`. Until payments go through Boutikwat:

1. See open requests in the Supabase SQL editor:
   `select s.handle, s.name, s.phone, r.plan, r.created_at from plan_requests r join shops s on s.id = r.shop_id where r.handled_at is null order by r.created_at;`
2. WhatsApp the seller, take the payment by MoMo or Orange Money.
3. Switch it on for 1 month (or more): `select activate_plan('their-handle', 'premium', 1);`
   Running it again before it ends adds the months on top. It drops back to Free by itself when it ends.

## Deposit and cost of goods

- Sellers type any whole-number deposit from 10% to 100% (quick buttons for 10, 20, 30, 50, 100). 10% is the minimum so fake orders still cost something.
- The Finances tab has a *Cost of goods* box: one cost per product. Saving it also fills in past sales that had no cost. *Add them now* on the warning lets a seller set the cost of single sales (for example a size that cost more).

## Paying for plans (card, MTN MoMo, Orange Money)

Server function `supabase/functions/payments` (deployed, JWT check off because it checks sign-in and webhook signatures itself):

- `POST /functions/v1/payments/checkout` from the app. Prices come from the server (Pro 2,500, Premium 5,000 FCFA a month).
  - **MTN MoMo / Orange Money** via Notch Pay: 1, 3, 6 or 12 months paid at once; the seller approves a prompt on their phone.
  - **Card** via Stripe Checkout: monthly subscription in XAF that renews by itself; the seller can stop it in the Grow tab.
- `POST /functions/v1/payments/notchpay-webhook` and `/stripe-webhook`: signatures are checked, then the payment status is confirmed with the provider before the plan is extended (`apply_payment`, safe to repeat).
- Upgrading Pro → Premium turns unused Pro days into Premium days at half rate.
- Until the keys below are set, the app saves a plan request instead (the manual flow above still works).

- **Flutterwave** (hosted checkout): card and MTN / Orange, 1, 3, 6 or 12 months at once. Each payment is confirmed with `verify_by_reference` (status, amount and XAF currency) before the plan is extended.

Which provider handles what: card → Stripe if its key is set, otherwise Flutterwave. MTN / Orange → Notch Pay if its key is set, otherwise Flutterwave (set `MOBILE_PROVIDER=flutterwave` to prefer Flutterwave when both are set). You can switch on just one provider: Flutterwave alone covers all three methods.

Secrets to add in Supabase → Edge Functions → Secrets: `FLW_SECRET_KEY`, `FLW_SECRET_HASH`, `NOTCHPAY_PUBLIC_KEY`, `NOTCHPAY_HASH`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (optional `MOBILE_PROVIDER`, `SITE_URL`). Only add the ones for the providers you use.
Webhook URLs to register with each provider:
- Flutterwave (Settings → Webhooks, with the same secret hash as `FLW_SECRET_HASH`): `https://tkgeuzmchtypmmpbyjkx.supabase.co/functions/v1/payments/flutterwave-webhook`
- Notch Pay: `https://tkgeuzmchtypmmpbyjkx.supabase.co/functions/v1/payments/notchpay-webhook`
- Stripe (events `checkout.session.completed`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`): `https://tkgeuzmchtypmmpbyjkx.supabase.co/functions/v1/payments/stripe-webhook`

## Admin page

Open `https://bayamshop.pages.dev/?admin` (or the **Admin →** link on your shop dashboard). Only accounts in the `admins` table can use it; everyone else sees "admins only", and every admin function checks this on the server.

- **Overview:** shops, Pro / Premium counts, money paid this month and in total, orders this week.
- **Plan requests:** WhatsApp the seller, then **Activate** for 1, 3, 6 or 12 months, or **Ignore**.
- **Payments:** every card / MoMo / Orange payment with its status and any error.
- **Shops:** search; change plan (or back to Free); give or remove the verified badge; see hidden or reported shops.
- **Reports:** reasons per shop; **Clear reports** shows a hidden shop again.

Admins are listed by email in `admin_emails` (now: ayongnestudio@gmail.com). Add another in the SQL editor:
`insert into admin_emails (email) values ('someone@example.com');`

## Categories and banned-product screening

Categories: Fashion & accessories, Beauty & hair, Phones & electronics, Food & drinks, Home & kitchen, Kids & baby, Sports & fitness, Other. The add-product form suggests a category from words in the name (perruque → Beauty & hair, montre → Fashion & accessories, ballon → Sports & fitness). Services such as braiding are not listed for now.

Every product name is checked when it is added or renamed against `banned_terms` (medicines, weapons, drugs, counterfeits, adult items; French, English and local words; accents and case ignored, whole words only). A match puts the product **under review**: buyers can't see, search or order it, and the seller sees "Being checked". The admin page's **To check** tab shows the flagged words; **Approve** or **Reject**. Renaming a product checks it again.

Add a word: `insert into banned_terms (term, rule) values ('newword', 'r1');` (write it without accents, in lower case; r1 medicines, r2 weapons, r3 drugs, r4 counterfeits, r6 adult).

Limits: only names are checked, not photos, and misspellings can get through. Buyer reports and the admin page remain the backstop.

## Addresses

- Main address: **https://boutikwat.ayongnestudio.com** (Cloudflare Pages custom domain on ayongnestudio.com). https://bayamshop.pages.dev still works.
- Shop links, product links and QR posters use the address the seller is on, so sellers should use the main address.
- Payment pages send the seller back to the address they paid from (only the two addresses above are accepted).
- Email: admin@ayongnestudio.com forwards to ayongnestudio@gmail.com (Cloudflare Email Routing). Sign-in codes are sent by Brevo from admin@ayongnestudio.com (domain authenticated with DKIM and DMARC).

## Terms, privacy and contact

Pages at `?terms`, `?privacy` and `?contact` (French and English), text in `app/legal.js`, linked in the footer and on the sign-in screen. Sellers tick a box (18+, terms, privacy, rules) to create a shop; buyers tick a box agreeing that their name, phone and neighbourhood go to the seller before ordering. Restock requests are deleted after 6 months, or 7 days after the seller told the buyer (daily job `bayam-restock-cleanup`).

To review with a lawyer before launch: plan refunds, liability limit, retention periods, and whether storing data in France (Supabase, Paris) needs authorisation from Cameroon's personal data protection authority under Law No. 2024/017. Add Ayongne Studio's registration number (RCCM) and address to the terms once registered.

## Logo

Coral rounded square with a white shopping bag (chat-bubble tail for WhatsApp selling, a smile, and the Kwat pulse dot in yellow) and the word "boutikwat" in Sora ExtraBold, with "kwat" in its own colour. Made by `brand/make_boutikwat.py`.

- `app/logo.svg` (dark text, for light backgrounds), `app/logo-white.svg` (for coral backgrounds), `app/logo-mark.svg` / `app/logo-mark-white.svg` (icon only)
- `app/favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `manifest.webmanifest` (add to home screen), link preview image for WhatsApp
- Colours: coral #e9482c, sun #ffc21a, ink #1d140e, cream #fff8f2
- `brand/make_logo.py` regenerates everything; `brand/logo-preview.png` shows the versions

## Search engines (SEO)

- `app/robots.txt` lets search engines in, keeps admin, order tracking and favourites out, and names two sitemaps.
- `app/sitemap.xml` lists the fixed pages (home, English home, sell, gift, terms, privacy, contact).
- Live sitemap of public shops and approved products: Supabase function `sitemap` (https://tkgeuzmchtypmmpbyjkx.supabase.co/functions/v1/sitemap), fed by the database function `sitemap_entries()` (migration 0019). Shops hidden by reports or unlisted, and products under review, are left out.
- Each page sets its own title, description, canonical address and link-preview tags; shop pages add Store data and product pages Product data (price in XAF, in stock or not) for Google.
- The home page reads `?q=`, `?city=` and `?cat=` (and keeps them in the address as you search), so searches can be shared and Google can show a search box. `?lang=fr` or `?lang=en` picks the language.
- WhatsApp link previews still show the general Boutikwat preview for every page, because WhatsApp doesn't run the page's code. A Cloudflare Pages Function could fix that later.

## How it works section

The home page has a "How Boutikwat works" section (`#how`) with 4 steps to buy and 4 to sell, linked from the top of the home page and from the footer.

## Publishing changes to the app

Cloudflare lets browsers keep `.js`, `.css` and image files for 4 hours. When you change any of them, also change the `?v=` number on every file in `app/index.html`, so returning visitors get the new version at once.

## Old addresses and link previews (Cloudflare Pages Function)

`functions/index.js` runs on Cloudflare for the page address `/` only (files like app.js are served directly):

- bayam.ayongnestudio.com and bayamshop.pages.dev move permanently (301) to boutikwat.ayongnestudio.com, keeping the rest of the link.
- Shop (`?s=`) and product (`?p=`) links get their own title, description, address and picture in the HTML, so WhatsApp, Facebook, X and Google show that shop or product. It reads public data only, with the publishable key; unknown or hidden shops and products keep the general preview (`app/share.png`, 1200×630). The response carries `x-boutikwat-preview` when a preview was added.
- Test locally: `npx wrangler pages dev app --binding SB_URL=<mock>` from the repo root.

## Social accounts

Footer links and the Organization data in `index.html` point to facebook.com/boutikwat, instagram.com/boutikwat, x.com/boutikwat and youtube.com/@boutikwat (`SOCIALS` in app.js).

## Payment switches and live/test safety

- Admin page > Payments > **Ways to pay**: switch MTN MoMo, Orange Money or Card on or off (table `payment_methods`, functions `admin_payment_methods` / `admin_set_payment_method`, migration 0020). A switched-off way to pay shows "not available right now" to sellers, and the payments function refuses it (`method_off`). Card plans already renewing keep renewing. Each switch shows which provider handles it and whether it is in test or live mode.
- Real and test money never mix: if card payments are live (live Stripe key) while mobile money still has a test key, MTN and Orange show "coming soon" until a live key is added (`providers()` returns `mobile_soon`).
- Stripe: card plans renew monthly by themselves. Secrets `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`; webhook at `/functions/v1/payments/stripe-webhook` with checkout.session.completed, invoice.paid, customer.subscription.updated and customer.subscription.deleted. Tested end to end in Stripe's sandbox on 27 Dec 2026.

## Admin Insights and Alerts

- **Insights** (first admin tab): sellers, sales through Boutikwat shops (value sold = delivered orders, price minus discount), buyers and Boutikwat revenue (MRR, plan money), as tiles; weekly or monthly charts (shops, active shops, orders and deliveries, value sold, plan money, new buyers); the sign-up-to-paying funnel; by city, by category and top shops. **Download CSV** and **Print / PDF** for funders. Database function `admin_insights(p_period, p_count)` (migration 0021). Shops marked as test (`shops.is_test`, toggled in the Shops tab; Test Shop is marked) are left out.
- **Alerts**: worked out live by `admin_alerts()` from existing data: one phone behind several shops, a buyer number whose orders are never paid, many orders from one device, a number blocked by several sellers, repeated failed plan payments, sellers who keep listing banned products, reported or hidden shops, sudden order spikes, and Stripe refunds and disputes (`payment_alerts`, filled by the Stripe webhook's `charge.refunded` and `charge.dispute.created` events). An alert is a reason to look, not proof; each one clears by itself when the activity stops.
