export interface SpecEntry {
  specId: string;   // canonical form, e.g. "TS29274"
  title: string;
  release: string;
  url: string;
}

// Validation corpus — ingest these 3 first to confirm chunking quality.
export const VALIDATION_CORPUS: SpecEntry[] = [
  {
    specId: "TS29274",
    title: "GTPv2-C",
    release: "19.4.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129200_129299/129274/19.04.00_60/ts_129274v190400p.pdf",
  },
  {
    specId: "TS29060",
    title: "GTPv1-C",
    release: "17.4.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129000_129099/129060/17.04.00_60/ts_129060v170400p.pdf",
  },
  {
    specId: "TS29272",
    title: "MME-HLR S6a Diameter Interface",
    release: "17.5.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129200_129299/129272/17.05.00_60/ts_129272v170500p.pdf",
  },
];

// Full corpus — all 24 specs from the team's bookmark list.
export const FULL_CORPUS: SpecEntry[] = [
  ...VALIDATION_CORPUS,
  {
    specId: "TS29002",
    title: "MAP Specification SGSN-VLR-HLR",
    release: "18.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129000_129099/129002/18.00.00_60/ts_129002v180000p.pdf",
  },
  {
    specId: "TS23007",
    title: "Restoration procedures",
    release: "19.2.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123000_123099/123007/19.02.00_60/ts_123007v190200p.pdf",
  },
  {
    specId: "TS22278",
    title: "Service requirements for the Evolved Packet System",
    release: "17.2.0",
    url: "https://www.etsi.org/deliver/etsi_ts/122200_122299/122278/17.02.00_60/ts_122278v170200p.pdf",
  },
  {
    specId: "TS29061",
    title: "Interworking between PLMN and PDN",
    release: "19.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129000_129099/129061/19.00.00_60/ts_129061v190000p.pdf",
  },
  {
    specId: "TS23012",
    title: "Location management procedures",
    release: "17.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123000_123099/123012/17.00.00_60/ts_123012v170000p.pdf",
  },
  {
    specId: "TS23203",
    title: "Policy and charging control architecture",
    release: "17.2.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123200_123299/123203/17.02.00_60/ts_123203v170200p.pdf",
  },
  {
    specId: "TS23273",
    title: "5GS Location Services",
    release: "17.8.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123200_123299/123273/17.08.00_60/ts_123273v170800p.pdf",
  },
  {
    specId: "TS23401",
    title: "Enhancements for E-UTRAN",
    release: "18.6.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123400_123499/123401/18.06.00_60/ts_123401v180600p.pdf",
  },
  {
    specId: "TS23401",
    title: "Enhancements for E-UTRAN",
    release: "18.5.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123400_123499/123401/18.05.00_60/ts_123401v180500p.pdf",
  },
  {
    specId: "TS23402",
    title: "Enhancements for non-3GPP",
    release: "17.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123400_123499/123402/17.00.00_60/ts_123402v170000p.pdf",
  },
  {
    specId: "TS23501",
    title: "5G System architecture",
    release: "17.11.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123500_123599/123501/17.11.00_60/ts_123501v171100p.pdf",
  },
  {
    specId: "TS23502",
    title: "Procedures for 5G",
    release: "17.11.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123500_123599/123502/17.11.00_60/ts_123502v171100p.pdf",
  },
  {
    specId: "TS29212",
    title: "Policy and Charging Control (PCC); Reference points",
    release: "17.3.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129200_129299/129212/17.03.00_60/ts_129212v170300p.pdf",
  },
  {
    specId: "TS23682",
    title: "Architecture enhancements for communications with packet data networks",
    release: "17.3.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123600_123699/123682/17.03.00_60/ts_123682v170300p.pdf",
  },
  {
    specId: "TS24301",
    title: "ESM and EMM procedures",
    release: "10.2.0",
    url: "https://www.etsi.org/deliver/etsi_ts/124300_124399/124301/10.02.00_60/ts_124301v100200p.pdf",
  },
  {
    specId: "TS29338",
    title: "SMS over Diameter",
    release: "16.1.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129300_129399/129338/16.01.00_60/ts_129338v160100p.pdf",
  },
  {
    specId: "TS23060",
    title: "GPRS Service description",
    release: "18.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123000_123099/123060/18.00.00_60/ts_123060v180000p.pdf",
  },
  {
    specId: "TS23107",
    title: "UMTS/LTE Quality of Service concept and architecture",
    release: "18.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123100_123199/123107/18.00.00_60/ts_123107v180000p.pdf",
  },
  {
    specId: "TS23221",
    title: "Architectural Requirements",
    release: "18.0.0",
    url: "https://www.etsi.org/deliver/etsi_ts/123200_123299/123221/18.00.00_60/ts_123221v180000p.pdf",
  },
  {
    specId: "TS24008",
    title: "Mobile radio interface Layer 3; Core network protocols",
    release: "18.7.0",
    url: "https://www.etsi.org/deliver/etsi_ts/124000_124099/124008/18.07.00_60/ts_124008v180700p.pdf",
  },
  {
    specId: "TS29281",
    title: "GTP-U v1",
    release: "18.3.0",
    url: "https://www.etsi.org/deliver/etsi_ts/129200_129299/129281/18.03.00_60/ts_129281v180300p.pdf",
  },
];
