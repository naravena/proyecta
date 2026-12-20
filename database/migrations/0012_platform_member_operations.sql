CREATE TABLE platform_member_creations (
 id TEXT PRIMARY KEY NOT NULL,
 workspace_id TEXT NOT NULL REFERENCES workspaces(id),
 user_id TEXT NOT NULL REFERENCES users(id),
 request_hash TEXT NOT NULL CHECK(length(request_hash)=64)
) STRICT;
