/** German NUTS-1 regions (Länder) and the coordinates of their capitals. Markers are approximate, state level. */
export const NUTS1: Record<string, { state: string; capital: string; lat: number; lng: number }> = {
  DE1: { state: "Baden-Württemberg", capital: "Stuttgart", lat: 48.7758, lng: 9.1829 },
  DE2: { state: "Bayern", capital: "München", lat: 48.1351, lng: 11.582 },
  DE3: { state: "Berlin", capital: "Berlin", lat: 52.52, lng: 13.405 },
  DE4: { state: "Brandenburg", capital: "Potsdam", lat: 52.3906, lng: 13.0645 },
  DE5: { state: "Bremen", capital: "Bremen", lat: 53.0793, lng: 8.8017 },
  DE6: { state: "Hamburg", capital: "Hamburg", lat: 53.5511, lng: 9.9937 },
  DE7: { state: "Hessen", capital: "Wiesbaden", lat: 50.0782, lng: 8.2398 },
  DE8: { state: "Mecklenburg-Vorpommern", capital: "Schwerin", lat: 53.6355, lng: 11.4012 },
  DE9: { state: "Niedersachsen", capital: "Hannover", lat: 52.3759, lng: 9.732 },
  DEA: { state: "Nordrhein-Westfalen", capital: "Düsseldorf", lat: 51.2277, lng: 6.7735 },
  DEB: { state: "Rheinland-Pfalz", capital: "Mainz", lat: 49.9929, lng: 8.2473 },
  DEC: { state: "Saarland", capital: "Saarbrücken", lat: 49.2402, lng: 6.9969 },
  DED: { state: "Sachsen", capital: "Dresden", lat: 51.0504, lng: 13.7373 },
  DEE: { state: "Sachsen-Anhalt", capital: "Magdeburg", lat: 52.1205, lng: 11.6276 },
  DEF: { state: "Schleswig-Holstein", capital: "Kiel", lat: 54.3233, lng: 10.1228 },
  DEG: { state: "Thüringen", capital: "Erfurt", lat: 50.9848, lng: 11.0299 },
};

/** Geographic centre of India, used only for the single country-level pulse (no record coordinates exist). */
export const INDIA_CENTRE = { lat: 22.0, lng: 79.0 };
