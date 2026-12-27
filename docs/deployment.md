# Deployment

The service runs on our own VPS, at `https://ndr.rigora.in`. The Railway setup below is a backup.

## VPS

| Part | Where |
|---|---|
| Code | `/home/ndr/app`, a checkout of this repository |
| Service | systemd unit `ndr-rescue`, user `ndr`, port 3000 |
| Settings | `/etc/systemd/system/ndr-rescue.service.d/v0.conf` |
| AI key | `/home/ndr/app/.env`, readable by `ndr` only |
| Database | `/home/ndr/data/ndr-rescue.db`, outside the code, so an update keeps it |
| HTTPS | Cloudflare tunnel, service `cloudflared` |

### Set the AI key

Run this on the VPS. Paste the key when it asks. The key does not appear on the screen or in the command history.

```bash
read -rsp 'Paste the AI key: ' K; echo; printf 'LLM_API_KEY=%s\n' "$K" | install -o ndr -g ndr -m 600 /dev/stdin /home/ndr/app/.env; unset K
```

Then run `systemctl restart ndr-rescue`.

### Open the console for a demo

`CONSOLE_OPEN=1` in `/home/ndr/app/.env` lets everyone use the console without a password. They can read each chat and write to customers. Use it only with sandbox data. To close the console again, set it to 0 and restart the service.

### Turn on the staff console and the automatic start

Both need a secret. Run this on the VPS. It asks for each one and does not show it.

```bash
read -rsp 'Console password: ' P; echo; read -rsp 'TMS key: ' T; echo; printf 'CONSOLE_PASSWORD=%s\nTMS_API_KEY=%s\nPOLLER=1\n' "$P" "$T" >> /home/ndr/app/.env; unset P T; systemctl restart ndr-rescue
```

Use a long, random password: all staff share it, and the console shows customer addresses. Use a TMS key that no test uses. Otherwise the service and the test both start a chat for the same parcel.

### Saved data and logs

The database keeps every chat: each message, AI answer with its cost, TMS write, error, and handover to staff. There is no copy on another computer yet.

Run these on the VPS. The report holds customer addresses, so do not share it.

| Need | Command |
|---|---|
| Chats that need correction | `cd /home/ndr/app && sudo -u ndr DB_PATH=/home/ndr/data/ndr-rescue.db npm run -s chats` |
| All chats | The same command, with `-- --all` at the end |
| Service log, with no customer text | `journalctl -u ndr-rescue` |

## Backup host: Railway

The service needs one server that runs all the time, and a disk that keeps the SQLite file. Prices are from the hosts' own pages on 26 Dec 2026.

| Host | Cost to start | Card needed | Keeps the database | Near India | Result |
|---|---|---|---|---|---|
| **Railway** | $5 credit for a 30-day trial, then $5 a month for Hobby | No, for the trial | Yes, 0.5 GB volume | Singapore | **Chosen** |
| Fly.io | $5 of use each month. $1 of credit without a card. | Yes, after the $1 | Yes, $0.15 per GB a month | Singapore | Good second choice |
| Render | $7 a month, and $0.25 per GB a month for the disk | Yes | Only on a paid service. The free one loses the file and stops after 15 minutes without traffic. | Singapore | Costs money from day one |

After the Railway trial, the free plan sleeps when the service is idle. Use Hobby if the service must stay on.

The `Dockerfile` is not specific to Railway. To move to another host, attach a disk at `/data` and set the same variables.

## Steps

| # | Step | Who |
|---|---|---|
| 1 | Approve the push of the branch `v0-chat-agent` to GitHub | You |
| 2 | Create a Railway account at railway.com and connect your GitHub account | You |
| 3 | Create a project from this repository. Select the branch `v0-chat-agent`. | You |
| 4 | Attach a volume to the service, with the mount path `/data` | You |
| 5 | Set the region to Singapore | You |
| 6 | Add the variables below. Type the secrets only in Railway. | You |
| 7 | Deploy, then generate a public domain | You |
| 8 | Run the checks below against the public address | Claude |

The first deployment can fail before steps 4 and 6 are complete. This is correct: the service does not start without its volume or keys. Deploy again after step 6.

### Variables

| Name | Value |
|---|---|
| `TMS_BASE_URL` | Same as in `.env.example` |
| `LLM_BASE_URL` | Same as in `.env.example` |
| `LLM_API_KEY` | **Secret.** Copy it from your `.env`. |
| `EVAL_HOOKS` | `1`, because the automated tests need the endpoints |
| `CITY_CHANGE_TO_STAFF` | `0` for the automated tests, `1` for real customers. See `decisions.md`. |

Railway sets `PORT`. The `Dockerfile` sets `DB_PATH`. `TMS_API_KEY` is optional without `POLLER=1`, because each test sends its own key. The service keeps test keys in memory only. After a restart, an open test chat cannot save to the TMS, so its next change goes to staff.

## Checks after deployment

1. `https://<address>/health` returns `{"status":"ok"}`.
2. `npm run test:sandbox -- https://<address>` passes all 30 chats. It takes about 5 minutes, because of the TMS request limit.
3. Restart the service in Railway. Start a chat for a parcel that sent STOP before the restart. The agent must send no message.

## Good to know

- **Use one instance only.** SQLite and the message queue work in one process.
- A deployment stops the service for a short time, because only one version can use the volume. Open requests finish first, for up to 60 seconds.
- An open test chat cannot continue after a restart, because TMS keys stay in memory only. The chat history stays in the database.
- While `EVAL_HOOKS=1`, anyone with a sandbox key can start chats and use your AI credit. Set a spending limit on the AI key if the provider allows it, and set `EVAL_HOOKS=0` after the tests.
