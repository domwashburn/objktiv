-- On the isolated beta database, run as the schema owner after postgres.sql.
-- Provision objectify_runtime as a login with no role memberships or ownership.
BEGIN;
GRANT USAGE ON SCHEMA public TO objectify_runtime;
GRANT SELECT, INSERT ON identities TO objectify_runtime;
GRANT SELECT, INSERT, UPDATE ON projects, accounts TO objectify_runtime;
GRANT SELECT, INSERT, DELETE ON sessions, suspensions, admin_events, beta_invites,
  beta_history, edits, oauth_pending TO objectify_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON members, versions, challenges, rate_limits,
  presence, local_counts, location_opens TO objectify_runtime;
COMMIT;
