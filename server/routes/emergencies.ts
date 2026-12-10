import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { getStore } from '../store.js';
import { recordAuditLog, requireAuth, requireRole, type AuthenticatedRequest } from '../security.js';
import { calculateEmergencyRoute, haversineMeters } from '../services/routing.js';
import { buildSafeSignalInterlockPlan } from '../services/signalSafety.js';
import { clearJunctionAlert, dispatchJunctionAlert } from '../services/iotBroker.js';

const router = Router();

router.get('/hospitals', requireAuth, async (_req, res, next) => {
  try {
    const store = await getStore();
    res.json({ hospitals: await store.listHospitals() });
  } catch (err) {
    next(err);
  }
});

const routeCalcSchema = z.object({
  startLat: z.number().min(-90).max(90),
  startLng: z.number().min(-180).max(180),
  startLabel: z.string().trim().min(1).max(120).default('Current Location'),
  hospitalId: z.string().min(1),
});

router.post(
  '/emergencies/calculate-route',
  requireAuth,
  requireRole('ambulance_operator'),
  async (req: AuthenticatedRequest, res) => {
    const store = await getStore();
    const amb = await store.getAmbulanceByUserId(req.authUser!.id);
    if (!amb || amb.status !== 'approved' || !amb.isActive) {
      res
        .status(403)
        .json({ error: 'Only approved and active ambulance operators can plan emergency routes.' });
      return;
    }

    const parsed = routeCalcSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid route inputs.' });
      return;
    }

    try {
      const route = await calculateEmergencyRoute(parsed.data);
      res.json({ route });
    } catch (err) {
      res
        .status(400)
        .json({ error: err instanceof Error ? err.message : 'Unable to calculate route.' });
    }
  }
);

router.post(
  '/emergencies/start',
  requireAuth,
  requireRole('ambulance_operator'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const amb = await store.getAmbulanceByUserId(req.authUser!.id);
      if (!amb || amb.status !== 'approved' || !amb.isActive) {
        res.status(403).json({
          error: 'Only approved and active ambulance operators can initiate an emergency journey.',
        });
        return;
      }

      const activeExisting = await store.getActiveJourneyForAmbulance(amb.id);
      if (activeExisting) {
        res.status(409).json({
          error: `An active emergency journey (${activeExisting.journeyCode}) is already running for this vehicle.`,
        });
        return;
      }

      const parsed = routeCalcSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid journey request.' });
        return;
      }

      const route = await calculateEmergencyRoute(parsed.data);
      const journeyId = crypto.randomUUID();
      const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
      const journeyCode = `EMG-${datePart}-${suffix}`;
      const now = new Date().toISOString();

      const alerts = route.matchedJunctions.map((mj) => {
        const isFirst = mj.sequenceOrder === 1;
        const plan = buildSafeSignalInterlockPlan(mj.direction, mj.connectionMode);
        const deliveryMode: 'simulated' | 'hardware_http' =
          mj.connectionMode === 'hardware' ? 'hardware_http' : 'simulated';
        return {
          id: crypto.randomUUID(),
          junctionId: mj.junctionId,
          sequenceOrder: mj.sequenceOrder,
          direction: mj.direction,
          status: (isFirst ? 'approaching' : 'queued') as 'approaching' | 'queued',
          deliveryMode,
          safetyInterlockSummary: plan.summary,
          alertedAt: isFirst ? now : null,
        };
      });

      const created = await store.createEmergencyJourney({
        id: journeyId,
        journeyCode,
        ambulanceId: amb.id,
        startLat: route.startLat,
        startLng: route.startLng,
        startLabel: route.startLabel,
        hospitalId: route.hospitalId,
        distanceKm: route.distanceKm,
        estimatedMinutes: route.estimatedMinutes,
        routeSource: route.routeSource,
        routeCoordinates: route.coordinates,
        startedAt: now,
        alerts,
      });

      for (const mj of route.matchedJunctions) {
        await dispatchJunctionAlert({
          journeyId,
          journeyCode,
          vehicleNumber: amb.vehicleNumber,
          junctionId: mj.junctionId,
          direction: mj.direction,
          state: mj.sequenceOrder === 1 ? 'approaching' : 'queued',
        });
      }

      await recordAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.role,
        action: 'EMERGENCY_STARTED',
        targetType: 'emergency_journey',
        targetId: journeyId,
        details: `Started ${journeyCode} for ${amb.vehicleNumber} to ${route.hospitalName} (${route.matchedJunctions.length} junctions notified).`,
      });

      res.status(201).json({ journey: created });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/emergencies/:id/pass-junction',
  requireAuth,
  requireRole('ambulance_operator'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const amb = await store.getAmbulanceByUserId(req.authUser!.id);
      if (!amb) {
        res.status(403).json({ error: 'Ambulance profile not found.' });
        return;
      }

      const journey = await store.getJourneyById(String(req.params.id));
      if (!journey || journey.ambulanceId !== amb.id) {
        res.status(404).json({ error: 'Emergency journey not found.' });
        return;
      }
      if (journey.status !== 'active') {
        res.status(400).json({ error: 'Emergency journey is not active.' });
        return;
      }

      const junctionId = (req.body?.junctionId as string | undefined) || undefined;
      const alerts = journey.junctionAlerts;

      const targetAlert = junctionId
        ? alerts.find((a) => a.junctionId === junctionId && a.status !== 'cleared')
        : alerts.find((a) => a.status === 'approaching') || alerts.find((a) => a.status === 'queued');

      if (!targetAlert) {
        res.status(400).json({ error: 'All route junctions have already been cleared.' });
        return;
      }

      const now = new Date().toISOString();
      await store.markJunctionAlertCleared(targetAlert.id, now);
      await clearJunctionAlert({
        junctionId: targetAlert.junctionId,
        journeyCode: journey.journeyCode,
        reason: 'AMBULANCE_PASSED_JUNCTION',
      });

      const nextAlert = alerts.find(
        (a) => a.sequenceOrder > targetAlert.sequenceOrder && a.status === 'queued'
      );
      if (nextAlert) {
        await store.markJunctionAlertApproaching(nextAlert.id, now);
        await dispatchJunctionAlert({
          journeyId: journey.id,
          journeyCode: journey.journeyCode,
          vehicleNumber: amb.vehicleNumber,
          junctionId: nextAlert.junctionId,
          direction: nextAlert.direction,
          state: 'approaching',
        });
      }

      const updated = await store.getJourneyById(journey.id);
      res.json({ journey: updated });
    } catch (err) {
      next(err);
    }
  }
);

const gpsUpdateSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

router.post(
  '/emergencies/:id/gps-update',
  requireAuth,
  requireRole('ambulance_operator'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const amb = await store.getAmbulanceByUserId(req.authUser!.id);
      if (!amb) {
        res.status(403).json({ error: 'Ambulance profile not found.' });
        return;
      }
      const parsed = gpsUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid GPS coordinates.' });
        return;
      }

      const journey = await store.getJourneyById(String(req.params.id));
      if (!journey || journey.ambulanceId !== amb.id || journey.status !== 'active') {
        res.status(404).json({ error: 'Active emergency journey not found.' });
        return;
      }

      const approaching = journey.junctionAlerts.find((a) => a.status === 'approaching');
      let autoClearedJunctionId: string | null = null;

      if (approaching) {
        const distM = haversineMeters(
          parsed.data.lat,
          parsed.data.lng,
          approaching.lat,
          approaching.lng
        );
        if (distM <= 90) {
          const now = new Date().toISOString();
          await store.markJunctionAlertCleared(approaching.id, now);
          await clearJunctionAlert({
            junctionId: approaching.junctionId,
            journeyCode: journey.journeyCode,
            reason: 'GPS_PROXIMITY_PASSAGE',
          });
          autoClearedJunctionId = approaching.junctionId;

          const nextAlert = journey.junctionAlerts.find(
            (a) => a.sequenceOrder > approaching.sequenceOrder && a.status === 'queued'
          );
          if (nextAlert) {
            await store.markJunctionAlertApproaching(nextAlert.id, now);
            await dispatchJunctionAlert({
              journeyId: journey.id,
              journeyCode: journey.journeyCode,
              vehicleNumber: amb.vehicleNumber,
              junctionId: nextAlert.junctionId,
              direction: nextAlert.direction,
              state: 'approaching',
            });
          }
        }
      }

      const updated = await store.getJourneyById(journey.id);
      res.json({ journey: updated, autoClearedJunctionId });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  '/emergencies/:id/end',
  requireAuth,
  requireRole('ambulance_operator', 'super_admin', 'office_team'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const journey = await store.getJourneyById(String(req.params.id));
      if (!journey) {
        res.status(404).json({ error: 'Emergency journey not found.' });
        return;
      }

      if (req.authUser!.role === 'ambulance_operator') {
        const amb = await store.getAmbulanceByUserId(req.authUser!.id);
        if (!amb || amb.id !== journey.ambulanceId) {
          res.status(403).json({ error: 'You can only end your own emergency journey.' });
          return;
        }
      }

      if (journey.status !== 'active') {
        res.status(400).json({ error: 'Journey is already completed or closed.' });
        return;
      }

      const now = new Date().toISOString();
      const { clearedJunctionIds } = await store.completeEmergencyJourney(journey.id, now);

      for (const junctionId of clearedJunctionIds) {
        await clearJunctionAlert({
          junctionId,
          journeyCode: journey.journeyCode,
          reason: 'EMERGENCY_JOURNEY_COMPLETED',
        });
      }

      await recordAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.role,
        action: 'EMERGENCY_COMPLETED',
        targetType: 'emergency_journey',
        targetId: journey.id,
        details: `Completed journey ${journey.journeyCode} and cleared ${clearedJunctionIds.length} remaining junction alerts.`,
      });

      const updated = await store.getJourneyById(journey.id);
      res.json({ journey: updated });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/emergencies/my',
  requireAuth,
  requireRole('ambulance_operator'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const store = await getStore();
      const amb = await store.getAmbulanceByUserId(req.authUser!.id);
      if (!amb) {
        res.status(404).json({ error: 'Ambulance profile not found.' });
        return;
      }
      const journeys = await store.listJourneys({ ambulanceId: amb.id });
      res.json({
        ambulance: {
          id: amb.id,
          vehicleNumber: amb.vehicleNumber,
          serviceName: amb.serviceName,
          operatingArea: amb.operatingArea,
          driverName: amb.driverName,
          status: amb.status,
          isActive: amb.isActive,
        },
        activeJourney: journeys.find((j) => j.status === 'active') || null,
        history: journeys,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  '/emergencies',
  requireAuth,
  requireRole('super_admin', 'office_team'),
  async (req, res, next) => {
    try {
      const status = req.query.status as string | undefined;
      const search = req.query.search as string | undefined;
      const validStatus =
        status && ['active', 'completed', 'cancelled'].includes(status)
          ? (status as 'active' | 'completed' | 'cancelled')
          : undefined;
      const store = await getStore();
      const journeys = await store.listJourneys({ status: validStatus, search });
      res.json({ journeys });
    } catch (err) {
      next(err);
    }
  }
);

function csvSafeCell(val: string | number | null | undefined): string {
  const raw = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

router.get(
  '/emergencies/export/csv',
  requireAuth,
  requireRole('super_admin', 'office_team'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const status = req.query.status as string | undefined;
      const validStatus =
        status && ['active', 'completed', 'cancelled'].includes(status)
          ? (status as 'active' | 'completed' | 'cancelled')
          : undefined;
      const store = await getStore();
      const journeys = await store.listJourneys({ status: validStatus });

      const header = [
        'Journey ID',
        'Ambulance Number',
        'Service Name',
        'Starting Location',
        'Destination Hospital',
        'Distance (km)',
        'Est. Time (min)',
        'Start Time',
        'End Time',
        'Status',
        'Junctions Notified',
      ].join(',');

      const lines = journeys.map((j) =>
        [
          csvSafeCell(j.journeyCode),
          csvSafeCell(j.vehicleNumber),
          csvSafeCell(j.serviceName),
          csvSafeCell(j.startLabel),
          csvSafeCell(j.hospitalName),
          csvSafeCell(j.distanceKm),
          csvSafeCell(j.estimatedMinutes),
          csvSafeCell(j.startedAt),
          csvSafeCell(j.endedAt || ''),
          csvSafeCell(j.status.toUpperCase()),
          csvSafeCell(j.junctionAlerts.map((a) => `${a.junctionCode} (${a.status})`).join('; ')),
        ].join(',')
      );

      await recordAuditLog({
        actorUserId: req.authUser!.id,
        actorEmail: req.authUser!.email,
        actorRole: req.authUser!.role,
        action: 'EMERGENCY_REPORT_EXPORTED',
        targetType: 'report',
        targetId: 'csv',
        details: `Exported ${journeys.length} emergency journey records to CSV.`,
      });

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="smartroute-emergency-history.csv"'
      );
      res.send([header, ...lines].join('\r\n'));
    } catch (err) {
      next(err);
    }
  }
);

export default router;
