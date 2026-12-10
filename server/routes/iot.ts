import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../store.js';
import {
  hashDeviceToken,
  recordAuditLog,
  requireAuth,
  requireRole,
  type AuthenticatedRequest,
} from '../security.js';
import { logIotEvent, registerSseClient } from '../services/iotBroker.js';
import { buildSafeSignalInterlockPlan } from '../services/signalSafety.js';

const router = Router();

router.get('/stream', requireAuth, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();
  res.write(
    `event: connected\ndata: ${JSON.stringify({ ok: true, time: new Date().toISOString() })}\n\n`
  );
  registerSseClient(res);
});

router.get('/junctions', requireAuth, async (_req, res, next) => {
  try {
    const store = await getStore();
    res.json({ junctions: await store.listJunctions() });
  } catch (err) {
    next(err);
  }
});

router.get('/junctions/:id/safety-plan', requireAuth, async (req, res, next) => {
  try {
    const store = await getStore();
    const junction = await store.getJunctionById(String(req.params.id));
    if (!junction) {
      res.status(404).json({ error: 'Junction not found.' });
      return;
    }

    const plan = buildSafeSignalInterlockPlan(
      junction.activeDirection || 'Northbound',
      junction.connectionMode
    );
    res.json({ junctionCode: junction.code, plan });
  } catch (err) {
    next(err);
  }
});

router.get('/devices', requireAuth, requireRole('super_admin', 'office_team'), async (_req, res, next) => {
  try {
    const store = await getStore();
    res.json({ devices: await store.listIotDevices() });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/devices/:deviceId/provision-token',
  requireAuth,
  requireRole('super_admin'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const deviceId = String(req.params.deviceId);
      const dev = await store.getIotDeviceByDeviceId(deviceId);
      if (!dev) {
        res.status(404).json({ error: 'Device not found.' });
        return;
      }

      const rawToken = `sr_dev_${crypto.randomBytes(24).toString('hex')}`;
      await store.provisionDeviceToken(dev.deviceId, hashDeviceToken(rawToken));

      await recordAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.role,
        action: 'IOT_DEVICE_TOKEN_PROVISIONED',
        targetType: 'iot_device',
        targetId: dev.deviceId,
        details: `Provisioned hardware ESP32 token for ${dev.deviceId}.`,
      });

      res.json({
        deviceId: dev.deviceId,
        deviceToken: rawToken,
        note: 'Store this token securely in the ESP32 firmware secrets. It will not be shown again.',
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/devices/:deviceId/set-simulated',
  requireAuth,
  requireRole('super_admin', 'office_team'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const deviceId = String(req.params.deviceId);
      const dev = await store.getIotDeviceByDeviceId(deviceId);
      if (!dev) {
        res.status(404).json({ error: 'Device not found.' });
        return;
      }

      await store.setDeviceSimulated(dev.deviceId);

      await recordAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.role,
        action: 'IOT_DEVICE_SET_SIMULATED',
        targetType: 'iot_device',
        targetId: dev.deviceId,
        details: `Switched ${dev.deviceId} to simulation mode.`,
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

router.get('/logs', requireAuth, async (req, res, next) => {
  try {
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
    const store = await getStore();
    res.json({ logs: await store.listIotEventLogs(limit) });
  } catch (err) {
    next(err);
  }
});

async function authenticateEsp32Device(
  deviceId: string | undefined,
  token: string | undefined
) {
  if (!deviceId || !token) return null;
  const store = await getStore();
  const dev = await store.getIotDeviceByDeviceId(deviceId);
  if (!dev) return null;
  const providedHash = hashDeviceToken(token);
  if (
    providedHash.length !== dev.tokenHash.length ||
    !crypto.timingSafeEqual(Buffer.from(providedHash), Buffer.from(dev.tokenHash))
  ) {
    return null;
  }
  return dev;
}

const heartbeatSchema = z.object({
  firmwareVersion: z.string().trim().max(40).optional(),
  signalPhase: z.string().trim().max(40).optional(),
});

router.post('/esp32/heartbeat', async (req, res, next) => {
  try {
    const dev = await authenticateEsp32Device(
      req.header('x-device-id'),
      req.header('x-device-token')
    );
    if (!dev) {
      res.status(401).json({ error: 'Invalid ESP32 device credentials.' });
      return;
    }

    const parsed = heartbeatSchema.safeParse(req.body || {});
    const now = new Date().toISOString();
    const store = await getStore();
    await store.recordDeviceHeartbeat(
      dev.deviceId,
      dev.junctionId,
      parsed.success ? parsed.data.firmwareVersion : undefined
    );

    await logIotEvent({
      deviceId: dev.deviceId,
      junctionCode: dev.junctionCode,
      journeyCode: null,
      eventType: 'HARDWARE_HEARTBEAT',
      deliveryMode: 'hardware_http',
      payload: {
        firmwareVersion: parsed.success ? parsed.data.firmwareVersion : undefined,
        timestamp: now,
      },
    });

    res.json({ ok: true, timestamp: now });
  } catch (err) {
    next(err);
  }
});

router.get('/esp32/alerts/poll', async (req, res, next) => {
  try {
    const dev = await authenticateEsp32Device(
      req.header('x-device-id'),
      req.header('x-device-token')
    );
    if (!dev) {
      res.status(401).json({ error: 'Invalid ESP32 device credentials.' });
      return;
    }

    const store = await getStore();
    const state = await store.getDevicePollState(dev.junctionId);

    res.json({
      deviceId: dev.deviceId,
      junctionCode: dev.junctionCode,
      alertActive: state.alertStatus === 'approaching',
      alertStatus: state.alertStatus,
      signalPhase: state.signalPhase,
      journeyCode: state.journeyCode,
      vehicleNumber: state.vehicleNumber,
      direction: state.activeDirection,
      message: state.alertStatus === 'approaching' ? 'EMERGENCY AMBULANCE APPROACHING' : null,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/esp32/ack', async (req, res, next) => {
  try {
    const dev = await authenticateEsp32Device(
      req.header('x-device-id'),
      req.header('x-device-token')
    );
    if (!dev) {
      res.status(401).json({ error: 'Invalid ESP32 device credentials.' });
      return;
    }

    const journeyCode = typeof req.body?.journeyCode === 'string' ? req.body.journeyCode : null;
    const now = new Date().toISOString();
    const store = await getStore();

    if (journeyCode) {
      await store.acknowledgeJourneyAlert(dev.junctionId, journeyCode, now);
    }

    await logIotEvent({
      deviceId: dev.deviceId,
      junctionCode: dev.junctionCode,
      journeyCode,
      eventType: 'HARDWARE_ACK',
      deliveryMode: 'hardware_http',
      payload: { acknowledgedAt: now },
    });

    res.json({ ok: true, acknowledgedAt: now });
  } catch (err) {
    next(err);
  }
});

export default router;
