import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../store.js';
import {
  hashPassword,
  recordAuditLog,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../security.js';
import type { AccountStatus } from '../../shared/types.js';

const router = Router();

router.use(requireAuth, requireRole('super_admin', 'office_team'));

router.get('/stats', async (_req, res, next) => {
  try {
    const store = await getStore();
    res.json(await store.getAdminStats());
  } catch (err) {
    next(err);
  }
});

router.get('/ambulances', async (req, res, next) => {
  try {
    const statusParam = req.query.status as string | undefined;
    const statusFilter =
      statusParam && ['pending', 'approved', 'rejected'].includes(statusParam)
        ? (statusParam as AccountStatus)
        : undefined;
    const store = await getStore();
    res.json({ ambulances: await store.listAmbulances(statusFilter) });
  } catch (err) {
    next(err);
  }
});

router.get('/ambulances/:id/document', async (req, res, next) => {
  try {
    const store = await getStore();
    const doc = await store.getAmbulanceDocument(String(req.params.id));
    if (!doc) {
      res.status(404).json({ error: 'No supporting document found.' });
      return;
    }
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${doc.originalName.replace(/"/g, '')}"`
    );
    res.send(doc.buffer);
  } catch (err) {
    next(err);
  }
});

router.post('/ambulances/:id/approve', async (req: AuthenticatedRequest, res, next) => {
  try {
    const store = await getStore();
    const row = await store.getAmbulanceById(String(req.params.id));
    if (!row) {
      res.status(404).json({ error: 'Ambulance registration not found.' });
      return;
    }

    await store.approveAmbulance(row.id, req.authUser!.id);
    await recordAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: 'AMBULANCE_APPROVED',
      targetType: 'ambulance',
      targetId: row.id,
      details: `Approved ambulance ${row.vehicleNumber}.`,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const rejectSchema = z.object({
  reason: z.string().trim().min(5, 'Please provide a clear rejection reason.').max(400),
});

router.post('/ambulances/:id/reject', async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = rejectSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Rejection reason required.' });
      return;
    }

    const store = await getStore();
    const row = await store.getAmbulanceById(String(req.params.id));
    if (!row) {
      res.status(404).json({ error: 'Ambulance registration not found.' });
      return;
    }

    await store.rejectAmbulance(row.id, req.authUser!.id, parsed.data.reason);
    await recordAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: 'AMBULANCE_REJECTED',
      targetType: 'ambulance',
      targetId: row.id,
      details: `Rejected ambulance ${row.vehicleNumber}. Reason: ${parsed.data.reason}`,
    });

    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/ambulances/:id/toggle-active', async (req: AuthenticatedRequest, res, next) => {
  try {
    const store = await getStore();
    const row = await store.getAmbulanceById(String(req.params.id));
    if (!row) {
      res.status(404).json({ error: 'Ambulance not found.' });
      return;
    }
    if (row.status !== 'approved') {
      res.status(400).json({ error: 'Only approved ambulances can be activated or deactivated.' });
      return;
    }

    const nextActive = !row.isActive;
    await store.toggleAmbulanceActive(row.id, nextActive);
    await recordAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: nextActive ? 'AMBULANCE_ACTIVATED' : 'AMBULANCE_DEACTIVATED',
      targetType: 'ambulance',
      targetId: row.id,
      details: `${nextActive ? 'Activated' : 'Deactivated'} ambulance ${row.vehicleNumber}.`,
    });

    res.json({ ok: true, isActive: nextActive });
  } catch (err) {
    next(err);
  }
});

const createOfficeUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  phone: z.string().trim().min(7).max(25).optional(),
  password: z.string().min(8).max(128),
});

router.get('/office-users', requireRole('super_admin'), async (_req, res, next) => {
  try {
    const store = await getStore();
    res.json({ users: await store.listOfficeUsers() });
  } catch (err) {
    next(err);
  }
});

router.post('/office-users', requireRole('super_admin'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const parsed = createOfficeUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid user input.' });
      return;
    }

    const store = await getStore();
    const email = parsed.data.email.toLowerCase();
    const exists = await store.getUserByEmail(email);
    if (exists) {
      res.status(409).json({ error: 'Email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    await store.createUser({
      id,
      email,
      passwordHash: hashPassword(parsed.data.password),
      name: parsed.data.name,
      role: 'office_team',
      phone: parsed.data.phone ?? null,
      createdAt: new Date().toISOString(),
    });

    await recordAuditLog({
      actorUserId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.role,
      action: 'OFFICE_TEAM_CREATED',
      targetType: 'user',
      targetId: id,
      details: `Created Office Team member ${email}.`,
    });

    res.status(201).json({ ok: true, id });
  } catch (err) {
    next(err);
  }
});

router.get('/audit-logs', async (req, res, next) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const store = await getStore();
    res.json({ logs: await store.listAuditLogs(limit) });
  } catch (err) {
    next(err);
  }
});

export default router;
