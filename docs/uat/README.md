# Manual UAT programmes

These programmes are **templates only**. No test has been executed by a real user and no result has been recorded. Actual results, evidence, pass/fail, severity and resolution fields must be completed by the tester during a controlled UAT session.

- [Homeowner UAT](homeowner.md)
- [Contractor UAT](contractor.md)
- [Admin UAT](admin.md)
- [Blank evidence register](evidence-register.md)

## Rules for execution

1. Use an isolated staging environment with synthetic accounts and synthetic project data only.
2. Do not use real customer records, real UPI references, real identity proofs or live payments.
3. Record the actual observed behaviour immediately; do not copy the expected result into the actual result.
4. Attach evidence references only if evidence was actually captured.
5. Leave `Status` as `NOT EXECUTED` until the test is performed.
6. Any critical or high defect blocks launch until fixed and retested.
7. These programmes do not validate commercial fee acceptance, tax/CA requirements or legal conclusions. Those require separate professional review.
