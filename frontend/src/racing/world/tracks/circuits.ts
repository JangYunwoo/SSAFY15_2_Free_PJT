/** 실제 F1 서킷 목록 (2026 달력 순) — data/<file>.csv (TUMFTM · OSM). Node 스크립트도 쓰도록 import.meta.glob 없는 순수 모듈. */
export interface CircuitInfo {
  name: string;
  location: string;
  /** Approximate real lap length, for the menu. */
  lengthKm: number;
  file: string;
}

// Some layouts in the dataset predate recent track changes (e.g. Yas Marina 2021).
// jeddah: built from OpenStreetMap (F1 repo scripts/build-osm-circuit.ts); monaco: OSM street circuit (scripts/fetch-monaco.ts).
export const CIRCUITS: Record<string, CircuitInfo> = {
  melbourne: { name: 'Albert Park', location: 'Melbourne, Australia', lengthKm: 5.3, file: 'Melbourne' },
  shanghai: { name: 'Shanghai International', location: 'Shanghai, China', lengthKm: 5.5, file: 'Shanghai' },
  suzuka: { name: 'Suzuka', location: 'Suzuka, Japan', lengthKm: 5.8, file: 'Suzuka' },
  sakhir: { name: 'Bahrain International', location: 'Sakhir, Bahrain', lengthKm: 5.4, file: 'Sakhir' },
  jeddah: { name: 'Jeddah Corniche', location: 'Jeddah, Saudi Arabia', lengthKm: 6.2, file: 'Jeddah' },
  miami: { name: 'Miami International Autodrome', location: 'Miami, USA', lengthKm: 5.4, file: 'Miami' },
  montreal: { name: 'Circuit Gilles Villeneuve', location: 'Montréal, Canada', lengthKm: 4.4, file: 'Montreal' },
  monaco: { name: 'Monaco', location: 'Monte Carlo, Monaco', lengthKm: 3.3, file: 'Monaco' },
  catalunya: { name: 'Barcelona-Catalunya', location: 'Montmeló, Spain', lengthKm: 4.7, file: 'Catalunya' },
  spielberg: { name: 'Red Bull Ring', location: 'Spielberg, Austria', lengthKm: 4.3, file: 'Spielberg' },
  silverstone: { name: 'Silverstone', location: 'Silverstone, UK', lengthKm: 5.9, file: 'Silverstone' },
  spa: { name: 'Spa-Francorchamps', location: 'Stavelot, Belgium', lengthKm: 7.0, file: 'Spa' },
  budapest: { name: 'Hungaroring', location: 'Mogyoród, Hungary', lengthKm: 4.4, file: 'Budapest' },
  zandvoort: { name: 'Zandvoort', location: 'Zandvoort, Netherlands', lengthKm: 4.3, file: 'Zandvoort' },
  monza: { name: 'Monza', location: 'Monza, Italy', lengthKm: 5.8, file: 'Monza' },
  madrid: { name: 'Madring', location: 'Madrid, Spain', lengthKm: 5.5, file: 'Madrid' },
  baku: { name: 'Baku City Circuit', location: 'Baku, Azerbaijan', lengthKm: 6.0, file: 'Baku' },
  singapore: { name: 'Marina Bay', location: 'Singapore', lengthKm: 4.9, file: 'Singapore' },
  austin: { name: 'Circuit of the Americas', location: 'Austin, USA', lengthKm: 5.5, file: 'Austin' },
  mexicocity: { name: 'Hermanos Rodríguez', location: 'Mexico City, Mexico', lengthKm: 4.3, file: 'MexicoCity' },
  saopaulo: { name: 'Interlagos', location: 'São Paulo, Brazil', lengthKm: 4.3, file: 'SaoPaulo' },
  lasvegas: { name: 'Las Vegas Strip', location: 'Las Vegas, USA', lengthKm: 6.2, file: 'LasVegas' },
  lusail: { name: 'Lusail International', location: 'Lusail, Qatar', lengthKm: 5.4, file: 'Lusail' },
  yasmarina: { name: 'Yas Marina', location: 'Abu Dhabi, UAE', lengthKm: 5.3, file: 'YasMarina' },
};

export const CIRCUIT_FILES: Record<string, string> = Object.fromEntries(Object.entries(CIRCUITS).map(([id, c]) => [id, c.file]));
