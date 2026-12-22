use crate::protocol::{
    RacerStateView, RacingPhase, RacingStateSnapshot, RacingTrack, TrackObjectDef, TrackObjectKind,
    TrackSegmentDef, MAX_RACING_PLAYERS,
};
use std::collections::HashMap;

pub const LAP_LENGTH: f64 = 2_400.0;
pub const TOTAL_LAPS: u8 = 2;
const COUNTDOWN_MS: u64 = 3_400;
const RACE_MAX_DURATION_MS: u64 = 95_000;
const POST_WINNER_GRACE_MS: u64 = 16_000;

const TRACK_NAMES: &[&str] = &[
    "NEON FUJI SPEEDWAY",
    "SUNSET COAST CIRCUIT",
    "ALPINE TURBO PASS",
    "STARLIGHT GRAND PRIX",
    "RETRO MONZA '84",
];

const PLACEMENT_POINTS: &[i32] = &[120, 100, 85, 70, 55, 45, 35, 25];

/// CPU rivals join until the grid holds this many cars.
const GRID_SIZE: usize = 6;
const GRID_ROW_GAP: f64 = 6.0;

// Shared with client/src/games/racing/racingPhysics.ts so CPU cars obey the player's limits.
const TOP_SPEED: f64 = 174.0;
const TURBO_SPEED: f64 = 236.0;
const SPEED_TO_UNITS: f64 = 0.62;
const STEER_RATE: f64 = 1.5;
const CORNER_PUSH: f64 = 3.2;
const CURVE_BLEND: f64 = 22.0;
const TRAFFIC_SPEED_UNITS: f64 = 38.0;
const CAR_LENGTH: f64 = 5.0;
const CAR_WIDTH: f64 = 0.24;

/// Corners sharper than this cannot be taken flat out.
const TIGHT_CURVE: f64 = 0.8;

/// Name, initials, colour and pace (share of top speed held on a straight).
/// Colours avoid the avatar palette entries dealt to whoever else fits on the grid.
const RIVALS: &[(&str, &str, &str, f64)] = &[
    ("TURBO TESS", "TES", "#f4f8ff", 1.02),
    ("LASER LOU", "LOU", "#8a5cff", 0.995),
    ("NEON NICK", "NIK", "#4df5a5", 0.97),
    ("PIXEL PAT", "PAT", "#ff4d4d", 0.945),
    ("VECTOR VAL", "VAL", "#ff8a29", 0.915),
];

#[derive(Clone)]
struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self {
            state: seed.wrapping_add(0x9E37_79B9_7F4A_7C15),
        }
    }

    fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn next_f64(&mut self) -> f64 {
        (self.next_u64() >> 11) as f64 / ((1u64 << 53) as f64)
    }

    fn range(&mut self, min: f64, max: f64) -> f64 {
        min + (max - min) * self.next_f64()
    }
}

#[derive(Debug, Clone)]
pub struct RacingPlayerMeta {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
}

#[derive(Debug, Clone)]
struct RacerRuntime {
    meta: RacingPlayerMeta,
    grid_slot: u8,
    progress: f64,
    lane_x: f64,
    speed: f64,
    lap: u8,
    boosting: bool,
    spinning: bool,
    finished: bool,
    finish_time_ms: Option<u64>,
    last_update_ms: u64,
    cup_points_awarded: i32,
    driver: Option<CpuDriver>,
}

#[derive(Debug, Clone)]
struct CpuDriver {
    pace: f64,
    /// Where this driver likes to sit on a straight.
    home_lane: f64,
    boost_sec: f64,
    spin_sec: f64,
    last_object: u32,
}

/// Where a car is right now, for CPU drivers judging traffic.
struct CarSpot {
    id: String,
    progress: f64,
    lane_x: f64,
    speed: f64,
}

#[derive(Debug, Clone)]
pub struct RacingMatch {
    pub track: RacingTrack,
    pub phase: RacingPhase,
    pub started_at_ms: u64,
    pub race_go_at_ms: u64,
    pub phase_ends_at_ms: Option<u64>,
    racers: HashMap<String, RacerRuntime>,
    last_tick_ms: u64,
    pub dirty: bool,
    pub cup_awarded: bool,
}

