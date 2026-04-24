export interface CorpusEntry {
  specId: string;
  release: string;
  url: string;
}

export const CORPUS: CorpusEntry[] = [
  {
    specId: 'TS 29.274',
    release: '19.4.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf',
  },
  {
    specId: 'TS 29.060',
    release: '19.2.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/19.02.00_60/ts_129060v190200p.pdf',
  },
  {
    specId: 'TS 29.272',
    release: '19.3.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/19.03.00_60/ts_129272v190300p.pdf',
  },
];
