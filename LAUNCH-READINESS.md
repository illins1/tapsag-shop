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
- [ ] Verify Stripe checkout, webhook and save-gift path end to end.
- [ ] Verify Netlify `OPENAI_API_KEY` moderation configuration; do not expose secret values.
- [ ] Verify `OWNER_KEY` is configured and owner controls remain protected.
- [ ] Review social share metadata/previews. Owner reports old TAPSAG imagery appears when sharing to X; identify and correct the source without changing the approved brand.
- [ ] Recheck mobile layout and one real recipient link.
- [ ] Keep SMS labeled **Coming Soon** until Twilio is verified and tested.
- [ ] Confirm privacy/terms and support contact are accurate.

## E-commerce follow-on — separate, same design
Create a separate storefront/catalog that reuses the current design system: same logo, indigo/gold palette, fonts, header/footer, spacing, mobile-first layout and tone. The deliberate difference is clickable product cards, product detail, cart and checkout. Initial digital-product candidates: Scripture prints, 2027 Scripture calendars, prayer journals and ebooks.

Keep the existing Scripture gift flow stable and separate. Do not merge an untested cart into the gift flow. Test product listing, checkout, fulfillment/download delivery, confirmation email, refunds and mobile behavior before launch. Do not publish or deploy storefront changes without owner approval.

## Launch rule
Friday's target is for the approved social/Shorts rollout. The website is promoted only after required payment/security checks pass. No paid services or upgrades without owner approval.
