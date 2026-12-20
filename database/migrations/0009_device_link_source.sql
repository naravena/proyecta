-- Bind new links to the session that issued them. Existing links keep their original expiry.
ALTER TABLE invitations ADD COLUMN source_session_hash TEXT REFERENCES sessions(token_hash);
