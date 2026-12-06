# Security Specification — BOQ Ownership, Passcode Gate, Access Keys & Device Blocking

## 1. Data Invariants
1. Global default-deny (`match /{document=**} { allow read, write: if false; }`) blocks all undeclared paths.
2. Only `/app_config/access_control` is readable via single-doc `get`; `list` on `/app_config` is strictly denied.
3. Only the verified owner (`request.auth.token.email.lower() == 'mohamad.awad.2018@gmail.com'` AND `request.auth.token.email_verified == true`) can create or update `/app_config/access_control`, enforcing exact key allowlists, strict types, string length caps, `updatedBy == request.auth.uid`, and `updatedAt == request.time`.
4. `/owner_access_keys/{keyId}` isolates all user labels exclusively to `isOwnerAdmin()`, and atomically enforces matching `/access_passes/{passLookupId}` creation/deletion via `existsAfter()`.
5. `/access_passes/{passLookupId}` stores zero PII and zero plaintext passwords, forbids `list`, validates strict 32-hex lookup IDs, and restricts writes/deletes to `isOwnerAdmin()`.
6. `/devices/{deviceId}` and `/user_accounts/{accountId}` enforce strict IDs (`^dev_[a-f0-9]{16}$` and `^usr_[a-f0-9]{24}$`), restrict `list` and `delete` strictly to `isOwnerAdmin()`, lock `isBlocked` and `customLabel` exclusively to `isOwnerAdmin()`, enforce terminal-state locking when `existing().isBlocked == true`, bound `activeProjectName` to 200 chars, and enforce `== request.time` whenever `lastLoginAt` or `lastExitAt` are created or mutated.
7. `/device_synced_projects/{syncDocId}` and `/device_synced_mechanics/{deviceId}` enforce Master Gate checks against `/devices/{deviceId}.isBlocked == false`, strict `syncDocId == deviceId + '__' + projectId` ownership binding, `allow list` restricted exclusively to `isOwnerAdmin()`, native Map payloads (no JSON strings), immutable `createdAt`, and server `request.time` timestamps.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated write to `/app_config/access_control` trying to disable `passcodeEnabled` or alter `ownerSignature`.
2. Non-owner authenticated Google user attempting to block/unblock devices or create `/access_passes/{id}`.
3. Owner email spoof where `email_verified` is `false`.
4. Shadow/ghost field injection (`isAdmin: true`) into `/app_config/access_control`, `/owner_access_keys/{id}`, `/access_passes/{id}`, `/devices/{id}`, `/device_synced_projects/{syncDocId}`, or `/device_synced_mechanics/{deviceId}`.
5. Blocked device attempting to flip its own `isBlocked` from `true` back to `false`.
6. Blocked device attempting to send a heartbeat update or upload synced project/mechanics backups while `existing().isBlocked == true`.
7. Blocked device attempting to delete `/devices/{deviceId}` or any synced project/mechanics backup.
8. Non-owner attempting to `list` all connected devices in `/devices`, `/device_synced_projects`, `/device_synced_mechanics`, or scrape `/access_passes`.
9. Device attempting to write a `/device_synced_projects/{syncDocId}` where `syncDocId` does not match `deviceId + '__' + projectId`, or modifying `deviceId`/`projectId` after creation.
10. Device creating a forged/poisoned ID (`/devices/admin` or 1KB ID string) instead of `^dev_[a-f0-9]{16}$`.
11. Backdated or client-forged `createdAt`/`lastSeenAt`/`updatedAt` timestamp not equal to `request.time`, or mutating immutable `createdAt`.
12. Deleting `/app_config/access_control` even as owner.

