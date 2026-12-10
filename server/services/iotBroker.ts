import crypto from 'node:crypto';
import type { Response } from 'express';
import { getStore } from '../store.js';
import { buildSafeSignalInterlockPlan } from './signalSafety.js';
import type { JunctionSignalPhase } from '../../shared/types.js';

const sseClients = new Set<Response>();

export function registerSseClient(res: Response): void {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastEvent(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

export async function logIotEvent(params: {
  deviceId: string;
  junctionCode: string;
  journeyCode: string | null;
  eventType: string;
  payload: unknown;
  deliveryMode: 'simulated' | 'hardware_http';
}): Promise<void> {
  const store = await getStore();
  await store.insertIotEventLog({
    id: crypto.randomUUID(),
    deviceId: params.deviceId,
    junctionCode: params.junctionCode,
    journeyCode: params.journeyCode,
    eventType: params.eventType,
    payloadJson: JSON.stringify(params.payload),
    deliveryMode: params.deliveryMode,
    createdAt: new Date().toISOString(),
  });
}

export async function dispatchJunctionAlert(params: {
  journeyId: string;
  journeyCode: string;
  vehicleNumber: string;
  junctionId: string;
  direction: string;
  state: 'approaching' | 'queued';
}): Promise<void> {
  const store = await getStore();
  const now = new Date().toISOString();
  const junction = await store.getJunctionWithDevice(params.junctionId);
  if (!junction) return;

  const isHardwareOnline =
    junction.connectionMode === 'hardware' && junction.deviceStatus === 'online';
  const deliveryMode: 'simulated' | 'hardware_http' = isHardwareOnline
    ? 'hardware_http'
    : 'simulated';

  const plan = buildSafeSignalInterlockPlan(params.direction, junction.connectionMode);
  const nextSignalPhase: JunctionSignalPhase =
    params.state === 'approaching' ? 'PREEMPT_CORRIDOR_ADVISORY' : 'NORMAL_CYCLE';

  await store.updateJunctionAlertState({
    junctionId: params.junctionId,
    alertStatus: params.state,
    signalPhase: nextSignalPhase,
    journeyId: params.journeyId,
    direction: params.direction,
    updatedAt: now,
  });

  await logIotEvent({
    deviceId: junction.deviceId || `ESP32-${junction.code}`,
    junctionCode: junction.code,
    journeyCode: params.journeyCode,
    eventType: params.state === 'approaching' ? 'EMERGENCY_ALERT_DISPATCHED' : 'EMERGENCY_ALERT_QUEUED',
    deliveryMode,
    payload: {
      message: 'EMERGENCY AMBULANCE APPROACHING',
      journeyId: params.journeyCode,
      ambulanceVehicleNumber: params.vehicleNumber,
      status: params.state,
      direction: params.direction,
      timestamp: now,
      safetyInterlock: {
        minAmberSeconds: plan.minAmberSeconds,
        allRedInterlockSeconds: plan.allRedInterlockSeconds,
        pedestrianClearanceSeconds: plan.pedestrianClearanceSeconds,
        hardwareControlEnabled: plan.hardwareControlEnabled,
      },
    },
  });

  broadcastEvent('junction_update', {
    junctionId: junction.id,
    junctionCode: junction.code,
    alertStatus: params.state,
    signalPhase: nextSignalPhase,
    journeyCode: params.journeyCode,
    timestamp: now,
  });
}

export async function clearJunctionAlert(params: {
  junctionId: string;
  journeyCode: string | null;
  reason: string;
}): Promise<void> {
  const store = await getStore();
  const now = new Date().toISOString();
  const junction = await store.getJunctionWithDevice(params.junctionId);
  if (!junction) return;

  const isHardwareOnline =
    junction.connectionMode === 'hardware' && junction.deviceStatus === 'online';
  const deliveryMode: 'simulated' | 'hardware_http' = isHardwareOnline
    ? 'hardware_http'
    : 'simulated';

  await store.clearJunctionState(params.junctionId, now);

  await logIotEvent({
    deviceId: junction.deviceId || `ESP32-${junction.code}`,
    junctionCode: junction.code,
    journeyCode: params.journeyCode,
    eventType: 'ALERT_CLEARED',
    deliveryMode,
    payload: {
      reason: params.reason,
      revertedPhase: 'NORMAL_CYCLE',
      timestamp: now,
    },
  });

  broadcastEvent('junction_update', {
    junctionId: junction.id,
    junctionCode: junction.code,
    alertStatus: 'none',
    signalPhase: 'NORMAL_CYCLE',
    journeyCode: params.journeyCode,
    timestamp: now,
  });
}
