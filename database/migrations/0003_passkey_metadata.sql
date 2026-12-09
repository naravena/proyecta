-- Preserve verified authenticator backup metadata; no credentials or seed data.
ALTER TABLE passkeys ADD COLUMN device_type TEXT NOT NULL DEFAULT 'singleDevice'
  CHECK(device_type IN ('singleDevice','multiDevice'));
-- statement-breakpoint
ALTER TABLE passkeys ADD COLUMN backed_up INTEGER NOT NULL DEFAULT 0 CHECK(backed_up IN (0,1));
-- statement-breakpoint
-- A member can link another device without creating another identity or using a PIN.
ALTER TABLE invitations ADD COLUMN target_user_id TEXT REFERENCES users(id);
