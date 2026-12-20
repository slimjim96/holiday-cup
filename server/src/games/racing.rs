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
}

#[derive(Debug, Clone)]
pub struct RacingMatch {
    pub track: RacingTrack,
    pub phase: RacingPhase,
    pub started_at_ms: u64,
    pub race_go_at_ms: u64,
    pub phase_ends_at_ms: Option<u64>,
    racers: HashMap<String, RacerRuntime>,
    pub dirty: bool,
    pub cup_awarded: bool,
}

impl RacingMatch {
    pub fn new(seed: u64, players: Vec<RacingPlayerMeta>, now_ms: u64) -> Self {
        let track = generate_track(seed);
        let mut racers = HashMap::new();

        for (idx, p) in players.into_iter().take(MAX_RACING_PLAYERS).enumerate() {
            // Staggered 2-by-2 Formula starting grid
            let lane_x = if idx % 2 == 0 { -0.34 } else { 0.34 };
            let start_progress = -((idx as f64) * 5.0);
            racers.insert(
                p.id.clone(),
                RacerRuntime {
                    meta: p,
                    grid_slot: (idx + 1) as u8,
                    progress: start_progress,
                    lane_x,
                    speed: 0.0,
                    lap: 1,
                    boosting: false,
                    spinning: false,
                    finished: false,
                    finish_time_ms: None,
                    last_update_ms: now_ms,
                    cup_points_awarded: 0,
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
        if r.finished {
            return;
        }

        // Anti-cheat sanity bound on max progress jump per elapsed interval
        let dt_sec = ((now_ms.saturating_sub(r.last_update_ms)) as f64 / 1000.0).clamp(0.02, 2.0);
        let max_delta = dt_sec * 245.0 + 35.0;
        let clamped_progress = progress
            .clamp(r.progress - 12.0, r.progress + max_delta)
            .clamp(-40.0, total_dist);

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

            // Once first car finishes, cap remaining race to a crisp grace window
            let grace_end = now_ms + POST_WINNER_GRACE_MS;
            if let Some(cur_end) = self.phase_ends_at_ms {
                if grace_end < cur_end {
                    self.phase_ends_at_ms = Some(grace_end);
                }
            }
        }

        self.dirty = true;

        // If every racer has crossed the finish line, complete immediately!
        if !self.racers.is_empty() && self.racers.values().all(|x| x.finished) {
            self.finalize_race();
        }
    }

    pub fn tick(&mut self, now_ms: u64) -> bool {
        let mut changed = false;

        match self.phase {
            RacingPhase::Countdown => {
                if let Some(ends) = self.phase_ends_at_ms {
                    if now_ms >= ends {
                        self.phase = RacingPhase::Racing;
                        self.race_go_at_ms = now_ms;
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
        self.phase = RacingPhase::RaceComplete;
        self.phase_ends_at_ms = None;

        // Assign placement Cup points based on final ranked order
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
            if let Some(r) = self.racers.get_mut(pid) {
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
    while z < LAP_LENGTH - 220.0 {
        let len = rng.range(160.0, 310.0).min(LAP_LENGTH - 220.0 - z);
        let make_straight = rng.next_f64() < 0.22;
        let curve = if make_straight {
            0.0
        } else {
            last_dir = -last_dir;
            last_dir * rng.range(0.35, 0.92)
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
    let mut objects = Vec::new();
    let mut next_id = 1u32;
    let lanes = [-0.62, 0.0, 0.62];

    let mut oz = 150.0f64;
    while oz < LAP_LENGTH - 120.0 {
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
}
