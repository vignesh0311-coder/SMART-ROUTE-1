-- SmartRoute PostgreSQL / Supabase Schema
-- Run this entire script once in the Supabase SQL Editor before deploying to Vercel.

create table if not exists public.users (
  id text primary key,
  email text not null unique,
  password_hash text not null,
  name text not null,
  role text not null check (role in ('super_admin', 'office_team', 'ambulance_operator')),
  phone text,
  is_active integer not null default 1,
  created_at timestamptz not null default now()
);

create table if not exists public.ambulances (
  id text primary key,
  user_id text not null unique references public.users(id) on delete cascade,
  vehicle_number text not null unique,
  service_name text not null,
  operating_area text not null,
  driver_name text not null,
  contact_number text not null,
  document_path text,
  document_original_name text,
  document_mime text,
  document_data text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  is_active integer not null default 1,
  reviewed_by text references public.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.hospitals (
  id text primary key,
  name text not null,
  address text not null,
  area text not null,
  lat double precision not null,
  lng double precision not null,
  emergency_phone text not null,
  is_demo integer not null default 1
);

create table if not exists public.junctions (
  id text primary key,
  code text not null unique,
  name text not null,
  area text not null,
  road_corridor text not null,
  lat double precision not null,
  lng double precision not null,
  connection_mode text not null default 'simulated' check (connection_mode in ('simulated', 'hardware')),
  signal_phase text not null default 'NORMAL_CYCLE',
  normal_phase text not null default 'FIXED_TWO_PHASE_60S',
  alert_status text not null default 'none' check (alert_status in ('none', 'queued', 'approaching', 'cleared')),
  active_journey_id text,
  active_direction text,
  last_update_at timestamptz not null default now(),
  is_demo integer not null default 1
);

create table if not exists public.iot_devices (
  id text primary key,
  device_id text not null unique,
  junction_id text not null unique references public.junctions(id) on delete cascade,
  token_hash text not null,
  connection_mode text not null default 'simulated' check (connection_mode in ('simulated', 'hardware')),
  status text not null default 'simulated' check (status in ('online', 'offline', 'simulated')),
  firmware_version text not null default 'esp32-sr-1.0.0',
  last_heartbeat_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.emergency_journeys (
  id text primary key,
  journey_code text not null unique,
  ambulance_id text not null references public.ambulances(id),
  start_lat double precision not null,
  start_lng double precision not null,
  start_label text not null,
  hospital_id text not null references public.hospitals(id),
  distance_km double precision not null,
  estimated_minutes integer not null,
  route_source text not null,
  route_coordinates_json text not null,
  status text not null default 'active' check (status in ('active', 'completed', 'cancelled')),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create table if not exists public.journey_junction_alerts (
  id text primary key,
  journey_id text not null references public.emergency_journeys(id) on delete cascade,
  junction_id text not null references public.junctions(id),
  sequence_order integer not null,
  direction text not null,
  status text not null default 'queued' check (status in ('queued', 'approaching', 'cleared', 'cancelled')),
  delivery_mode text not null default 'simulated' check (delivery_mode in ('simulated', 'hardware_http')),
  safety_interlock_summary text not null,
  alerted_at timestamptz,
  acknowledged_at timestamptz,
  cleared_at timestamptz
);

create table if not exists public.iot_event_logs (
  id text primary key,
  device_id text not null,
  junction_code text not null,
  journey_code text,
  event_type text not null,
  payload_json text not null,
  delivery_mode text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id text primary key,
  actor_user_id text references public.users(id),
  actor_email text not null,
  actor_role text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  details text not null,
  created_at timestamptz not null default now()
);

-- Enable Row Level Security (Backend accesses tables with SUPABASE_SERVICE_ROLE_KEY)
alter table public.users enable row level security;
alter table public.ambulances enable row level security;
alter table public.hospitals enable row level security;
alter table public.junctions enable row level security;
alter table public.emergency_journeys enable row level security;
alter table public.journey_junction_alerts enable row level security;
alter table public.audit_logs enable row level security;
alter table public.iot_devices enable row level security;
alter table public.iot_event_logs enable row level security;