impl RacingMatch {
    pub fn new(seed: u64, players: Vec<RacingPlayerMeta>, now_ms: u64) -> Self {
        let track = generate_track(seed);
        let mut racers = HashMap::new();

        // CPU rivals line up in front, so everyone playing has cars to chase from the start
        let humans: Vec<RacingPlayerMeta> = players.into_iter().take(MAX_RACING_PLAYERS).collect();
        let rivals = RIVALS
            .iter()
            .take(GRID_SIZE.saturating_sub(humans.len()))
            .enumerate()
            .map(|(i, (name, initials, color, pace))| {
                let meta = RacingPlayerMeta {
                    id: format!("cpu-{}", i + 1),
                    name: name.to_string(),
                    initials: initials.to_string(),
                    color: color.to_string(),
                };
                let driver = CpuDriver {
                    pace: *pace,
                    home_lane: [-0.4, 0.4, 0.05, -0.55, 0.55][i % 5],
                    boost_sec: 0.0,
                    spin_sec: 0.0,
                    last_object: 0,
                };
                (meta, Some(driver))
            });
        let grid = rivals.chain(humans.into_iter().map(|h| (h, None)));

        for (idx, (meta, driver)) in grid.enumerate() {
            // Staggered 2-by-2 Formula starting grid
            let lane_x = if idx % 2 == 0 { -0.34 } else { 0.34 };
            racers.insert(
                meta.id.clone(),
                RacerRuntime {
                    meta,
                    grid_slot: (idx + 1) as u8,
                    progress: -(idx as f64 * GRID_ROW_GAP),
                    lane_x,
                    speed: 0.0,
                    lap: 1,
                    boosting: false,
                    spinning: false,
                    finished: false,
                    finish_time_ms: None,
                    last_update_ms: now_ms,
                    cup_points_awarded: 0,
                    driver,
                },
            );
        }

        Self {
            track,
            phase: RacingPhase::Countdown,
            started_at_ms: now_ms,
            race_go_at_ms: now_ms + COUNTDOWN_MS,
            phase_ends_at_ms: Some(now_ms + COUNTDOWN_MS),
            racers,
            last_tick_ms: now_ms,
            dirty: true,
            cup_awarded: false,
        }
    }

    pub fn update_racer(
        &mut self,
        player_id: &str,
        progress: f64,
        lane_x: f64,
        speed: f64,
        boosting: bool,
        spinning: bool,
        now_ms: u64,
    ) {
        if self.phase != RacingPhase::Racing {
            return;
        }
        let total_dist = self.track.lap_length * (self.track.total_laps as f64);
        let Some(r) = self.racers.get_mut(player_id) else {
            return;
        };
        if r.finished || r.driver.is_some() {
            return;
        }

        // Anti-cheat sanity bound on max progress jump per elapsed interval
        let dt_sec = ((now_ms.saturating_sub(r.last_update_ms)) as f64 / 1000.0).clamp(0.02, 2.0);
        let max_delta = dt_sec * 245.0 + 35.0;
        let clamped_progress = progress
            .clamp(r.progress - 12.0, r.progress + max_delta)
            .clamp(-60.0, total_dist);

        r.progress = clamped_progress;
        r.lane_x = lane_x.clamp(-1.35, 1.35);
        r.speed = speed.clamp(0.0, 260.0);
        r.boosting = boosting;
        r.spinning = spinning;
        r.last_update_ms = now_ms;

        let lap = ((r.progress.max(0.0) / self.track.lap_length).floor() as u8 + 1)
            .min(self.track.total_laps);
        r.lap = lap;

        if r.progress >= total_dist {
            r.finished = true;
            r.progress = total_dist;
            r.finish_time_ms = Some(now_ms.saturating_sub(self.race_go_at_ms));
            r.boosting = false;
            r.spinning = false;

            // Once the first person finishes, cap remaining race to a crisp grace window
            let grace_end = now_ms + POST_WINNER_GRACE_MS;
            if let Some(cur_end) = self.phase_ends_at_ms {
                if grace_end < cur_end {
                    self.phase_ends_at_ms = Some(grace_end);
                }
            }
        }

        self.dirty = true;

        // Nobody should sit and wait for CPU cars once the people are home
        if self.people_finished() {
            self.finalize_race();
        }
    }

    fn people_finished(&self) -> bool {
        let mut people = self.racers.values().filter(|r| r.driver.is_none()).peekable();
        people.peek().is_some() && people.all(|r| r.finished)
    }

