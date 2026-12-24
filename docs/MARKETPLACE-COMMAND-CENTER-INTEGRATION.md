# TAPSAG Marketplace + Elijah-os Command Center Integration Plan

Status: Approved direction / implementation requirements
Branch: marketplace-command-center-plan

## Product direction

Keep TAPSAG.shop as the single public customer destination. Use the Elijah-os Command Center as the private operations hub for managing the marketplace's catalog, product media, promotions, and commerce reporting. Do not send customers to the private Command Center.

This document records the agreed direction. It does not claim that the features below are already implemented.

## Preserve the core TAPSAG gift experience

- Sending a Scripture gift with a photo or short video, Scripture, and personal note remains free.
- Do not put the free gift flow behind a cart, payment, account upgrade, or paid product.
- Keep optional onward sharing and recipient replies separate from purchase requirements.
- Preserve the existing brand identity and established gift flow while adding marketplace capabilities.

## Public marketplace requirements

- Browseable product cards with product image, title, short description, and price or free label.
- Product detail view with additional images, full description, included files/contents, and clear purchase action.
- Shopping cart supporting multiple eligible products.
- Stripe checkout with verified payment status and a clear success/cancel path.
- Digital fulfillment that grants or delivers only the purchased product(s).
- Order confirmation and an accessible way to retrieve purchased digital products.
- Product availability states such as draft, coming soon, active, and archived.
- Mobile-first layouts and accessible controls.

## Command Center management requirements

Create a Product & Media Library module in Elijah-os that can manage:
- Product records: stable product ID, title, description, category, price, currency, status, and product page URL.
- Media: product images, mockups, preview images, and promotional video assets.
- Digital files and fulfillment references, without exposing private storage URLs publicly.
- Collections, bundles, and promotional offers.
- Marketing destinations: canonical product page, campaign link, and social-ready link.
- Commerce overview: orders, payment state, fulfillment state, and refund state where supported.

The Command Center should be the management surface, not a second storefront. Prefer one authoritative product catalog shared with the public marketplace rather than duplicated product records.

## Marketing funnel requirements

Support campaign links and future social automation such as:
1. Short-form video introduces one product or free Scripture gift.
2. A keyword comment or other platform-approved interaction triggers an automated reply/DM.
3. The message links to the relevant TAPSAG.shop page.
4. The customer can understand the offer and complete checkout on TAPSAG.shop when it is a paid product.

Do not assume Instagram DM automation is available until the platform permissions, provider, and account connection are verified. Do not promise automated DMs without a working integration.

## Commerce and security requirements

- Use Stripe-hosted or securely integrated checkout; never collect or store raw card details in TAPSAG.
- Verify Stripe webhook signatures server-side before changing order/payment/fulfillment state.
- Fulfill only after verified successful payment, and make fulfillment idempotent.
- Keep secret keys and private file storage credentials server-side; never put secrets in browser code or the public repository.
- Validate product IDs, prices, quantities, and availability on the server; never trust client-submitted prices.
- Provide clear refund and support handling.
- Keep free Scripture gifts independent of marketplace checkout.
- Test with Stripe test mode before any live-charge test. Do not enable live payments or spend money without Elijah's explicit approval.

## Recommended implementation sequence

1. Inspect the upcoming marketplace implementation and identify its actual catalog, cart, checkout, and fulfillment architecture.
2. Reuse and extend that implementation; do not build a competing storefront or duplicate database.
3. Establish a shared product schema and safe product/media management interface.
4. Connect Elijah-os Command Center to the same catalog and expose only authorized management actions.
5. Complete Stripe test-mode checkout, webhook verification, and digital fulfillment tests.
6. Verify mobile behavior and the existing free Scripture gift flow has not regressed.
7. Review deployment readiness with Elijah before merging or deploying.

## Acceptance checklist

- [ ] Command Center product changes appear on TAPSAG.shop from the same source of truth.
- [ ] Product media can be reused on product pages and marketing assets.
- [ ] Product cards open useful detail views.
- [ ] Multi-item cart works on mobile and desktop.
- [ ] Server-verified Stripe test payment creates the correct order.
- [ ] Failed, cancelled, duplicate, and delayed webhook cases do not incorrectly fulfill orders.
- [ ] Purchased digital files are delivered only to entitled customers.
- [ ] Refund and order states are represented accurately.
- [ ] Free Scripture gifting remains free and works independently.
- [ ] No live payment, production deployment, or public launch occurs without explicit approval.

## Scope note

This is a planning/specification commit only. It does not change the live storefront, payment configuration, product database, or deployment. Implementation should be based on inspection of the marketplace version already in progress.
