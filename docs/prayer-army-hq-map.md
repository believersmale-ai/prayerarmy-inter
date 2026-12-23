# HQ map and on-site directions

The owner supplied coordinates 10.10481701, -2.52945337 for HQ digital address XO-4613-8414. The map stays hidden if the editable HQ address changes. Branches never inherit this pin.

The on-site OpenStreetMap embed and exact Google Maps directions link work without a key. Visitors open the map deliberately; no location is requested during ordinary browsing. Google Maps can use the visitor's current location when they choose the external link.

To activate embedded on-site route calculations, enable **Maps Embed API only** in the church's billing-enabled Google Cloud project. Create a dedicated browser key restricted to that API and website referrers https://prayerarmyinternational.com/* and https://www.prayerarmyinternational.com/*. Set Hostinger environment variable `PAI_PUBLIC_GOOGLE_MAPS_EMBED_KEY` to that public browser key. Never use an unrestricted key, a server secret, or another project's API key. Restart the app using the normal release workflow. The official Maps Embed API has no per-request charges; verify the current Google terms and billing configuration before enabling it.

The public config endpoint only reads that single explicitly public key; never persist it in website settings or source. With the key enabled, the site asks for location permission only on a deliberate button tap, or lets visitors type an origin; the browser passes it directly to Google Maps, no Church API submission, no retention. The map provider may process it under its privacy policy. Clear route removes the origin and the embedded directions; Google Maps remains available as a navigation fallback. Before release, verify a real route from a public landmark near Wa with the production key, location denial and mobile directions.
