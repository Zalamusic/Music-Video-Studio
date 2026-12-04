/**
 * CutLoopz Media — Homepage clarity update
 * Non-payment, presentation-only enhancement.
 * Does not modify customer-auth routes, studio uploads, or video production.
 */
(() => {
 'use strict';
 function installProfileLabels() {
 document.querySelectorAll('[data-profile]').forEach(profile => {
 const trigger = profile.querySelector('[data-profile-trigger]');
 if (!trigger || profile.querySelector('.cutloopz-studio-label')) return;
 // Visual cue only: the existing avatar remains the sole menu trigger.
 const label = document.createElement('span');
 label.className = 'cutloopz-studio-label';
 label.textContent = 'My Studio';
 label.setAttribute('aria-hidden', 'true');
 trigger.insertAdjacentElement('afterend', label);
 });
 }
 function installPricing() {
 const pricing = document.getElementById('pricing');
 const panel = pricing?.querySelector('.panel');
 if (!panel || panel.dataset.cutloopzPriceUpdate === 'v1') return;
 // Display public rates; authenticated checkout calculates and locks the actual quote.
 panel.innerHTML = `
 <div class="cutloopz-price-header">
 <div>
 <h3>Cinematic Music Videos</h3>
 <p class="cutloopz-price-note">One video. No subscription required.</p>
 </div>
 <div class="cutloopz-video-price" aria-label="Short music videos from 24 dollars and 99 cents">
 <strong>$24.99</strong><span>Social Cut · 15–60 seconds</span>
 </div>
 </div>
 <p><strong>$79.99</strong> for videos over 60 seconds (up to 6 minutes). Same production features at either length.</p>
 <p>Bring your music and creative vision to life. Video production is
 purchased separately from optional Glamour membership.</p>
 <div class="cutloopz-glamour-price-section">
 <h3>Glamour Membership <span class="cutloopz-optional">Optional</span></h3>
 <p>Unlock up to five total approved reference photos, wardrobe
 choices, and scene-by-scene glamour direction.</p>
 <div class="cutloopz-member-prices" aria-label="Prepaid Glamour membership options">
 <div><span>1 month</span><strong>$24.99</strong></div>
 <div><span>3 months</span><strong>$69.99</strong></div>
 <div><span>6 months</span><strong>$129.99</strong></div>
 <div><span>1 year</span><strong>$239.99</strong></div>
 </div>
 <p class="cutloopz-price-note">Paid upfront. No automatic renewal.
 Membership does not include a video purchase.</p>
 <a class="cutloopz-glamour-link" href="/glamour.html">
 Explore Glamour Membership
 </a>
 </div>
 <p class="cutloopz-price-note cutloopz-coming-soon">
 Your final quote is shown before payment.
 </p>`;
 panel.dataset.cutloopzPriceUpdate = 'v1';
 }
 function installStyles() {
 if (document.getElementById('cutloopz-home-upgrade-styles')) return;
 const style = document.createElement('style');
 style.id = 'cutloopz-home-upgrade-styles';
 style.textContent = `
 /* Profile label: visible but never a second clickable control. */
 [data-profile].customer-profile {
 display: flex;
 flex-direction: column;
 align-items: center; justify-content: center;
 gap: 2px;
 }
 [data-profile].customer-profile[hidden] { display: none !important; }
 .cutloopz-studio-label {
 display: block;
 color: var(--blue-dark, #1556b4);
 font: 700 11px/1.25 "DM Sans", Arial, sans-serif;
 text-align: center;
 white-space: nowrap;
 user-select: none;
 pointer-events: none;
 }
 .floating-profile .cutloopz-studio-label { font-size: 10px; }
 .cutloopz-price-header {
 display: flex;
 align-items: center;
 justify-content: space-between;
 flex-wrap: wrap;
 gap: 12px;
 }
 .cutloopz-price-header h3 { margin-bottom: 3px; }
 .cutloopz-video-price {
 display: flex;
 flex-direction: column;
 align-items: flex-start;
 background: var(--soft, #f4f8fe);
 border: 1px solid var(--line, #d8e3f0);
 border-radius: 13px;
 padding: 10px 16px;
 min-width: 150px;
 }
 .cutloopz-video-price strong {
 color: var(--navy, #17263c);
 font-size: clamp(25px, 5vw, 33px);
 line-height: 1.15;
 }
 .cutloopz-video-price span,
 .cutloopz-price-note { color: var(--muted, #3f5067); font-size: 13px; }
 .cutloopz-glamour-price-section {
 border-top: 1px solid var(--line, #d8e3f0);
 margin-top: 18px;
 padding-top: 18px;
 }
 .cutloopz-optional {
 color: var(--blue-dark, #1556b4);
 font-size: 12px;
 font-weight: 700;
 margin-left: 6px;
 }
 .cutloopz-member-prices {
 display: grid;
 grid-template-columns: repeat(4, minmax(0, 1fr));
 gap: 9px;
 margin: 13px 0;
 }
 .cutloopz-member-prices > div {
 border: 1px solid var(--line, #d8e3f0);
 border-radius: 11px;
 background: var(--soft, #f4f8fe);
 padding: 12px 10px;
 min-width: 0;
 }
 .cutloopz-member-prices span,
 .cutloopz-member-prices strong { display: block; }
 .cutloopz-member-prices span {
 font-size: 12px;
 color: var(--muted, #3f5067);
 }
 .cutloopz-member-prices strong {
 font-size: 20px;
 color: var(--navy, #17263c); }
 .cutloopz-glamour-link {
 display: inline-flex;
 min-height: 44px;
 align-items: center;
 border: 2px solid var(--blue, #2469cc);
 border-radius: 10px;
 color: var(--blue-dark, #1556b4);
 background: #fff;
 padding: 9px 14px;
 font-weight: 700;
 }
 .cutloopz-glamour-link:hover,
 .cutloopz-glamour-link:focus-visible {
 background: var(--soft, #f4f8fe);
 }
 .cutloopz-coming-soon { margin-top: 16px; }
 .account-options .cutloopz-account-signout {
 display: inline-flex;
 min-height: 44px;
 align-items: center;
 justify-content: center;
 padding: 10px 14px;
 border: 3px solid var(--blue, #2469cc);
 border-radius: 10px;
 background: #fff;
 color: var(--blue, #2469cc);
 font-size: 14px;
 font-weight: 700;
 }
 .account-options .cutloopz-account-signout:hover,
 .account-options .cutloopz-account-signout:focus-visible {
 background: var(--soft, #f4f8fe);
 color: var(--blue-dark, #1556b4);
 }
 .cutloopz-account-auth-error {
 color: #b42318;
 font-size: 13px;
 align-self: center;
 }
 @media (max-width: 650px) {
 .cutloopz-member-prices { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 }
 @media (max-width: 360px) {
 .cutloopz-studio-label { font-size: 10px; }
 .cutloopz-member-prices strong { font-size: 18px; }
 }`;
 document.head.appendChild(style);
 }
 // Mirror the existing customer session in the lower Account section.
 // Do not infer authentication from localStorage or a customer-supplied ID.
 // customer.html already owns /api/customer-auth/me and its profile menus.
 function installAccountActions() {
 const section = document.getElementById('account');
 const options = section?.querySelector('.account-options');
 const heading = section?.querySelector('.account-panel h3');
 const intro = section?.querySelector('.account-panel p');
 const profiles = Array.from(document.querySelectorAll('[data-profile]'));
 if (!options || !profiles.length || options.dataset.cutloopzSessionSync) return;
 options.dataset.cutloopzSessionSync = 'v2';
 const originalHeading = heading?.textContent || '';
 const originalIntro = intro?.textContent || '';
 const guestLinks = Array.from(options.querySelectorAll('a'));
 let lastSignedIn = null;
 function makeLink(text, href) {
 const link = document.createElement('a');
 link.href = href;
 link.textContent = text;
 return link; }
 function update() {
 // This follows the authenticated profile state maintained by customer.html.
 const signedIn = profiles.some(profile => !profile.hidden);
 if (lastSignedIn === signedIn) return;
 lastSignedIn = signedIn;
 if (!signedIn) {
 if (heading) heading.textContent = originalHeading;
 if (intro) intro.textContent = originalIntro;
 options.replaceChildren(...guestLinks);
 return;
 }
 if (heading) heading.textContent = 'Welcome Back to CutLoopz Media';
 if (intro) intro.textContent =
 'Your profile and creative tools are ready in one place.';
 const studio = makeLink('My Profile', '/account.html');
 const signOut = document.createElement('button');
 signOut.type = 'button';
 signOut.className = 'cutloopz-account-signout';
 signOut.textContent = 'Sign Out';
 const error = document.createElement('span');
 error.className = 'cutloopz-account-auth-error';
 error.setAttribute('role', 'status');
 signOut.addEventListener('click', async () => {
 signOut.disabled = true;
 error.textContent = '';
 try {
 await window.cutloopzDisablePush();
 const response = await fetch('/api/customer-auth/logout', {
 method: 'POST',
 credentials: 'same-origin',
 cache: 'no-store'
 });
 if (!response.ok || !(await response.json()).ok) {
 throw new Error('Sign out was not completed.');
 }
 // Reload to refresh the original header, floating header, and account.
 window.location.reload();
 } catch (_error) {
 error.textContent = 'Unable to sign out. Please try again.';
 signOut.disabled = false;
 }
 });
 options.replaceChildren(studio, signOut, error);
 }
 const observer = new MutationObserver(update);
 profiles.forEach(profile => observer.observe(profile, {
 attributes: true,
 attributeFilter: ['hidden']
 }));
 window.addEventListener('pageshow', () => queueMicrotask(update));
 update();
 }
 function ready() {
 installStyles();
 installProfileLabels();
 installPricing();
 installAccountActions();
 }
 if (document.readyState === 'loading') {
 document.addEventListener('DOMContentLoaded', ready, { once: true });
 } else {
 ready();
 }
})();
