# Case workflow

The state machine lives in `app/src/shared/machine.ts`. The server enforces it (`cases/engine.ts`); the pages only read which actions are currently allowed.

```mermaid
stateDiagram-v2
  [*] --> NEW: resident reports
  NEW --> TRIAGED: triage (rules or agent)
  TRIAGED --> AWAITING_ASSIGNMENT: route (automatic, or a manager after review)
  TRIAGED --> ESCALATED: possible emergency
  AWAITING_ASSIGNMENT --> AWAITING_VENDOR: offer to an approved vendor
  AWAITING_VENDOR --> AWAITING_ASSIGNMENT: declined, expired or withdrawn
  AWAITING_VENDOR --> AWAITING_APPROVAL: accepted, over the threshold or inspection first
  AWAITING_VENDOR --> SCHEDULING: accepted, approved by policy
  AWAITING_APPROVAL --> SCHEDULING: manager approves
  AWAITING_APPROVAL --> AWAITING_ASSIGNMENT: manager rejects
  SCHEDULING --> SCHEDULED: everyone required agreed, no clash
  SCHEDULED --> SCHEDULING: visit cancelled
  SCHEDULED --> IN_PROGRESS: contractor starts
  IN_PROGRESS --> AWAITING_VERIFICATION: contractor reports complete
  AWAITING_VERIFICATION --> RESOLVED: resident confirms (or manager after the waiting period)
  AWAITING_VERIFICATION --> REOPENED: resident says not fixed
  RESOLVED --> REOPENED: reopened
  REOPENED --> AWAITING_VENDOR: assign again
  ESCALATED --> AWAITING_ASSIGNMENT: manager resumes
  ESCALATED --> AWAITING_VERIFICATION: handled outside Relay
  TRIAGED --> AWAITING_VERIFICATION: handled directly (lockout, noise)
  AWAITING_ASSIGNMENT --> AWAITING_VERIFICATION: handled directly (noise)
  RESOLVED --> [*]
  CANCELLED --> [*]
```

Most open states can also move to `ESCALATED` (a manager or the coordinator) and to `CANCELLED` (the resident or a manager); a cancel releases any vendor offer or visit.

## Who holds the case

| Status | Holder | Next action |
| --- | --- | --- |
| NEW | Relay | Triage the report |
| TRIAGED | Manager | Review the report and route it |
| AWAITING_ASSIGNMENT | Manager | Assign an approved vendor. For a noise case: handle it directly. With no approved vendor for the trade: review the businesses vendor discovery found, or add a vendor |
| AWAITING_VENDOR | Contractor | Respond to the job offer (deadline set by the property) |
| AWAITING_APPROVAL | Manager | Approve or reject the estimate |
| SCHEDULING | Resident when there are times to choose, otherwise contractor | Choose a visit time / propose visit times |
| SCHEDULED | Contractor | Carry out the visit |
| IN_PROGRESS | Contractor | Finish the work and report back |
| AWAITING_VERIFICATION | Resident | Confirm whether the problem is fixed |
| ESCALATED | Manager | Handle the escalation |
| REOPENED | Manager | Review and assign a vendor again |
| RESOLVED, CANCELLED | No one | |

## Categories and who handles them

| Category | Path |
| --- | --- |
| Plumbing, appliance, heating and cooling, electrical | A vendor approved at the property for the trade. If there is none, vendor discovery ([fiber.md](fiber.md)) |
| Locks and access | A broken lock or fob goes to a vendor (a locksmith). A lockout goes to a person: staff verify identity and let the resident in (handled directly). Codes are never shared. Someone at risk inside means an emergency |
| Elevator | An elevator vendor. One that stopped between floors goes to a person first (whether to take it out of service). Someone trapped means an emergency. Someone with limited mobility depending on it goes to a person |
| Noise or a neighbour | The manager handles it directly; no vendor can be offered it. Sounds of violence mean an emergency (call 911) |
| Something else | A person classifies and routes it |

## Approvals and scheduling

- A contractor accepts with either a fixed estimate or "inspection first" (optionally with a fee), plus one to five visit windows.
- A fixed estimate at or below the property's approval threshold is approved by policy and recorded as such. A higher estimate, or any inspection-first response, waits for a manager, who approves a maximum (not below the estimate) or rejects it. A rejection releases the vendor and returns the case to assignment.
- **Picking a window while the approval is pending.** The resident can do this. The visit is confirmed only when both
  conditions hold: the spending is settled and the resident has chosen.
- **The check at confirmation.** Under a lock on the unit and on the vendor, Relay re-checks that neither already has
  a confirmed visit at an overlapping time. On a clash the window is marked unavailable and the contractor is asked
  for new times.
- **A late approval.** If the window the resident chose has already started, approving the spending does not confirm
  it. The window is marked unavailable, and the resident is told and asked to choose again. The same happens when
  another booking took the time while the estimate waited.
- **Retries.** Proposing times that are already on offer adds nothing, so a retried request does not duplicate
  windows or notifications.
- A contractor's final cost above the approved maximum is flagged to managers.
- Mid-job, a contractor can ask for more money (an amount and the reason). The case does not move. The manager approves (the maximum rises by that amount) or declines. Nothing above the approved maximum is authorised meanwhile, and the AI can summarise the request but never decide it.

## Verification and closing

Completing work only hands the case to the resident; it never resolves it. The resident answers "Yes, resolved" or "No, still having problems" (reopened, and the manager is told). The minute sweep reminds them on the property's schedule, at most `maxReminders` times ([notifications.md](notifications.md)). A manager may close a case as unverified only after the property's waiting period, and the history records that it was closed without confirmation.

## History

Every transition and every meaningful action writes a `CaseEvent` with the actor's role and name, the time, the status change and a plain message. The audience controls who sees it:

- **EVERYONE:** the resident, the manager and the vendor on the job.
- **MANAGEMENT:** for example the policy reasons and AI proposals.
- **VENDOR:** managers and that vendor.

Nothing is ever updated or deleted in this history.
