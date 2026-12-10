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
} from '../shared/types.js';

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AmbulanceRecord {
  id: string;
  userId: string;
  vehicleNumber: string;
  serviceName: string;
  operatingArea: string;
  driverName: string;
  contactNumber: string;
  status: AccountStatus;
  rejectionReason: string | null;
  isActive: boolean;
  documentOriginalName: string | null;
}

export interface OfficeUserSummary {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone: string | null;
  is_active: number;
  created_at: string;
}

export interface JunctionDeviceInfo {
  id: string;
  code: string;
  connectionMode: 'simulated' | 'hardware';
  deviceId: string | null;
  deviceStatus: string | null;
}

export interface IotDeviceAuthRow {
  id: string;
  deviceId: string;
  junctionId: string;
  tokenHash: string;
  connectionMode: string;
  junctionCode: string;
}

export interface DevicePollState {
  alertStatus: string;
  signalPhase: string;
  activeDirection: string | null;
  journeyCode: string | null;
  vehicleNumber: string | null;
}

export interface SmartRouteStore {
  readonly providerName: 'sqlite' | 'supabase';
  init(): Promise<void>;

  recordAuditLog(params: {
    actorUserId: string | null;
    actorEmail: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string;
    details: string;
  }): Promise<void>;
  listAuditLogs(limit: number): Promise<AuditLogEntry[]>;

  countSuperAdmins(): Promise<number>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(id: string): Promise<UserRecord | null>;
  createUser(params: {
    id: string;
    email: string;
    passwordHash: string;
    name: string;
    role: UserRole;
    phone: string | null;
    createdAt: string;
  }): Promise<void>;
  listOfficeUsers(): Promise<OfficeUserSummary[]>;
  getUserProfile(userId: string): Promise<AuthUser | null>;

  getAmbulanceByVehicleNumber(vehicleNumber: string): Promise<{ id: string } | null>;
  getAmbulanceByUserId(userId: string): Promise<AmbulanceRecord | null>;
  getAmbulanceById(id: string): Promise<AmbulanceRecord | null>;
  createAmbulanceRegistration(params: {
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
  }): Promise<void>;
  listAmbulances(statusFilter?: AccountStatus): Promise<AmbulanceRegistration[]>;
  getAmbulanceDocument(
    id: string
  ): Promise<{ originalName: string; mimeType: string; buffer: Buffer } | null>;
  approveAmbulance(id: string, reviewerUserId: string): Promise<void>;
  rejectAmbulance(id: string, reviewerUserId: string, reason: string): Promise<void>;
  toggleAmbulanceActive(id: string, nextActive: boolean): Promise<void>;
  getAdminStats(): Promise<AdminDashboardStats>;

  listHospitals(): Promise<Hospital[]>;
  getHospitalById(id: string): Promise<Hospital | null>;
  listJunctions(): Promise<Junction[]>;
  getJunctionById(id: string): Promise<Junction | null>;
  getJunctionWithDevice(junctionId: string): Promise<JunctionDeviceInfo | null>;
  updateJunctionAlertState(params: {
    junctionId: string;
    alertStatus: 'approaching' | 'queued';
    signalPhase: JunctionSignalPhase;
    journeyId: string;
    direction: string;
    updatedAt: string;
  }): Promise<void>;
  clearJunctionState(junctionId: string, updatedAt: string): Promise<void>;

  getActiveJourneyForAmbulance(
    ambulanceId: string
  ): Promise<{ id: string; journeyCode: string } | null>;
  getJourneyByCode(journeyCode: string): Promise<{ id: string } | null>;
  createEmergencyJourney(params: {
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
  }): Promise<EmergencyJourney>;
  getJourneyById(id: string): Promise<EmergencyJourney | null>;
  listJourneys(filter?: {
    ambulanceId?: string;
    status?: 'active' | 'completed' | 'cancelled';
    search?: string;
  }): Promise<EmergencyJourney[]>;
  getJourneyAlerts(journeyId: string): Promise<JourneyJunctionAlert[]>;
  markJunctionAlertCleared(alertId: string, clearedAt: string): Promise<void>;
  markJunctionAlertApproaching(alertId: string, alertedAt: string): Promise<void>;
  acknowledgeJourneyAlert(
    junctionId: string,
    journeyCode: string,
    acknowledgedAt: string
  ): Promise<void>;
  completeEmergencyJourney(
    journeyId: string,
    endedAt: string
  ): Promise<{ clearedJunctionIds: string[] }>;

  listIotDevices(): Promise<IotDevice[]>;
  getIotDeviceByDeviceId(deviceId: string): Promise<IotDeviceAuthRow | null>;
  provisionDeviceToken(deviceId: string, tokenHash: string): Promise<void>;
  setDeviceSimulated(deviceId: string): Promise<void>;
  recordDeviceHeartbeat(
    deviceId: string,
    junctionId: string,
    firmwareVersion?: string
  ): Promise<void>;
  insertIotEventLog(params: {
    id: string;
    deviceId: string;
    junctionCode: string;
    journeyCode: string | null;
    eventType: string;
    payloadJson: string;
    deliveryMode: 'simulated' | 'hardware_http';
    createdAt: string;
  }): Promise<void>;
  listIotEventLogs(limit: number): Promise<IotEventLog[]>;
  getDevicePollState(junctionId: string): Promise<DevicePollState>;

  insertSeedAmbulanceDirect(params: {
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
  }): Promise<void>;
  insertSeedHistoricalJourney(params: {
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
  }): Promise<void>;
}
