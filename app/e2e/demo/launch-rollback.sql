-- Prepares the launch demo (capture-launch.mjs) on a restored copy of the local database taken right after the user's
-- own microphone test, which filed RLY-1485. It rolls RLY-1485 back to the moment it was filed: the call, its
-- transcript, the report and Relay's triage (everything the call itself produced) are kept exactly as they were.
-- Removed: what happened afterwards during that test, so the demo can continue the case on camera. That was the
-- coordinator's first review, which made the contradictory escalation suggestion fixed in 0784116, plus an offer
-- the user made and then withdrew while exploring. The untouched record is in docs/evidence/voice-mic-test-RLY-1485.json.
-- Never run this on data you want to keep.
BEGIN;
CREATE TEMP TABLE demo_case AS SELECT id FROM "Case" WHERE number = 1485;
-- The report's own events: REPORTED, TRIAGE, ROUTE and MANAGERS_NOTIFIED (all written in the filing transaction).
CREATE TEMP TABLE demo_keep AS
  SELECT e.id FROM "CaseEvent" e, "Case" c
  WHERE e."caseId" = c.id AND c.number = 1485 AND e."createdAt" <= c."createdAt" + interval '5 seconds';
DELETE FROM "CaseEvent" WHERE "caseId" IN (SELECT id FROM demo_case) AND id NOT IN (SELECT id FROM demo_keep);
DELETE FROM "AgentProposal" WHERE "caseId" IN (SELECT id FROM demo_case);
DELETE FROM "AgentRun" WHERE "caseId" IN (SELECT id FROM demo_case) AND kind = 'COORDINATOR';
DELETE FROM "VendorAssignment" WHERE "caseId" IN (SELECT id FROM demo_case);
DELETE FROM "Notification" WHERE "caseId" IN (SELECT id FROM demo_case) AND "createdAt" > (SELECT "createdAt" + interval '5 seconds' FROM "Case" WHERE number = 1485);
-- As at filing: waiting on the manager for a vendor, and flagged for Relay AI's first review (the minute sweep queues it).
UPDATE "Case" SET
  status = 'AWAITING_ASSIGNMENT', holder = 'MANAGER', "nextAction" = 'Assign an approved vendor', "nextActionDueAt" = NULL,
  "aiAssessment" = NULL, "aiAssessedAt" = NULL,
  "agentPendingSince" = now(), "agentPendingTrigger" = 'READY_FOR_VENDOR',
  "agentPendingEventId" = (SELECT max(id) FROM "CaseEvent" WHERE "caseId" IN (SELECT id FROM demo_case) AND type = 'ROUTE')
WHERE number = 1485;
-- The demo follows RLY-1485 only. Earlier test data in this copy goes; `scripts/demo-data.ts --no-reset` then adds the
-- usual background cases through the API, so the dashboards look like a working week.
DELETE FROM "Case" WHERE number <> 1485;
DELETE FROM "IntakeConversation" WHERE "caseId" IS NULL;
DELETE FROM "Notification" WHERE "caseId" IS DISTINCT FROM (SELECT id FROM "Case" WHERE number = 1485);
-- Background jobs still queued in the copy belong to the data just removed. The minute sweep queues RLY-1485's review
-- again from agentPendingSince.
DELETE FROM pgboss.job WHERE state IN ('created', 'retry', 'active') AND name IN ('coordinatorJob', 'intakeTurnJob', 'vendorDiscoveryJob');
SELECT number, status, holder, (SELECT count(*) FROM "CaseEvent" WHERE "caseId" = c.id) AS events FROM "Case" c WHERE number = 1485;
COMMIT;
