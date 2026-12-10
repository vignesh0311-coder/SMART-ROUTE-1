import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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

function assertOk<T>(result: { data: T; error: { message: string } | null }): T {
  if (result.error) {
    throw new Error(`Supabase error: ${result.error.message}`);
  }
  return result.data;
}

export class SupabaseStore implements SmartRouteStore {
  readonly providerName = 'supabase' as const;
  private client: SupabaseClient;
  private initialized = false;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    const { count: hospCount, error: hospErr } = await this.client
      .from('hospitals')
      .select('id', { count: 'exact', head: true });
    if (hospErr) {
      throw new Error(
        `Supabase tables are not initialized (${hospErr.message}). Run supabase/schema.sql in Supabase SQL Editor.`
      );
    }

    if ((hospCount ?? 0) === 0) {
      const rows = REFERENCE_HOSPITALS.map((h) => ({ ...h, is_demo: 1 }));
      assertOk(await this.client.from('hospitals').upsert(rows, { onConflict: 'id' }));
    }

    const { count: jncCount } = await this.client
      .from('junctions')
      .select('id', { count: 'exact', head: true });

    if ((jncCount ?? 0) === 0) {
      const now = new Date().toISOString();
      const jRows = REFERENCE_JUNCTIONS.map((j) => ({
        id: j.id,
        code: j.code,
        name: j.name,
        area: j.area,
        road_corridor: j.road_corridor,
        lat: j.lat,
        lng: j.lng,
        connection_mode: 'simulated',
        signal_phase: 'NORMAL_CYCLE',
        normal_phase: j.normal_phase,
        alert_status: 'none',
        active_journey_id: null,
        active_direction: null,
        last_update_at: now,
        is_demo: 1,
      }));
      assertOk(await this.client.from('junctions').upsert(jRows, { onConflict: 'id' }));

      const dRows = REFERENCE_JUNCTIONS.map((j) => ({
        id: `dev-${j.code.toLowerCase()}`,
        device_id: `ESP32-${j.code}`,
        junction_id: j.id,
        token_hash: crypto.createHash('sha256').update(`sim-only-${j.code}`).digest('hex'),
        connection_mode: 'simulated',
        status: 'simulated',
        firmware_version: 'esp32-sim-1.0',
        last_heartbeat_at: null,
        created_at: now,
      }));
      assertOk(await this.client.from('iot_devices').upsert(dRows, { onConflict: 'id' }));
    }

