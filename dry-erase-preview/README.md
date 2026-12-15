# Isolated Dry Erase Magnet review

This directory is only for an independent, token-protected Render free preview service on the fix/dry-erase-minimum branch. Never change the production service's branch or start command to this server.

Build: npm ci --omit=dev

Start: node dry-erase-preview/server.mjs

Required secret: DRY_PREVIEW_ACCESS_TOKEN (at least 24 characters).

No Shopify or mail credentials may be attached. The child runs the real staged catalog and custom-cart code in MOCK_SHOPIFY mode. Network access allows only the existing supplier's magnet page and price-quote endpoint, never supplier order creation. Saved carts, synthetic artwork and production records are isolated on the preview's ephemeral filesystem.

The original product section is rendered from the current theme snapshot; only service URLs are substituted and the staged minimum script is appended. Source details are recorded in source-manifest.json. Supporting snippets use existing approved local theme snapshots. No theme is published.

The checkout button runs the real saved-cart validation and handoff, then stops at a clearly marked read-only review instead of opening Shopify payment. This proves selector/cart/saved handoff persistence; it does not prove rendering in an actual Shopify checkout.

The first visit uses /?access=<secret>, which sets an HttpOnly session cookie and redirects to a URL without the secret. Noindex and no-store apply to every response. Only fictional contact information and synthetic artwork belong here.

Production release is a separate approval. Cherry-pick the backend validation commit only; do not deploy this preview directory or publish the full theme.
