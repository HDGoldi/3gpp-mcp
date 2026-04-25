export interface CorpusEntry {
  specId: string;
  release: string;
  url: string;
}

export const CORPUS: CorpusEntry[] = [
  // --- Original validation specs (preserved) ---
  {
    specId: 'TS 29.274',
    release: '19.4.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf',
  },
  {
    specId: 'TS 29.060',
    release: '19.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/19.00.00_60/ts_129060v190000p.pdf',
  },
  {
    specId: 'TS 29.272',
    release: '19.3.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/19.03.00_60/ts_129272v190300p.pdf',
  },
  // --- Full corpus expansion ---
  {
    specId: 'TS 29.002',
    release: '18.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129000_129099/129002/18.00.00_60/ts_129002v180000p.pdf',
  },
  {
    specId: 'TS 23.007',
    release: '19.2.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123000_123099/123007/19.02.00_60/ts_123007v190200p.pdf',
  },
  {
    specId: 'TS 22.278',
    release: '17.2.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/122200_122299/122278/17.02.00_60/ts_122278v170200p.pdf',
  },
  {
    specId: 'TS 29.061',
    release: '19.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129000_129099/129061/19.00.00_60/ts_129061v190000p.pdf',
  },
  {
    specId: 'TS 23.012',
    release: '17.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123000_123099/123012/17.00.00_60/ts_123012v170000p.pdf',
  },
  {
    specId: 'TS 23.203',
    release: '17.2.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123200_123299/123203/17.02.00_60/ts_123203v170200p.pdf',
  },
  {
    specId: 'TS 23.273',
    release: '17.8.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123200_123299/123273/17.08.00_60/ts_123273v170800p.pdf',
  },
  {
    specId: 'TS 23.401',
    release: '18.6.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123400_123499/123401/18.06.00_60/ts_123401v180600p.pdf',
  },
  {
    specId: 'TS 23.402',
    release: '17.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123400_123499/123402/17.00.00_60/ts_123402v170000p.pdf',
  },
  {
    specId: 'TS 23.501',
    release: '17.11.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123500_123599/123501/17.11.00_60/ts_123501v171100p.pdf',
  },
  {
    specId: 'TS 23.502',
    release: '17.11.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123500_123599/123502/17.11.00_60/ts_123502v171100p.pdf',
  },
  {
    specId: 'TS 29.212',
    release: '17.3.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129212/17.03.00_60/ts_129212v170300p.pdf',
  },
  {
    specId: 'TS 29.272',
    release: '17.5.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/17.05.00_60/ts_129272v170500p.pdf',
  },
  {
    specId: 'TS 23.682',
    release: '17.3.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123600_123699/123682/17.03.00_60/ts_123682v170300p.pdf',
  },
  {
    specId: 'TS 24.301',
    release: '10.2.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/124300_124399/124301/10.02.00_60/ts_124301v100200p.pdf',
  },
  {
    specId: 'TS 29.060',
    release: '17.4.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/17.04.00_60/ts_129060v170400p.pdf',
  },
  {
    specId: 'TS 29.338',
    release: '16.1.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129300_129399/129338/16.01.00_60/ts_129338v160100p.pdf',
  },
  {
    specId: 'TS 23.060',
    release: '18.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123000_123099/123060/18.00.00_60/ts_123060v180000p.pdf',
  },
  {
    specId: 'TS 23.107',
    release: '18.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123100_123199/123107/18.00.00_60/ts_123107v180000p.pdf',
  },
  {
    specId: 'TS 23.221',
    release: '18.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123200_123299/123221/18.00.00_60/ts_123221v180000p.pdf',
  },
  {
    specId: 'TS 23.401',
    release: '18.5.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/123400_123499/123401/18.05.00_60/ts_123401v180500p.pdf',
  },
  {
    specId: 'TS 24.008',
    release: '18.7.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/124000_124099/124008/18.07.00_60/ts_124008v180700p.pdf',
  },
  {
    specId: 'TS 29.281',
    release: '18.3.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129281/18.03.00_60/ts_129281v180300p.pdf',
  },
];
