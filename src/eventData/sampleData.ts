import type {
  EventState,
  Flight,
  LaunchAssignment,
  LaunchPad,
  Rocket,
  Team,
} from './types';
import { standardPads } from './pads';
import { standardFees, standardCheckpoints, standardOpsPipeline } from './seeds';
import { irec2026Scheme } from '../scoring';

/**
 * Seeded from a published collegiate-rocketry team list
 * (Published_Team_List_06-08-26.pdf) — 144 teams across the 10K/30K/45K
 * COTS · SRAD · multi-stage categories. Rocket names / detailed specs aren't in
 * the roster, so each team gets a rocket stub with its target altitude; fill the
 * rest from /input or the /team-portal. Team brand colours are derived
 * deterministically from the team name so every graphic looks distinct.
 */

const T = '2026-06-08T08:00:00.000Z';

/** [teamNumber, teamName, university, cityRegion, country, division, altitudeFt|null, propulsion|null] */
type Raw = [string, string, string, string, string, string, number | null, string | null];

const RAW: Raw[] = [
  ["2","GRT","Grinnell College","Grinnell, Iowa","USA","10K COTS",10000,"COTS"],
  ["3","KRT","Kennesaw State University","Marietta, Georgia","USA","10K COTS",10000,"COTS"],
  ["4","LUNAR","Lamar University","Beaumont, Texas","USA","10K COTS",10000,"COTS"],
  ["5","NU Rocketry","University of Newcastle, Australia","Newcastle","Australia","10K COTS",10000,"COTS"],
  ["6","Quantum","Erciyes University - Quantum","Kayseri","Turkey","10K COTS",10000,"COTS"],
  ["7","1.5 ART","Cukurova University","Adana","Turkey","10K COTS",10000,"COTS"],
  ["8","Kapsul Azak","Duzce University","Duzce","Turkey","10K COTS",10000,"COTS"],
  ["9","Kuara Rocket Team","Gazi University","Yenimahalle, Ankara","Turkey","10K COTS",10000,"COTS"],
  ["10","KAPSUL Konuralp","KTO Karatay University","Konya","Turkey","10K COTS",10000,"COTS"],
  ["11","METUOR Space","Middle East Technical University","Ankara","Turkey","10K COTS",10000,"COTS"],
  ["12","NEU Kapsul Bozdogan","Necmettin Erbakan University","Meram, Konya","Turkey","10K COTS",10000,"COTS"],
  ["13","TOBB ETU Rocketry","TOBB University of Economics and Technology","Ankara, Turkiye","Turkey","10K COTS",10000,"COTS"],
  ["15","ATHR","Universiti Teknologi Malaysia","Skudai, Johor","Malaysia","10K COTS",10000,"COTS"],
  ["18","SEDS UNLV","University of Nevada, Las Vegas","Las Vegas, Nevada","USA","10K COTS",10000,"COTS"],
  ["19","CRAC","California State University, Chico","Chico, California","USA","10K COTS",10000,"COTS"],
  ["22","AURA","Auburn University","Auburn, Alabama","USA","10K COTS",10000,"COTS"],
  ["24","SOAR","University of South Florida","Tampa, Florida","USA","10K COTS",10000,"COTS"],
  ["25","KXR","University of Central Florida","Orlando, Florida","USA","10K COTS",10000,"COTS"],
  ["27","Kocatepe Rocket Team","Afyon Kocatepe University","Afyonkarahisar","Turkey","10K COTS",10000,"COTS"],
  ["28","Zenith Rocket Team","Atilim University","Golbasi, Ankara","Turkey","10K COTS",10000,"COTS"],
  ["29","Ege Aerospace","Ege University","İzmir","Turkey","10K COTS",10000,"COTS"],
  ["30","LURA","Lehigh University","Bethlehem, Pennsylvania","USA","10K COTS",10000,"COTS"],
  ["31","AeroBears","Lenoir Rhyne University","Lenoir, North Carolina","USA","DEMO",null,null],
  ["32","LUR","Liberty University","Lynchburg, Virginia","USA","10K COTS",10000,"COTS"],
  ["35","FFR","National Yang Ming Chiao Tung University","Hsinchu ,Taiwan","Taiwan ROC","10K COTS",10000,"COTS"],
  ["38","UGA Rocketry","University of Georgia","Athens, Georgia","USA","10K COTS",10000,"COTS"],
  ["40","ODRC","Old Dominion University","Norfolk, Virginia","USA","10K COTS",10000,"COTS"],
  ["41","Volta Rocketry","Universidad de Antioquia","Carmen de Viboral, Antioquia","Colombia","10K COTS",10000,"COTS"],
  ["42","River City Rocketry","University of Louisville","Louisville, KY","USA","10K COTS",10000,"COTS"],
  ["43","UMass Rocket Team","University of Massachusetts - Amherst","Amherst, Massachusetts","USA","10K COTS",10000,"COTS"],
  ["44","WAARP","University of Michigan - Ann Arbor","Ann Arbor, Michigan","USA","10K COTS",10000,"COTS"],
  ["45","MASA-Dearborn","University of Michigan - Dearborn","Dearborn, Michigan","USA","10K COTS",10000,"COTS"],
  ["46","Husker Rocketry","University of Nebraska - Lincoln","Lincoln, NE","USA","10K COTS",10000,"COTS"],
  ["47","Longhorn Rocketry Association","University of Texas - Austin","Austin, Texas","USA","10K COTS",10000,"COTS"],
  ["48","Falcon Aeronautics and Space Team","University of Texas - Permian Basin","Odessa, Texas","USA","10K COTS",10000,"COTS"],
  ["49","Ram Rocketry","Virginia Commonwealth University","Richmond, Virginia","USA","10K COTS",10000,"COTS"],
  ["50","R@VT","Virginia Tech University","Blacksburg, Virginia","USA","10K COTS",10000,"COTS"],
  ["52","SRT","Sapienza University - Rome","Rome, Lazio","Italy","10K COTS",10000,"COTS"],
  ["53","WAU ROCKETRY","Universiti Sains Malaysia","Nibong Tebal, Penang","Malaysia","10K COTS",10000,"COTS"],
  ["55","AERE","Michigan Tech","Houghton, Michigan","USA","10K COTS",10000,"COTS"],
  ["57","MARS","South Dakota School of Mines and Technology","Rapid City, South Dakota","USA","10K COTS",10000,"COTS"],
  ["58","SHC","University of Alabama - Huntsville","Huntsville, Alabama","USA","10K COTS",10000,"COTS"],
  ["59","RIT Launch Initiative","Rochester Institute of Technology","Rochester, New York","USA","10K COTS",10000,"COTS"],
  ["61","ROCKET PROPULSION CENTRE","COEP Technological University","Pune, Maharashtra","India","10K COTS",10000,"COTS"],
  ["62","TR","Tarleton State University","Stephenville, Texas","USA","10K COTS",10000,"COTS"],
  ["63","ARA","University of Alabama","Tuscaloosa, Alabama","USA","10K COTS",10000,"COTS"],
  ["64","Vancouver Aerospace Club","Washington State University - Vancouver","Vancouver","USA","10K COTS",10000,"COTS"],
  ["65","Waldo's Rocketry Club","Weber State University","Ogden, Utah","USA","10K COTS",10000,"COTS"],
  ["66","UAIR","University of Arizona","Tucson, Arizona","USA","10K COTS",10000,"COTS"],
  ["67","AeroMavs","University of Texas - Arlington","Arlington, Texas","USA","10K COTS",10000,"COTS"],
  ["69","EvRT","Everett Community College","Everett, Washington","USA","10K COTS",10000,"COTS"],
  ["70","TAC","Florida Atlantic University","Boca Raton, Florida","USA","10K COTS",10000,"COTS"],
  ["71","RCR","Georgia Tech","Atlanta, Georgia","USA","10K COTS",10000,"COTS"],
  ["72","Aggie Horizon","Utah State University","Logan, Utah","USA","10K COTS",10000,"COTS"],
  ["73","SCR","University of Houston","Houston, Texas","USA","10K COTS",10000,"COTS"],
  ["74","Liquid Rocketry at Illinois","University of Illinois - Urbana-Champaign","Champaign, Illinois","USA","10K COTS",10000,"COTS"],
  ["75","Jayhawk High Powered Rocketry","University of Kansas","Lawrence, Kansas","USA","10K COTS",10000,"COTS"],
  ["76","SpaceLex","University of Kentucky","Lexington, KY","USA","10K COTS",10000,"COTS"],
  ["78","MSU Rocketry","Michigan State University","East Lansing, Michigan","USA","10K COTS",10000,"COTS"],
  ["79","NRC","New Jersey Institute of Technology","Newark, NJ","USA","10K COTS",10000,"COTS"],
  ["80","Wildcat Rocketry","Central Washington University","Ellensburg, Washington","USA","DEMO",null,null],
  ["81","CUR","Clarkson University","Potsdam, New York","USA","10K COTS",10000,"COTS"],
  ["82","RDL (Rocket Development Lab)","Embry-Riddle Aeronautical University - Prescott","Prescott, Arizona","USA","10K COTS",10000,"COTS"],
  ["83","Rowan Rocketry","Rowan University","Glassboro, NJ","USA","10K COTS",10000,"COTS"],
  ["84","NUSTARS","Northwestern University","Evanston, IL","USA","10K COTS",10000,"COTS"],
  ["85","HANul","Chosun University","Gwangju, Gwangju","South Korea","10K COTS",10000,"COTS"],
  ["86","Ignitors","Texas A&M University - Ignitors","College Station, Texas","USA","10K COTS",10000,"COTS"],
  ["87","Lobo Launch","University of New Mexico","Albuquerque","USA","10K COTS",10000,"COTS"],
  ["88","OSTİMTech Rocket Team","OSTIM Technical University","Ankara, Yenimahalle","Turkey","10K COTS",10000,"COTS"],
  ["90","Penn HPR","University of Pennsylvania","Philadelphia, Pennsylvania","USA","10K COTS",10000,"COTS"],
  ["91","CURE","Clemson University","Clemson, South Carolina","USA","10K COTS",10000,"COTS"],
  ["93","SDSUAC","South Dakota State University","Brookings","USA","10K COTS",10000,"COTS"],
  ["94","RL","University of Texas - Rio Grande Valley","Edinburg, Texas","USA","10K COTS",10000,"COTS"],
  ["96","Stratospartan III","San Jose State University","San Jose, CA","USA","10K COTS",10000,"COTS"],
  ["98","Hurricane Rocketry","University of Tulsa","Tulsa, OK","USA","10K COTS",10000,"COTS"],
  ["99","UVA Rocketry","University of Virginia","Charlottesville, Virginia","USA","10K COTS",10000,"COTS"],
  ["100","Tufts SEDS Rocketry Team","Tufts University","Medford, Massachusetts","USA","10K COTS",10000,"COTS"],
  ["101","PDR","University of California - Merced","Merced, CA","USA","10K COTS",10000,"COTS"],
  ["102","UCSC Rocket Team","University of California - Santa Cruz","Santa Cruz, CA","USA","10K COTS",10000,"COTS"],
  ["103","Vultur Rocketry","National Autonomous University of Mexico","Mexico City","Mexico","10K COTS",10000,"COTS"],
  ["104","Erciyes University, HAVTEK","Erciyes University - HAVTEK","Melikgazi/Kayseri","Turkey","10K COTS",10000,"COTS"],
  ["200","2SPACE","National University of Science and Technology POLITEHNICA Bucharest","BUCHAREST","Romania","30K COTS",30000,"COTS"],
  ["201","StrathAIS","University of Strathclyde","Glasgow","UK","30K COTS",30000,"COTS"],
  ["202","SCS","University of Texas - El Paso","El Paso, Texas","USA","30K COTS",30000,"COTS"],
  ["203","MSP","University of Missouri - Columbia","Columbia, Missouri","USA","30K COTS",30000,"COTS"],
  ["204","ARC","University of North Dakota","Grand Forks, North Dakota","USA","30K COTS",30000,"COTS"],
  ["205","Penguin Powered Rocketry","Youngstown State University","Youngstown, OH","USA","30K COTS",30000,"COTS"],
  ["206","CRT","Case Western Reserve University","Cleveland, Ohio","USA","30K COTS",30000,"COTS"],
  ["207","ITBA","Instituto Tecnológico de Buenos Aires","Buenos Aires","Argentina","30K COTS",30000,"COTS"],
  ["208","WPI HPRC","Worcester Polytechnic Institute","Worcester, Massachusetts","USA","30K COTS",30000,"COTS"],
  ["209","Snowbird","Brigham Young University","Provo, Utah","USA","30K COTS",30000,"COTS"],
  ["210","ITU Lagari Thrust Rocket Team","Istanbul Technical University","Istanbul","Turkey","30K COTS",30000,"COTS"],
  ["211","ParsyRocket","Baskent University","Etimesgut, Ankara","Turkey","30K COTS",30000,"COTS"],
  ["212","VoltaROCKET","Erciyes University -Volta","Kayseri, Melikgazi","Turkey","30K COTS",30000,"COTS"],
  ["213","CUHAR","Chulalongkorn University","Bangkok","Thailand","30K COTS",30000,"COTS"],
  ["214","NRL","Pennsylvania State University","University Park, Pennsylvania","USA","30K COTS",30000,"COTS"],
  ["215","EWU Aerospace Club","Eastern Washington University","Cheney, Washington","USA","30K COTS",30000,"COTS"],
  ["216","SCB","Mississippi State University","Starkville, Mississippi","USA","30K COTS",30000,"COTS"],
  ["218","CU InSpace","Carleton University","Ottawa, Ontario","Canada","30K COTS",30000,"COTS"],
  ["219","RockÉTS","École de technologie supérieure (ÉTS)","Montreal, Quebec","Canada","30K COTS",30000,"COTS"],
  ["220","UBC Rocket","University of British Columbia - Vancouver","Vancouver, BC","Canada","30K COTS",30000,"COTS"],
  ["222","Cowboy Rocketworks","Oklahoma State University","Stillwater, Oklahoma","USA","30K COTS",30000,"COTS"],
  ["300","OSU SCRT","Oregon State University","Corvallis, Oregon","USA","10K COTS",10000,"COTS"],
  ["301","Purdue Space Program","Purdue University","West Lafayette, Indiana","USA","10K SRAD",10000,"SRAD"],
  ["302","RRS","Rensselaer Polytechnic Institute","Troy, NY","USA","10K SRAD",10000,"SRAD"],
  ["304","KSU-HPRT","Kent State University","Kent, Ohio","USA","10K SRAD",10000,"SRAD"],
  ["306","SOAR","University of Pittsburgh","Pittsburgh, Pennsylvania","USA","10K SRAD",10000,"SRAD"],
  ["307","RAS – SR","Texas Tech University","Lubbock, Texas","USA","10K SRAD",10000,"SRAD"],
  ["308","CR","University of Texas - Dallas","Richardson, Texas","USA","10K SRAD",10000,"SRAD"],
  ["309","Projeto Jupiter","University of São Paulo","São Paulo","Brazil","10K SRAD",10000,"SRAD"],
  ["310","Space Dragons Rocketry Team","Aeronautical University In Queretaro","Colon, Querétaro","Mexico","10K SRAD",10000,"SRAD"],
  ["312","UFABC Rocket Design","Federal University of ABC","São Paulo","Brazil","10K SRAD",10000,"SRAD"],
  ["313","IITB Rocket Team","Indian Institute of Technology Bombay","Powai, Mumbai","India","10K SRAD",10000,"SRAD"],
  ["314","thrustMIT","Manipal Institute of Technology, Manipal","Manipal, Karnataka","India","10K SRAD",10000,"SRAD"],
  ["315","UCIRPS","University of California - Irvine","Irvine, California","USA","10K SRAD",10000,"SRAD"],
  ["316","Team Sammard","Vellore Institute of Technology","Vellore, Tamil Nadu","India","10K SRAD",10000,"SRAD"],
  ["317","GW SEAS Rocket Team","George Washington University","Washington, D.C.","USA","10K SRAD",10000,"SRAD"],
  ["318","MRL - SAERO","Instituto Tecnológico y de Estudios Superiores de Monterrey","Monterrey","Mexico","10K SRAD",10000,"SRAD"],
  ["400","UMN RK","University of Minnesota - Twin Cities","Minneapolis, Minnesota","USA","30K SRAD",30000,"SRAD"],
  ["401","BSLI","Ohio State University","Columbus, Ohio","USA","30K SRAD",30000,"SRAD"],
  ["402","WVUER","West Virginia University","Morgantown, West Virginia","USA","30K SRAD",30000,"SRAD"],
  ["403","Duke AERO, Duke University","Duke University","Durham, North Carolina","USA","30K SRAD",30000,"SRAD"],
  ["404","AstroJays Rocketry","Johns Hopkins University","Blatimore, Maryland","USA","30K SRAD",30000,"SRAD"],
  ["405","Bulldog Rocketry","University of Minnesota - Duluth","Duluth, Minnesota","USA","30K SRAD",30000,"SRAD"],
  ["406","SARP","University of Washington - Seattle","Seattle, Washington","USA","30K SRAD",30000,"SRAD"],
  ["407","TRT","University of Maryland - College Park","College Park, Maryland","USA","30K SRAD",30000,"SRAD"],
  ["408","ARC","University of Texas - San Antonio","San Antonio, Texas","USA","30K SRAD",30000,"SRAD"],
  ["500","Astro at Baylor Rocketry","Baylor University","Waco, Texas","USA","30K MULTI-STAGE",30000,"Multi-stage"],
  ["501","Atomic Aggies","New Mexico State University","Las Cruces","USA","30K MULTI-STAGE",30000,"Multi-stage"],
  ["503","Minerva Rockets","Universidade Federal do Rio de Janeiro (UFRJ)","Rio de Janeiro","Brazil","10K SRAD",10000,"SRAD"],
  ["602","ERFSEDS","Embry-Riddle Aeronautical University - Daytona","Daytona Beach, Florida","USA","45K MULTI-STAGE",45000,"Multi-stage"],
  ["603","Akronauts Rocket Design Team","University of Akron","Akron, Ohio","USA","45K MULTI-STAGE",45000,"Multi-stage"],
  ["604","MetRocketry","Toronto Metropolitan University","Toronto, ON","Canada","45K MULTI-STAGE",45000,"Multi-stage"],
  ["605","GAUL","Universite Laval","Quebec, Quebec","Canada","45K MULTI-STAGE",45000,"Multi-stage"],
  ["700","SEDS@ASU","Arizona State University","Tempe, Arizona","USA","10K SRAD",10000,"Hybrid / Liquid"],
  ["701","CRT","Cornell University","Ithaca, New York","USA","10K SRAD",10000,"Hybrid / Liquid"],
  ["702","Abhyuday","Indian Institute of Technology Madras","Chennai, Tamil Nadu","India","10K COTS",10000,"COTS"],
  ["703","CyRoc","Iowa State University","Ames, Iowa","USA","10K COTS",10000,"COTS"],
  ["705","HIVE","RMIT University","Melbourne, Victoria","Australia","10K SRAD",10000,"Hybrid / Liquid"],
  ["706","Rocket Propulsion Lab (SLU RPL)","Saint Louis University","St. Louis, Missouri","USA","10K SRAD",10000,"Hybrid / Liquid"],
  ["707","SOAR","University of Calgary","Calgary, Alberta","Canada","10K SRAD",10000,"Hybrid / Liquid"],
  ["708","USYD Rocketry Team","University of Sydney","Sydney, NSW","Australia","10K SRAD",10000,"Hybrid / Liquid"],
  ["709","UB SEDS","University at Buffalo","Amherst, New York","USA","10K SRAD",10000,"Hybrid / Liquid"],
  ["801","SRT","Texas A&M University - SRT","College Station, Texas","USA","30K SRAD",30000,"Hybrid / Liquid"],
];

