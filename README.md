# Bayam shop kit

A WhatsApp shop kit for young sellers in Cameroon. This is a clickable prototype.

## What's in it

**Seller view**
- **Products:** add items with a price, stock count and an optional photo. The free plan holds up to 10 products.
- **Card maker:** makes a 9:16 card for WhatsApp Status or TikTok in four styles (New in, Drop tonight, Last pieces, Promo price), with a caption you can edit and an "Open in WhatsApp" link.
- **Orders:** each order moves through Deposit paid → Packed → Rider on the way → Delivered. "Book moto rider" picks a rider and shows a fare for the area.
- **Drops:** a live countdown for a timed launch and a count of buyers who set a reminder.
- **Leaderboard:** weekly rankings by neighbourhood, a 7-day sales streak and the "Hot seller" badge.
- **Grow:** buyer referrals (the friend gets 500 FCFA off, and the buyer who shared gets 10% off after 3 friends order) and a calculator that compares the Free and Pro plans.

**Buyer view**
- A storefront with the verified-seller badge, reviews and a drop countdown.
- Ordering takes a 20% deposit by MTN MoMo or Orange Money, and the rest is paid to the rider on delivery.

## Status

- The app works in French and English (FR/EN switch in the header). It starts in French on French-language phones.
- The whole app is one file, `index.html`, with no build step. Open it in a browser to run it.
- All payments and rider bookings are simulated.
- Data is saved only in the browser that opens the page (localStorage).
- The prices are proposals to test: 3% per delivered sale on Free, or 2,500 FCFA a month on Pro.

## Next steps for a real version

- Connect MTN MoMo and Orange Money payments.
- Add a backend and database, for example Supabase.
- Use a WhatsApp Business API number for order messages.
- Recruit moto riders and set up a way to pay them.

