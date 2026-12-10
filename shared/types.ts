export type UserRole = 'super_admin' | 'office_team' | 'ambulance_operator';

export type AccountStatus = 'pending' | 'approved' | 'rejected';

export type JunctionSignalPhase =
  | 'NORMAL_CYCLE'
  | 'CLEARANCE_AMBER'
  | 'ALL_RED_INTERLOCK'
  | 'PEDESTRIAN_CLEARANCE'
  | 'PREEMPT_CORRIDOR_ADVISORY'
  | 'FAIL_SAFE_FIXED';

export type JunctionAlertState = 'none' | 'queued' | 'approaching' | 'cleared';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone: string | null;
  isActive: boolean;
  ambulanceId?: string | null;
  ambulanceStatus?: AccountStatus | null;
  vehicleNumber?: string | null;
  rejectionReason?: string | null;
}

export interface AmbulanceRegistration {
  id: string;
  userId: string;
  vehicleNumber: string;
  serviceName: string;
  operatingArea: string;
  driverName: string;
  contactNumber: string;
  email: string;
  documentOriginalName: string | null;
  hasDocument: boolean;
  status: AccountStatus;
  rejectionReason: string | null;
  isActive: boolean;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface Hospital {
  id: string;
  name: string;
  address: string;
  area: string;
  lat: number;
  lng: number;
  emergencyPhone: string;
  isDemo: boolean;
}

export interface Junction {
  id: string;
  code: string;
  name: string;
  area: string;
  roadCorridor: string;
  lat: number;
  lng: number;
  connectionMode: 'simulated' | 'hardware';
  deviceId: string | null;
  deviceStatus: 'simulated' | 'online' | 'offline';
  lastHeartbeatAt: string | null;
  signalPhase: JunctionSignalPhase;
  normalPhase: string;
  alertStatus: JunctionAlertState;
  activeJourneyId: string | null;
  activeJourneyCode: string | null;
  activeVehicleNumber: string | null;
  activeDirection: string | null;
  lastUpdateAt: string;
  isDemo: boolean;
}

export interface MatchedRouteJunction {
  junctionId: string;
  code: string;
  name: string;
  lat: number;
  lng: number;
  sequenceOrder: number;
  distanceFromRouteM: number;
  distanceFromStartKm: number;
  direction: string;
  connectionMode: 'simulated' | 'hardware';
}

export interface RouteCalculationResult {
  startLat: number;
  startLng: number;
  startLabel: string;
  hospitalId: string;
  hospitalName: string;
  hospitalLat: number;
  hospitalLng: number;
  distanceKm: number;
  estimatedMinutes: number;
  routeSource: 'osrm' | 'corridor_fallback';
  coordinates: [number, number][];
  matchedJunctions: MatchedRouteJunction[];
}

export interface JourneyJunctionAlert {
  id: string;
  journeyId: string;
  junctionId: string;
  junctionCode: string;
  junctionName: string;
  lat: number;
  lng: number;
  sequenceOrder: number;
  direction: string;
  status: 'queued' | 'approaching' | 'cleared' | 'cancelled';
  deliveryMode: 'simulated' | 'hardware_http';
  safetyInterlockSummary: string;
  alertedAt: string | null;
  acknowledgedAt: string | null;
  clearedAt: string | null;
}

export interface EmergencyJourney {
  id: string;
  journeyCode: string;
  ambulanceId: string;
  vehicleNumber: string;
  serviceName: string;
  operatorName: string;
  startLat: number;
  startLng: number;
  startLabel: string;
  hospitalId: string;
  hospitalName: string;
  hospitalLat: number;
  hospitalLng: number;
  distanceKm: number;
  estimatedMinutes: number;
  routeSource: 'osrm' | 'corridor_fallback';
  routeCoordinates: [number, number][];
  status: 'active' | 'completed' | 'cancelled';
  startedAt: string;
  endedAt: string | null;
  junctionsNotifiedCount: number;
  junctionAlerts: JourneyJunctionAlert[];
}

export interface AuditLogEntry {
  id: string;
  actorUserId: string | null;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  details: string;
  createdAt: string;
}

export interface IotDevice {
  id: string;
  deviceId: string;
  junctionId: string;
  junctionCode: string;
  junctionName: string;
  connectionMode: 'simulated' | 'hardware';
  status: 'online' | 'offline' | 'simulated';
  firmwareVersion: string;
  lastHeartbeatAt: string | null;
  createdAt: string;
}

export interface IotEventLog {
  id: string;
  deviceId: string;
  junctionCode: string;
  journeyCode: string | null;
  eventType: string;
  payloadJson: string;
  deliveryMode: 'simulated' | 'hardware_http';
  createdAt: string;
}

export interface AdminDashboardStats {
  totalAmbulances: number;
  pendingRegistrations: number;
  approvedAmbulances: number;
  rejectedRegistrations: number;
  activeEmergencies: number;
  completedEmergencies: number;
}