/** Deterministic, distinct brand colours from a team name. */
function colorsFromName(name: string): { primary: string; secondary: string; accent: string } {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  return {
    primary: hsl(hue, 72, 50),
    secondary: hsl(hue, 30, 88),
    accent: hsl((hue + 165) % 360, 85, 56),
  };
}

function hsl(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const to = (x: number) =>
    Math.round(255 * x)
      .toString(16)
      .padStart(2, '0');
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`;
}

export function makeSampleEventState(): EventState {
  const teams: Team[] = RAW.map(([num, name, uni, city, country, div, , prop]) => {
    const c = colorsFromName(name);
    return {
      id: `team-${num}`,
      teamNumber: num,
      teamName: name.toUpperCase(),
      universityName: uni,
      city,
      country,
      division: div,
      category: prop ?? undefined,
      primaryColor: c.primary,
      secondaryColor: c.secondary,
      accentColor: c.accent,
      active: true,
      approvedForBroadcast: true,
      createdAt: T,
      updatedAt: T,
    };
  });

  const rockets: Rocket[] = RAW.map(([num, , , , , , ft]) => ({
    id: `rkt-${num}`,
    teamId: `team-${num}`,
    rocketName: '',
    expectedAltitude: ft ? `${ft.toLocaleString()} FT` : 'TBD',
    expectedAltitudeFt: ft ?? undefined,
    approvedForBroadcast: true,
    createdAt: T,
    updatedAt: T,
  }));

  const t = (i: number) => teams[i] ?? teams[0];
  const pads = standardPads();
  const setPad = (id: string, status: LaunchPad['status'], i: number, note?: string) => {
    const p = pads.find((x) => x.id === id);
    if (!p) return;
    p.status = status;
    p.currentTeamId = t(i).id;
    p.currentRocketId = `rkt-${t(i).teamNumber}`;
    p.currentAssignmentId = `asn-${i}`;
    if (note) p.note = note;
  };
  setPad('pad-A1', 'ready', 0);
  setPad('pad-B1', 'loading', 1);
  setPad('pad-C1', 'hold', 2, 'Wind hold — 18 kt gusts');

  const asn = (i: number, status: LaunchAssignment['status'], pos?: number, padId?: string): LaunchAssignment => ({
    id: `asn-${i}`,
    teamId: t(i).id,
    rocketId: `rkt-${t(i).teamNumber}`,
    padId,
    status,
    queuePosition: pos,
    updatedAt: T,
  });
  const assignments: LaunchAssignment[] = [
    asn(0, 'ready', undefined, 'pad-A1'),
    asn(1, 'loading', undefined, 'pad-B1'),
    asn(2, 'hold', undefined, 'pad-C1'),
    asn(3, 'on_deck', 1),
    asn(4, 'queued', 2),
    asn(5, 'queued', 3),
    asn(6, 'waiting', 4),
  ];

  const flight = (i: number, actualFt: number): Flight => ({
    id: `flt-${t(i).teamNumber}`,
    teamId: t(i).id,
    rocketId: `rkt-${t(i).teamNumber}`,
    status: 'recovered',
    launchTime: '09:30',
    expectedAltitude: rockets[i]?.expectedAltitude,
    expectedAltitudeFt: rockets[i]?.expectedAltitudeFt,
    actualAltitude: `${actualFt.toLocaleString()} FT`,
    actualAltitudeFt: actualFt,
    officialAltitude: `${actualFt.toLocaleString()} FT`,
    officialAltitudeFt: actualFt,
    recoveryStatus: 'recovered',
    score: String(850 + (i % 50)),
    scoreValue: 850 + (i % 50),
    createdAt: T,
    updatedAt: T,
  });
  const flights: Flight[] = [flight(7, 10342), flight(8, 9875)];

  return {
    eventId: 'irec-2026',
    version: 1,
    meta: {
      name: 'ROCKETS.watch',
      edition: 'Launch Day 2026',
      location: 'Midland · Texas',
      eventRecordFt: 46891,
      eventRecordHolder: 'STANDING RECORD',
    },
    range: {
      status: 'range_open',
      message: 'Range green — Pad A cleared for launch',
      windKt: 11,
      temperatureF: 92,
      ceiling: 'Unlimited',
      updatedAt: T,
    },
    teams,
    rockets,
    pads,
    assignments,
    flights,
    media: [],
    submissions: [],
    audit: [{ id: 'aud-seed', at: T, actor: 'system', action: 'seed', detail: `Loaded ${teams.length} teams from published roster` }],
    lowerThirds: { people: [], onAir: false, updatedAt: T },
    fees: standardFees('irec-2026'),
    payments: [],
    checkpoints: standardCheckpoints('irec-2026'),
    checkpointSubmissions: [],
    rubrics: irec2026Scheme.defaultRubrics('irec-2026'),
    scoreSheets: [],
    judgeAssignments: [],
    ledgerEntries: [],
    teamScores: [],
    sessions: [],
    sessionSlots: [],
    awards: [],
    opsPipelines: [standardOpsPipeline('irec-2026')],
  };
}