    /// Advances the CPU rivals by `dt` seconds.
    fn drive_rivals(&mut self, dt: f64, now_ms: u64) {
        let spots: Vec<CarSpot> = self
            .racers
            .values()
            .filter(|r| !r.finished)
            .map(|r| CarSpot {
                id: r.meta.id.clone(),
                progress: r.progress,
                lane_x: r.lane_x,
                speed: r.speed,
            })
            .collect();
        let lead_person = self
            .racers
            .values()
            .filter(|r| r.driver.is_none())
            .map(|r| r.progress)
            .fold(f64::NEG_INFINITY, f64::max);
        let race_sec = now_ms.saturating_sub(self.race_go_at_ms) as f64 / 1000.0;
        let total_dist = self.track.lap_length * self.track.total_laps as f64;

        for r in self.racers.values_mut() {
            if r.finished {
                continue;
            }
            let Some(driver) = r.driver.as_mut() else {
                continue;
            };
            driver.boost_sec = (driver.boost_sec - dt).max(0.0);
            driver.spin_sec = (driver.spin_sec - dt).max(0.0);

            // Ease off when well clear of the leading person, push when well behind
            let gap = ((r.progress - lead_person) / 300.0).clamp(-1.0, 1.0);
            let effort = driver.pace * (1.0 - gap * if gap > 0.0 { 0.2 } else { 0.05 });

            // Slow in time for the tightest thing coming up
            let mut target = TOP_SPEED * effort;
            if driver.boost_sec > 0.0 {
                target = TURBO_SPEED * 0.94;
            }
            for ahead in [0.0, 15.0, 30.0, 45.0, 60.0] {
                let limit = corner_speed(curve_at(&self.track, r.progress + ahead)) * (0.86 + 0.1 * effort);
                target = target.min(limit + ahead * 1.2);
            }

            // Clip the inside of a corner; settle back to the home lane on a straight
            let bend = curve_at(&self.track, r.progress + 35.0);
            let mut lane = if bend.abs() > 0.3 {
                bend.signum() * 0.5 + driver.home_lane * 0.2
            } else {
                driver.home_lane
            };

            // Aim for turbo pads, steer round everything else
            for obj in &self.track.objects {
                let dz = lap_gap(&self.track, object_lap_z(&self.track, obj, race_sec), r.progress);
                if !(-CAR_LENGTH..75.0).contains(&dz) {
                    continue;
                }
                let dx = obj.lane_x - lane;
                if obj.kind == TrackObjectKind::TurboPad {
                    if dx.abs() < 0.5 && bend.abs() < 0.3 {
                        lane = obj.lane_x;
                    }
                } else if dx.abs() < 0.42 {
                    lane = if obj.lane_x > 0.0 { obj.lane_x - 0.5 } else { obj.lane_x + 0.5 };
                }
            }

            // Pull out to pass, and never drive through the car in front
            for other in spots.iter().filter(|o| o.id != r.meta.id) {
                let dz = other.progress - r.progress;
                let dx = other.lane_x - r.lane_x;
                if dz > 0.0 && dz < 26.0 && dx.abs() < 0.32 && r.speed > other.speed - 4.0 {
                    let room_left = other.lane_x > 0.0;
                    lane = other.lane_x + if room_left { -0.45 } else { 0.45 };
                    if dz < CAR_LENGTH + 2.0 && dx.abs() < CAR_WIDTH {
                        target = target.min(other.speed * 0.96);
                        r.speed = r.speed.min(other.speed + 6.0);
                    }
                }
                if dz.abs() < CAR_LENGTH && dx.abs() < CAR_WIDTH {
                    // Contact: lean apart, and a shove from behind carries the front car forward
                    let away = if dx == 0.0 { driver.home_lane.signum() } else { -dx.signum() };
                    r.lane_x += away * (CAR_WIDTH - dx.abs()) * (dt * 6.0).min(0.5);
                    if dz < 0.0 && other.speed > r.speed {
                        r.speed += (other.speed - r.speed) * 0.35;
                    }
                }
            }

            if driver.spin_sec > 0.0 {
                target = target.min(95.0);
            }
            let rate = if r.speed < 90.0 { 115.0 } else { 72.0 };
            let rate = if driver.boost_sec > 0.0 { 190.0 } else { rate };
            r.speed = if target > r.speed {
                (r.speed + rate * dt).min(target)
            } else {
                (r.speed - 165.0 * dt).max(target)
            };

            let ratio = r.speed / TOP_SPEED;
            let reach = STEER_RATE * (ratio * 1.4).clamp(0.1, 1.0) * 0.8 * dt;
            r.lane_x = (r.lane_x + (lane.clamp(-0.82, 0.82) - r.lane_x).clamp(-reach, reach)).clamp(-1.0, 1.0);
            r.progress = (r.progress + r.speed * SPEED_TO_UNITS * dt).min(total_dist);

            for obj in &self.track.objects {
                if obj.id == driver.last_object {
                    continue;
                }
                let dz = lap_gap(&self.track, object_lap_z(&self.track, obj, race_sec), r.progress);
                if dz.abs() > CAR_LENGTH || (obj.lane_x - r.lane_x).abs() > 0.27 {
                    continue;
                }
                driver.last_object = obj.id;
                match obj.kind {
                    TrackObjectKind::TurboPad => driver.boost_sec = 1.5,
                    TrackObjectKind::OilSlick => {
                        driver.spin_sec = 0.9;
                        r.speed *= 0.66;
                    }
                    TrackObjectKind::Barrier | TrackObjectKind::TrafficCar => r.speed *= 0.45,
                }
            }

            r.boosting = driver.boost_sec > 0.0;
            r.spinning = driver.spin_sec > 0.0;
            r.lap = ((r.progress.max(0.0) / self.track.lap_length).floor() as u8 + 1).min(self.track.total_laps);
            if r.progress >= total_dist {
                r.finished = true;
                r.finish_time_ms = Some(now_ms.saturating_sub(self.race_go_at_ms));
                r.boosting = false;
                r.spinning = false;
            }
        }
        self.dirty = true;
    }

