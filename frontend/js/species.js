/* Species catalogue for EcoParallax (Al Dhafra).
   Conservation statuses are IUCN Red List categories as commonly reported; verify against
   the current IUCN Red List and EAD (Environment Agency – Abu Dhabi) lists before real use. */
window.BIO = window.BIO || {};

BIO.STATUS = {
  CR: { label: 'Critically Endangered', w: 5, threatened: true },
  EN: { label: 'Endangered', w: 4, threatened: true },
  VU: { label: 'Vulnerable', w: 3, threatened: true },
  NT: { label: 'Near Threatened', w: 2, threatened: false },
  LC: { label: 'Least Concern', w: 0, threatened: false },
  NE: { label: 'Not Evaluated', w: 0, threatened: false }
};

/* rate = expected observations per month in the synthetic data
   months = months when the species is present/detectable (null = all year)
   breed = breeding / flowering months; centers = [lat, lng, spread°] home ranges (demo) */
BIO.SPECIES = [
  { id: 'oryx', common: 'Arabian oryx', sci: 'Oryx leucoryx', kind: 'fauna', group: 'Mammal', status: 'VU', national: true, indiv: true, pool: 30, maxGroup: 8, rate: 4, breed: [1,2,3,10,11,12], centers: [[23.55,53.95,.06],[23.30,54.15,.06]] },
  { id: 'gazelle', common: 'Arabian sand gazelle', sci: 'Gazella marica', kind: 'fauna', group: 'Mammal', status: 'VU', national: true, maxGroup: 4, rate: 3, breed: [2,3,4], centers: [[23.45,52.62,.07],[23.62,53.30,.06],[23.25,52.95,.06]] },
  { id: 'houbara', common: 'Asian houbara bustard', sci: 'Chlamydotis macqueenii', kind: 'fauna', group: 'Bird', status: 'VU', national: true, indiv: true, pool: 22, maxGroup: 2, rate: 3.5, breed: [2,3,4,5], centers: [[23.77,52.93,.05],[23.60,53.05,.06],[23.40,52.35,.07]] },
  { id: 'vulture', common: 'Lappet-faced vulture', sci: 'Torgos tracheliotos', kind: 'fauna', group: 'Bird', status: 'EN', national: true, indiv: true, pool: 8, maxGroup: 2, rate: 1.2, breed: [11,12,1,2,3,4], centers: [[23.33,53.22,.04],[23.58,53.55,.08]] },
  { id: 'eagle', common: 'Steppe eagle', sci: 'Aquila nipalensis', kind: 'fauna', group: 'Bird', status: 'EN', national: false, maxGroup: 1, rate: 0.8, months: [11,12,1,2,3], centers: [[23.85,52.60,.08],[23.65,53.85,.08]] },
  { id: 'dhub', common: 'Egyptian spiny-tailed lizard', sci: 'Uromastyx aegyptia', kind: 'fauna', group: 'Reptile', status: 'VU', national: true, maxGroup: 1, rate: 3, breed: [3,4,5,6], months: [3,4,5,6,7,8,9,10], centers: [[23.54,53.65,.03],[23.70,53.40,.04],[23.80,52.70,.04]] },
  { id: 'sandcat', common: 'Sand cat', sci: 'Felis margarita', kind: 'fauna', group: 'Mammal', status: 'LC', national: true, maxGroup: 1, rate: 0.8, breed: [3,4,5], centers: [[23.00,53.10,.07],[22.85,53.70,.08]] },
  { id: 'ruppell', common: "Rüppell's fox", sci: 'Vulpes rueppellii', kind: 'fauna', group: 'Mammal', status: 'LC', maxGroup: 2, rate: 2, breed: [3,4], centers: [[23.20,52.80,.08],[23.45,53.40,.08],[22.90,54.00,.08]] },
  { id: 'redfox', common: 'Arabian red fox', sci: 'Vulpes vulpes arabica', kind: 'fauna', group: 'Mammal', status: 'LC', maxGroup: 2, rate: 2.5, breed: [3,4], centers: [[23.14,53.60,.06],[23.68,53.72,.05],[24.03,52.75,.05]] },
  { id: 'hare', common: 'Cape hare', sci: 'Lepus capensis', kind: 'fauna', group: 'Mammal', status: 'LC', maxGroup: 2, rate: 3, centers: [[23.65,53.20,.10],[23.20,53.90,.08]] },
  { id: 'courser', common: 'Cream-coloured courser', sci: 'Cursorius cursor', kind: 'fauna', group: 'Bird', status: 'LC', maxGroup: 4, rate: 1.5, breed: [3,4,5], centers: [[23.80,52.40,.08],[23.75,53.60,.08]] },
  { id: 'hooplark', common: 'Greater hoopoe-lark', sci: 'Alaemon alaudipes', kind: 'fauna', group: 'Bird', status: 'LC', maxGroup: 2, rate: 2, breed: [2,3,4], centers: [[23.60,52.90,.10],[23.40,53.70,.10]] },
  { id: 'monitor', common: 'Desert monitor', sci: 'Varanus griseus', kind: 'fauna', group: 'Reptile', status: 'LC', maxGroup: 1, rate: 0.8, months: [3,4,5,6,7,8,9,10], centers: [[23.05,53.30,.07],[23.20,54.20,.07]] },
  { id: 'ghaf', common: 'Ghaf tree', sci: 'Prosopis cineraria', kind: 'flora', group: 'Tree', status: 'NE', national: true, maxGroup: 6, rate: 2.5, breed: [3,4,5], centers: [[23.62,53.68,.04],[23.35,52.90,.05],[23.12,53.50,.04]] },
  { id: 'arta', common: 'Arta', sci: 'Calligonum comosum', kind: 'flora', group: 'Shrub', status: 'NE', maxGroup: 15, rate: 1.5, breed: [2,3,4], centers: [[23.10,53.00,.10],[22.90,53.80,.10]] },
  { id: 'rimth', common: 'Rimth', sci: 'Haloxylon salicornicum', kind: 'flora', group: 'Shrub', status: 'NE', maxGroup: 20, rate: 1.5, breed: [10,11], centers: [[23.85,52.50,.10],[23.70,53.10,.10]] },
  { id: 'markh', common: 'Markh', sci: 'Leptadenia pyrotechnica', kind: 'flora', group: 'Shrub', status: 'NE', maxGroup: 8, rate: 1.2, breed: [3,4], centers: [[23.30,53.50,.08],[23.50,52.80,.08]] },
  { id: 'cistanche', common: 'Desert hyacinth', sci: 'Cistanche tubulosa', kind: 'flora', group: 'Herb', status: 'NE', national: true, maxGroup: 10, rate: 0.8, months: [2,3,4], breed: [2,3,4], centers: [[24.00,52.20,.05],[23.80,53.00,.04]] },
  { id: 'sidr', common: 'Sidr', sci: 'Ziziphus spina-christi', kind: 'flora', group: 'Tree', status: 'LC', maxGroup: 4, rate: 0.8, centers: [[23.13,53.75,.04],[23.12,53.45,.04]] },
  { id: 'arfaj', common: 'Arfaj', sci: 'Rhanterium epapposum', kind: 'flora', group: 'Shrub', status: 'NE', maxGroup: 25, rate: 1.5, breed: [3,4], centers: [[23.75,52.95,.06],[23.55,53.60,.06]] },
  { id: 'mangrove', common: 'Grey mangrove', sci: 'Avicennia marina', kind: 'flora', group: 'Tree', status: 'LC', national: true, maxGroup: 30, rate: 0.6, centers: [[24.06,53.40,.015],[24.09,52.62,.015]] }
];

