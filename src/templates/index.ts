/**
 * Template barrel — importing this registers every graphics template with the
 * central registry (side-effect imports). The overlay host, controller and
 * dev-preview all import this once. Add a new template's import here and it
 * appears everywhere automatically. See docs/ADD_A_TEMPLATE.md.
 */
import './awardCard/AwardCardTemplate';
import './rocketIntro/RocketIntroTemplate';
import './launchLineup/LaunchLineupTemplate';
import './lowerThirdTeam/LowerThirdTeamTemplate';
import './lowerThirdPeople/LowerThirdPeopleTemplate';
import './rocketStatsHalfScreen/RocketStatsTemplate';
import './onDeckBug/OnDeckBugTemplate';
import './resultsBoard/ResultsBoardTemplate';
import './padStatusCard/PadStatusCardTemplate';
import './teamProfile/TeamProfileTemplate';
import './launchStinger/LaunchStingerTemplate';
import './altitudeComparison/AltitudeComparisonTemplate';
import './eventStatus/EventStatusTemplate';
import './rocketAnatomy/RocketAnatomyTemplate';
import './recordWatch/RecordWatchTemplate';
import './flightTimeline/FlightTimelineTemplate';
import './recoveryStatus/RecoveryStatusTemplate';
import './replayStinger/ReplayStingerTemplate';
import './divisionLeaderboard/DivisionLeaderboardTemplate';
// --- brand + sponsor graphics ---
import './branding/BrandEsraTemplate';
import './branding/BrandIrecTemplate';
import './sponsors/SponsorsTemplate';
// --- live-data graphics (clock + weather) ---
import './timeBug/TimeBugTemplate';
import './weatherBug/WeatherBugTemplate';
import './weatherThird/WeatherThirdTemplate';
import './weatherFull/WeatherFullTemplate';
// --- OpenRocket-driven 3D + flight graphics ---
import './rocketCutaway/RocketCutawayTemplate';
import './rocketExploded/RocketExplodedTemplate';
import './flightTimelinePlanned/FlightTimelinePlannedTemplate';
import './flightLiveTimer/FlightLiveTimerTemplate';
import './rocketLaunch/RocketLaunchTemplate';