    pub fn tick(&mut self, now_ms: u64) -> bool {
        let mut changed = false;

        match self.phase {
            RacingPhase::Countdown => {
                if let Some(ends) = self.phase_ends_at_ms {
                    if now_ms >= ends {
                        self.phase = RacingPhase::Racing;
                        self.race_go_at_ms = now_ms;
                        self.last_tick_ms = now_ms;
                        self.phase_ends_at_ms = Some(now_ms + RACE_MAX_DURATION_MS);
                        for r in self.racers.values_mut() {
                            r.last_update_ms = now_ms;
                        }
                        self.dirty = false;
                        return true;
                    }
                }
            }
            RacingPhase::Racing => {
                if let Some(ends) = self.phase_ends_at_ms {
                    if now_ms >= ends {
                        self.finalize_race();
                        self.dirty = false;
                        return true;
                    }
                }
                let dt = now_ms.saturating_sub(self.last_tick_ms) as f64 / 1000.0;
                self.last_tick_ms = now_ms;
                self.drive_rivals(dt.min(0.25), now_ms);
                if self.dirty {
                    self.dirty = false;
                    changed = true;
                }
            }
            RacingPhase::RaceComplete => {}
        }

        changed
    }

    fn finalize_race(&mut self) {
        // With everyone home, credit CPU cars still circulating with the time they were on for
        if self.people_finished() {
            let total_dist = self.track.lap_length * self.track.total_laps as f64;
            let last_home = self.racers.values().filter_map(|r| r.finish_time_ms).max().unwrap_or(0);
            for r in self.racers.values_mut().filter(|r| !r.finished) {
                let to_go = (total_dist - r.progress).max(0.0) / (TOP_SPEED * 0.9 * SPEED_TO_UNITS);
                r.finish_time_ms = Some(last_home + (to_go * 1000.0) as u64);
                r.finished = true;
            }
        }
        self.phase = RacingPhase::RaceComplete;
        self.phase_ends_at_ms = None;

        // Cup points follow the finishing order, CPU cars included: beating them is worth something.
        // Only people are paid out, since CPU cars are not room members.
        let ranked_ids: Vec<String> = self
            .sorted_racers()
            .into_iter()
            .map(|r| r.player_id)
            .collect();

        for (idx, pid) in ranked_ids.iter().enumerate() {
            let pts = PLACEMENT_POINTS
                .get(idx)
                .copied()
                .unwrap_or(20);
            if let Some(r) = self.racers.get_mut(pid).filter(|r| r.driver.is_none()) {
                r.cup_points_awarded = pts;
            }
        }
    }

