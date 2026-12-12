/* DriveLog Pro license flow (client side) — shared snapmark-license Worker /verify.
   Zero credentials; the Worker PLAN_DRIVELOG_LIFETIME_PRICE env and the Paddle priceId
   are set by the user. Until the Paddle product and priceId exist, the checkout
   button stays disabled (coming soon) and license-key verification is still live. */
const VERIFY_ENDPOINT = 'https://snapmark-license.463102527.workers.dev/verify';

export const MODULE = {
  id: 'pro',
  title: 'Pro',
  order: 80,
  async init(ctx) {
    const c = ctx.config || {};
    const KEY = (c.proKey || 'drivelog') + '_pro_key';
    const api = {
      buyoutLink: c.buyoutLink || '',
      price: c.proPrice || '$19.99',
      isPro: () => Boolean(localStorage.getItem(KEY)),
      setPro: (k) => localStorage.setItem(KEY, String(k).trim()),
      clearPro: () => localStorage.removeItem(KEY),
      async verifyLicense(key) {
        const license = String(key || '').trim();
        if (!license) return { valid: false, error: 'Enter a license key.' };
        try {
          const res = await fetch(VERIFY_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ license })
          });
          const data = await res.json();
          if (data.valid) { api.setPro(license); return { valid: true, plan: data.plan, billing: data.billing }; }
          return { valid: false, error: data.error || 'Invalid or expired license.' };
        } catch (e) {
          return { valid: false, error: 'Could not reach the license service: ' + (e.message || e) };
        }
      },
      openCheckout() { if (api.buyoutLink) window.open(api.buyoutLink, '_blank', 'noopener'); }
    };
    ctx.pro = api;
    return api;
  },
  render(el) {
    const app = el.__api;
    const price = ((app && app.price) || '$19.99');
    const ready = Boolean(app && app.buyoutLink);
    el.innerHTML =
      '<div class="panel narrow">' +
        '<h2>Pro</h2>' +
        '<p class="muted small">Unlock Pro \u2014 remove the free-tier entry and AI-prediction limits, and add CSV import/export, up to 3 vehicles and a custom service items library. One-time payment, no subscription.</p>' +
        (ready
          ? '<div class="row"><button class="primary" data-x="buy">Upgrade to Pro (' + price + ' once)</button></div>'
          : '<div class="row"><button class="primary" data-x="buy" disabled title="Paddle checkout is configured at release">Upgrade to Pro (' + price + ' once) \u2014 coming soon</button></div>') +
        '<p class="muted small">' + (ready ? 'After checkout, paste your license key below and verify.' : 'Paddle checkout opens as soon as the product and priceId are set. License-key verification is already live.') + '</p>' +
        '<div class="row"><input data-x="key" placeholder="License key" /><button class="ghost" data-x="verify">Verify</button></div>' +
        '<p class="muted small" data-x="status"></p>' +
      '</div>';
    const q = (x) => el.querySelector('[data-x="' + x + '"]');
    const show = (t) => { q('status').textContent = t; };
    q('buy').addEventListener('click', () => app.openCheckout());
    q('verify').addEventListener('click', async () => {
      show('Verifying\u2026');
      const r = await app.verifyLicense(q('key').value);
      show(r.valid ? 'Pro is active. License verified.' : (r.error || 'Invalid license.'));
    });
    if (app.isPro()) show('Pro is active.');
  }
};
