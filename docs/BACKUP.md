# Backup and restore

| What | Where | Backed up by |
|---|---|---|
| Configuration, assets, power links, devices, points, settings, audit log | PostgreSQL database `dcim` (container `dcim-postgres`) | `scripts/backup-db.ps1` |
| Attachments and model images | `storage/` under the API folder (`Storage:Root`) | copy the folder |
| Data Protection keys (decrypt device secrets, SMTP password, SMS key) | `storage/keys/` | copy the folder, with the database backup |
| Telemetry history | QuestDB volume `questdb-data` | not backed up (kept for the retention period only) |

Without `storage/keys/`, a restored database still opens, but stored device secrets cannot be decrypted: re-enter them on each device page.

## Back up

```powershell
./scripts/backup-db.ps1
```

| Parameter | Default | Meaning |
|---|---|---|
| `-Database` | `dcim` | Database to dump |
| `-OutDir` | `backups/` | Folder for the files (`backups/` is not in git) |
| `-Keep` | `14` | Newest files kept for that database; older ones are deleted |
| `-Container` | `dcim-postgres` | PostgreSQL container |

File name: `dcim-<database>-yyyyMMdd-HHmmss.dump` (pg_dump custom format, compressed).

Daily backup with Windows Task Scheduler (run as the user that runs Docker):

```powershell
schtasks /Create /TN "DCIM backup" /SC DAILY /ST 02:00 /TR "pwsh -NoProfile -File C:\Github\DCIM\scripts\backup-db.ps1"
```

## Check a backup

Restores into `dcim_test` (re-created first), which the live API does not use:

```powershell
./scripts/restore-db.ps1 -File backups/dcim-dcim-20261222-011253.dump
```

The script prints the item count of the restored database. Compare it with the live one. The backend tests rebuild `dcim_test` on their next run.

## Restore the live database

1. Stop the API.
2. Restore:
   ```powershell
   ./scripts/restore-db.ps1 -File backups/dcim-dcim-20261222-011253.dump -Database dcim -Force
   ```
3. Put back `storage/` (attachments, images, keys) from the same date.
4. Start the API and check `/api/health`.
