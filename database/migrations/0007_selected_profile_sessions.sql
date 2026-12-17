-- Sessions created by selecting an unverified profile must not inherit future privileges.
CREATE TABLE selected_profile_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE
) STRICT;
