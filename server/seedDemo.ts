import 'dotenv/config';
import crypto from 'node:crypto';
import { getStore } from './store.js';
import { hashPassword, recordAuditLog } from './security.js';
import type { UserRole } from '../shared/types.js';

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    console.error('Refusing to run demo seed in production without ALLOW_DEMO_SEED=true.');
    process.exit(1);
  }

  const store = await getStore();
  const now = new Date().toISOString();

  async function ensureUser(params: {
    email: string;
    password: string;
    name: string;
    role: UserRole;
    phone: string;
  }): Promise<string> {
    const existing = await store.getUserByEmail(params.email);
    if (existing) return existing.id;

    const id = crypto.randomUUID();
    await store.createUser({
      id,
      email: params.email,
      passwordHash: hashPassword(params.password),
      name: params.name,
      role: params.role,
      phone: params.phone,
      createdAt: now,
    });
    return id;
  }

  const demoAdminPass = process.env.DEMO_ADMIN_PASSWORD || 'DemoAdmin#2026';
  const demoOfficePass = process.env.DEMO_OFFICE_PASSWORD || 'DemoOffice#2026';
  const demoOpPass = process.env.DEMO_OPERATOR_PASSWORD || 'DemoAmbulance#2026';

  const superAdminId = await ensureUser({
    email: 'admin@smartroute.demo',
    password: demoAdminPass,
    name: 'Team Wander X Admin (Demo)',
    role: 'super_admin',
    phone: '+91-98400-00001',
  });

  await ensureUser({
    email: 'office@smartroute.demo',
    password: demoOfficePass,
    name: 'Dispatch Office Coordinator (Demo)',
    role: 'office_team',
    phone: '+91-98400-00002',
  });

  const op1Id = await ensureUser({
    email: 'amb101@smartroute.demo',
    password: demoOpPass,
    name: 'Karthik Rajan (Demo Operator)',
    role: 'ambulance_operator',
    phone: '+91-98400-10101',
  });

  const op2Id = await ensureUser({
    email: 'amb102@smartroute.demo',
    password: demoOpPass,
    name: 'Meena Sundaram (Demo Pending)',
    role: 'ambulance_operator',
    phone: '+91-98400-10202',
  });

  let amb1 = await store.getAmbulanceByVehicleNumber('TN-01-EM-1080');
  let amb1Id = amb1?.id;
  if (!amb1Id) {
    amb1Id = crypto.randomUUID();
    await store.insertSeedAmbulanceDirect({
      id: amb1Id,
      userId: op1Id,
      vehicleNumber: 'TN-01-EM-1080',
      serviceName: 'JNN Emergency Response Unit (Demo)',
      operatingArea: 'Red Hills / North Chennai',
      driverName: 'Karthik Rajan',
      contactNumber: '+91-98400-10101',
      status: 'approved',
      reviewedBy: superAdminId,
      reviewedAt: now,
      createdAt: now,
    });
  }

  const amb2 = await store.getAmbulanceByVehicleNumber('TN-20-AM-2044');
  if (!amb2) {
    await store.insertSeedAmbulanceDirect({
      id: crypto.randomUUID(),
      userId: op2Id,
      vehicleNumber: 'TN-20-AM-2044',
      serviceName: 'Thiruvallur Trauma Care (Demo)',
      operatingArea: 'Thiruvallur / Avadi',
      driverName: 'Meena Sundaram',
      contactNumber: '+91-98400-10202',
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      createdAt: now,
    });
  }

  const existingHist = await store.getJourneyByCode('EMG-DEMO-0001');
  if (!existingHist && amb1Id) {
    const started = new Date(Date.now() - 1000 * 60 * 55).toISOString();
    const ended = new Date(Date.now() - 1000 * 60 * 32).toISOString();
    const coords: [number, number][] = [
      [13.192, 80.1842],
      [13.1486, 80.2314],
      [13.1322, 80.2145],
      [13.0825, 80.2412],
      [13.0793, 80.2429],
    ];
    await store.insertSeedHistoricalJourney({
      id: crypto.randomUUID(),
      journeyCode: 'EMG-DEMO-0001',
      ambulanceId: amb1Id,
      startLat: 13.192,
      startLng: 80.1842,
      startLabel: 'Red Hills GNT Rd (Demo)',
      hospitalId: 'hosp-kmc',
      distanceKm: 16.4,
      estimatedMinutes: 24,
      routeSource: 'corridor_fallback',
      routeCoordinates: coords,
      startedAt: started,
      endedAt: ended,
    });
  }

  await recordAuditLog({
    actorUserId: superAdminId,
    actorEmail: 'admin@smartroute.demo',
    actorRole: 'super_admin',
    action: 'DEMO_DATA_SEEDED',
    targetType: 'system',
    targetId: 'demo',
    details: `Seeded local demonstration accounts on ${store.providerName}.`,
  });

  console.log(`SmartRoute Demonstration Data Seeded Successfully (${store.providerName}).`);
  console.log('Demo Accounts (LOCAL / DEMO ONLY):');
  console.log(`  Super Admin : admin@smartroute.demo   / ${demoAdminPass}`);
  console.log(`  Office Team : office@smartroute.demo  / ${demoOfficePass}`);
  console.log(`  Approved Amb: amb101@smartroute.demo  / ${demoOpPass} (TN-01-EM-1080)`);
  console.log(`  Pending Amb : amb102@smartroute.demo  / ${demoOpPass} (TN-20-AM-2044)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
