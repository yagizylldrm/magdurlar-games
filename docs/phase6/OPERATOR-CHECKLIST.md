# Operator checklist (for the 6F.2 checkpoint on the production host)

**Deployment is on hold (owner decision D-1: waiting for independent off-host deletion-journal durability).** The single sequential deployment procedure is `PRODUCTION-DEPLOYMENT.md`; the restricted-release decisions are in `RESTRICTED-RELEASE.md`. Installation of the timers and backup tooling is a separate, root-owned procedure: `PRODUCTION-INSTALL.md` (not read-only; read it first). Everything below is **read-only**, fish-compatible and safe to paste. None of it changes Docker, systemd, Kopia, R2 or
Cloudflare. Run it on the production host, copy the output into the 6F.2 notes, and redact anything that looks like a secret
first (these commands print none by design; check anyway).

## A. Where things are

```fish
cd /srv/magdurlar-games; and git log --oneline -1; and git status --short | head
docker compose -p magdurlar ps
docker compose -p magdurlar config --services
ls -l /srv/magdurlar-games/.env
docker volume ls --filter label=com.docker.compose.project=magdurlar
```

## B. Docker logging and disk

```fish
cat /etc/docker/daemon.json 2>/dev/null; or echo "no daemon.json (json-file with no size limit)"
docker info --format 'driver={{.LoggingDriver}} root={{.DockerRootDir}}'
for c in (docker compose -p magdurlar ps -q); docker inspect $c --format '{{.Name}} {{json .HostConfig.LogConfig}}'; end
for c in (docker compose -p magdurlar ps -q); echo (docker inspect $c --format '{{.Name}}') (stat -c %s (docker inspect $c --format '{{.LogPath}}') 2>/dev/null); end
df -h /var/lib/docker /srv
docker system df
```

(`LogPath` may need root; skip that line if it asks.)

## C. Existing Kopia and R2 (is this app in the snapshots?)

```fish
kopia repository status 2>&1 | head -20
kopia policy list 2>&1 | head -20
kopia snapshot list --all 2>&1 | head -40
kopia snapshot list /srv/magdurlar-games 2>&1 | head
kopia snapshot list /srv/backups 2>&1 | head
```

Write down: which paths are snapshotted, how often, the retention in the active policy, and whether `/var/lib/docker/volumes`
is in a snapshot (a raw volume copy of a running PostgreSQL is **not** a consistent backup).

## D. systemd

```fish
systemctl list-timers --all | grep -iE 'kopia|backup|magdurlar'
systemctl list-unit-files | grep -iE 'kopia|backup|magdurlar'
systemctl --failed
```

## E. Monitoring agent and Cloudflare Tunnel

```fish
systemctl status <monitoring-agent-unit> --no-pager 2>&1 | head -10   # your monitoring agent, if any
docker ps --format '{{.Names}} {{.Image}}' | grep -iE '<monitoring-agent>|cloudflared'
ss -ltnp 2>/dev/null | grep -E ':8110'
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8110/api/health/ready
curl -sS http://127.0.0.1:8110/api/config
```

## F. Compose environment (names only, no values)

```fish
grep -oE '^[A-Z_]+=' /srv/magdurlar-games/.env | sort
# expected names include: BETTER_AUTH_SECRET POSTGRES_PASSWORD REDIS_PASSWORD DELETION_LEDGER_KEY REGISTRATION_MODE PUBLIC_ORIGIN NGINX_REAL_IP_FROM EDGE_SUBNET EDGE_GATEWAY
docker network inspect magdurlar_edge --format '{{range .IPAM.Config}}{{.Subnet}} gw={{.Gateway}}{{end}}'
```

Check that `NGINX_REAL_IP_FROM` equals the `edge` gateway shown and that `cloudflared` reaches nginx through it.

## G. Records

- Law 5651 / traffic records: is the nginx access log currently kept anywhere else, and who reads it? (Question L-8.)
- Is `DELETION_LEDGER_KEY` set in `.env`, and is an **offline copy** stored apart from the backups?
- What is the oldest backup you hold, and what does it contain?

## H. Before opening registration (all must be true)

See `PRODUCTION-READINESS.md`, "Gates". Nothing in 6F.1 opens registration.
