import { Router } from 'express';
import { prisma } from '../../../src/db.js';
import { requireAuth } from '../../../src/middleware/auth.js';
import { fail } from '../../../src/services/workflow.js';
import { moneyToPaise } from './amounts.js';

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function idempotencyKeyOf(value) {
  const key = String(value || '').trim();
  if (key.length > 200) fail('Idempotency key is too long', 400);
  return key;
}

function assertOrderAccess(actor, order) {
  if (!actor) fail('Authentication required', 401);
  if (actor.role === 'admin') return;
  if (order.actorId !== actor.id) fail('Order not found', 404);
}

async function loadMilestoneForOrder(actor, milestoneId) {
  const milestone = await prisma.milestone.findUnique({
    where: { id: String(milestoneId || '') },
    include: { project: true },
  });
  if (!milestone) fail('Milestone not found', 404);
  if (actor.role !== 'admin' && milestone.project.homeownerId !== actor.id) {
    fail('Milestone not found', 404);
  }
  if (milestone.project.status === 'cancelled') {
    fail('Project is cancelled', 409);
  }
  if (!['awaiting_payment', 'pending'].includes(milestone.status)) {
    fail('This milestone is not awaiting payment', 409);
  }
  return milestone;
}

export function mountTestPaymentControl(app, { provider, store } = {}) {
  if (!provider || !store) throw new Error('Test payment provider and store are required');
  const router = Router();

  router.get('/config', (_req, res) => {
    res.json({ testMode: true, provider: 'test' });
  });

  router.post(
    '/orders',
    requireAuth,
    route(async (req, res) => {
      if (req.user.role !== 'homeowner' && req.user.role !== 'admin') {
        fail('Homeowner access required', 403);
      }
      const milestone = await loadMilestoneForOrder(req.user, req.body?.milestoneId);
      // The amount always comes from the milestone. A browser-supplied amount is
      // never trusted and is only rejected when it conflicts.
      const amountPaise = moneyToPaise(milestone.amount.toString());
      if (req.body?.amountPaise !== undefined) {
        if (!Number.isSafeInteger(req.body.amountPaise) || req.body.amountPaise !== amountPaise) {
          fail('Order amount must match the milestone amount', 400);
        }
      }
      const order = await provider.createOrder({
        actorId: req.user.id,
        projectId: milestone.projectId,
        milestoneId: milestone.id,
        amountPaise,
        idempotencyKey: idempotencyKeyOf(req.body?.idempotencyKey),
      });
      res.status(201).json({ order });
    })
  );

  router.get(
    '/orders/:id',
    requireAuth,
    route(async (req, res) => {
      const order = await provider.getOrder(req.params.id);
      assertOrderAccess(req.user, order);
      res.json({ order });
    })
  );

  router.post(
    '/orders/:id/authorize',
    requireAuth,
    route(async (req, res) => {
      const order = await provider.getOrder(req.params.id);
      assertOrderAccess(req.user, order);
      const project = await prisma.project.findUnique({
        where: { id: order.projectId },
        select: { status: true },
      });
      if (project?.status === 'cancelled') fail('Project is cancelled', 409);
      const outcome = req.body?.outcome === 'failure' ? 'failure' : 'success';
      const result = await provider.authorize(order.id, { outcome });
      res.status(201).json(result);
    })
  );

  router.post(
    '/orders/:id/capture',
    requireAuth,
    route(async (req, res) => {
      const order = await provider.getOrder(req.params.id);
      assertOrderAccess(req.user, order);
      // Take the same project row lock as cancellation. This closes the race
      // where a capture lands between the cancellation checks and its commit.
      const result = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw`
          SELECT "id" FROM "projects" WHERE "id" = ${order.projectId} FOR UPDATE
        `;
        if (!locked.length) fail('Project not found', 404);
        const project = await tx.project.findUnique({
          where: { id: order.projectId },
          select: { status: true },
        });
        if (project?.status === 'cancelled') fail('Project is cancelled', 409);
        const milestone = await tx.milestone.findUnique({
          where: { id: order.milestoneId },
          select: { status: true },
        });
        if (!milestone || !['awaiting_payment', 'pending'].includes(milestone.status)) {
          fail('This milestone is not awaiting payment', 409);
        }
        return provider.capture(order.id, { amountPaise: req.body?.amountPaise });
      });
      const signature = provider.signPayment({
        orderId: result.order.id,
        paymentId: result.payment.id,
        amountPaise: result.order.amountPaise,
      });
      res.status(201).json({ ...result, signature });
    })
  );

  router.post(
    '/orders/:id/fail',
    requireAuth,
    route(async (req, res) => {
      const order = await provider.getOrder(req.params.id);
      assertOrderAccess(req.user, order);
      const failed = await provider.failPayment(order.id, { reason: req.body?.reason });
      res.json({ order: failed });
    })
  );

  router.post(
    '/verify-payment',
    requireAuth,
    route(async (req, res) => {
      const { orderId, paymentId, amountPaise, signature } = req.body || {};
      const order = await provider.getOrder(String(orderId || ''));
      assertOrderAccess(req.user, order);
      const valid = provider.verifyPaymentSignature({ orderId, paymentId, amountPaise, signature });
      res.status(valid ? 200 : 401).json({ valid });
    })
  );

  app.use('/api/test-payments', router);
  return router;
}
