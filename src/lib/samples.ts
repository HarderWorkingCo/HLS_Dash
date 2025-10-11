export type Sample = {
  name: string;
  url: string;
  backups?: string[];
  provider?: string;
  notes?: string;
};

// Curated public HLS samples with CORS enabled where possible
export const SAMPLES: Sample[] = [
  {
    name: 'Mux Big Buck Bunny (VOD)',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    backups: ['https://test-streams.mux.dev/pts_shift/master.m3u8'],
    provider: 'other',
  },
  {
    name: 'AWS MP-Compatible Sintel (VOD)',
    url: 'https://d2zihajmogu5jn.cloudfront.net/sintel/sintel.m3u8',
    backups: [],
    provider: 'aws-mediapackage',
    notes: 'Generic HLS via CloudFront; suitable for MP-style distribution testing.'
  },
  {
    name: 'Akamai Sintel (VOD)',
    url: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    backups: ['https://d2zihajmogu5jn.cloudfront.net/sintel/sintel.m3u8'],
    provider: 'other',
  },
  {
    name: 'Akamai Live Test (Live)',
    url: 'https://cph-msl.akamaized.net/hls/live/2000341/test/master.m3u8',
    backups: ['https://cph-p2p-msl.akamaized.net/hls/live/2000341/test/master.m3u8'],
    provider: 'other',
  },
  {
    name: 'Apple Advanced (VOD)',
    url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_ts/master.m3u8',
    backups: [],
    provider: 'other',
  },
  {
    name: 'Shaka Angel One (VOD)',
    url: 'https://storage.googleapis.com/shaka-demo-assets/angel-one-hls/hls.m3u8',
    backups: [],
    provider: 'other',
  },
  {
    name: 'Mux Discontinuity Delta (VOD)',
    url: 'https://test-streams.mux.dev/dai-discontinuity-delta/manifest.m3u8',
    backups: [],
    provider: 'other',
  },
];

export const DEFAULTS: string[] = [
  SAMPLES[0].url,
  SAMPLES[1].url,
  SAMPLES[2].url,
];
