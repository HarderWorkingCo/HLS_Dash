# HLS_Dash

A React + TypeScript dashboard for HLS playback (hls.js) with NOC-friendly controls, validator/"Technical Issues" slate, metrics publishing, and optional CloudWatch integration.

## New capabilities (this iteration)

- Technical Issues validator with a copyable Slate overlay (auto-opens on high/critical).
- Optional Auto Jira ticket trigger and a "Create Jira" action.
- Metrics status indicator (last publish time, published count, queue sizes).
- Serverless backend sample for CloudWatch metrics + dashboard JSON.
 - Admin-only API Manager panel to set Jira endpoint, ingest URL, namespace/tenant, and ads URL at runtime (stored in localStorage; demo-only, no secrets).

## Local (recommended for quick demo)

```bash
# from this repository root
npm install
npm start
```

- App: <http://localhost:3000>
- Features: 3 streams, quality selector (Auto/levels), auto-retry, reload, stats overlay, PiP, playback rate, screenshots, keyboard shortcuts (Space, m, f, p, [, ], r, s, o).

## Docker: Dev (hot-reload)

```bash
docker compose up -d --build hls_dash_dev
# open http://localhost:3000
```

To stop:

```bash
docker compose down
```

## Docker: Production-like static server

```bash
docker compose up -d --build hls_dash_prod
# open http://localhost:8080
```

## Notes

- Dev server is exposed on 0.0.0.0 with allowedHosts=all for container access.
- .nojekyll and 404.html are included for GitHub Pages compatibility.

### DRM, signed URLs, and CORS

- Encrypted HLS with AES-128 (EXT-X-KEY METHOD=AES-128) is supported if the key URI is directly accessible from the browser and CORS permits it.
- SAMPLE-AES and EME-based DRM (Widevine/PlayReady/FairPlay) are not supported by hls.js in this dashboard.
- Signed URLs (e.g., CloudFront tokenized) are fine as long as the browser can fetch playlists and segments. If they require cookies, ensure your page origin is permitted and cookies are set in that context.
- CORS checklist for GitHub Pages or any static host:
  - Access-Control-Allow-Origin: https://<your-gh-username>.github.io (or your custom domain)
  - Access-Control-Allow-Methods: GET, HEAD, OPTIONS
  - Access-Control-Allow-Headers: Origin, Range, Accept, Referer
  - Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges
  - For CloudFront, configure a Response Headers Policy with the above and attach to the HLS behaviors.

### Backups and provider hints

- In the dashboard, use the Backups field to add comma-separated alternate .m3u8 endpoints (e.g., secondary/tertiary origins). The player auto-failovers if the primary stalls.
- Set Provider = "AWS MediaPackage" to tag source and improve operator context in the UI and validator.

### Enable CloudWatch ingest

1. Deploy the ingest API in serverless/ (SAM or Serverless Framework; see serverless/README.md). The Lambda role needs cloudwatch:PutMetricData for your namespace (default: HLS_Dash).
2. Edit public/metrics-config.json:
   - enabled: true
   - apiUrl: your API Gateway URL for POST /ingest
   - namespace/tenant: as desired
3. Reload the dashboard. You should see metrics appear in CloudWatch under the chosen namespace. A sample dashboard JSON is provided in serverless/dashboard.json.

### Admin API Manager (demo)

- Enable admin tools by opening the app with ?admin=1 (for example: http://localhost:3000/?admin=1). You can also set localStorage key hls_dash_admin=1.
- Click "Show API Manager" to edit:
  - Metrics Enabled, Ingest URL, Namespace, Tenant
  - Jira API URL and Threshold (optional Authorization header for demo)
  - Ads URL (override ad-cache.json)
- Changes are saved to your browser localStorage and applied immediately (no rebuild).
- Note: Do not store real secrets in the browser. The Jira Authorization header is for mock/demo only.

## Changelog (Fork additions)

- NOC-grade controls: auto-remediation (recover/startLoad/failover), manual Remediate menu, jump-to-live.
- Backup sources: per-stream comma-separated backup URLs with failover rotation.
- AWS MediaPackage hint: tag streams; UI shows `AWS MP` in diagnostics.
- Diagnostics: stats overlay, Copy diag, PiP, screenshots, playback rate.
- Quality scoring: green/orange/red border and pill, based on buffer/bitrate/drops/errors/live latency and audio RMS/silence.
- Audio meter: lightweight RMS bar from captureStream when available.
- Docker: dev hot-reload and prod-like static server.

New in this iteration:

- Hyper-intelligent validator and Technical Issues Slate overlay (copyable; auto-opens on high/critical).
- Auto Jira ticket generator hook (configurable threshold) and a manual "Create Jira" button.
- Metrics status indicator chip (last publish time, total published count, queue sizes).
- Serverless sample backend for CloudWatch PutMetricData with a starter dashboard JSON and README.

## Features

- hls.js with error recovery and native HLS fallback
- Quality selector (Auto/levels, quick Auto/Lowest)
- Controls: play/pause, mute, volume, fullscreen, reload
- Diagnostics overlay: buffer, bitrate, frames, last error
- Three-URL dashboard with sample picker and defaults

## Run (dev)

```bash
npm ci
npm start
```
<http://localhost:3000>

## Build (prod)

```bash
NODE_ENV=production npm run build
npx serve dist
```

## Deploy (GitHub Pages)

- Serverless (ingest + control) can be deployed via the new workflow `.github/workflows/deploy-serverless.yml`.
  - Required repo secrets:
    - `AWS_ROLE_TO_ASSUME` (or use access key based credentials instead of OIDC if preferred)
    - `AWS_REGION` (e.g., `us-east-1`)
    - Optional: `CONTROL_PLANE_WEBHOOK_URL` to fan-out to an external control plane.
  - After deploy, grab the HTTP API base URL from the workflow logs or `serverless info` output; set in the app via Admin panel (Ingest URL and Control Webhook).

## Additional notes
- Bundle size warnings are expected for the POC. Code-splitting can be added later.
 - Deprecated inflight path removed via npm overrides; modern glob/rimraf pinned.

## Plug-and-play embed (partners)

Add a script tag referencing the widget bundle and mount the dashboard into any DOM element:

```html
<div id="hlsdash"></div>
<script src="/widget.js"></script>
<script>
  const app = HlsDash.mount({
    target: '#hlsdash',
    streams: [
      'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8'
    ],
    configOverride: {
      controlPlaneWebhookUrl: 'https://example.com/control',
      jira: { apiUrl: 'https://example.com/jira', threshold: 'critical' }
    }
  });
  // Subscribe to events (program.output, errors, etc.)
  const off = app.on('hls_dash_event', (e) => {
    console.log('event', e.detail);
  });
  // Later: app.setStreams([...]); app.unmount(); off();
  
</script>
```
