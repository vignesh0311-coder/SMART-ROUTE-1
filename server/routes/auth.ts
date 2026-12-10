import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getStore } from '../store.js';
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  recordAuditLog,
  requireAuth,
  setSessionCookie,
  verifyPassword,
  verifySessionToken,
  type AuthenticatedRequest,
} from '../security.js';

const router = Router();

// Memory storage stays compatible with Vercel serverless and local SQLite
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg'];
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExts = ['.pdf', '.png', '.jpg', '.jpeg'];
    if (allowedMimes.includes(file.mimetype) && allowedExts.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Supporting document must be a PDF, PNG, or JPG file (max 4 MB).'));
    }
  },
});

router.get('/setup/status', async (_req, res, next) => {
  try {
    const store = await getStore();
    const cnt = await store.countSuperAdmins();
    res.json({
      needsSetup: cnt === 0,
      demoMode: process.env.DEMO_MODE === 'true',
      dbProvider: store.providerName,
    });
  } catch (err) {
    next(err);
  }
});

const setupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(150),
  password: z.string().min(8).max(128),
  phone: z.string().trim().min(7).max(25).optional(),
});

router.post('/setup/super-admin', async (req, res, next) => {
  try {
    const store = await getStore();
    const cnt = await store.countSuperAdmins();
    if (cnt > 0) {
      res.status(403).json({
        error: 'Initial Super Admin setup is already completed and permanently locked.',
      });
      return;
    }

    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup input.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await store.getUserByEmail(email);
    if (existing) {
      res.status(409).json({ error: 'Email is already registered.' });
      return;
    }

    const userId = crypto.randomUUID();
    const now = new Date().toISOString();
    await store.createUser({
      id: userId,
      email,
      passwordHash: hashPassword(parsed.data.password),
      name: parsed.data.name,
      role: 'super_admin',
      phone: parsed.data.phone ?? null,
      createdAt: now,
    });

    await recordAuditLog({
      actorUserId: userId,
      actorEmail: email,
      actorRole: 'super_admin',
      action: 'INITIAL_SUPER_ADMIN_CREATED',
      targetType: 'user',
      targetId: userId,
      details: 'First Super Admin created via secure first-run setup.',
    });

    const token = createSessionToken(userId, 'super_admin');
    setSessionCookie(res, token);
    res.status(201).json({ user: await store.getUserProfile(userId) });
  } catch (err) {
    next(err);
  }
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid email and password.' });
      return;
    }

    const store = await getStore();
    const email = parsed.data.email.toLowerCase();
    const row = await store.getUserByEmail(email);

    if (!row || !verifyPassword(parsed.data.password, row.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!row.isActive) {
      res.status(403).json({ error: 'This account has been deactivated by an administrator.' });
      return;
    }

    const profile = await store.getUserProfile(row.id);
    const token = createSessionToken(row.id, row.role);
    setSessionCookie(res, token);
    res.json({ user: profile });
  } catch (err) {
    next(err);
  }
});

router.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/auth/session', async (req, res, next) => {
  try {
    const cookieToken = req.cookies?.smartroute_session as string | undefined;
    const payload = cookieToken ? verifySessionToken(cookieToken) : null;
    if (!payload) {
      res.json({ user: null });
      return;
    }
    const store = await getStore();
    const profile = await store.getUserProfile(payload.userId);
    res.json({ user: profile && profile.isActive ? profile : null });
  } catch (err) {
    next(err);
  }
});

router.get('/auth/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const store = await getStore();
    const profile = await store.getUserProfile(req.authUser!.id);
    if (!profile) {
      res.status(401).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: profile });
  } catch (err) {
    next(err);
  }
});

const registerAmbulanceSchema = z.object({
  vehicleNumber: z
    .string()
    .trim()
    .min(5, 'Enter a valid vehicle registration number.')
    .max(30)
    .transform((v) => v.toUpperCase().replace(/\s+/g, '-')),
  serviceName: z.string().trim().min(2, 'Hospital or service name is required.').max(150),
  operatingArea: z.string().trim().min(2, 'Operating area is required.').max(120),
  driverName: z.string().trim().min(2, 'Driver/operator name is required.').max(100),
  contactNumber: z.string().trim().min(7, 'Valid contact number is required.').max(25),
  email: z.string().trim().email('Valid email address is required.').max(150),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

router.post('/auth/register-ambulance', upload.single('document'), async (req, res, next) => {
  try {
    const parsed = registerAmbulanceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Validation failed.' });
      return;
    }

    const store = await getStore();
    const data = parsed.data;
    const email = data.email.toLowerCase();

    const dupVehicle = await store.getAmbulanceByVehicleNumber(data.vehicleNumber);
    if (dupVehicle) {
      res.status(409).json({
        error: `Ambulance vehicle number ${data.vehicleNumber} is already registered.`,
      });
      return;
    }

    const dupEmail = await store.getUserByEmail(email);
    if (dupEmail) {
      res.status(409).json({ error: 'An account with this email address already exists.' });
      return;
    }

    const userId = crypto.randomUUID();
    const ambulanceId = crypto.randomUUID();
    const now = new Date().toISOString();

    await store.createAmbulanceRegistration({
      userId,
      ambulanceId,
      email,
      passwordHash: hashPassword(data.password),
      vehicleNumber: data.vehicleNumber,
      serviceName: data.serviceName,
      operatingArea: data.operatingArea,
      driverName: data.driverName,
      contactNumber: data.contactNumber,
      documentOriginalName: req.file ? req.file.originalname : null,
      documentMime: req.file ? req.file.mimetype : null,
      documentBuffer: req.file ? req.file.buffer : null,
      createdAt: now,
    });

    await recordAuditLog({
      actorUserId: userId,
      actorEmail: email,
      actorRole: 'ambulance_operator',
      action: 'AMBULANCE_REGISTERED',
      targetType: 'ambulance',
      targetId: ambulanceId,
      details: `Vehicle ${data.vehicleNumber} (${data.serviceName}) submitted with Pending status.`,
    });

    res.status(201).json({
      message:
        'Ambulance registration submitted successfully. Your account status is Pending administrator approval.',
      ambulance: {
        id: ambulanceId,
        vehicleNumber: data.vehicleNumber,
        status: 'pending',
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
