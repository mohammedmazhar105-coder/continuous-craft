# Deploy and rollback rehearsal evidence — blank

**Status:** NOT EXECUTED. No deployment target, provider command or release approval exists. This checklist is not evidence of a rehearsal.

| Field | Value |
|---|---|
| Rehearsal ID | ______ |
| Date / time | ______ |
| Environment | ______ (must not be production data) |
| Approver | ______ |
| Operator | ______ |
| Release / artifact hash | ______ |
| Previous artifact hash | ______ |

## Pre-rehearsal checks

- [ ] Exact source commit/tag or file manifest recorded
- [ ] Pre-release encrypted backup created and hash recorded
- [ ] Isolated restore of the backup passed
- [ ] Upload directories backed up and hash manifest recorded
- [ ] Secret store variables verified without printing values
- [ ] TLS/proxy/static-serving configuration reviewed
- [ ] Monitoring alerts and on-call contacts verified
- [ ] Rollback command supplied and approved

## Deploy rehearsal

| Step | Observed result | Evidence | Outcome |
|---|---|---|---|
| Static client artifact deployed | ______ | ______ | NOT EXECUTED |
| Server artifact deployed with injected secrets | ______ | ______ | NOT EXECUTED |
| `prisma migrate deploy` completed | ______ | ______ | NOT EXECUTED |
| Health and CSRF smoke checks passed | ______ | ______ | NOT EXECUTED |
| Role-login and public-profile smoke checks passed | ______ | ______ | NOT EXECUTED |
| Private proof URL not publicly reachable | ______ | ______ | NOT EXECUTED |
| Observation window completed | ______ | ______ | NOT EXECUTED |

## Rollback rehearsal

| Step | Observed result | Evidence | Outcome |
|---|---|---|---|
| Rollback decision recorded | ______ | ______ | NOT EXECUTED |
| Previous client artifact restored | ______ | ______ | NOT EXECUTED |
| Previous server artifact restored | ______ | ______ | NOT EXECUTED |
| Database rollback handled conservatively in isolation | ______ | ______ | NOT EXECUTED |
| Smoke checks passed after rollback | ______ | ______ | NOT EXECUTED |
| Logs and failed artifacts preserved | ______ | ______ | NOT EXECUTED |

## Outcome

- Deploy rehearsal result: ______
- Rollback rehearsal result: ______
- Critical/high defects: ______
- Launch recommendation from rehearsal: ______