    pub fn sorted_racers(&self) -> Vec<RacerStateView> {
        let mut list: Vec<RacerStateView> = self
            .racers
            .values()
            .map(|r| RacerStateView {
                player_id: r.meta.id.clone(),
                player_name: r.meta.name.clone(),
                player_initials: r.meta.initials.clone(),
                player_color: r.meta.color.clone(),
                grid_slot: r.grid_slot,
                progress: (r.progress * 10.0).round() / 10.0,
                lane_x: (r.lane_x * 1000.0).round() / 1000.0,
                speed: (r.speed * 10.0).round() / 10.0,
                lap: r.lap,
                boosting: r.boosting,
                spinning: r.spinning,
                finished: r.finished,
                finish_time_ms: r.finish_time_ms,
                cup_points_awarded: r.cup_points_awarded,
                is_bot: r.driver.is_some(),
            })
            .collect();

        list.sort_by(|a, b| {
            // Finished racers rank first by fastest finish_time_ms; racing cars rank by progress descending
            match (a.finish_time_ms, b.finish_time_ms) {
                (Some(ta), Some(tb)) => ta.cmp(&tb),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => b
                    .progress
                    .partial_cmp(&a.progress)
                    .unwrap_or(std::cmp::Ordering::Equal)
                    .then_with(|| a.grid_slot.cmp(&b.grid_slot)),
            }
        });

        list
    }

    pub fn snapshot(&self, now_ms: u64) -> RacingStateSnapshot {
        RacingStateSnapshot {
            track: self.track.clone(),
            phase: self.phase,
            started_at_ms: self.started_at_ms,
            phase_ends_at_ms: self.phase_ends_at_ms,
            server_now_ms: now_ms,
            racers: self.sorted_racers(),
        }
    }
}

/// Signed distance along the lap from `progress` to `lap_z`, taking the shorter way round.
fn lap_gap(track: &RacingTrack, lap_z: f64, progress: f64) -> f64 {
    let half = track.lap_length * 0.5;
    (lap_z - progress + half).rem_euclid(track.lap_length) - half
}

fn object_lap_z(track: &RacingTrack, obj: &TrackObjectDef, race_sec: f64) -> f64 {
    match obj.kind {
        TrackObjectKind::TrafficCar => (obj.z + race_sec * TRAFFIC_SPEED_UNITS) % track.lap_length,
        _ => obj.z,
    }
}

/// Track curvature at a point, eased across segment joins.
fn curve_at(track: &RacingTrack, progress: f64) -> f64 {
    let z = progress.rem_euclid(track.lap_length);
    let segs = &track.segments;
    let i = segs.iter().position(|s| z < s.end_z).unwrap_or(segs.len() - 1);
    let here = segs[i].curve;
    let ease = |t: f64| t * t * (3.0 - 2.0 * t);
    let into = z - segs[i].start_z;
    let left = segs[i].end_z - z;
    if into < CURVE_BLEND {
        let prev = segs[(i + segs.len() - 1) % segs.len()].curve;
        prev + (here - prev) * ease(0.5 + 0.5 * into / CURVE_BLEND)
    } else if left < CURVE_BLEND {
        let next = segs[(i + 1) % segs.len()].curve;
        here + (next - here) * ease(0.5 - 0.5 * left / CURVE_BLEND)
    } else {
        here
    }
}

/// Fastest speed at which full steering lock still holds the lane.
fn corner_speed(curve: f64) -> f64 {
    TOP_SPEED * (STEER_RATE / (CORNER_PUSH * curve.abs().max(0.05))).sqrt()
}

