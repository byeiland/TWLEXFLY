PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS request_counters (
  year INTEGER PRIMARY KEY,
  last_value INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS travel_requests (
  id TEXT PRIMARY KEY,
  request_ref TEXT NOT NULL UNIQUE,
  branch_id INTEGER NOT NULL REFERENCES branches(id),
  customer_id INTEGER REFERENCES customers(id),
  status TEXT NOT NULL DEFAULT 'New Request' CHECK(status IN ('New Request','Under Review','AI Itinerary Ready','Employee Review','Revision Required','Preliminary Booking Request','Awaiting Client Approval','Ready for Delivery','Completed','Cancelled')),
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  nationality TEXT NOT NULL,
  destination_country TEXT NOT NULL,
  cities_json TEXT NOT NULL,
  arrival_date TEXT NOT NULL,
  departure_date TEXT NOT NULL,
  traveler_count INTEGER NOT NULL CHECK(traveler_count > 0 AND traveler_count <= 20),
  budget_amount REAL,
  budget_currency TEXT NOT NULL DEFAULT 'EUR',
  purpose TEXT NOT NULL,
  notes TEXT,
  tracking_code_hash TEXT NOT NULL,
  assigned_to_user_id INTEGER REFERENCES users(id),
  created_by_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_travel_requests_branch_status ON travel_requests(branch_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_travel_requests_ref ON travel_requests(request_ref);

CREATE TABLE IF NOT EXISTS travelers (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  nationality TEXT NOT NULL,
  date_of_birth TEXT NOT NULL,
  passport_number_cipher TEXT NOT NULL,
  passport_country TEXT NOT NULL,
  passport_expiry TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_travelers_request ON travelers(request_id);

CREATE TABLE IF NOT EXISTS itinerary_versions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  version_no INTEGER NOT NULL,
  source TEXT NOT NULL CHECK(source IN ('ai','employee')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','awaiting_employee_review','revision_required','approved','rejected','superseded')),
  model TEXT,
  data_json TEXT NOT NULL,
  created_by_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(request_id,version_no)
);
CREATE INDEX IF NOT EXISTS idx_itinerary_versions_request ON itinerary_versions(request_id,version_no DESC);

CREATE TABLE IF NOT EXISTS itinerary_days (
  id TEXT PRIMARY KEY,
  itinerary_version_id TEXT NOT NULL REFERENCES itinerary_versions(id) ON DELETE CASCADE,
  day_no INTEGER NOT NULL,
  date TEXT NOT NULL,
  city TEXT NOT NULL,
  overnight_city TEXT,
  accommodation_note TEXT,
  transport_to_next TEXT,
  activities_json TEXT NOT NULL,
  UNIQUE(itinerary_version_id,day_no)
);

CREATE TABLE IF NOT EXISTS booking_requests (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  booking_type TEXT NOT NULL CHECK(booking_type IN ('flight','hotel')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','preliminary_request','awaiting_client_approval','client_approved','confirmed','cancelled')),
  provider_name TEXT,
  provider_reference TEXT,
  client_approved_at TEXT,
  confirmed_at TEXT,
  confirmation_source TEXT,
  created_by_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_booking_requests_request ON booking_requests(request_id,booking_type,status);

CREATE TABLE IF NOT EXISTS booking_details (
  id TEXT PRIMARY KEY,
  booking_request_id TEXT NOT NULL UNIQUE REFERENCES booking_requests(id) ON DELETE CASCADE,
  details_json TEXT NOT NULL,
  external_booking_reference TEXT,
  provider_confirmed INTEGER NOT NULL DEFAULT 0 CHECK(provider_confirmed IN (0,1)),
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS keyflight_transactions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  booking_request_id TEXT REFERENCES booking_requests(id),
  operation TEXT NOT NULL CHECK(operation IN ('decode_pnr','make_ticket')),
  status TEXT NOT NULL CHECK(status IN ('success','error')),
  request_summary_json TEXT,
  response_json TEXT,
  provider_reference TEXT,
  error_code TEXT,
  error_message TEXT,
  created_by_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_keyflight_request ON keyflight_transactions(request_id,created_at DESC);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  itinerary_version_id TEXT REFERENCES itinerary_versions(id),
  document_type TEXT NOT NULL CHECK(document_type IN ('client_upload','provider_confirmation','itinerary_pdf','itinerary_docx','keyflight_ticket_pdf')),
  provenance TEXT NOT NULL CHECK(provenance IN ('client_uploaded','provider_confirmed','twlex_generated','keyflight_generated')),
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  storage_name TEXT NOT NULL UNIQUE,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  external_url TEXT,
  is_final INTEGER NOT NULL DEFAULT 0 CHECK(is_final IN (0,1)),
  uploaded_by_user_id INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_documents_request ON documents(request_id,created_at DESC);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  itinerary_version_id TEXT REFERENCES itinerary_versions(id),
  reviewer_user_id INTEGER NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('approved','rejected','revision_required')),
  note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_reviews_request ON reviews(request_id,created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES travel_requests(id) ON DELETE CASCADE,
  audience TEXT NOT NULL CHECK(audience IN ('staff','client')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  request_id TEXT REFERENCES travel_requests(id) ON DELETE SET NULL,
  actor_user_id INTEGER REFERENCES users(id),
  actor_type TEXT NOT NULL CHECK(actor_type IN ('admin','employee','client','system')),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_audit_request ON audit_logs(request_id,created_at DESC);

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO schema_migrations(version) VALUES('001_travel_requests');
