# Staff position transfer and succession: design only (not built)

Status: **design for a later, separately approved stage** (recruitment brief §11). Nothing in this document is implemented. No resignation, account deletion, credential transfer or automatic termination exists or is planned in the recruitment system.

## Principle

A position transfer is a recruitment for an existing position. It is never a hand-over of an account. The outgoing employee keeps their own account until a separate, authorised process changes it. The incoming person gets their own account through the existing staff invitation.

## How the current recruitment system already supports it

| Requirement (brief §11) | Already provided by the recruitment system |
|---|---|
| The replacement submits an independent application | Applicant records, applications and email-link sessions belong to the applicant; nothing can be submitted on someone else's behalf. |
| Completes the relevant assessment | Each vacancy has its own versioned assessment; the replacement takes the same assessment as any other candidate. |
| Passes the required interview | Interviews, panels and evaluations, with stage history. |
| Approved by the appropriate authority | Hiring decisions: a manager recommends; only the Owner approves (authenticator code). |
| Receives a new account and role through the existing onboarding | Approval issues the existing staff invitation; no account exists until the person accepts it. |
| Never transfer credentials, sessions, tokens or account ownership | Accounts and sessions are never copied or reassigned anywhere in recruitment; applicants are not users. |
| No automatic termination | No recruitment code changes any existing user. |

## What a future stage would add (proposal)

1. **A "succession" vacancy.** A vacancy could carry an optional `succession_for_user_id`, set only by the Owner, naming the position holder whose role is being filled. It would be visible to the recruitment team only.
2. **Nomination as a record, not an action.** An existing employee could nominate a candidate. The nomination is stored as a note-like record and the candidate is sent the public vacancy link. The nominee still applies independently. A nomination gives no scoring advantage and is shown to reviewers as a nomination.
3. **A separate, Owner-approved transition record.** After the replacement accepts their invitation, a transition record would capture the agreed hand-over date and the outgoing person's future status (remains, changes role, or leaves). Any change to the outgoing person's account would go through the existing Owner-controlled user management, with its own audit entries. It would never be automatic.
4. **Audit.** Each step (nomination, vacancy link, hiring decision, transition record, account change) would be a separate audited event.

## Explicitly out of scope until separately approved

- Resignation workflows.
- Account deletion or deactivation triggered by recruitment.
- Transfer of any credential, session, token, mailbox or personal data from one person to another.