pub fn generate_track(seed: u64) -> RacingTrack {
    let mut rng = SplitMix64::new(seed);

    // Build varied sweeping S-curves & rolling hills around the 2,400-unit circuit
    let mut segments = Vec::new();
    // Opening straightaway so the launch off the starting grid feels clean
    segments.push(TrackSegmentDef {
        start_z: 0.0,
        end_z: 220.0,
        curve: 0.0,
        hill: 0.0,
    });
    let mut z = 220.0f64;

    let mut last_dir = 1.0f64;
    let mut since_tight = 1;
    while z < LAP_LENGTH - 220.0 {
        // Mix flat-out sweepers with corners that need a lift, and a tight one at least every third
        let roll = rng.next_f64();
        let (len, bend) = if since_tight >= 3 || (since_tight >= 1 && roll < 0.24) {
            since_tight = 0;
            (rng.range(120.0, 165.0), rng.range(0.9, 1.15))
        } else {
            since_tight += 1;
            if roll < 0.42 {
                (rng.range(140.0, 240.0), 0.0)
            } else if roll < 0.72 {
                (rng.range(180.0, 290.0), rng.range(0.26, 0.44))
            } else {
                (rng.range(150.0, 230.0), rng.range(0.52, 0.66))
            }
        };
        let left = LAP_LENGTH - 220.0 - z;
        // Fold a leftover sliver into this segment so no corner is too short to read
        let len = if left - len < 110.0 { left } else { len };
        let bend = if len > 200.0 { bend.min(0.66) } else { bend };
        let curve = if bend == 0.0 {
            0.0
        } else {
            last_dir = -last_dir;
            last_dir * bend
        };
        let hill = if rng.next_f64() < 0.65 {
            rng.range(-0.65, 0.72)
        } else {
            0.0
        };
        segments.push(TrackSegmentDef {
            start_z: z.round(),
            end_z: (z + len).round(),
            curve: (curve * 100.0).round() / 100.0,
            hill: (hill * 100.0).round() / 100.0,
        });
        z += len;
    }

    // Fast home-stretch straightaway into the start/finish gantry
    segments.push(TrackSegmentDef {
        start_z: z.round(),
        end_z: LAP_LENGTH,
        curve: 0.0,
        hill: 0.0,
    });

    // Scatter Turbo Speed-Up Pads, Oil Slicks, Hazard Barriers, and Traffic Cars
    // Tight corners and their braking zones stay clear: the corner is hazard enough
    let near_tight = |z: f64| {
        segments
            .iter()
            .any(|s| s.curve.abs() > TIGHT_CURVE && z > s.start_z - 95.0 && z < s.end_z)
    };
    let mut objects = Vec::new();
    let mut next_id = 1u32;
    let lanes = [-0.62, 0.0, 0.62];

    let mut oz = 150.0f64;
    while oz < LAP_LENGTH - 120.0 {
        if near_tight(oz) {
            oz += 25.0;
            continue;
        }
        let roll = rng.next_f64();
        let lane_idx = (rng.next_u64() as usize) % lanes.len();
        let lane_x = lanes[lane_idx];

        let kind = if roll < 0.34 {
            TrackObjectKind::TurboPad
        } else if roll < 0.56 {
            TrackObjectKind::OilSlick
        } else if roll < 0.78 {
            TrackObjectKind::Barrier
        } else {
            TrackObjectKind::TrafficCar
        };

        objects.push(TrackObjectDef {
            id: next_id,
            kind,
            z: oz.round(),
            lane_x,
        });
        next_id += 1;

        // Occasionally place a paired Turbo Pad in a neighboring lane as a risk/reward line!
        if kind != TrackObjectKind::TurboPad && rng.next_f64() < 0.30 {
            let alt_lane = lanes[(lane_idx + 1) % lanes.len()];
            objects.push(TrackObjectDef {
                id: next_id,
                kind: TrackObjectKind::TurboPad,
                z: (oz + 12.0).round(),
                lane_x: alt_lane,
            });
            next_id += 1;
        }

        oz += rng.range(78.0, 128.0);
    }

    let name = TRACK_NAMES[(seed as usize) % TRACK_NAMES.len()].to_string();

    RacingTrack {
        seed,
        name,
        lap_length: LAP_LENGTH,
        total_laps: TOTAL_LAPS,
        segments,
        objects,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_track_and_8_player_cap() {
        let t1 = generate_track(987654);
        let t2 = generate_track(987654);
        assert_eq!(t1.name, t2.name);
        assert_eq!(t1.segments.len(), t2.segments.len());
        assert_eq!(t1.objects.len(), t2.objects.len());
        assert!(t1.objects.iter().any(|o| o.kind == TrackObjectKind::TurboPad));
        assert!(t1.objects.iter().any(|o| o.kind != TrackObjectKind::TurboPad));

        // Ensure racing strictly caps active racers at MAX_RACING_PLAYERS (8)
        let players: Vec<RacingPlayerMeta> = (0..12)
            .map(|i| RacingPlayerMeta {
                id: format!("p{}", i),
                name: format!("Racer {}", i),
                initials: format!("R{:02}", i),
                color: "#38f9ff".into(),
            })
            .collect();
        let m = RacingMatch::new(12345, players, 1000);
        assert_eq!(m.sorted_racers().len(), MAX_RACING_PLAYERS);
    }

    fn person(id: &str) -> RacingPlayerMeta {
        RacingPlayerMeta {
            id: id.into(),
            name: id.into(),
            initials: "ME".into(),
            color: "#38f9ff".into(),
        }
    }

    /// Runs a solo race with the person driving at a constant share of top speed.
    fn run_solo(seed: u64, pace: f64) -> (RacingMatch, u64) {
        let mut m = RacingMatch::new(seed, vec![person("me")], 0);
        let mut now = 0;
        while m.phase != RacingPhase::RaceComplete && now < 200_000 {
            now += 80;
            m.tick(now);
            if m.phase == RacingPhase::Racing {
                let me = &m.racers["me"];
                let step = TOP_SPEED * pace * SPEED_TO_UNITS * 0.08;
                m.update_racer("me", me.progress + step, 0.0, TOP_SPEED * pace, false, false, now);
            }
        }
        (m, now)
    }

    #[test]
    fn cpu_rivals_fill_the_grid_ahead_of_people() {
        let solo = RacingMatch::new(7, vec![person("me")], 0);
        let grid = solo.sorted_racers();
        assert_eq!(grid.len(), GRID_SIZE);
        assert_eq!(grid.iter().filter(|r| r.is_bot).count(), GRID_SIZE - 1);
        assert_eq!(grid.last().unwrap().player_id, "me");

        let full = RacingMatch::new(7, (0..7).map(|i| person(&format!("p{i}"))).collect(), 0);
        assert!(full.sorted_racers().iter().all(|r| !r.is_bot));
    }

    #[test]
    fn every_track_has_corners_that_need_braking() {
        for seed in 0..500 {
            let t = generate_track(seed);
            assert_eq!(t.segments.last().unwrap().end_z, LAP_LENGTH);
            let tight = t.segments.iter().filter(|s| corner_speed(s.curve) < TOP_SPEED * 0.9).count();
            assert!(tight >= 2, "seed {seed} only has {tight} braking corners");
            for w in t.segments.windows(2) {
                assert_eq!(w[0].end_z, w[1].start_z);
                assert!(w[1].end_z - w[1].start_z > CURVE_BLEND * 2.0);
            }
        }
    }

    #[test]
    fn rivals_race_at_a_human_pace_and_earn_no_points() {
        for seed in 0..40 {
            let (m, _) = run_solo(seed, 0.9);
            let order = m.sorted_racers();
            for r in order.iter() {
                let sec = r.finish_time_ms.expect("everyone is classified") as f64 / 1000.0;
                assert!((38.0..62.0).contains(&sec), "seed {seed}: {} took {sec}s", r.player_name);
                assert!(!r.is_bot || r.cup_points_awarded == 0);
            }
            let place = order.iter().position(|r| r.player_id == "me").unwrap();
            assert_eq!(order[place].cup_points_awarded, PLACEMENT_POINTS[place]);
        }
    }

    #[test]
    fn rivals_do_not_end_the_race_for_a_slow_person() {
        let (m, ended_at) = run_solo(3, 0.5);
        assert!(m.racers["me"].finished, "a 90 second race fits inside the limit");
        assert!(ended_at > 80_000);
        assert_eq!(m.sorted_racers().last().unwrap().player_id, "me");
    }

    #[test]
    fn rivals_stay_on_the_road_and_out_of_each_other() {
        let (mut stacked, mut samples) = (0, 0);
        for seed in 0..20 {
            let mut m = RacingMatch::new(seed, vec![person("me")], 0);
            for step in 1..700u64 {
                m.tick(step * 80);
                let cars: Vec<_> = m.racers.values().filter(|r| r.driver.is_some() && !r.finished).collect();
                for (i, a) in cars.iter().enumerate() {
                    assert!(a.lane_x.abs() <= 1.0);
                    for b in &cars[i + 1..] {
                        samples += 1;
                        let touching = (a.progress - b.progress).abs() < CAR_LENGTH * 0.5
                            && (a.lane_x - b.lane_x).abs() < CAR_WIDTH * 0.5;
                        stacked += touching as u32;
                    }
                }
            }
        }
        assert!((stacked as f64) < samples as f64 * 0.01, "{stacked} of {samples} car pairs overlapped");
    }
}