    this.initialized = true;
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
    assertOk(
      await this.client.from('audit_logs').insert({
        id: crypto.randomUUID(),
        actor_user_id: params.actorUserId,
        actor_email: params.actorEmail,
        actor_role: params.actorRole,
        action: params.action,
        target_type: params.targetType,
        target_id: params.targetId,
        details: params.details,
        created_at: new Date().toISOString(),
      })
    );
  }

  async listAuditLogs(limit: number): Promise<AuditLogEntry[]> {
    const rows = assertOk(
      await this.client
        .from('audit_logs')
        .select('id, actor_user_id, actor_email, actor_role, action, target_type, target_id, details, created_at')
        .order('created_at', { ascending: false })
        .limit(limit)
    );
    return (rows || []).map((r) => ({
      id: r.id,
      actorUserId: r.actor_user_id,
      actorEmail: r.actor_email,
      actorRole: r.actor_role,
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      details: r.details,
      createdAt: r.created_at,
    }));
  }

  async countSuperAdmins(): Promise<number> {
    const { count, error } = await this.client
      .from('users')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'super_admin');
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const { data, error } = await this.client
      .from('users')
      .select('id, email, password_hash, name, role, phone, is_active, created_at')
      .eq('email', email.toLowerCase())
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: data.id,
      email: data.email,
      passwordHash: data.password_hash,
      name: data.name,
      role: data.role as UserRole,
      phone: data.phone,
      isActive: Boolean(data.is_active),
      createdAt: data.created_at,
    };
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const { data, error } = await this.client
      .from('users')
      .select('id, email, password_hash, name, role, phone, is_active, created_at')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: data.id,
      email: data.email,
      passwordHash: data.password_hash,
      name: data.name,
      role: data.role as UserRole,
      phone: data.phone,
      isActive: Boolean(data.is_active),
      createdAt: data.created_at,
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
    assertOk(
      await this.client.from('users').insert({
        id: params.id,
        email: params.email.toLowerCase(),
        password_hash: params.passwordHash,
        name: params.name,
        role: params.role,
        phone: params.phone,
        is_active: 1,
        created_at: params.createdAt,
      })
    );
  }

  async listOfficeUsers(): Promise<OfficeUserSummary[]> {
    const rows = assertOk(
      await this.client
        .from('users')
        .select('id, email, name, role, phone, is_active, created_at')
        .in('role', ['super_admin', 'office_team'])
        .order('created_at', { ascending: false })
    );
    return (rows || []).map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      role: r.role as UserRole,
      phone: r.phone,
      is_active: Number(r.is_active),
      created_at: r.created_at,
    }));
  }

  async getUserProfile(userId: string): Promise<AuthUser | null> {
    const { data: user, error } = await this.client
      .from('users')
      .select('id, email, name, role, phone, is_active')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!user) return null;

    const { data: amb } = await this.client
      .from('ambulances')
      .select('id, status, vehicle_number, rejection_reason, is_active')
      .eq('user_id', userId)
      .maybeSingle();

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role as UserRole,
      phone: user.phone,
      isActive: Boolean(user.is_active) && (amb ? Boolean(amb.is_active) : true),
      ambulanceId: amb?.id ?? null,
      ambulanceStatus: (amb?.status as AccountStatus) ?? null,
      vehicleNumber: amb?.vehicle_number ?? null,
      rejectionReason: amb?.rejection_reason ?? null,
    };
  }

  async getAmbulanceByVehicleNumber(vehicleNumber: string): Promise<{ id: string } | null> {
    const { data, error } = await this.client
      .from('ambulances')
      .select('id')
      .eq('vehicle_number', vehicleNumber)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? null;
  }

  async getAmbulanceByUserId(userId: string): Promise<AmbulanceRecord | null> {
    const { data, error } = await this.client
      .from('ambulances')
      .select(
        'id, user_id, vehicle_number, service_name, operating_area, driver_name, contact_number, status, rejection_reason, is_active, document_original_name'
      )
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: data.id,
      userId: data.user_id,
      vehicleNumber: data.vehicle_number,
      serviceName: data.service_name,
      operatingArea: data.operating_area,
      driverName: data.driver_name,
      contactNumber: data.contact_number,
      status: data.status as AccountStatus,
      rejectionReason: data.rejection_reason,
      isActive: Boolean(data.is_active),
      documentOriginalName: data.document_original_name,
    };
  }

  async getAmbulanceById(id: string): Promise<AmbulanceRecord | null> {
    const { data, error } = await this.client
      .from('ambulances')
      .select(
        'id, user_id, vehicle_number, service_name, operating_area, driver_name, contact_number, status, rejection_reason, is_active, document_original_name'
      )
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: data.id,
      userId: data.user_id,
      vehicleNumber: data.vehicle_number,
      serviceName: data.service_name,
      operatingArea: data.operating_area,
      driverName: data.driver_name,
      contactNumber: data.contact_number,
      status: data.status as AccountStatus,
      rejectionReason: data.rejection_reason,
      isActive: Boolean(data.is_active),
      documentOriginalName: data.document_original_name,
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
    assertOk(
      await this.client.from('users').insert({
        id: params.userId,
        email: params.email.toLowerCase(),
        password_hash: params.passwordHash,
        name: params.driverName,
        role: 'ambulance_operator',
        phone: params.contactNumber,
        is_active: 1,
        created_at: params.createdAt,
      })
    );

    const { error } = await this.client.from('ambulances').insert({
      id: params.ambulanceId,
      user_id: params.userId,
      vehicle_number: params.vehicleNumber,
      service_name: params.serviceName,
      operating_area: params.operatingArea,
      driver_name: params.driverName,
      contact_number: params.contactNumber,
      document_path: params.documentBuffer ? 'inline_db' : null,
      document_original_name: params.documentOriginalName,
      document_mime: params.documentMime,
      document_data: params.documentBuffer ? params.documentBuffer.toString('base64') : null,
      status: 'pending',
      is_active: 1,
      created_at: params.createdAt,
    });

    if (error) {
      await this.client.from('users').delete().eq('id', params.userId);
      throw new Error(error.message);
    }
  }

  async listAmbulances(statusFilter?: AccountStatus): Promise<AmbulanceRegistration[]> {
    let query = this.client
      .from('ambulances')
      .select(
        'id, user_id, vehicle_number, service_name, operating_area, driver_name, contact_number, document_path, document_original_name, status, rejection_reason, is_active, reviewed_by, reviewed_at, created_at'
      )
      .order('created_at', { ascending: false });

    if (statusFilter) {
      query = query.eq('status', statusFilter);
    }

    const ambs = assertOk(await query) || [];
    const users = assertOk(await this.client.from('users').select('id, email, name')) || [];
    const userMap = new Map(users.map((u) => [u.id, u]));

    return ambs.map((r) => ({
      id: r.id,
      userId: r.user_id,
      vehicleNumber: r.vehicle_number,
      serviceName: r.service_name,
      operatingArea: r.operating_area,
      driverName: r.driver_name,
      contactNumber: r.contact_number,
      email: userMap.get(r.user_id)?.email || '',
      documentOriginalName: r.document_original_name,
      hasDocument: Boolean(r.document_path),
      status: r.status as AccountStatus,
      rejectionReason: r.rejection_reason,
      isActive: Boolean(r.is_active),
      reviewedByName: r.reviewed_by ? userMap.get(r.reviewed_by)?.name || null : null,
      reviewedAt: r.reviewed_at,
      createdAt: r.created_at,
    }));
  }

  async getAmbulanceDocument(
    id: string
  ): Promise<{ originalName: string; mimeType: string; buffer: Buffer } | null> {
    const { data, error } = await this.client
      .from('ambulances')
      .select('document_original_name, document_mime, document_data')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || !data.document_data) return null;
    return {
      originalName: data.document_original_name || 'document',
      mimeType: data.document_mime || 'application/octet-stream',
      buffer: Buffer.from(data.document_data, 'base64'),
    };
  }

  async approveAmbulance(id: string, reviewerUserId: string): Promise<void> {
    assertOk(
      await this.client
        .from('ambulances')
        .update({
          status: 'approved',
          rejection_reason: null,
          is_active: 1,
          reviewed_by: reviewerUserId,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', id)
    );
  }

  async rejectAmbulance(id: string, reviewerUserId: string, reason: string): Promise<void> {
    assertOk(
      await this.client
        .from('ambulances')
        .update({
          status: 'rejected',
          rejection_reason: reason,
          reviewed_by: reviewerUserId,
          reviewed_at: new Date().toISOString(),
        })
        .eq('id', id)
    );
  }

  async toggleAmbulanceActive(id: string, nextActive: boolean): Promise<void> {
    assertOk(
      await this.client
        .from('ambulances')
        .update({ is_active: nextActive ? 1 : 0 })
        .eq('id', id)
    );
  }

  async getAdminStats(): Promise<AdminDashboardStats> {
    const ambs = assertOk(await this.client.from('ambulances').select('status')) || [];
    const journeys = assertOk(await this.client.from('emergency_journeys').select('status')) || [];

    return {
      totalAmbulances: ambs.length,
      pendingRegistrations: ambs.filter((a) => a.status === 'pending').length,
      approvedAmbulances: ambs.filter((a) => a.status === 'approved').length,
      rejectedRegistrations: ambs.filter((a) => a.status === 'rejected').length,
      activeEmergencies: journeys.filter((j) => j.status === 'active').length,
      completedEmergencies: journeys.filter((j) => j.status === 'completed').length,
    };
  }

  async listHospitals(): Promise<Hospital[]> {
    const rows =
      assertOk(
        await this.client
          .from('hospitals')
          .select('id, name, address, area, lat, lng, emergency_phone, is_demo')
          .order('name', { ascending: true })
      ) || [];
    return rows.map((h) => ({
      id: h.id,
      name: h.name,
      address: h.address,
      area: h.area,
      lat: h.lat,
      lng: h.lng,
      emergencyPhone: h.emergency_phone,
      isDemo: Boolean(h.is_demo),
    }));
  }

  async getHospitalById(id: string): Promise<Hospital | null> {
    const { data, error } = await this.client
      .from('hospitals')
      .select('id, name, address, area, lat, lng, emergency_phone, is_demo')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    return {
      id: data.id,
      name: data.name,
      address: data.address,
      area: data.area,
      lat: data.lat,
      lng: data.lng,
      emergencyPhone: data.emergency_phone,
      isDemo: Boolean(data.is_demo),
    };
  }

  async listJunctions(): Promise<Junction[]> {
    const [jRows, dRows, activeJourneys, ambs] = await Promise.all([
      this.client
        .from('junctions')
        .select(
          'id, code, name, area, road_corridor, lat, lng, connection_mode, signal_phase, normal_phase, alert_status, active_journey_id, active_direction, last_update_at, is_demo'
        )
        .order('code', { ascending: true }),
      this.client
        .from('iot_devices')
        .select('device_id, junction_id, status, last_heartbeat_at'),
      this.client
        .from('emergency_journeys')
        .select('id, journey_code, ambulance_id')
        .eq('status', 'active'),
      this.client.from('ambulances').select('id, vehicle_number'),
    ]);

    const junctions = assertOk(jRows) || [];
    const devices = assertOk(dRows) || [];
    const journeys = assertOk(activeJourneys) || [];
    const ambulances = assertOk(ambs) || [];

    const devMap = new Map(devices.map((d) => [d.junction_id, d]));
    const journeyMap = new Map(journeys.map((j) => [j.id, j]));
    const ambMap = new Map(ambulances.map((a) => [a.id, a]));

    return junctions.map((r) => {
      const dev = devMap.get(r.id);
      const jrn = r.active_journey_id ? journeyMap.get(r.active_journey_id) : undefined;
      const amb = jrn ? ambMap.get(jrn.ambulance_id) : undefined;
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        area: r.area,
        roadCorridor: r.road_corridor,
        lat: r.lat,
        lng: r.lng,
        connectionMode: r.connection_mode as 'simulated' | 'hardware',
        deviceId: dev?.device_id ?? null,
        deviceStatus:
          (dev?.status as 'simulated' | 'online' | 'offline') ||
          (r.connection_mode === 'simulated' ? 'simulated' : 'offline'),
        lastHeartbeatAt: dev?.last_heartbeat_at ?? null,
        signalPhase: r.signal_phase as JunctionSignalPhase,
        normalPhase: r.normal_phase,
        alertStatus: r.alert_status as Junction['alertStatus'],
        activeJourneyId: r.active_journey_id,
        activeJourneyCode: jrn?.journey_code ?? null,
        activeVehicleNumber: amb?.vehicle_number ?? null,
        activeDirection: r.active_direction,
        lastUpdateAt: r.last_update_at,
        isDemo: Boolean(r.is_demo),
      };
    });
  }

  async getJunctionById(id: string): Promise<Junction | null> {
    const all = await this.listJunctions();
    return all.find((j) => j.id === id) ?? null;
  }

  async getJunctionWithDevice(junctionId: string): Promise<JunctionDeviceInfo | null> {
    const { data: j } = await this.client
      .from('junctions')
      .select('id, code, connection_mode')
      .eq('id', junctionId)
      .maybeSingle();
    if (!j) return null;

    const { data: d } = await this.client
      .from('iot_devices')
      .select('device_id, status')
      .eq('junction_id', junctionId)
      .maybeSingle();

    return {
      id: j.id,
      code: j.code,
      connectionMode: j.connection_mode as 'simulated' | 'hardware',
      deviceId: d?.device_id ?? null,
      deviceStatus: d?.status ?? null,
    };
  }

  async updateJunctionAlertState(params: {
    junctionId: string;
    alertStatus: 'approaching' | 'queued';
    signalPhase: JunctionSignalPhase;
    journeyId: string;
    direction: string;
    updatedAt: string;
  }): Promise<void> {
    assertOk(
      await this.client
        .from('junctions')
        .update({
          alert_status: params.alertStatus,
          signal_phase: params.signalPhase,
          active_journey_id: params.journeyId,
          active_direction: params.direction,
          last_update_at: params.updatedAt,
        })
        .eq('id', params.junctionId)
    );
  }

  async clearJunctionState(junctionId: string, updatedAt: string): Promise<void> {
    assertOk(
      await this.client
        .from('junctions')
        .update({
          alert_status: 'none',
          signal_phase: 'NORMAL_CYCLE',
          active_journey_id: null,
          active_direction: null,
          last_update_at: updatedAt,
        })
        .eq('id', junctionId)
    );
  }

  async getActiveJourneyForAmbulance(
    ambulanceId: string
  ): Promise<{ id: string; journeyCode: string } | null> {
    const { data, error } = await this.client
      .from('emergency_journeys')
      .select('id, journey_code')
      .eq('ambulance_id', ambulanceId)
      .eq('status', 'active')
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ? { id: data.id, journeyCode: data.journey_code } : null;
  }

  async getJourneyByCode(journeyCode: string): Promise<{ id: string } | null> {
    const { data, error } = await this.client
      .from('emergency_journeys')
      .select('id')
      .eq('journey_code', journeyCode)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? null;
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
    assertOk(
      await this.client.from('emergency_journeys').insert({
        id: params.id,
        journey_code: params.journeyCode,
        ambulance_id: params.ambulanceId,
        start_lat: params.startLat,
        start_lng: params.startLng,
        start_label: params.startLabel,
        hospital_id: params.hospitalId,
        distance_km: params.distanceKm,
        estimated_minutes: params.estimatedMinutes,
        route_source: params.routeSource,
        route_coordinates_json: JSON.stringify(params.routeCoordinates),
        status: 'active',
        started_at: params.startedAt,
        ended_at: null,
      })
    );

    if (params.alerts.length > 0) {
      assertOk(
        await this.client.from('journey_junction_alerts').insert(
          params.alerts.map((a) => ({
            id: a.id,
            journey_id: params.id,
            junction_id: a.junctionId,
            sequence_order: a.sequenceOrder,
            direction: a.direction,
            status: a.status,
            delivery_mode: a.deliveryMode,
            safety_interlock_summary: a.safetyInterlockSummary,
            alerted_at: a.alertedAt,
            acknowledged_at: null,
            cleared_at: null,
          }))
        )
      );
    }

    const created = await this.getJourneyById(params.id);
    if (!created) throw new Error('Failed to load created journey');
    return created;
  }

  private async hydrateJourneyRows(
    rows: Array<{
      id: string;
      journey_code: string;
      ambulance_id: string;
      start_lat: number;
      start_lng: number;
      start_label: string;
      hospital_id: string;
      distance_km: number;
      estimated_minutes: number;
      route_source: string;
      route_coordinates_json: string;
      status: string;
      started_at: string;
      ended_at: string | null;
    }>
  ): Promise<EmergencyJourney[]> {
    if (rows.length === 0) return [];
    const journeyIds = rows.map((r) => r.id);

    const [ambsRes, hospsRes, jncsRes, alertsRes] = await Promise.all([
      this.client.from('ambulances').select('id, vehicle_number, service_name, driver_name'),
      this.client.from('hospitals').select('id, name, lat, lng'),
      this.client.from('junctions').select('id, code, name, lat, lng'),
      this.client
        .from('journey_junction_alerts')
        .select(
          'id, journey_id, junction_id, sequence_order, direction, status, delivery_mode, safety_interlock_summary, alerted_at, acknowledged_at, cleared_at'
        )
        .in('journey_id', journeyIds)
        .order('sequence_order', { ascending: true }),
    ]);

    const ambMap = new Map((assertOk(ambsRes) || []).map((a) => [a.id, a]));
    const hospMap = new Map((assertOk(hospsRes) || []).map((h) => [h.id, h]));
    const jncMap = new Map((assertOk(jncsRes) || []).map((j) => [j.id, j]));
    const alertsByJourney = new Map<string, JourneyJunctionAlert[]>();

    for (const a of assertOk(alertsRes) || []) {
      const jnc = jncMap.get(a.junction_id);
      const list = alertsByJourney.get(a.journey_id) || [];
      list.push({
        id: a.id,
        journeyId: a.journey_id,
        junctionId: a.junction_id,
        junctionCode: jnc?.code || '',
        junctionName: jnc?.name || '',
        lat: jnc?.lat || 0,
        lng: jnc?.lng || 0,
        sequenceOrder: a.sequence_order,
        direction: a.direction,
        status: a.status as JourneyJunctionAlert['status'],
        deliveryMode: a.delivery_mode as JourneyJunctionAlert['deliveryMode'],
        safetyInterlockSummary: a.safety_interlock_summary,
        alertedAt: a.alerted_at,
        acknowledgedAt: a.acknowledged_at,
        clearedAt: a.cleared_at,
      });
      alertsByJourney.set(a.journey_id, list);
    }

    return rows.map((r) => {
      const amb = ambMap.get(r.ambulance_id);
      const hosp = hospMap.get(r.hospital_id);
      const jAlerts = alertsByJourney.get(r.id) || [];
      return {
        id: r.id,
        journeyCode: r.journey_code,
        ambulanceId: r.ambulance_id,
        vehicleNumber: amb?.vehicle_number || '',
        serviceName: amb?.service_name || '',
        operatorName: amb?.driver_name || '',
        startLat: r.start_lat,
        startLng: r.start_lng,
        startLabel: r.start_label,
        hospitalId: r.hospital_id,
        hospitalName: hosp?.name || '',
        hospitalLat: hosp?.lat || 0,
        hospitalLng: hosp?.lng || 0,
        distanceKm: r.distance_km,
        estimatedMinutes: r.estimated_minutes,
        routeSource: r.route_source as 'osrm' | 'corridor_fallback',
        routeCoordinates: JSON.parse(r.route_coordinates_json) as [number, number][],
        status: r.status as EmergencyJourney['status'],
        startedAt: r.started_at,
        endedAt: r.ended_at,
        junctionsNotifiedCount: jAlerts.length,
        junctionAlerts: jAlerts,
      };
    });
  }

  async getJourneyById(id: string): Promise<EmergencyJourney | null> {
    const { data, error } = await this.client
      .from('emergency_journeys')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const list = await this.hydrateJourneyRows([data]);
    return list[0] ?? null;
  }

  async listJourneys(filter?: {
    ambulanceId?: string;
    status?: 'active' | 'completed' | 'cancelled';
    search?: string;
  }): Promise<EmergencyJourney[]> {
    let query = this.client
      .from('emergency_journeys')
      .select('*')
      .order('started_at', { ascending: false });
    if (filter?.ambulanceId) query = query.eq('ambulance_id', filter.ambulanceId);
    if (filter?.status) query = query.eq('status', filter.status);

    const rows = assertOk(await query) || [];
    let journeys = await this.hydrateJourneyRows(rows);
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
    assertOk(
      await this.client
        .from('journey_junction_alerts')
        .update({ status: 'cleared', cleared_at: clearedAt })
        .eq('id', alertId)
    );
  }

  async markJunctionAlertApproaching(alertId: string, alertedAt: string): Promise<void> {
    assertOk(
      await this.client
        .from('journey_junction_alerts')
        .update({ status: 'approaching', alerted_at: alertedAt })
        .eq('id', alertId)
    );
  }

  async acknowledgeJourneyAlert(
    junctionId: string,
    journeyCode: string,
    acknowledgedAt: string
  ): Promise<void> {
    const j = await this.getJourneyByCode(journeyCode);
    if (!j) return;
    assertOk(
      await this.client
        .from('journey_junction_alerts')
        .update({ acknowledged_at: acknowledgedAt })
        .eq('junction_id', junctionId)
        .eq('journey_id', j.id)
    );
  }

  async completeEmergencyJourney(
    journeyId: string,
    endedAt: string
  ): Promise<{ clearedJunctionIds: string[] }> {
    const pending =
      assertOk(
        await this.client
          .from('journey_junction_alerts')
          .select('junction_id')
          .eq('journey_id', journeyId)
          .in('status', ['approaching', 'queued'])
      ) || [];

    assertOk(
      await this.client
        .from('emergency_journeys')
        .update({ status: 'completed', ended_at: endedAt })
        .eq('id', journeyId)
    );
    assertOk(
      await this.client
        .from('journey_junction_alerts')
        .update({ status: 'cleared', cleared_at: endedAt })
        .eq('journey_id', journeyId)
        .in('status', ['approaching', 'queued'])
    );

    return { clearedJunctionIds: pending.map((p) => p.junction_id) };
  }

  async listIotDevices(): Promise<IotDevice[]> {
    const [dRes, jRes] = await Promise.all([
      this.client
        .from('iot_devices')
        .select('id, device_id, junction_id, connection_mode, status, firmware_version, last_heartbeat_at, created_at'),
      this.client.from('junctions').select('id, code, name'),
    ]);
    const devices = assertOk(dRes) || [];
    const jMap = new Map((assertOk(jRes) || []).map((j) => [j.id, j]));

    return devices
      .map((d) => {
        const j = jMap.get(d.junction_id);
        return {
          id: d.id,
          deviceId: d.device_id,
          junctionId: d.junction_id,
          junctionCode: j?.code || '',
          junctionName: j?.name || '',
          connectionMode: d.connection_mode as 'simulated' | 'hardware',
          status: d.status as IotDevice['status'],
          firmwareVersion: d.firmware_version,
          lastHeartbeatAt: d.last_heartbeat_at,
          createdAt: d.created_at,
        };
      })
      .sort((a, b) => a.junctionCode.localeCompare(b.junctionCode));
  }

  async getIotDeviceByDeviceId(deviceId: string): Promise<IotDeviceAuthRow | null> {
    const { data: d, error } = await this.client
      .from('iot_devices')
      .select('id, device_id, junction_id, token_hash, connection_mode')
      .eq('device_id', deviceId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!d) return null;

    const { data: j } = await this.client
      .from('junctions')
      .select('code')
      .eq('id', d.junction_id)
      .maybeSingle();

    return {
      id: d.id,
      deviceId: d.device_id,
      junctionId: d.junction_id,
      tokenHash: d.token_hash,
      connectionMode: d.connection_mode,
      junctionCode: j?.code || '',
    };
  }

  async provisionDeviceToken(deviceId: string, tokenHash: string): Promise<void> {
    const dev = await this.getIotDeviceByDeviceId(deviceId);
    if (!dev) throw new Error('Device not found.');
    assertOk(
      await this.client
        .from('iot_devices')
        .update({ token_hash: tokenHash, connection_mode: 'hardware', status: 'offline' })
        .eq('id', dev.id)
    );
    assertOk(
      await this.client
        .from('junctions')
        .update({ connection_mode: 'hardware' })
        .eq('id', dev.junctionId)
    );
  }

  async setDeviceSimulated(deviceId: string): Promise<void> {
    const dev = await this.getIotDeviceByDeviceId(deviceId);
    if (!dev) throw new Error('Device not found.');
    assertOk(
      await this.client
        .from('iot_devices')
        .update({ connection_mode: 'simulated', status: 'simulated' })
        .eq('id', dev.id)
    );
    assertOk(
      await this.client
        .from('junctions')
        .update({ connection_mode: 'simulated' })
        .eq('id', dev.junctionId)
    );
  }

  async recordDeviceHeartbeat(
    deviceId: string,
    junctionId: string,
    firmwareVersion?: string
  ): Promise<void> {
    const now = new Date().toISOString();
    const updatePayload: Record<string, string> = {
      status: 'online',
      connection_mode: 'hardware',
      last_heartbeat_at: now,
    };
    if (firmwareVersion) updatePayload.firmware_version = firmwareVersion;
    assertOk(await this.client.from('iot_devices').update(updatePayload).eq('device_id', deviceId));
    assertOk(
      await this.client
        .from('junctions')
        .update({ connection_mode: 'hardware', last_update_at: now })
        .eq('id', junctionId)
    );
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
    assertOk(
      await this.client.from('iot_event_logs').insert({
        id: params.id,
        device_id: params.deviceId,
        junction_code: params.junctionCode,
        journey_code: params.journeyCode,
        event_type: params.eventType,
        payload_json: params.payloadJson,
        delivery_mode: params.deliveryMode,
        created_at: params.createdAt,
      })
    );
  }

  async listIotEventLogs(limit: number): Promise<IotEventLog[]> {
    const rows =
      assertOk(
        await this.client
          .from('iot_event_logs')
          .select('id, device_id, junction_code, journey_code, event_type, payload_json, delivery_mode, created_at')
          .order('created_at', { ascending: false })
          .limit(limit)
      ) || [];

    return rows.map((r) => ({
      id: r.id,
      deviceId: r.device_id,
      junctionCode: r.junction_code,
      journeyCode: r.journey_code,
      eventType: r.event_type,
      payloadJson: r.payload_json,
      deliveryMode: r.delivery_mode as 'simulated' | 'hardware_http',
      createdAt: r.created_at,
    }));
  }

  async getDevicePollState(junctionId: string): Promise<DevicePollState> {
    const { data: j } = await this.client
      .from('junctions')
      .select('alert_status, signal_phase, active_direction, active_journey_id')
      .eq('id', junctionId)
      .maybeSingle();

    if (!j) {
      return {
        alertStatus: 'none',
        signalPhase: 'NORMAL_CYCLE',
        activeDirection: null,
        journeyCode: null,
        vehicleNumber: null,
      };
    }

    let journeyCode: string | null = null;
    let vehicleNumber: string | null = null;

    if (j.active_journey_id) {
      const { data: jrn } = await this.client
        .from('emergency_journeys')
        .select('journey_code, ambulance_id')
        .eq('id', j.active_journey_id)
        .maybeSingle();
      if (jrn) {
        journeyCode = jrn.journey_code;
        const { data: amb } = await this.client
          .from('ambulances')
          .select('vehicle_number')
          .eq('id', jrn.ambulance_id)
          .maybeSingle();
        vehicleNumber = amb?.vehicle_number ?? null;
      }
    }

    return {
      alertStatus: j.alert_status,
      signalPhase: j.signal_phase,
      activeDirection: j.active_direction,
      journeyCode,
      vehicleNumber,
    };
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
    assertOk(
      await this.client.from('ambulances').insert({
        id: params.id,
        user_id: params.userId,
        vehicle_number: params.vehicleNumber,
        service_name: params.serviceName,
        operating_area: params.operatingArea,
        driver_name: params.driverName,
        contact_number: params.contactNumber,
        status: params.status,
        is_active: 1,
        reviewed_by: params.reviewedBy,
        reviewed_at: params.reviewedAt,
        created_at: params.createdAt,
      })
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
    assertOk(
      await this.client.from('emergency_journeys').insert({
        id: params.id,
        journey_code: params.journeyCode,
        ambulance_id: params.ambulanceId,
        start_lat: params.startLat,
        start_lng: params.startLng,
        start_label: params.startLabel,
        hospital_id: params.hospitalId,
        distance_km: params.distanceKm,
        estimated_minutes: params.estimatedMinutes,
        route_source: params.routeSource,
        route_coordinates_json: JSON.stringify(params.routeCoordinates),
        status: 'completed',
        started_at: params.startedAt,
        ended_at: params.endedAt,
      })
    );

    const sampleJunctions = [
      ['jnc-001', 1, 'Southbound'],
      ['jnc-002', 2, 'Southbound'],
      ['jnc-006', 3, 'Southbound'],
    ] as const;

    assertOk(
      await this.client.from('journey_junction_alerts').insert(
        sampleJunctions.map(([jncId, seq, dir]) => ({
          id: crypto.randomUUID(),
          journey_id: params.id,
          junction_id: jncId,
          sequence_order: seq,
          direction: dir,
          status: 'cleared',
          delivery_mode: 'simulated',
          safety_interlock_summary:
            'Demo completed corridor interlock cycle (3s Amber -> 2s All-Red -> 4s Ped Clearance)',
          alerted_at: params.startedAt,
          cleared_at: params.endedAt,
        }))
      )
    );
  }
}
