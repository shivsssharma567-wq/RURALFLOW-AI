# Security Specification & Payload-First TDD

## 1. Data Invariants
1. A user document (`/users/{uid}`) and its isolated PII (`/users/{uid}/private/info`) can only be read or written by that authenticated, email-verified user (`request.auth.uid == uid`) or a platform admin.
2. Users cannot self-assign elevated platform admin privileges or overwrite another user's business membership.
3. Every subcollection under `/businesses/{businessId}/...` (orders, vehicles, drivers, customers, villages, routes, stops, settings, notifications, support_requests) enforces the Master Gate: the caller MUST be an active member in `/businesses/{businessId}/members/$(request.auth.uid)`.
4. Role-based updates enforce Tiered Identity Logic: only `owner` or `dispatcher` can create/delete routes, vehicles, drivers, or edit business cost settings; `driver` members can only update delivery status/proof fields on orders and their own GPS location.
5. Delivered orders reach terminal state (`status == 'delivered'`) and cannot be modified by non-owners/non-admins once delivered.
6. All `createdAt` and `updatedAt` timestamps must match `request.time`, and all string fields enforce explicit `.size()` bounds to prevent resource poisoning.

## 2. The "Dirty Dozen" Attack Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated read on orders**: `GET /businesses/biz_1/orders` with `auth = null`.
2. **Unverified email write**: `CREATE /businesses/biz_1` with `auth.token.email_verified = false`.
3. **Cross-tenant read**: `GET /businesses/biz_1/orders/ord_1` by authenticated user who is NOT in `/businesses/biz_1/members`.
4. **Shadow field injection**: `CREATE /businesses/biz_1/orders/ord_1` with extra ghost field `isVerified: true`.
5. **Owner spoofing**: `CREATE /businesses/biz_2` with `owner_id = "other_uid"`.
6. **Self-promotion in member role**: `UPDATE /businesses/biz_1/members/uid_staff` by `staff` changing `role` from `"staff"` to `"owner"`.
7. **Driver deleting an order**: `DELETE /businesses/biz_1/orders/ord_1` by a `driver` member.
8. **1MB string poisoning in ID or village**: `CREATE /businesses/biz_1/orders/ord_1` with 2000-char `village` or invalid document ID `ord!@#`.
9. **Spoofed timestamp**: `CREATE /businesses/biz_1/orders/ord_1` with client-forged `createdAt` not equal to `request.time`.
10. **PII cross-user read**: `GET /users/victim_uid/private/info` by `attacker_uid`.
11. **Terminal state tampering**: `UPDATE /businesses/biz_1/orders/ord_delivered` by `driver` changing `status` back to `'pending'`.
12. **Non-admin pricing overwrite**: `UPDATE /platform_config/pricing` by a normal business user.
