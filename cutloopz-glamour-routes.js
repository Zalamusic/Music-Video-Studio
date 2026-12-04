import { mountMembershipCheckout } from './customer-membership-checkout.mjs';
/**
 * CutLoopz Glamour: public quotes, authenticated prepaid checkout and wardrobe,
 * server-verified membership status, and renewal reminder scheduling. Video
 * purchases and rendering are separate.
 */
import { createGlamourWardrobe, mountGlamourWardrobe } from './customer-glamour-wardrobe.mjs';
import { buildGlamourReminders } from './customer-glamour-reminders.mjs';
import path from 'node:path';
import {
 quoteGlamourTerm,
 createGlamourMembershipStore,
 buildWardrobeSchedule, membershipActive, wardrobeAllowance
} from './cutloopz-glamour-membership.js';
const TERMS = ['month1', 'month3', 'month6', 'year1'];
const customerIdValid = id =>
 typeof id === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
export function registerCutLoopzGlamourRoutes({ app, isVideoAdmin, outputDirectory, authenticatedUser, recordMembershipReminder, env=process.env }) {
 if (!app || typeof app.get !== 'function' ||
 typeof app.post !== 'function' ||
 typeof isVideoAdmin !== 'function' ||
 typeof outputDirectory !== 'string' ||
 !path.isAbsolute(outputDirectory)) {
 throw new Error('Glamour routes require app, admin authentication and persistent storage.');
 }
 const store = createGlamourMembershipStore({
 directory: path.join(outputDirectory, 'glamour-memberships')
 });
 const checkoutEnabled = mountMembershipCheckout({app,authenticatedUser,store,directory:path.join(outputDirectory,'glamour-memberships'),env});
 const wardrobe=createGlamourWardrobe({root:env.CUTLOOPZ_CUSTOMER_PRIVATE_ROOT,outputDirectory,store});
 mountGlamourWardrobe({app,authenticatedUser,wardrobe});
 const reminders=buildGlamourReminders({store,outputDirectory,recordInApp:recordMembershipReminder,env});
 const adminOnly = (req, res, next) => {
 if (!isVideoAdmin(req)) {
 return res.status(403).json({ ok: false, error: 'Administrator access required.' });
 }
 return next();
 };
 // Public quotes indicate whether authenticated prepaid checkout is configured.
 app.get('/api/glamour/plans', (_req, res) => {
 res.set('Cache-Control', 'no-store');
 return res.json({
 ok: true,
 name: 'CutLoopz Glamour',
 prepaid: true,
 autoRenewal: false,
 videoGenerationIncluded: false,
 photosBasic: 1,
 photosGlamour: 5,
 membershipCheckoutEnabled: checkoutEnabled,
 plans: TERMS.map(quoteGlamourTerm)
 });
 });
 // Customer identity is derived exclusively from the existing session.
 app.get('/api/glamour/me', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
   if (typeof authenticatedUser !== 'function') return res.sendStatus(503);
   const user = await authenticatedUser(req);
   if (!customerIdValid(user?.id)) return res.sendStatus(401);
   const member = await store.get(user.id);
   const active = membershipActive(member);
   return res.json({ok:true, active, expiresAt:member?.expiresAt ?? null,
    termId:member?.termId ?? null, photoLimit:wardrobeAllowance(member), autoRenewal:false,emailReminders:reminders.emailConfigured});
  } catch { return res.status(503).json({ok:false,error:'Membership status unavailable.'}); }
 });
 // Account inspection is restricted to the configured administrator.
 app.get('/api/glamour/admin/member/:customerId', adminOnly, async (req, res) => {
 if (!customerIdValid(req.params.customerId)) {
 return res.status(400).json({ ok: false, error: 'Invalid customer ID.' });
 }
 try {
 const member = await store.get(req.params.customerId);
 res.set('Cache-Control', 'private, no-store');
 return res.json({ ok: true, membership: member });
 } catch (error) {
 console.error('Glamour membership read:', error);
 return res.status(503).json({ ok: false, error: 'Membership status unavailable.' });
 }
 });
 // Planning only: the admin supplies asset IDs from approved uploads.
 // This does NOT verify an upload, create a preview image, or render video.
 app.post('/api/glamour/admin/wardrobe-preview', adminOnly, async (req, res) => {
 try {
 const { customerId, referencePhotos, assignments, segments } = req.body || {};
 if (!customerIdValid(customerId)) {
 return res.status(400).json({ ok: false, error: 'Invalid customer ID.' });
 } const membership = await store.get(customerId);
 const schedule = buildWardrobeSchedule({
 membership, referencePhotos, assignments, segments
 });
 res.set('Cache-Control', 'private, no-store');
 return res.json({ ok: true, customerId, schedule });
 } catch (error) {
 if (error.message === 'Membership database invalid; activation blocked.') {
 return res.status(503).json({ ok: false, error: 'Membership store unavailable.' });
 }
 return res.status(400).json({ ok: false, error: error.message });
 }
 });
 return reminders;
}
