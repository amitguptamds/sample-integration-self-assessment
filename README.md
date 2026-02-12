# Sample Integration App

A demo application showing how to integrate with the Self-Assessment platform using the **Embedded UI** method.

## What This Does

1. Displays a list of **skill assessments** (JavaScript, Python, React, etc.)
2. Checks real-time **availability** against the assessment API
3. Starts an assessment and generates a **secure launch URL**
4. Opens the assessment UI in a new tab
5. Receives results via **webhook** when the candidate finishes

## Architecture

```
┌─────────────────────┐         ┌──────────────────────────┐
│  Sample App (:4000) │         │  Assessment API (:3000)  │
│                     │         │                          │
│  Frontend           │         │  /api/v1/assessments     │
│  ├─ Skills List     │────────▶│  /api/v1/.../launch-token│
│  └─ Results View    │         │  /assess (Embedded UI)   │
│                     │◀────────│  (sends webhook on done) │
│  /webhooks/assessment│        │                          │
└─────────────────────┘         └──────────────────────────┘
```

## Quick Start

### 1. Setup environment

```bash
cp .env.example .env
# Edit .env with your API key and settings
```

### 2. Install & run

```bash
npm install
npm start
```

### 3. Open in browser

```
http://localhost:4000
```

### 4. Configure webhook (one-time)

Tell the assessment platform where to send results:

```bash
curl -X PUT "http://localhost:3000/api/v1/webhook/config" \
  -H "x-api-key: YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "webhookUrl": "http://localhost:4000/webhooks/assessment",
    "webhookSecret": "whsec_your-secret-at-least-16-chars"
  }'
```

## Usage

1. Enter a candidate ID (email, UUID, etc.)
2. Click **Take Assessment** on any available skill
3. A new tab opens with the proctored assessment UI
4. Complete the assessment
5. Switch to the **Results** tab to see the webhook-delivered results

## Files

| File | Description |
|------|-------------|
| `server.js` | Express server — API proxy, webhook handler |
| `public/index.html` | Frontend — skills grid, results panel |
| `.env.example` | Environment variable template |
