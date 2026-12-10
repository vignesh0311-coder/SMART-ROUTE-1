import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { REFERENCE_HOSPITALS, REFERENCE_JUNCTIONS } from '../referenceData.js';
import type {
  AmbulanceRecord,
  DevicePollState,
  IotDeviceAuthRow,
  JunctionDeviceInfo,
  OfficeUserSummary,
  SmartRouteStore,
  UserRecord,
} from '../storeTypes.js';
import type {
  AccountStatus,
  AdminDashboardStats,
  AmbulanceRegistration,
  AuditLogEntry,
  AuthUser,
  EmergencyJourney,
  Hospital,
  IotDevice,
  IotEventLog,
  JourneyJunctionAlert,
  Junction,
  JunctionSignalPhase,
  UserRole,
} from '../../shared/types.js';

export class SqliteStore implements SmartRouteStore {
  readonly providerName = 'sqlite' as const;
  private db!: DatabaseSync;
  private uploadsDir = path.resolve('./server/uploads');
  private initialized = false;

  async init(): Promise<void> {
    if (this.initialized) return;
    const { DatabaseSync: SqliteDb } = await import('node:sqlite');

    const dbPath = path.resolve(process.env.SQLITE_PATH || './data/smartroute.db');
    const dataDir = path.dirname(dbPath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    if (!fs.existsSync(this.uploadsDir)) fs.mkdirSync(this.uploadsDir, { recursive: true });

    this.db = new SqliteDb(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('super_admin', 'office_team', 'ambulance_operator')),
        phone TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ambulances (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        vehicle_number TEXT NOT NULL UNIQUE,
        service_name TEXT NOT NULL,
        operating_area TEXT NOT NULL,
        driver_name TEXT NOT NULL,
        contact_number TEXT NOT NULL,
        document_path TEXT,
        document_original_name TEXT,
        document_mime TEXT,
        status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        rejection_reason TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        reviewed_by TEXT REFERENCES users(id),
        reviewed_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS hospitals (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        area TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        emergency_phone TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS junctions (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        area TEXT NOT NULL,
        road_corridor TEXT NOT NULL,
        lat REAL NOT NULL,
        lng REAL NOT NULL,
        connection_mode TEXT NOT NULL DEFAULT 'simulated' CHECK (connection_mode IN ('simulated', 'hardware')),
        signal_phase TEXT NOT NULL DEFAULT 'NORMAL_CYCLE',
        normal_phase TEXT NOT NULL DEFAULT 'FIXED_TWO_PHASE_60S',
        alert_status TEXT NOT NULL DEFAULT 'none' CHECK (alert_status IN ('none', 'queued', 'approaching', 'cleared')),
        active_journey_id TEXT,
        active_direction TEXT,
        last_update_at TEXT NOT NULL,
        is_demo INTEGER NOT NULL DEFAULT 1
      );

      CREATE TABLE IF NOT EXISTS iot_devices (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL UNIQUE,
        junction_id TEXT NOT NULL UNIQUE REFERENCES junctions(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        connection_mode TEXT NOT NULL DEFAULT 'simulated' CHECK (connection_mode IN ('simulated', 'hardware')),
        status TEXT NOT NULL DEFAULT 'simulated' CHECK (status IN ('online', 'offline', 'simulated')),
        firmware_version TEXT NOT NULL DEFAULT 'esp32-sr-1.0.0',
        last_heartbeat_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS emergency_journeys (
        id TEXT PRIMARY KEY,
        journey_code TEXT NOT NULL UNIQUE,
        ambulance_id TEXT NOT NULL REFERENCES ambulances(id),
        start_lat REAL NOT NULL,
        start_lng REAL NOT NULL,
        start_label TEXT NOT NULL,
        hospital_id TEXT NOT NULL REFERENCES hospitals(id),
        distance_km REAL NOT NULL,
        estimated_minutes INTEGER NOT NULL,
        route_source TEXT NOT NULL,
        route_coordinates_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
        started_at TEXT NOT NULL,
        ended_at TEXT
      );

      CREATE TABLE IF NOT EXISTS journey_junction_alerts (
        id TEXT PRIMARY KEY,
        journey_id TEXT NOT NULL REFERENCES emergency_journeys(id) ON DELETE CASCADE,
        junction_id TEXT NOT NULL REFERENCES junctions(id),
        sequence_order INTEGER NOT NULL,
        direction TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'approaching', 'cleared', 'cancelled')),
        delivery_mode TEXT NOT NULL DEFAULT 'simulated' CHECK (delivery_mode IN ('simulated', 'hardware_http')),
        safety_interlock_summary TEXT NOT NULL,
        alerted_at TEXT,
        acknowledged_at TEXT,
        cleared_at TEXT
      );

      CREATE TABLE IF NOT EXISTS iot_event_logs (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        junction_code TEXT NOT NULL,
        journey_code TEXT,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        delivery_mode TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        actor_user_id TEXT REFERENCES users(id),
        actor_email TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);

    // Add document_mime column safely if upgrading an existing local DB
    const cols = this.db.prepare('PRAGMA table_info(ambulances)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'document_mime')) {
      this.db.exec('ALTER TABLE ambulances ADD COLUMN document_mime TEXT');
    }

    this.seedReference();
    this.initialized = true;
  }

  private seedReference(): void {
    const hCnt = this.db.prepare('SELECT COUNT(*) AS cnt FROM hospitals').get() as { cnt: number };
    if (hCnt.cnt === 0) {
      const ins = this.db.prepare(
        'INSERT INTO hospitals (id, name, address, area, lat, lng, emergency_phone, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
      );
      for (const h of REFERENCE_HOSPITALS) {
        ins.run(h.id, h.name, h.address, h.area, h.lat, h.lng, h.emergency_phone);
      }
    }

    const jCnt = this.db.prepare('SELECT COUNT(*) AS cnt FROM junctions').get() as { cnt: number };
    if (jCnt.cnt === 0) {
      const now = new Date().toISOString();
      const insJ = this.db.prepare(`
        INSERT INTO junctions (
          id, code, name, area, road_corridor, lat, lng,
          connection_mode, signal_phase, normal_phase, alert_status,
          active_journey_id, active_direction, last_update_at, is_demo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'simulated', 'NORMAL_CYCLE', ?, 'none', NULL, NULL, ?, 1)
      `);
      const insD = this.db.prepare(`
        INSERT INTO iot_devices (
          id, device_id, junction_id, token_hash, connection_mode, status, firmware_version, last_heartbeat_at, created_at
        ) VALUES (?, ?, ?, ?, 'simulated', 'simulated', 'esp32-sim-1.0', NULL, ?)
      `);
      for (const j of REFERENCE_JUNCTIONS) {
        insJ.run(j.id, j.code, j.name, j.area, j.road_corridor, j.lat, j.lng, j.normal_phase, now);
        const tokenHash = crypto.createHash('sha256').update(`sim-only-${j.code}`).digest('hex');
        insD.run(`dev-${j.code.toLowerCase()}`, `ESP32-${j.code}`, j.id, tokenHash, now);
      }
    }
  }

  async recordAuditLog(params: {
    actorUserId: string | null;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    details: string;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, actor_user_id, actor_email, actor_role, action, target_type, target_id, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        params.actorUserId,
        params.actorEmail,
        params.actorRole,
        params.action,
        params.targetType,
        params.targetId,
        params.details,
        new Date().toISOString()
      );
  }

  async listAuditLogs(limit: number): Promise<AuditLogEntry[]> {
    return this.db
      .prepare(
        `SELECT id, actor_user_id AS actorUserId, actor_email AS actorEmail, actor_role AS actorRole,
                action, target_type AS targetType, target_id AS targetId, details, created_at AS createdAt
         FROM audit_logs ORDER BY created_at DESC LIMIT ?`
      )
      .all(limit) as unknown as AuditLogEntry[];
  }

  async countSuperAdmins(): Promise<number> {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'super_admin'")
      .get() as { cnt: number };
    return row.cnt;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare(
        'SELECT id, email, password_hash, name, role, phone, is_active, created_at FROM users WHERE email = ?'
      )
      .get(email.toLowerCase()) as
      | {
          id: string;
          email: string;
          password_hash: string;
          name: string;
          role: UserRole;
          phone: string | null;
          is_active: number;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      name: row.name,
      role: row.role,
      phone: row.phone,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
    };
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare(
        'SELECT id, email, password_hash, name, role, phone, is_active, created_at FROM users WHERE id = ?'
      )
      .get(id) as
      | {
          id: string;
          email: string;
          password_hash: string;
          name: string;
          role: UserRole;
          phone: string | null;
          is_active: number;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      name: row.name,
      role: row.role,
      phone: row.phone,
      isActive: row.is_active === 1,
      createdAt: row.created_at,
    };
  }

  async createUser(params: {
    id: string;
    email: string;
    passwordHash: string;
    name: string;
    role: UserRole;
    phone: string | null;
    createdAt: string;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO users (id, email, password_hash, name, role, phone, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        params.id,
        params.email.toLowerCase(),
        params.passwordHash,
        params.name,
        params.role,
        params.phone,
        params.createdAt
      );
  }

  async listOfficeUsers(): Promise<OfficeUserSummary[]> {
    return this.db
      .prepare(
        `SELECT id, email, name, role, phone, is_active, created_at
         FROM users WHERE role IN ('super_admin', 'office_team') ORDER BY created_at DESC`
      )
      .all() as unknown as OfficeUserSummary[];
  }

  async getUserProfile(userId: string): Promise<AuthUser | null> {
    const row = this.db
      .prepare('SELECT id, email, name, role, phone, is_active FROM users WHERE id = ?')
      .get(userId) as
      | {
          id: string;
          email: string;
          name: string;
          role: UserRole;
          phone: string | null;
          is_active: number;
        }
      | undefined;
    if (!row) return null;

    const amb = this.db
      .prepare(
        'SELECT id, status, vehicle_number, rejection_reason, is_active FROM ambulances WHERE user_id = ?'
      )
      .get(userId) as
      | {
          id: string;
          status: AccountStatus;
          vehicle_number: string;
          rejection_reason: string | null;
          is_active: number;
        }
      | undefined;

    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
      phone: row.phone,
      isActive: row.is_active === 1 && (amb ? amb.is_active === 1 : true),
      ambulanceId: amb?.id ?? null,
      ambulanceStatus: amb?.status ?? null,
      vehicleNumber: amb?.vehicle_number ?? null,
      rejectionReason: amb?.rejection_reason ?? null,
    };
  }

  async getAmbulanceByVehicleNumber(vehicleNumber: string): Promise<{ id: string } | null> {
    const row = this.db
      .prepare('SELECT id FROM ambulances WHERE vehicle_number = ?')
      .get(vehicleNumber) as { id: string } | undefined;
    return row ?? null;
  }

  async getAmbulanceByUserId(userId: string): Promise<AmbulanceRecord | null> {
    const row = this.db
      .prepare(
        `SELECT id, user_id, vehicle_number, service_name, operating_area, driver_name,
                contact_number, status, rejection_reason, is_active, document_original_name
         FROM ambulances WHERE user_id = ?`
      )
      .get(userId) as
      | {
          id: string;
          user_id: string;
          vehicle_number: string;
          service_name: string;
          operating_area: string;
          driver_name: string;
          contact_number: string;
          status: AccountStatus;
          rejection_reason: string | null;
          is_active: number;
          document_original_name: string | null;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      vehicleNumber: row.vehicle_number,
      serviceName: row.service_name,
      operatingArea: row.operating_area,
      driverName: row.driver_name,
      contactNumber: row.contact_number,
      status: row.status,
      rejectionReason: row.rejection_reason,
      isActive: row.is_active === 1,
      documentOriginalName: row.document_original_name,
    };
  }

  async getAmbulanceById(id: string): Promise<AmbulanceRecord | null> {
    const row = this.db
      .prepare(
        `SELECT id, user_id, vehicle_number, service_name, operating_area, driver_name,
                contact_number, status, rejection_reason, is_active, document_original_name
         FROM ambulances WHERE id = ?`
      )
      .get(id) as
      | {
          id: string;
          user_id: string;
          vehicle_number: string;
          service_name: string;
          operating_area: string;
          driver_name: string;
          contact_number: string;
          status: AccountStatus;
          rejection_reason: string | null;
          is_active: number;
          document_original_name: string | null;
        }
      | undefined;
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      vehicleNumber: row.vehicle_number,
      serviceName: row.service_name,
      operatingArea: row.operating_area,
      driverName: row.driver_name,
      contactNumber: row.contact_number,
      status: row.status,
      rejectionReason: row.rejection_reason,
      isActive: row.is_active === 1,
      documentOriginalName: row.document_original_name,
    };
  }

  async createAmbulanceRegistration(params: {
    userId: string;
    ambulanceId: string;
    email: string;
    passwordHash: string;
    vehicleNumber: string;
    serviceName: string;
    operatingArea: string;
    driverName: string;
    contactNumber: string;
    documentOriginalName: string | null;
    documentMime: string | null;
    documentBuffer: Buffer | null;
    createdAt: string;
  }): Promise<void> {
    let savedFilename: string | null = null;
    if (params.documentBuffer && params.documentOriginalName) {
      const ext = path.extname(params.documentOriginalName).toLowerCase();
      const safeExt = ['.pdf', '.png', '.jpg', '.jpeg'].includes(ext) ? ext : '.bin';
      savedFilename = `${crypto.randomUUID()}${safeExt}`;
      fs.writeFileSync(path.join(this.uploadsDir, savedFilename), params.documentBuffer);
    }

    try {
      this.db.exec('BEGIN');
      this.db
        .prepare(
          `INSERT INTO users (id, email, password_hash, name, role, phone, is_active, created_at)
           VALUES (?, ?, ?, ?, 'ambulance_operator', ?, 1, ?)`
        )
        .run(
          params.userId,
          params.email.toLowerCase(),
          params.passwordHash,
          params.driverName,
          params.contactNumber,
          params.createdAt
        );

      this.db
        .prepare(
          `INSERT INTO ambulances (
            id, user_id, vehicle_number, service_name, operating_area, driver_name,
            contact_number, document_path, document_original_name, document_mime,
            status, is_active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 1, ?)`
        )
        .run(
          params.ambulanceId,
          params.userId,
          params.vehicleNumber,
          params.serviceName,
          params.operatingArea,
          params.driverName,
          params.contactNumber,
          savedFilename,
          params.documentOriginalName,
          params.documentMime,
          params.createdAt
        );
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      if (savedFilename) {
        const p = path.join(this.uploadsDir, savedFilename);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
      throw err;
    }
  }

  async listAmbulances(statusFilter?: AccountStatus): Promise<AmbulanceRegistration[]> {
    const whereClause = statusFilter ? 'WHERE a.status = ?' : '';
    const stmt = this.db.prepare(`
      SELECT
        a.id, a.user_id, a.vehicle_number, a.service_name, a.operating_area,
        a.driver_name, a.contact_number, a.document_path, a.document_original_name,
        a.status, a.rejection_reason, a.is_active, a.reviewed_at, a.created_at,
        u.email, rev.name AS reviewed_by_name
      FROM ambulances a
      JOIN users u ON u.id = a.user_id
      LEFT JOIN users rev ON rev.id = a.reviewed_by
      ${whereClause}
      ORDER BY a.created_at DESC
    `);
    const rows = (statusFilter ? stmt.all(statusFilter) : stmt.all()) as Array<{
      id: string;
      user_id: string;
      vehicle_number: string;
      service_name: string;
      operating_area: string;
      driver_name: string;
      contact_number: string;
      document_path: string | null;
      document_original_name: string | null;
      status: AccountStatus;
      rejection_reason: string | null;
      is_active: number;
      reviewed_at: string | null;
      created_at: string;
      email: string;
      reviewed_by_name: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      vehicleNumber: r.vehicle_number,
      serviceName: r.service_name,
      operatingArea: r.operating_area,
      driverName: r.driver_name,
      contactNumber: r.contact_number,
      email: r.email,
      documentOriginalName: r.document_original_name,
      hasDocument: Boolean(r.document_path),
      status: r.status,
      rejectionReason: r.rejection_reason,
      isActive: r.is_active === 1,
      reviewedByName: r.reviewed_by_name,
      reviewedAt: r.reviewed_at,
      createdAt: r.created_at,
    }));
  }

  async getAmbulanceDocument(
    id: string
  ): Promise<{ originalName: string; mimeType: string; buffer: Buffer } | null> {
    const row = this.db
      .prepare('SELECT document_path, document_original_name, document_mime FROM ambulances WHERE id = ?')
      .get(id) as
      | {
          document_path: string | null;
          document_original_name: string | null;
          document_mime: string | null;
        }
      | undefined;
    if (!row || !row.document_path) return null;
    const fullPath = path.join(this.uploadsDir, path.basename(row.document_path));
    if (!fs.existsSync(fullPath)) return null;
    return {
      originalName: row.document_original_name || path.basename(row.document_path),
      mimeType: row.document_mime || 'application/octet-stream',
      buffer: fs.readFileSync(fullPath),
    };
  }

  async approveAmbulance(id: string, reviewerUserId: string): Promise<void> {
    this.db
      .prepare(
        `UPDATE ambulances
         SET status = 'approved', rejection_reason = NULL, is_active = 1, reviewed_by = ?, reviewed_at = ?
         WHERE id = ?`
      )
      .run(reviewerUserId, new Date().toISOString(), id);
  }

  async rejectAmbulance(id: string, reviewerUserId: string, reason: string): Promise<void> {
    this.db
      .prepare(
        `UPDATE ambulances
         SET status = 'rejected', rejection_reason = ?, reviewed_by = ?, reviewed_at = ?
         WHERE id = ?`
      )
      .run(reason, reviewerUserId, new Date().toISOString(), id);
  }

  async toggleAmbulanceActive(id: string, nextActive: boolean): Promise<void> {
    this.db.prepare('UPDATE ambulances SET is_active = ? WHERE id = ?').run(nextActive ? 1 : 0, id);
  }

  async getAdminStats(): Promise<AdminDashboardStats> {
    const counts = this.db
      .prepare(`
        SELECT
          COUNT(*) AS totalAmbulances,
          SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingRegistrations,
          SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approvedAmbulances,
          SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejectedRegistrations
        FROM ambulances
      `)
      .get() as {
      totalAmbulances: number;
      pendingRegistrations: number;
      approvedAmbulances: number;
      rejectedRegistrations: number;
    };

    const jCounts = this.db
      .prepare(`
        SELECT
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS activeEmergencies,
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completedEmergencies
        FROM emergency_journeys
      `)
      .get() as { activeEmergencies: number; completedEmergencies: number };

    return {
      totalAmbulances: counts.totalAmbulances || 0,
      pendingRegistrations: counts.pendingRegistrations || 0,
      approvedAmbulances: counts.approvedAmbulances || 0,
      rejectedRegistrations: counts.rejectedRegistrations || 0,
      activeEmergencies: jCounts.activeEmergencies || 0,
      completedEmergencies: jCounts.completedEmergencies || 0,
    };
  }

  async listHospitals(): Promise<Hospital[]> {
    const rows = this.db
      .prepare(
        'SELECT id, name, address, area, lat, lng, emergency_phone AS emergencyPhone, is_demo AS isDemo FROM hospitals ORDER BY name ASC'
      )
      .all() as Array<{
      id: string;
      name: string;
      address: string;
      area: string;
      lat: number;
      lng: number;
      emergencyPhone: string;
      isDemo: number;
    }>;
    return rows.map((h) => ({ ...h, isDemo: h.isDemo === 1 }));
  }

  async getHospitalById(id: string): Promise<Hospital | null> {
    const row = this.db
      .prepare(
        'SELECT id, name, address, area, lat, lng, emergency_phone AS emergencyPhone, is_demo AS isDemo FROM hospitals WHERE id = ?'
      )
      .get(id) as
      | {
          id: string;
          name: string;
          address: string;
          area: string;
          lat: number;
          lng: number;
          emergencyPhone: string;
          isDemo: number;
        }
      | undefined;
    return row ? { ...row, isDemo: row.isDemo === 1 } : null;
  }

  async listJunctions(): Promise<Junction[]> {
    const rows = this.db
      .prepare(`
        SELECT j.id, j.code, j.name, j.area, j.road_corridor, j.lat, j.lng,
               j.connection_mode, j.signal_phase, j.normal_phase, j.alert_status,
               j.active_journey_id, j.active_direction, j.last_update_at, j.is_demo,
               d.device_id, d.status AS device_status, d.last_heartbeat_at,
               ej.journey_code AS active_journey_code,
               a.vehicle_number AS active_vehicle_number
        FROM junctions j
        LEFT JOIN iot_devices d ON d.junction_id = j.id
        LEFT JOIN emergency_journeys ej ON ej.id = j.active_journey_id
        LEFT JOIN ambulances a ON a.id = ej.ambulance_id
        ORDER BY j.code ASC
      `)
      .all() as Array<{
      id: string;
      code: string;
      name: string;
      area: string;
      road_corridor: string;
      lat: number;
      lng: number;
      connection_mode: 'simulated' | 'hardware';
      signal_phase: JunctionSignalPhase;
      normal_phase: string;
      alert_status: Junction['alertStatus'];
      active_journey_id: string | null;
      active_direction: string | null;
      last_update_at: string;
      is_demo: number;
      device_id: string | null;
      device_status: 'simulated' | 'online' | 'offline' | null;
      last_heartbeat_at: string | null;
      active_journey_code: string | null;
      active_vehicle_number: string | null;
    }>;

    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      area: r.area,
      roadCorridor: r.road_corridor,
      lat: r.lat,
      lng: r.lng,
      connectionMode: r.connection_mode,
      deviceId: r.device_id,
      deviceStatus: r.device_status || (r.connection_mode === 'simulated' ? 'simulated' : 'offline'),
      lastHeartbeatAt: r.last_heartbeat_at,
      signalPhase: r.signal_phase,
      normalPhase: r.normal_phase,
      alertStatus: r.alert_status,
      activeJourneyId: r.active_journey_id,
      activeJourneyCode: r.active_journey_code,
      activeVehicleNumber: r.active_vehicle_number,
      activeDirection: r.active_direction,
      lastUpdateAt: r.last_update_at,
      isDemo: r.is_demo === 1,
    }));
  }

  async getJunctionById(id: string): Promise<Junction | null> {
    const all = await this.listJunctions();
    return all.find((j) => j.id === id) ?? null;
  }

  async getJunctionWithDevice(junctionId: string): Promise<JunctionDeviceInfo | null> {
    const row = this.db
      .prepare(
        `SELECT j.id, j.code, j.connection_mode AS connectionMode, d.device_id AS deviceId, d.status AS deviceStatus
         FROM junctions j LEFT JOIN iot_devices d ON d.junction_id = j.id WHERE j.id = ?`
      )
      .get(junctionId) as JunctionDeviceInfo | undefined;
    return row ?? null;
  }

  async updateJunctionAlertState(params: {
    junctionId: string;
    alertStatus: 'approaching' | 'queued';
    signalPhase: JunctionSignalPhase;
    journeyId: string;
    direction: string;
    updatedAt: string;
  }): Promise<void> {
    this.db
      .prepare(
        `UPDATE junctions
         SET alert_status = ?, signal_phase = ?, active_journey_id = ?, active_direction = ?, last_update_at = ?
         WHERE id = ?`
      )
      .run(
        params.alertStatus,
        params.signalPhase,
        params.journeyId,
        params.direction,
        params.updatedAt,
        params.junctionId
      );
  }

  async clearJunctionState(junctionId: string, updatedAt: string): Promise<void> {
    this.db
      .prepare(
        `UPDATE junctions
         SET alert_status = 'none', signal_phase = 'NORMAL_CYCLE', active_journey_id = NULL, active_direction = NULL, last_update_at = ?
         WHERE id = ?`
      )
      .run(updatedAt, junctionId);
  }

  async getActiveJourneyForAmbulance(
    ambulanceId: string
  ): Promise<{ id: string; journeyCode: string } | null> {
    const row = this.db
      .prepare(
        "SELECT id, journey_code AS journeyCode FROM emergency_journeys WHERE ambulance_id = ? AND status = 'active'"
      )
      .get(ambulanceId) as { id: string; journeyCode: string } | undefined;
    return row ?? null;
  }

  async getJourneyByCode(journeyCode: string): Promise<{ id: string } | null> {
    const row = this.db
      .prepare('SELECT id FROM emergency_journeys WHERE journey_code = ?')
      .get(journeyCode) as { id: string } | undefined;
    return row ?? null;
  }

  async createEmergencyJourney(params: {
    id: string;
    journeyCode: string;
    ambulanceId: string;
    startLat: number;
    startLng: number;
    startLabel: string;
    hospitalId: string;
    distanceKm: number;
    estimatedMinutes: number;
    routeSource: 'osrm' | 'corridor_fallback';
    routeCoordinates: [number, number][];
    startedAt: string;
    alerts: Array<{
      id: string;
      junctionId: string;
      sequenceOrder: number;
      direction: string;
      status: 'approaching' | 'queued';
      deliveryMode: 'simulated' | 'hardware_http';
      safetyInterlockSummary: string;
      alertedAt: string | null;
    }>;
  }): Promise<EmergencyJourney> {
    try {
      this.db.exec('BEGIN');
      this.db
        .prepare(
          `INSERT INTO emergency_journeys (
            id, journey_code, ambulance_id, start_lat, start_lng, start_label,
            hospital_id, distance_km, estimated_minutes, route_source, route_coordinates_json,
            status, started_at, ended_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, NULL)`
        )
        .run(
          params.id,
          params.journeyCode,
          params.ambulanceId,
          params.startLat,
          params.startLng,
          params.startLabel,
          params.hospitalId,
          params.distanceKm,
          params.estimatedMinutes,
          params.routeSource,
          JSON.stringify(params.routeCoordinates),
          params.startedAt
        );

      for (const a of params.alerts) {
        this.db
          .prepare(
            `INSERT INTO journey_junction_alerts (
              id, journey_id, junction_id, sequence_order, direction, status,
              delivery_mode, safety_interlock_summary, alerted_at, acknowledged_at, cleared_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`
          )
          .run(
            a.id,
            params.id,
            a.junctionId,
            a.sequenceOrder,
            a.direction,
            a.status,
            a.deliveryMode,
            a.safetyInterlockSummary,
            a.alertedAt
          );
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    const created = await this.getJourneyById(params.id);
    if (!created) throw new Error('Failed to retrieve created journey');
    return created;
  }

  private hydrateJourneys(whereSql: string, sqlParams: Array<string | number>): EmergencyJourney[] {
    const rows = this.db
      .prepare(
        `SELECT ej.id, ej.journey_code, ej.ambulance_id, a.vehicle_number, a.service_name,
                a.driver_name AS operator_name, ej.start_lat, ej.start_lng, ej.start_label,
                ej.hospital_id, h.name AS hospital_name, h.lat AS hospital_lat, h.lng AS hospital_lng,
                ej.distance_km, ej.estimated_minutes, ej.route_source, ej.route_coordinates_json,
                ej.status, ej.started_at, ej.ended_at
         FROM emergency_journeys ej
         JOIN ambulances a ON a.id = ej.ambulance_id
         JOIN hospitals h ON h.id = ej.hospital_id
         ${whereSql}
         ORDER BY ej.started_at DESC`
      )
      .all(...sqlParams) as Array<{
      id: string;
      journey_code: string;
      ambulance_id: string;
      vehicle_number: string;
      service_name: string;
      operator_name: string;
      start_lat: number;
      start_lng: number;
      start_label: string;
      hospital_id: string;
      hospital_name: string;
      hospital_lat: number;
      hospital_lng: number;
      distance_km: number;
      estimated_minutes: number;
      route_source: 'osrm' | 'corridor_fallback';
      route_coordinates_json: string;
      status: 'active' | 'completed' | 'cancelled';
      started_at: string;
      ended_at: string | null;
    }>;

    return rows.map((r) => {
      const alerts = this.db
        .prepare(
          `SELECT ja.id, ja.journey_id, ja.junction_id, j.code AS junction_code, j.name AS junction_name,
                  j.lat, j.lng, ja.sequence_order, ja.direction, ja.status, ja.delivery_mode,
                  ja.safety_interlock_summary, ja.alerted_at, ja.acknowledged_at, ja.cleared_at
           FROM journey_junction_alerts ja
           JOIN junctions j ON j.id = ja.junction_id
           WHERE ja.journey_id = ?
           ORDER BY ja.sequence_order ASC`
        )
        .all(r.id) as Array<{
        id: string;
        journey_id: string;
        junction_id: string;
        junction_code: string;
        junction_name: string;
        lat: number;
        lng: number;
        sequence_order: number;
        direction: string;
        status: JourneyJunctionAlert['status'];
        delivery_mode: JourneyJunctionAlert['deliveryMode'];
        safety_interlock_summary: string;
        alerted_at: string | null;
        acknowledged_at: string | null;
        cleared_at: string | null;
      }>;

      return {
        id: r.id,
        journeyCode: r.journey_code,
        ambulanceId: r.ambulance_id,
        vehicleNumber: r.vehicle_number,
        serviceName: r.service_name,
        operatorName: r.operator_name,
        startLat: r.start_lat,
        startLng: r.start_lng,
        startLabel: r.start_label,
        hospitalId: r.hospital_id,
        hospitalName: r.hospital_name,
        hospitalLat: r.hospital_lat,
        hospitalLng: r.hospital_lng,
        distanceKm: r.distance_km,
        estimatedMinutes: r.estimated_minutes,
        routeSource: r.route_source,
        routeCoordinates: JSON.parse(r.route_coordinates_json) as [number, number][],
        status: r.status,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        junctionsNotifiedCount: alerts.length,
        junctionAlerts: alerts.map((a) => ({
          id: a.id,
          journeyId: a.journey_id,
          junctionId: a.junction_id,
          junctionCode: a.junction_code,
          junctionName: a.junction_name,
          lat: a.lat,
          lng: a.lng,
          sequenceOrder: a.sequence_order,
          direction: a.direction,
          status: a.status,
          deliveryMode: a.delivery_mode,
          safetyInterlockSummary: a.safety_interlock_summary,
          alertedAt: a.alerted_at,
          acknowledgedAt: a.acknowledged_at,
          clearedAt: a.cleared_at,
        })),
      };
    });
  }

  async getJourneyById(id: string): Promise<EmergencyJourney | null> {
    const list = this.hydrateJourneys('WHERE ej.id = ?', [id]);
    return list[0] ?? null;
  }

  async listJourneys(filter?: {
    ambulanceId?: string;
    status?: 'active' | 'completed' | 'cancelled';
    search?: string;
  }): Promise<EmergencyJourney[]> {
    const clauses: string[] = [];
    const params: Array<string | number> = [];
    if (filter?.ambulanceId) {
      clauses.push('ej.ambulance_id = ?');
      params.push(filter.ambulanceId);
    }
    if (filter?.status) {
      clauses.push('ej.status = ?');
      params.push(filter.status);
    }
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    let journeys = this.hydrateJourneys(whereSql, params);
    if (filter?.search) {
      const q = filter.search.trim().toLowerCase();
      if (q) {
        journeys = journeys.filter(
          (j) =>
            j.journeyCode.toLowerCase().includes(q) ||
            j.vehicleNumber.toLowerCase().includes(q) ||
            j.hospitalName.toLowerCase().includes(q) ||
            j.startLabel.toLowerCase().includes(q)
        );
      }
    }
    return journeys;
  }

  async getJourneyAlerts(journeyId: string): Promise<JourneyJunctionAlert[]> {
    const j = await this.getJourneyById(journeyId);
    return j?.junctionAlerts ?? [];
  }

  async markJunctionAlertCleared(alertId: string, clearedAt: string): Promise<void> {
    this.db
      .prepare("UPDATE journey_junction_alerts SET status = 'cleared', cleared_at = ? WHERE id = ?")
      .run(clearedAt, alertId);
  }

  async markJunctionAlertApproaching(alertId: string, alertedAt: string): Promise<void> {
    this.db
      .prepare("UPDATE journey_junction_alerts SET status = 'approaching', alerted_at = ? WHERE id = ?")
      .run(alertedAt, alertId);
  }

  async acknowledgeJourneyAlert(
    junctionId: string,
    journeyCode: string,
    acknowledgedAt: string
  ): Promise<void> {
    this.db
      .prepare(
        `UPDATE journey_junction_alerts
         SET acknowledged_at = ?
         WHERE junction_id = ? AND journey_id = (SELECT id FROM emergency_journeys WHERE journey_code = ?)`
      )
      .run(acknowledgedAt, junctionId, journeyCode);
  }

  async completeEmergencyJourney(
    journeyId: string,
    endedAt: string
  ): Promise<{ clearedJunctionIds: string[] }> {
    const pending = this.db
      .prepare(
        "SELECT junction_id FROM journey_junction_alerts WHERE journey_id = ? AND status IN ('approaching', 'queued')"
      )
      .all(journeyId) as Array<{ junction_id: string }>;

    this.db.exec('BEGIN');
    this.db
      .prepare("UPDATE emergency_journeys SET status = 'completed', ended_at = ? WHERE id = ?")
      .run(endedAt, journeyId);
    this.db
      .prepare(
        "UPDATE journey_junction_alerts SET status = 'cleared', cleared_at = ? WHERE journey_id = ? AND status IN ('approaching', 'queued')"
      )
      .run(endedAt, journeyId);
    this.db.exec('COMMIT');

    return { clearedJunctionIds: pending.map((p) => p.junction_id) };
  }

  async listIotDevices(): Promise<IotDevice[]> {
    return this.db
      .prepare(`
        SELECT d.id, d.device_id AS deviceId, d.junction_id AS junctionId,
               j.code AS junctionCode, j.name AS junctionName,
               d.connection_mode AS connectionMode, d.status,
               d.firmware_version AS firmwareVersion,
               d.last_heartbeat_at AS lastHeartbeatAt, d.created_at AS createdAt
        FROM iot_devices d
        JOIN junctions j ON j.id = d.junction_id
        ORDER BY j.code ASC
      `)
      .all() as unknown as IotDevice[];
  }

  async getIotDeviceByDeviceId(deviceId: string): Promise<IotDeviceAuthRow | null> {
    const row = this.db
      .prepare(
        `SELECT d.id, d.device_id AS deviceId, d.junction_id AS junctionId,
                d.token_hash AS tokenHash, d.connection_mode AS connectionMode,
                j.code AS junctionCode
         FROM iot_devices d
         JOIN junctions j ON j.id = d.junction_id
         WHERE d.device_id = ?`
      )
      .get(deviceId) as IotDeviceAuthRow | undefined;
    return row ?? null;
  }

  async provisionDeviceToken(deviceId: string, tokenHash: string): Promise<void> {
    const dev = await this.getIotDeviceByDeviceId(deviceId);
    if (!dev) throw new Error('Device not found.');
    this.db
      .prepare(
        "UPDATE iot_devices SET token_hash = ?, connection_mode = 'hardware', status = 'offline' WHERE id = ?"
      )
      .run(tokenHash, dev.id);
    this.db
      .prepare("UPDATE junctions SET connection_mode = 'hardware' WHERE id = ?")
      .run(dev.junctionId);
  }

  async setDeviceSimulated(deviceId: string): Promise<void> {
    const dev = await this.getIotDeviceByDeviceId(deviceId);
    if (!dev) throw new Error('Device not found.');
    this.db
      .prepare("UPDATE iot_devices SET connection_mode = 'simulated', status = 'simulated' WHERE id = ?")
      .run(dev.id);
    this.db
      .prepare("UPDATE junctions SET connection_mode = 'simulated' WHERE id = ?")
      .run(dev.junctionId);
  }

  async recordDeviceHeartbeat(
    deviceId: string,
    junctionId: string,
    firmwareVersion?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE iot_devices
         SET status = 'online', connection_mode = 'hardware', last_heartbeat_at = ?,
             firmware_version = COALESCE(?, firmware_version)
         WHERE device_id = ?`
      )
      .run(now, firmwareVersion ?? null, deviceId);
    this.db
      .prepare("UPDATE junctions SET connection_mode = 'hardware', last_update_at = ? WHERE id = ?")
      .run(now, junctionId);
  }

  async insertIotEventLog(params: {
    id: string;
    deviceId: string;
    junctionCode: string;
    journeyCode: string | null;
    eventType: string;
    payloadJson: string;
    deliveryMode: 'simulated' | 'hardware_http';
    createdAt: string;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO iot_event_logs (id, device_id, junction_code, journey_code, event_type, payload_json, delivery_mode, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.id,
        params.deviceId,
        params.junctionCode,
        params.journeyCode,
        params.eventType,
        params.payloadJson,
        params.deliveryMode,
        params.createdAt
      );
  }

  async listIotEventLogs(limit: number): Promise<IotEventLog[]> {
    return this.db
      .prepare(
        `SELECT id, device_id AS deviceId, junction_code AS junctionCode, journey_code AS journeyCode,
                event_type AS eventType, payload_json AS payloadJson, delivery_mode AS deliveryMode,
                created_at AS createdAt
         FROM iot_event_logs ORDER BY created_at DESC LIMIT ?`
      )
      .all(limit) as unknown as IotEventLog[];
  }

  async getDevicePollState(junctionId: string): Promise<DevicePollState> {
    const row = this.db
      .prepare(
        `SELECT j.alert_status AS alertStatus, j.signal_phase AS signalPhase,
                j.active_direction AS activeDirection, ej.journey_code AS journeyCode,
                a.vehicle_number AS vehicleNumber
         FROM junctions j
         LEFT JOIN emergency_journeys ej ON ej.id = j.active_journey_id
         LEFT JOIN ambulances a ON a.id = ej.ambulance_id
         WHERE j.id = ?`
      )
      .get(junctionId) as DevicePollState | undefined;
    return (
      row ?? {
        alertStatus: 'none',
        signalPhase: 'NORMAL_CYCLE',
        activeDirection: null,
        journeyCode: null,
        vehicleNumber: null,
      }
    );
  }

  async insertSeedAmbulanceDirect(params: {
    id: string;
    userId: string;
    vehicleNumber: string;
    serviceName: string;
    operatingArea: string;
    driverName: string;
    contactNumber: string;
    status: AccountStatus;
    reviewedBy: string | null;
    reviewedAt: string | null;
    createdAt: string;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO ambulances (
          id, user_id, vehicle_number, service_name, operating_area, driver_name,
          contact_number, status, is_active, reviewed_by, reviewed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(
        params.id,
        params.userId,
        params.vehicleNumber,
        params.serviceName,
        params.operatingArea,
        params.driverName,
        params.contactNumber,
        params.status,
        params.reviewedBy,
        params.reviewedAt,
        params.createdAt
      );
  }

  async insertSeedHistoricalJourney(params: {
    id: string;
    journeyCode: string;
    ambulanceId: string;
    startLat: number;
    startLng: number;
    startLabel: string;
    hospitalId: string;
    distanceKm: number;
    estimatedMinutes: number;
    routeSource: 'corridor_fallback' | 'osrm';
    routeCoordinates: [number, number][];
    startedAt: string;
    endedAt: string;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO emergency_journeys (
          id, journey_code, ambulance_id, start_lat, start_lng, start_label,
          hospital_id, distance_km, estimated_minutes, route_source, route_coordinates_json,
          status, started_at, ended_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`
      )
      .run(
        params.id,
        params.journeyCode,
        params.ambulanceId,
        params.startLat,
        params.startLng,
        params.startLabel,
        params.hospitalId,
        params.distanceKm,
        params.estimatedMinutes,
        params.routeSource,
        JSON.stringify(params.routeCoordinates),
        params.startedAt,
        params.endedAt
      );

    const sampleJunctions = [
      ['jnc-001', 1, 'Southbound'],
      ['jnc-002', 2, 'Southbound'],
      ['jnc-006', 3, 'Southbound'],
    ] as const;

    for (const [jncId, seq, dir] of sampleJunctions) {
      this.db
        .prepare(
          `INSERT INTO journey_junction_alerts (
            id, journey_id, junction_id, sequence_order, direction, status,
            delivery_mode, safety_interlock_summary, alerted_at, cleared_at
          ) VALUES (?, ?, ?, ?, ?, 'cleared', 'simulated',
                    'Demo completed corridor interlock cycle (3s Amber -> 2s All-Red -> 4s Ped Clearance)', ?, ?)`
        )
        .run(crypto.randomUUID(), params.id, jncId, seq, dir, params.startedAt, params.endedAt);
    }
  }
}
