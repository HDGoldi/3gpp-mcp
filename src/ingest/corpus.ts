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
    release: '19.0.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/19.00.00_60/ts_129060v190000p.pdf',
  },
  {
    specId: 'TS 29.272',
    release: '19.3.0',
    url: 'https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/19.03.00_60/ts_129272v190300p.pdf',
  },
];
