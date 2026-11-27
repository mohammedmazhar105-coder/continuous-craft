# On-call and ownership matrix — template

**Status:** NOT ASSIGNED. No contact has been supplied or validated. This is a launch blocker until every row is completed and tested.

| Role | Responsible person | Primary contact | Backup contact | Authority | Last drill |
|---|---|---|---|---|---|
| Technical on-call | NOT ASSIGNED | NOT ASSIGNED | NOT ASSIGNED | Initial containment | NOT EXECUTED |
| Database owner | NOT ASSIGNED | NOT ASSIGNED | NOT ASSIGNED | Restore approval | NOT EXECUTED |
| Security reviewer | NOT ASSIGNED | NOT ASSIGNED | NOT ASSIGNED | Severity classification | NOT EXECUTED |
| Legal/privacy contact | NOT ASSIGNED | NOT ASSIGNED | NOT ASSIGNED | Breach notification decision | NOT EXECUTED |
| Product owner | NOT ASSIGNED | NOT ASSIGNED | NOT ASSIGNED | Launch/rollback decision | NOT EXECUTED |
| Infrastructure owner | NOT ASSIGNED | NOT ASSIGNED | NOT ASSIGNED | Proxy/TLS/secret changes | NOT EXECUTED |

## Rules

- Contacts must be reachable through an approved channel that does not expose private user data.
- At least one backup contact must be named for every role.
- The alert route must be tested end to end, not just documented.
- Any critical/high security or privacy exposure is SEV-1 and blocks launch.
