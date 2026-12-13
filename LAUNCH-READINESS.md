# TAPSAG Shop — Launch Readiness

**Target:** Friday, December 11, 2026, 9:00 AM Mountain Time (social launch target; not a guarantee of technical readiness).

## Existing product
The current site is the Scripture gift experience. Preserve the existing visual design and flow. Photo and video gift end-to-end tests have been reported successful by the owner. Resend sender verification and delivery have also been reported successful.

## Do not regress
- Photo/video capture and upload
- Verse selection and personal note
- Gift delivery and recipient page
- Email delivery
- Share/reply experience
- Owner-only theme controls
- Existing indigo/gold colors and Cormorant Garamond/Inter typography

## Required before public promotion
- [ ] SMS unlocks by itself when TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_PHONE_NUMBER, Stripe keys and `SMS_ENABLED=true` are all set, then redeploy.
- [ ] Stripe checkout is currently the paid SMS-delivery path and is server-disabled unless `SMS_ENABLED=true`. Keep SMS Coming Soon; only test/enable after Twilio is verified. This is not the normal free email-gift flow.
- [ ] Verify Netlify `OPENAI_API_KEY` moderation configuration before public uploads. Current code skips moderation when this key is absent; do not treat that as a safe launch state. Never expose secret values.
- [ ] Verify `OWNER_KEY` is configured and owner controls remain protected.
- [x] Add Open Graph and X/Twitter card metadata to the root page using the existing TAPSAG brand-kit post image (no visible design change). [ ] Test a real gift link in X after deploy; crawlers may cache old previews and gift-specific media previews may need separate server-side handling.
- [ ] Recheck mobile layout and one real recipient link.
- [ ] Keep SMS labeled **Coming Soon** until Twilio is verified and tested.
- [ ] Confirm privacy/terms and support contact are accurate.

## E-commerce follow-on — separate, same design
Create a separate storefront/catalog that reuses the current design system: same logo, indigo/gold palette, fonts, header/footer, spacing, mobile-first layout and tone. The deliberate difference is clickable product cards, product detail, cart and checkout. Initial digital-product candidates: Scripture prints, 2027 Scripture calendars, prayer journals and ebooks.

Keep the existing Scripture gift flow stable and separate. Do not merge an untested cart into the gift flow. Test product listing, checkout, fulfillment/download delivery, confirmation email, refunds and mobile behavior before launch. Do not publish or deploy storefront changes without owner approval.

## Launch rule
Friday's target is for the approved social/Shorts rollout. The website is promoted only after required payment/security checks pass. No paid services or upgrades without owner approval.
