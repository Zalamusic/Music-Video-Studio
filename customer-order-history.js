
import express from 'express';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readCustomerAccountState } from './cutloopz-account-store.js';

const QUALIFYING_VIDEOS = 6;

function getCookie(req, name) {
  const cookies = String(req.headers.cookie || '').split(';');

  for (const cookie of cookies) {
    const index = cookie.indexOf('=');

    if (index < 0) continue;

    if (cookie.slice(0, index).trim() === name) {
      return cookie.slice(index + 1).trim();
    }
  }

  return null;
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

function safeEqual(a, b) {
  if (
    typeof a !== 'string' ||
    typeof b !== 'string' ||
    a.length !== b.length
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(a),
    Buffer.from(b)
  );
}

function isVerifiedPaidCompletedOrder(order) {
  if (!order || typeof order !== 'object') {
    return false;
  }

  return (
    order.paymentEnvironment === 'live' &&
    order.paymentStatus === 'completed' &&
    order.paymentVerifiedByServer === true &&
    order.videoStatus === 'completed' &&
    order.videoCompletedVerifiedByServer === true &&
    typeof order.paypalCaptureId === 'string' &&
    order.paypalCaptureId.length > 0
  );
}

export function createCustomerOrderHistoryRouter({
  storageDirectory = '/app/outputs',
  currentOrders = () => null, liveRewardsEnabled = () => false
} = {}) {
  const router = express.Router();

  const ordersDirectory = path.join(
    storageDirectory,
    'customer-orders'
  );

  router.get('/', async (req, res) => {
    res.set('Cache-Control', 'no-store');

    try {
      const token = getCookie(req, 'zala_session');

      if (
        !token ||
        !/^[0-9a-f]{64}$/i.test(token)
      ) {
        return res.status(401).json({
          ok: false,
          error: 'Please sign in.'
        });
      }

      const tokenHash = createHash('sha256')
        .update(token)
        .digest('hex');

      const { users, sessions } = await readCustomerAccountState(storageDirectory);

      const session = sessions.find(item =>
        safeEqual(item?.tokenHash, tokenHash) &&
        Date.parse(item.expiresAt) > Date.now()
      );

      const customer = session
        ? users.find(user => user.id === session.userId)
        : null;

      if (!customer) {
        return res.status(401).json({
          ok: false,
          error: 'Please sign in again.'
        });
      }

      const filenames = await fs.readdir(
        ordersDirectory
      ).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });

      const orders = [];

      for (const filename of filenames) {
        if (!/^[0-9a-f-]{36}\.json$/i.test(filename)) {
          continue;
        }

        const order = await readJson(
          path.join(ordersDirectory, filename),
          null
        );

        if (
          !order ||
          order.customerId !== customer.id
        ) {
          continue;
        }

        orders.push(order);
      }

      const store = currentOrders();
      const current = store?.list(customer.id) ?? [];
      const seen = new Set(current.flatMap(o => [o.id, o.captureId].filter(Boolean)));
      const archival = orders.filter(o => !seen.has(o.id) && !seen.has(o.paypalCaptureId));
      archival.sort(
        (a, b) =>
          (Date.parse(b.createdAt) || 0) -
          (Date.parse(a.createdAt) || 0)
      );

      const qualifyingOrders = archival.filter(
        isVerifiedPaidCompletedOrder
      );

      const uniquePayments = new Set(
        qualifyingOrders.map(order => order.paypalCaptureId)
      );

      const qualifyingCount = uniquePayments.size;

      const platinumUnlocked =
        qualifyingCount >= QUALIFYING_VIDEOS;

      const publicOrders = archival.map(order => ({
        id: order.id,
        title: order.title || 'Music Video',
        createdAt: order.createdAt || null,
        paymentStatus: order.paymentStatus || 'pending',
        videoStatus: order.videoStatus || 'pending',
        qualifiesForPlatinum:
          isVerifiedPaidCompletedOrder(order)
      }));

      const verifiedCaptures = new Set(qualifyingOrders.map(o=>o.paypalCaptureId));
      for (const order of current) {
        const paid = order.payment?.verified === true && order.payment?.status === 'COMPLETED';
        const qualifiesForPlatinum = paid && order.payment.environment === 'live' &&
          order.payment.currency === 'USD' && order.payment.amountCents === order.priceCents &&
          order.captureId && order.captureId === order.payment.captureId &&
          order.deliveryPath && !order.reviewRequired;
        if (qualifiesForPlatinum) verifiedCaptures.add(order.captureId);
        publicOrders.push({
          id:order.id, title:String(order.plan?.title || order.plan?.songTitle || 'Music Video').slice(0,120),
          createdAt:order.createdAt || null,
          paymentStatus:order.ownerAuthorization?'not-applicable':paid?'completed':'pending',
          videoStatus:order.reviewRequired?(store.resolution(order.id)?.kind==='failed'?'failed':'needs-review'):order.deliveryPath?'completed':order.jobId?'processing':paid||order.ownerAuthorization?'queued':'pending',
          resultUrl:paid||order.ownerAuthorization?'/cinema.html?order='+encodeURIComponent(order.id):null,
          qualifiesForPlatinum:!!qualifiesForPlatinum
        });
      }
      publicOrders.sort((a,b)=>(Date.parse(b.createdAt)||0)-(Date.parse(a.createdAt)||0));
      const authoritative = store?.rewards(customer.id,{liveEnabled:liveRewardsEnabled()});
      return res.json({
        ok: true,
        orders: publicOrders,
        ...(authoritative?{loyalty:{
          ...authoritative,
          historicalQualifyingVideos:verifiedCaptures.size,
          historicalReconciliationNeeded:verifiedCaptures.size>authoritative.qualifyingVideos
        }}:{
        loyalty: {
          program: 'Platinum Hitmaker',
          qualifyingVideos: qualifyingCount,
          requiredVideos: QUALIFYING_VIDEOS,
          progress: Math.min(
            qualifyingCount,
            QUALIFYING_VIDEOS
          ),
          platinumUnlocked,
          rewardStatus: platinumUnlocked
            ? 'Eligibility reached; reward not activated'
            : 'In progress',
          discountActive: false,
          discountPercent: 0
        }})
      });
    } catch (error) {
      console.error(
        'Customer order history error:',
        error
      );

      return res.status(503).json({
        ok: false,
        error: 'Order history is temporarily unavailable.'
      });
    }
  });

  return router;
}
