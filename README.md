# HLS_Dash (Local Demo)

Quick commands to run locally or via Docker.

## New capabilities (this iteration)

- Technical Issues validator with a copyable Slate overlay (auto-opens on high/critical).
- Optional Auto Jira ticket trigger and a "Create Jira" action.
- Metrics status indicator (last publish time, published count, queue sizes).
- Serverless backend sample for CloudWatch metrics + dashboard JSON.

## Local (recommended for quick demo)

```bash
cd /Users/jw/dev/atlasit-workspace/JW-Site/_scratch/HLS_Dash
npm install
npm start
```

- App: http://localhost:3000
- Features: 3 streams, quality selector (Auto/levels), auto-retry, reload, stats overlay, PiP, playback rate, screenshots, keyboard shortcuts (Space, m, f, p, [, ], r, s, o).

## Docker: Dev (hot-reload)

```bash
cd /Users/jw/dev/atlasit-workspace/JW-Site/_scratch/HLS_Dash
docker compose up -d --build hls_dash_dev
# open http://localhost:3000
```

To stop:
```bash
docker compose down
```

## Docker: Production-like static server

```bash
cd /Users/jw/dev/atlasit-workspace/JW-Site/_scratch/HLS_Dash
docker compose up -d --build hls_dash_prod
# open http://localhost:8080
```

## Notes
- Dev server is exposed on 0.0.0.0 with allowedHosts=all for container access.
- .nojekyll and 404.html are included for GitHub Pages compatibility.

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
# HLS_Dash

A simple React + TypeScript dashboard demonstrating HLS playback via hls.js with quality selection, recovery, and diagnostics.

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
http://localhost:3000

## Build (prod)
```bash
NODE_ENV=production npm run build
npx serve dist
```

## Deploy (GitHub Pages)
- CI workflow builds on push to `main` and publishes `dist/` to `gh-pages`.
- Live: https://jw-flo.github.io/HLS_Dash/

## Notes
- Bundle size warnings are expected for the POC. Code-splitting can be added later.
- Deprecated inflight path removed via npm overrides; modern glob/rimraf pinned.# HLS Video Player Dashboard

A React-based dashboard for streaming HLS (HTTP Live Streaming) video content with support for multiple concurrent video streams.

## Features

- **Multi-stream HLS playback**: Display up to 3 concurrent HLS video streams
- **AWS MediaPackage integration**: Configured for AWS MediaPackage endpoints
- **Responsive grid layout**: Automatically adjusts video layout based on screen size
- **Cross-browser compatibility**: Uses hls.js for browsers without native HLS support
- **Error handling**: Built-in error logging for stream issues

## Technology Stack

- **React 18** with TypeScript
- **hls.js** for HLS video streaming
- **Webpack** for bundling and development server
- **Babel** for JavaScript transpilation

## Prerequisites

- Node.js (version 14 or higher)
- npm or yarn package manager

## Installation

1. Clone the repository:
```bash
git clone <repository-url>
cd my-react-project
```

2. Install dependencies:
```bash
npm install
```

## Usage

### Development

Start the development server:
```bash
npm start
```

The application will open in your browser at `http://localhost:8080`.

### Production Build

Create a production build:
```bash
npm run build
```

## Configuration

### HLS Stream URLs

Update the HLS stream URLs in `src/App.tsx`:

```typescript
const hlsUrls = [
  'https://your-mediapackage-endpoint-1.mediapackage.region.amazonaws.com/out/v1/your-channel-id-1/index.m3u8',
  'https://your-mediapackage-endpoint-2.mediapackage.region.amazonaws.com/out/v1/your-channel-id-2/index.m3u8',
  'https://your-mediapackage-endpoint-3.mediapackage.region.amazonaws.com/out/v1/your-channel-id-3/index.m3u8'
];
```

## Project Structure

```
my-react-project/
├── public/
│   └── index.html          # HTML template
├── src/
│   ├── App.tsx            # Main application component
│   └── index.tsx          # Application entry point
├── package.json           # Dependencies and scripts
├── tsconfig.json          # TypeScript configuration
├── webpack.config.js      # Webpack configuration
└── README.md             # This file
```

## Roadmap

### Planned Features

- **CloudWatch Metrics Integration**: 
  - Stream health monitoring
  - Viewer analytics
  - Performance metrics dashboard
  - Real-time alerts for stream issues

- **Enhanced Dashboard Features**:
  - Stream status indicators
  - Quality selection controls
  - Volume controls and audio management
  - Full-screen mode support

- **AWS Integration**:
  - CloudWatch dashboard widgets
  - AWS SDK integration for metrics collection
  - IAM role-based access controls

## Browser Support

- Chrome 34+
- Firefox 42+
- Safari 8+
- Edge 12+

For browsers without native HLS support, the application automatically falls back to hls.js.

## Troubleshooting

### Common Issues

1. **Video not loading**: Check that HLS URLs are accessible and properly formatted
2. **CORS errors**: Ensure your MediaPackage endpoints have proper CORS configuration
3. **Build errors**: Verify all dependencies are installed with `npm install`

### Error Logging

The application logs HLS errors to the browser console. Check the developer tools for detailed error information.

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

[Add your license information here]

## Support

For issues and questions, please [create an issue](link-to-issues) in the repository.