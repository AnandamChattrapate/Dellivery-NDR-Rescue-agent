# Dellivery NDR Rescue agent

An agent that contacts customers after a failed delivery, fixes the problem in chat, and writes the result to the transport system (TMS).

Status: service skeleton and TMS client. The client is not connected to the service yet. See the [discovery note](docs/discovery.md) for scope and metrics.

## Run

Requires Node 22.13 or later. There are no dependencies to install.

```bash
cp .env.example .env
npm start
```

Check the service at `http://localhost:3000/health`.

## Test

```bash
npm test
```