BIO.SP = {};
BIO.SPECIES.forEach(s => { BIO.SP[s.id] = s; });

/* Sensitive = location is generalised for non-authority users (anti-poaching practice). */
BIO.isSensitive = s => !!s && s.kind === 'fauna' && (BIO.STATUS[s.status].threatened || s.national);
/* Of conservation concern = triggers alerts and drives risk scoring. */
BIO.isConcern = s => !!s && (BIO.STATUS[s.status].threatened || s.status === 'NT' || !!s.national);

BIO.PALETTE = { fauna: ['#8a5a2b','#b07a3c','#6b4f2a','#a0522d'], flora: ['#4f7a3a','#6b8e23','#3d6b45','#7a8b3a'] };

/* Placeholder "photo" for demo observations (used when a record has no photo). */
BIO.photoCache = {};
BIO.placeholderPhoto = function (spId) {
  if (BIO.photoCache[spId]) return BIO.photoCache[spId];
  const s = BIO.SP[spId] || { common: spId, sci: '', kind: 'fauna' };
  const pal = BIO.PALETTE[s.kind] || BIO.PALETTE.fauna;
  const c = pal[(spId.length + (s.common || '').length) % pal.length];
  const init = (s.common || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 3).toUpperCase();
  const e = t => String(t).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160" viewBox="0 0 240 160">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3e3c3"/><stop offset="1" stop-color="#d9b98a"/></linearGradient></defs>
<rect width="240" height="160" fill="url(#g)"/><path d="M0 120 Q60 95 120 115 T240 108 V160 H0Z" fill="#c9a46e"/>
<circle cx="120" cy="70" r="34" fill="${c}"/><text x="120" y="80" font-family="sans-serif" font-size="26" font-weight="700" fill="#fff" text-anchor="middle">${e(init)}</text>
<text x="120" y="135" font-family="sans-serif" font-size="13" fill="#3b2a14" text-anchor="middle">${e(s.common)}</text>
<text x="120" y="152" font-family="sans-serif" font-size="10" fill="#5b4a34" text-anchor="middle">no photo for this record</text></svg>`;
  return (BIO.photoCache[spId] = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
};
