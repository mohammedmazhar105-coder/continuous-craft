import bcrypt from 'bcryptjs';
import request from 'supertest';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { prisma } from '../src/db.js';
import { createAdmin, createHomeowner } from './helpers.js';

const password = 'TestPassword123!';

export async function login(email) {
  const response = await request(app).post('/api/auth/login').send({ email, password });
  assert.equal(response.status, 200, response.body?.error);
  return response.headers['set-cookie'];
}

export async function createContractorActor(email, businessName = 'Payment Flow Interiors') {
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'contractor',
      status: 'active',
      name: businessName,
    },
  });
  const profile = await prisma.contractorProfile.create({
    data: {
      userId: user.id,
      businessName,
      areasServed: ['Test Area'],
      specialities: ['Modular kitchens'],
      status: 'active',
      approvalStatus: 'approved',
      verificationLevel: 1,
      approvedSnapshot: { businessName, status: 'active' },
    },
  });
  return { user, profile, cookies: await login(email) };
}

/**
 * Project fixture for the company-collected flow. Every milestone starts in
 * `awaiting_payment` unless a caller overrides the status list (used to model
 * legacy rows in compatibility tests).
 */
export async function paymentFixture({
  prefix = 'payment',
  milestoneStatuses = ['awaiting_payment', 'awaiting_payment'],
  amounts = [150000, 100000],
  projectStatus = 'planning',
  homeownerFeeRate = 0,
  contractorFeeRate = 0.1,
} = {}) {
  const admin = await createAdmin({ email: `${prefix}-admin@test.local` });
  const homeowner = await createHomeowner({
    email: `${prefix}-homeowner@test.local`,
    name: 'Payment Flow Homeowner',
  });
  const contractor = await createContractorActor(
    `${prefix}-contractor@test.local`,
    `${prefix} Interiors`
  );
  const stamp = new Date();

  const brief = await prisma.brief.create({
    data: {
      homeownerId: homeowner.user.id,
      title: `${prefix} project`,
      status: 'closed',
      submittedAt: stamp,
      closedAt: stamp,
    },
  });
  const scope = await prisma.briefScope.create({
    data: { briefId: brief.id, version: 1, status: 'ready', readySnapshot: { title: 'Scope' } },
  });
  const stages = milestoneStatuses.map((status, index) => ({
    name: `Stage ${index + 1}`,
    sequence: index + 1,
    amount: amounts[index] ?? 150000,
    status,
  }));
  const total = stages.reduce((sum, stage) => sum + stage.amount, 0);
  const quote = await prisma.quote.create({
    data: {
      briefId: brief.id,
      contractorId: contractor.profile.id,
      scopeVersionId: scope.id,
      amount: total,
      labourCost: Math.round(total * 0.4),
      materialCost: total - Math.round(total * 0.4),
      scope: 'Approved work',
      proposedStages: stages.map(({ name, sequence, amount }) => ({ name, sequence, amount })),
      approvalStatus: 'approved',
      submittedAt: stamp,
      reviewedAt: stamp,
      approvedSnapshot: {
        amount: total,
        proposedStages: stages.map(({ name, sequence, amount }) => ({ name, sequence, amount })),
      },
    },
  });
  const project = await prisma.project.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      contractorId: contractor.profile.id,
      homeownerId: homeowner.user.id,
      status: projectStatus,
    },
  });
  const milestones = [];
  for (const stage of stages) {
    milestones.push(
      await prisma.milestone.create({
        data: {
          projectId: project.id,
          title: stage.name,
          sequence: stage.sequence,
          amount: stage.amount,
          status: stage.status,
        },
      })
    );
  }
  const agreement = await prisma.agreement.create({
    data: {
      briefId: brief.id,
      quoteId: quote.id,
      projectId: project.id,
      version: 1,
      homeownerId: homeowner.user.id,
      contractorId: contractor.user.id,
      agreedAmount: total,
      stageSnapshot: stages.map(({ name, sequence, amount }) => ({ name, sequence, amount })),
      status: 'accepted',
      acceptedAt: stamp,
      homeownerAcceptedAt: stamp,
      contractorAcceptedAt: stamp,
      homeownerFeeRate,
      contractorFeeRate,
      feeTerms: 'Agreement fee snapshot.',
    },
  });
  await prisma.brief.update({
    where: { id: brief.id },
    data: { selectedQuoteId: quote.id },
  });

  return { admin, homeowner, contractor, brief, quote, scope, project, milestones, agreement };
}
