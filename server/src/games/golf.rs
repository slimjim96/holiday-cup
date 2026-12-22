use crate::protocol::{
    EllipseHazard, GolfHole, GolfPhase, GolfPlayerStanding, GolfShotRecord, GolfStateSnapshot,
    HazardKind, TerrainHill, TrajectoryEvent, TrajectoryPoint, TreeObstacle,
};
use std::collections::HashMap;
use std::f64::consts::PI;

const GRAVITY_YDS: f64 = 10.72;
const LAUNCH_ANGLE_RAD: f64 = 36.0 * PI / 180.0;
const AIM_MAX_ANGLE_RAD: f64 = 19.0 * PI / 180.0;
const AIM_TIMEOUT_MS: u64 = 35_000;
const SHOT_SUMMARY_MS: u64 = 8_000; // includes ~2s holding on the ball before the scorecard
const HOLE_SUMMARY_MS: u64 = 8_000;

/// Deterministic splitmix64 PRNG so every room/hole seed generates identical courses & physics.
#[derive(Clone)]
struct DeterministicRng {
    state: u64,
}

impl DeterministicRng {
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

const HOLE_NAMES: &[&str] = &[
    "PINECREST PAR 3",
    "FROSTBYTE RIDGE",
    "SYNTHWAVE COVE",
    "TINSEL LAGOON",
    "NEON PINES",
    "GLACIER GREEN",
    "ARCADE POINT",
    "NORTH POLE DROP",
    "STARLIGHT SUMMIT",
];

#[derive(Debug, Clone)]
pub struct GolfPlayerMeta {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
}

#[derive(Debug, Clone)]
pub struct GolfMatch {
    pub total_holes: u8,
    pub holes: Vec<GolfHole>,
    pub current_hole_index: usize,
    pub phase: GolfPhase,
    pub turn_order: Vec<String>,
    pub current_turn_index: usize,
    pub phase_ends_at_ms: Option<u64>,
    pub current_hole_shots: Vec<GolfShotRecord>,
    pub all_shots: Vec<GolfShotRecord>,
    pub last_shot: Option<GolfShotRecord>,
    pub players: HashMap<String, GolfPlayerMeta>,
    pub cup_awarded: bool,
}

impl GolfMatch {
    pub fn new(total_holes: u8, base_seed: u64, players: Vec<GolfPlayerMeta>, now_ms: u64) -> Self {
        let clamped_holes = match total_holes {
            3 | 6 | 9 => total_holes,
            _ => 3,
        };
        let holes = (0..clamped_holes)
            .map(|idx| generate_hole(idx + 1, base_seed.wrapping_add((idx as u64 + 1) * 7919)))
            .collect();

        let turn_order: Vec<String> = players.iter().map(|p| p.id.clone()).collect();
        let player_map: HashMap<String, GolfPlayerMeta> = players
            .into_iter()
            .map(|p| (p.id.clone(), p))
            .collect();

        Self {
            total_holes: clamped_holes,
            holes,
            current_hole_index: 0,
            phase: GolfPhase::Aiming,
            turn_order,
            current_turn_index: 0,
            phase_ends_at_ms: Some(now_ms + AIM_TIMEOUT_MS),
            current_hole_shots: Vec::new(),
            all_shots: Vec::new(),
            last_shot: None,
            players: player_map,
            cup_awarded: false,
        }
    }

    pub fn active_player_id(&self) -> Option<&str> {
        if self.phase == GolfPhase::Aiming || self.phase == GolfPhase::ShotInFlight {
            self.turn_order.get(self.current_turn_index).map(|s| s.as_str())
        } else {
            None
        }
    }

    pub fn current_hole(&self) -> &GolfHole {
        &self.holes[self.current_hole_index]
    }

    pub fn submit_shot(
        &mut self,
        player_id: &str,
        power: f64,
        aim: f64,
        timed_out: bool,
        now_ms: u64,
    ) -> Result<(), String> {
        if self.phase != GolfPhase::Aiming {
            return Err("Not currently accepting a shot.".into());
        }
        let expected = self
            .turn_order
            .get(self.current_turn_index)
            .ok_or_else(|| "No active golfer.".to_string())?;
        if expected != player_id {
            return Err("It is not your turn to shoot.".into());
        }

        let meta = self
            .players
            .get(player_id)
            .cloned()
            .unwrap_or_else(|| GolfPlayerMeta {
                id: player_id.to_string(),
                name: "Player".to_string(),
                initials: "PLY".to_string(),
                color: "#38f9ff".to_string(),
            });

        let clamped_power = power.clamp(0.05, 1.0);
        let clamped_aim = aim.clamp(-1.0, 1.0);
        let hole = self.current_hole().clone();

        let record = simulate_shot(&hole, &meta, clamped_power, clamped_aim, timed_out);
        let flight_ms = ((record.duration_sec * 1000.0).ceil() as u64).clamp(1200, 7500) + 750;

        self.last_shot = Some(record.clone());
        self.current_hole_shots.push(record.clone());
        self.all_shots.push(record);

        self.phase = GolfPhase::ShotInFlight;
        self.phase_ends_at_ms = Some(now_ms + flight_ms);
        Ok(())
    }

    /// Periodic tick to progress timers (shot clock, flight completion, scoreboard pauses).
    /// Returns `true` if state changed and should be broadcast.
    pub fn tick(&mut self, now_ms: u64) -> bool {
        let Some(ends_at) = self.phase_ends_at_ms else {
            return false;
        };
        if now_ms < ends_at {
            return false;
        }

        match self.phase {
            GolfPhase::Aiming => {
                // Shot clock expired: execute a deterministic gentle auto-shot so round-robin never stalls.
                if let Some(pid) = self.turn_order.get(self.current_turn_index).cloned() {
                    let _ = self.submit_shot(&pid, 0.52, 0.25, true, now_ms);
                    return true;
                }
                false
            }
            GolfPhase::ShotInFlight => {
                // Flight done -> show ShotSummary with all scores at end of shot.
                self.phase = GolfPhase::ShotSummary;
                self.phase_ends_at_ms = Some(now_ms + SHOT_SUMMARY_MS);
                true
            }
            GolfPhase::ShotSummary => {
                self.advance_after_shot_summary(now_ms);
                true
            }
            GolfPhase::HoleSummary => {
                self.advance_to_next_hole(now_ms);
                true
            }
            GolfPhase::MatchComplete => false,
        }
    }

    /// Allow host or active golfer to skip waiting during ShotSummary / HoleSummary.
    pub fn manual_advance(&mut self, now_ms: u64) -> bool {
        match self.phase {
            GolfPhase::ShotSummary => {
                self.advance_after_shot_summary(now_ms);
                true
            }
            GolfPhase::HoleSummary => {
                self.advance_to_next_hole(now_ms);
                true
            }
            _ => false,
        }
    }

    fn advance_after_shot_summary(&mut self, now_ms: u64) {
        if self.current_turn_index + 1 < self.turn_order.len() {
            self.current_turn_index += 1;
            self.phase = GolfPhase::Aiming;
            self.phase_ends_at_ms = Some(now_ms + AIM_TIMEOUT_MS);
        } else if self.turn_order.len() <= 1 {
            // Solo mode: skip duplicate HoleSummary and jump right to next hole or match complete
            self.advance_to_next_hole(now_ms);
        } else {
            self.phase = GolfPhase::HoleSummary;
            self.phase_ends_at_ms = Some(now_ms + HOLE_SUMMARY_MS);
        }
    }

    fn advance_to_next_hole(&mut self, now_ms: u64) {
        if self.current_hole_index + 1 < self.holes.len() {
            self.current_hole_index += 1;
            // Rotate turn order each hole for fairness
            if !self.turn_order.is_empty() {
                self.turn_order.rotate_left(1);
            }
            self.current_turn_index = 0;
            self.current_hole_shots.clear();
            self.last_shot = None;
            self.phase = GolfPhase::Aiming;
            self.phase_ends_at_ms = Some(now_ms + AIM_TIMEOUT_MS);
        } else {
            self.phase = GolfPhase::MatchComplete;
            self.phase_ends_at_ms = None;
        }
    }

    pub fn remove_or_skip_player(&mut self, player_id: &str, now_ms: u64) -> bool {
        if self.phase == GolfPhase::MatchComplete {
            return false;
        }
        // If it's currently their turn to aim, skip immediately with a timed-out shot
        if self.phase == GolfPhase::Aiming
            && self
                .turn_order
                .get(self.current_turn_index)
                .map(|id| id == player_id)
                .unwrap_or(false)
        {
            let _ = self.submit_shot(player_id, 0.45, 0.0, true, now_ms);
            return true;
        }
        false
    }

    pub fn compute_standings(&self) -> Vec<GolfPlayerStanding> {
        let hole_num = self.current_hole().hole_number;
        let mut standings: Vec<GolfPlayerStanding> = self
            .players
            .values()
            .map(|p| {
                let mut total_points = 0i32;
                let mut total_distance_ft = 0.0f64;
                let mut holes_played = 0u8;
                let mut hole_in_ones = 0u8;
                let mut current_hole_distance_ft = None;
                let mut current_hole_points = None;
                let mut current_hole_in_water = false;
                let mut current_hole_hio = false;

                for shot in &self.all_shots {
                    if shot.player_id == p.id {
                        total_points += shot.points;
                        total_distance_ft += shot.distance_ft;
                        holes_played += 1;
                        if shot.hole_in_one {
                            hole_in_ones += 1;
                        }
                        if shot.hole_number == hole_num {
                            current_hole_distance_ft = Some(shot.distance_ft);
                            current_hole_points = Some(shot.points);
                            current_hole_in_water = shot.in_water;
                            current_hole_hio = shot.hole_in_one;
                        }
                    }
                }

                GolfPlayerStanding {
                    player_id: p.id.clone(),
                    player_name: p.name.clone(),
                    player_initials: p.initials.clone(),
                    player_color: p.color.clone(),
                    total_points,
                    total_distance_ft: (total_distance_ft * 10.0).round() / 10.0,
                    holes_played,
                    hole_in_ones,
                    current_hole_distance_ft,
                    current_hole_points,
                    current_hole_in_water,
                    current_hole_hio,
                }
            })
            .collect();

        standings.sort_by(|a, b| {
            b.total_points
                .cmp(&a.total_points)
                .then_with(|| {
                    a.total_distance_ft
                        .partial_cmp(&b.total_distance_ft)
                        .unwrap_or(std::cmp::Ordering::Equal)
                })
                .then_with(|| a.player_name.cmp(&b.player_name))
        });

        standings
    }

    pub fn snapshot(&self, now_ms: u64) -> GolfStateSnapshot {
        GolfStateSnapshot {
            total_holes: self.total_holes,
            current_hole_index: self.current_hole_index,
            hole: self.current_hole().clone(),
            phase: self.phase,
            turn_order: self.turn_order.clone(),
            current_turn_index: self.current_turn_index,
            active_player_id: self.active_player_id().map(|s| s.to_string()),
            phase_ends_at_ms: self.phase_ends_at_ms,
            server_now_ms: now_ms,
            current_hole_shots: self.current_hole_shots.clone(),
            last_shot: self.last_shot.clone(),
            standings: self.compute_standings(),
        }
    }
}

pub fn generate_hole(hole_number: u8, seed: u64) -> GolfHole {
    let mut rng = DeterministicRng::new(seed);

    let pin_y = rng.range(115.0, 192.0).round();
    let green_x = rng.range(-12.0, 12.0);
    let green_y = pin_y + rng.range(-4.0, 5.0);
    let green_rx = rng.range(17.5, 22.5);
    let green_ry = rng.range(15.5, 20.5);

    // Pin sits inside the green comfortably away from edges
    let pin_x = (green_x + rng.range(-green_rx * 0.42, green_rx * 0.42)).round();

    let pin_dist = pin_x.hypot(pin_y);
    let club_name = if pin_dist < 132.0 {
        "PITCHING WEDGE"
    } else if pin_dist < 156.0 {
        "8-IRON"
    } else if pin_dist < 178.0 {
        "6-IRON"
    } else {
        "5-IRON"
    }
    .to_string();

    // Calibrate club max distance so power = 0.80 (golden tick on Strength meter)
    // lands right on the pin in calm wind.
    let max_club_distance_yds = (pin_dist / (0.18 + 0.82 * 0.80)).clamp(120.0, 250.0);
    let fairway_width = rng.range(28.0, 38.0);

    // Wind: 0.5 to 14 mph with varied angle (calm breezes to strong crosswinds)
    let wind_speed = rng.range(0.5, 14.0);
    let wind_angle = rng.range(0.0, 2.0 * PI);
    let wind_x = (wind_speed * wind_angle.cos() * 10.0).round() / 10.0;
    let wind_y = (wind_speed * wind_angle.sin() * 10.0).round() / 10.0;

    let mut hazards = Vec::new();

    // 1-2 Water hazards placed near green front/sides or mid-fairway flank
    let water_count = if rng.next_f64() < 0.65 { 1 } else { 2 };
    for i in 0..water_count {
        let side = if (i == 0 && rng.next_f64() < 0.5) || i == 1 {
            1.0
        } else {
            -1.0
        };
        let (wx, wy, rx, ry) = if i == 0 && rng.next_f64() < 0.45 {
            // Front-guarding pond short of the green
            (
                green_x + side * rng.range(10.0, 24.0),
                green_y - green_ry - rng.range(14.0, 26.0),
                rng.range(13.0, 19.0),
                rng.range(9.0, 13.5),
            )
        } else {
            // Side lake alongside green/fairway
            (
                green_x + side * (green_rx + rng.range(13.0, 22.0)),
                green_y + rng.range(-32.0, 10.0),
                rng.range(11.0, 16.0),
                rng.range(16.0, 24.0),
            )
        };

        if !point_in_ellipse(pin_x, pin_y, wx, wy, rx + 5.0, ry + 5.0, 0.0) && wy > 35.0 {
            hazards.push(EllipseHazard {
                kind: HazardKind::Water,
                x: wx,
                y: wy,
                rx,
                ry,
                rotation: rng.range(-0.3, 0.3),
            });
        }
    }

    // 2-3 Sand bunkers guarding the green
    let bunker_angles = [
        rng.range(-2.6, -1.8),
        rng.range(-0.9, -0.2),
        rng.range(0.6, 2.3),
    ];
    for (idx, ang) in bunker_angles.iter().enumerate() {
        if idx == 2 && rng.next_f64() < 0.35 {
            continue;
        }
        let dist_r = rng.range(1.08, 1.32);
        let bx = green_x + ang.cos() * green_rx * dist_r;
        let by = green_y + ang.sin() * green_ry * dist_r;
        let rx = rng.range(6.5, 10.5);
        let ry = rng.range(4.8, 7.8);

        let overlaps_water = hazards.iter().any(|h| {
            h.kind == HazardKind::Water && (bx - h.x).hypot(by - h.y) < (rx + h.rx) * 0.85
        });
        if !overlaps_water && !point_in_ellipse(pin_x, pin_y, bx, by, rx + 3.5, ry + 3.5, 0.0) {
            hazards.push(EllipseHazard {
                kind: HazardKind::Bunker,
                x: bx,
                y: by,
                rx,
                ry,
                rotation: rng.range(-0.5, 0.5),
            });
        }
    }

    // Trees lining the left and right flanks
    let mut trees = Vec::new();
    let tree_count = 7 + (rng.next_u64() % 5) as usize;
    for i in 0..tree_count {
        let side = if i % 2 == 0 { -1.0 } else { 1.0 };
        let ty = rng.range(32.0, green_y + green_ry + 24.0);
        let base_x = fairway_width * 0.5 + rng.range(8.0, 26.0);
        let tx = green_x * (ty / green_y).clamp(0.0, 1.0) + side * base_x;
        let radius = rng.range(3.2, 5.2);
        let height = rng.range(9.5, 14.5);

        let near_green = point_in_ellipse(tx, ty, green_x, green_y, green_rx + 7.0, green_ry + 7.0, 0.0);
        let in_water = hazards.iter().any(|h| {
            h.kind == HazardKind::Water && point_in_ellipse(tx, ty, h.x, h.y, h.rx + 4.0, h.ry + 4.0, h.rotation)
        });
        if !near_green && !in_water {
            trees.push(TreeObstacle {
                x: tx,
                y: ty,
                radius,
                height,
            });
        }
    }

    let name_idx = ((hole_number as usize).wrapping_sub(1) + (seed as usize)) % HOLE_NAMES.len();

    // Generate rolling 3D terrain hills & side mounds (keeps tee box flat and water ponds low)
    let mut hills = Vec::new();
    // Flanking scenic ridges left & right of the fairway for dramatic 3D terrain silhouettes
    let flank_count = 5 + (rng.next_u64() % 3) as usize;
    for i in 0..flank_count {
        let side = if i % 2 == 0 { -1.0 } else { 1.0 };
        let hy = rng.range(38.0, green_y + 38.0);
        let hx = green_x * (hy / green_y).clamp(0.0, 1.0) + side * (fairway_width * 0.55 + rng.range(14.0, 32.0));
        hills.push(TerrainHill {
            x: (hx * 10.0).round() / 10.0,
            y: (hy * 10.0).round() / 10.0,
            radius_x: rng.range(20.0, 34.0),
            radius_y: rng.range(24.0, 42.0),
            height: rng.range(4.2, 9.5),
        });
    }
    // 2 gentle fairway swells / valleys along the shot corridor
    for i in 0..2 {
        let hy = rng.range(46.0 + i as f64 * 45.0, (green_y - 26.0).max(65.0));
        let hx = rng.range(-18.0, 18.0);
        let h_val = if i == 0 {
            rng.range(1.6, 3.4)
        } else {
            rng.range(-2.2, 2.8)
        };
        hills.push(TerrainHill {
            x: (hx * 10.0).round() / 10.0,
            y: (hy * 10.0).round() / 10.0,
            radius_x: rng.range(22.0, 34.0),
            radius_y: rng.range(20.0, 32.0),
            height: (h_val * 10.0).round() / 10.0,
        });
    }
    // Elevated or slightly terraced green plateau (-1.5 .. +4.0 yds)
    let green_elevation = (rng.range(-1.2, 4.2) * 10.0).round() / 10.0;

    let mut hole = GolfHole {
        hole_number,
        seed,
        name: HOLE_NAMES[name_idx].to_string(),
        club_name,
        max_club_distance_yds,
        pin_x,
        pin_y,
        green_x,
        green_y,
        green_rx,
        green_ry,
        fairway_width,
        wind_x,
        wind_y,
        hazards,
        trees,
        hills,
        green_elevation,
        pin_power: 0.80,
        wind_push_right_ft: 0.0,
        wind_push_long_ft: 0.0,
    };
    calibrate_hole(&mut hole);
    hole
}

/// Works out what the HUD should tell the player, using the same physics as a real shot:
/// the power that reaches the pin in calm air over this terrain, and how far the wind
/// moves that shot's first landing point.
fn calibrate_hole(hole: &mut GolfHole) {
    let probe = GolfPlayerMeta {
        id: String::new(),
        name: String::new(),
        initials: String::new(),
        color: String::new(),
    };
    let mut calm = hole.clone();
    calm.wind_x = 0.0;
    calm.wind_y = 0.0;

    let mut best = (f64::MAX, hole.pin_power);
    for step in 60..=100 {
        let power = step as f64 / 100.0;
        let shot = simulate_shot(&calm, &probe, power, 0.0, false);
        if shot.distance_ft < best.0 {
            best = (shot.distance_ft, power);
        }
    }
    hole.pin_power = best.1;

    let still = first_landing(&simulate_shot(&calm, &probe, best.1, 0.0, false));
    let windy = first_landing(&simulate_shot(hole, &probe, best.1, 0.0, false));
    let (dx, dy) = (windy.0 - still.0, windy.1 - still.1);
    let pin_dist = hole.pin_x.hypot(hole.pin_y).max(1.0);
    let (ux, uy) = (hole.pin_x / pin_dist, hole.pin_y / pin_dist);
    hole.wind_push_right_ft = ((dx * uy - dy * ux) * 3.0).round();
    hole.wind_push_long_ft = ((dx * ux + dy * uy) * 3.0).round();
}

fn first_landing(shot: &GolfShotRecord) -> (f64, f64) {
    shot.trajectory
        .iter()
        .find(|p| !matches!(p.event, TrajectoryEvent::None | TrajectoryEvent::Launch))
        .map(|p| (p.x, p.y))
        .unwrap_or((shot.landing_x, shot.landing_y))
}

/// Evaluates the deterministic 3D ground height (yards) at any `(x, y)` on the hole.
/// Identical formula is used by the client 3D terrain mesh renderer so ball flight & ground hug perfectly.
pub fn terrain_height(hole: &GolfHole, x: f64, y: f64) -> f64 {
    // Keep tee box area flat at z = 0
    let tee_blend = ((y - 10.0) / 18.0).clamp(0.0, 1.0);
    let mut h = 0.0f64;

    // Gentle rolling fairway base wave
    h += (y * 0.035).sin() * 0.65 * tee_blend;

    // Smooth Gaussian hill mounds & flanking ridges
    for hill in &hole.hills {
        let dx = (x - hill.x) / hill.radius_x.max(1.0);
        let dy = (y - hill.y) / hill.radius_y.max(1.0);
        let d2 = dx * dx + dy * dy;
        if d2 < 9.0 {
            h += hill.height * (-d2).exp();
        }
    }

    // Smooth green plateau elevation
    let gdx = (x - hole.green_x) / (hole.green_rx * 1.65).max(1.0);
    let gdy = (y - hole.green_y) / (hole.green_ry * 1.65).max(1.0);
    let gd2 = gdx * gdx + gdy * gdy;
    if gd2 < 9.0 {
        h += hole.green_elevation * (-gd2 * 0.85).exp();
    }

    // Depress water hazards cleanly into a level basin
    for haz in &hole.hazards {
        if haz.kind == HazardKind::Water {
            let dx = (x - haz.x) / (haz.rx * 1.25).max(1.0);
            let dy = (y - haz.y) / (haz.ry * 1.25).max(1.0);
            let d2 = dx * dx + dy * dy;
            if d2 < 2.2 {
                let flatten = (-d2 * 1.6).exp();
                h = h * (1.0 - flatten) - 0.6 * flatten;
            }
        }
    }

    h * tee_blend
}

fn point_in_ellipse(px: f64, py: f64, cx: f64, cy: f64, rx: f64, ry: f64, rot: f64) -> bool {
    let dx = px - cx;
    let dy = py - cy;
    let c = rot.cos();
    let s = rot.sin();
    let lx = dx * c + dy * s;
    let ly = -dx * s + dy * c;
    (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1.0
}

fn classify_surface(hole: &GolfHole, x: f64, y: f64) -> &'static str {
    for h in &hole.hazards {
        if h.kind == HazardKind::Water && point_in_ellipse(x, y, h.x, h.y, h.rx, h.ry, h.rotation) {
            return "water";
        }
    }
    for h in &hole.hazards {
        if h.kind == HazardKind::Bunker && point_in_ellipse(x, y, h.x, h.y, h.rx, h.ry, h.rotation) {
            return "bunker";
        }
    }
    if point_in_ellipse(x, y, hole.green_x, hole.green_y, hole.green_rx, hole.green_ry, 0.0) {
        return "green";
    }
    let progress = (y / hole.green_y.max(1.0)).clamp(0.0, 1.0);
    let centerline_x = hole.green_x * progress;
    if y >= -6.0 && y <= hole.green_y + hole.green_ry + 6.0 && (x - centerline_x).abs() <= hole.fairway_width * 0.5 {
        return "fairway";
    }
    "rough"
}

pub fn simulate_shot(
    hole: &GolfHole,
    player: &GolfPlayerMeta,
    power: f64,
    aim: f64,
    timed_out: bool,
) -> GolfShotRecord {
    // Base angle points straight from tee (0,0) to pin (pin_x, pin_y)
    let base_angle = hole.pin_x.atan2(hole.pin_y); // 0 = straight +Y, + = right (+X)
    let shot_angle = base_angle + aim * AIM_MAX_ANGLE_RAD;

    // Desired total travel distance in calm wind on green
    let desired_total_yds = hole.max_club_distance_yds * (0.18 + 0.82 * power);
    let carry_yds = desired_total_yds / 1.11;
    let v0 = ((carry_yds * GRAVITY_YDS) / (2.0 * LAUNCH_ANGLE_RAD).sin()).sqrt();

    let v_horiz = v0 * LAUNCH_ANGLE_RAD.cos();
    let mut vx = v_horiz * shot_angle.sin();
    let mut vy = v_horiz * shot_angle.cos();
    let mut vz = v0 * LAUNCH_ANGLE_RAD.sin();

    let mut x = 0.0f64;
    let mut y = 0.0f64;
    let mut z = 0.05f64;

    let dt = 0.02f64;
    let max_steps = 450usize; // 9 seconds max

    let mut trajectory = Vec::with_capacity(160);
    trajectory.push(TrajectoryPoint {
        t: 0.0,
        x,
        y,
        z,
        event: TrajectoryEvent::Launch,
    });

    let mut in_water = false;
    let mut in_bunker = false;
    let mut hole_in_one = false;
    let mut rolling = false;
    let mut hit_tree_cooldown = 0u32;

    for step in 1..=max_steps {
        let t = step as f64 * dt;
        let mut step_event = TrajectoryEvent::None;

        if !rolling {
            // Airborne physics + wind drift
            let wind_factor = 0.095 * (0.4 + 0.6 * (z / 18.0).clamp(0.0, 1.0));
            vx += hole.wind_x * wind_factor * dt;
            vy += hole.wind_y * wind_factor * dt;
            vz -= GRAVITY_YDS * dt;

            x += vx * dt;
            y += vy * dt;
            z += vz * dt;
        } else {
            // Rolling physics
            let surface = classify_surface(hole, x, y);
            let friction = match surface {
                "green" => 4.4,
                "fairway" => 6.0,
                "bunker" => 14.0,
                "water" => 20.0,
                _ => 8.8,
            };
            let speed = vx.hypot(vy);
            if speed <= friction * dt + 0.12 {
                vx = 0.0;
                vy = 0.0;
            } else {
                let new_speed = speed - friction * dt;
                let ratio = new_speed / speed;
                vx *= ratio;
                vy *= ratio;
            }
            x += vx * dt;
            y += vy * dt;
            z = 0.0;
        }

        // Check tree collisions while low enough
        if hit_tree_cooldown > 0 {
            hit_tree_cooldown -= 1;
        } else {
            for tree in &hole.trees {
                if z < tree.height {
                    let dx = x - tree.x;
                    let dy = y - tree.y;
                    let dist = dx.hypot(dy);
                    if dist < tree.radius && dist > 0.001 {
                        let nx = dx / dist;
                        let ny = dy / dist;
                        let dot = vx * nx + vy * ny;
                        if dot < 0.0 {
                            vx = (vx - 2.0 * dot * nx) * 0.42;
                            vy = (vy - 2.0 * dot * ny) * 0.42;
                            vz = vz.min(1.5) * 0.35;
                            x = tree.x + nx * (tree.radius + 0.1);
                            y = tree.y + ny * (tree.radius + 0.1);
                            step_event = TrajectoryEvent::Tree;
                            hit_tree_cooldown = 12;
                            break;
                        }
                    }
                }
            }
        }

        // Ground contact / bounce / hazard check relative to 3D terrain elevation
        let ground_z = terrain_height(hole, x, y);
        if z <= ground_z {
            z = ground_z;
            let surface = classify_surface(hole, x, y);

            if surface == "water" {
                in_water = true;
                step_event = TrajectoryEvent::Water;
                trajectory.push(TrajectoryPoint {
                    t,
                    x,
                    y,
                    z: ground_z,
                    event: step_event,
                });
                break;
            }

            if !rolling {
                if surface == "bunker" {
                    in_bunker = true;
                    step_event = TrajectoryEvent::Bunker;
                    vx *= 0.30;
                    vy *= 0.30;
                    vz = -vz * 0.15;
                } else {
                    step_event = TrajectoryEvent::Bounce;
                    let (restitution, horiz_keep) = match surface {
                        "green" => (0.28, 0.40),
                        "fairway" => (0.26, 0.36),
                        _ => (0.20, 0.28),
                    };
                    vx *= horiz_keep;
                    vy *= horiz_keep;
                    vz = -vz * restitution;
                }

                if vz < 1.35 {
                    vz = 0.0;
                    rolling = true;
                }
            } else {
                // Gentle slope gravity pull when rolling on hills/greens!
                let eps = 0.6;
                let gx = (terrain_height(hole, x + eps, y) - terrain_height(hole, x - eps, y)) / (2.0 * eps);
                let gy = (terrain_height(hole, x, y + eps) - terrain_height(hole, x, y - eps)) / (2.0 * eps);
                vx -= gx * 5.2 * dt;
                vy -= gy * 5.2 * dt;
                if surface == "bunker" && !in_bunker {
                    in_bunker = true;
                    step_event = TrajectoryEvent::Bunker;
                }
            }
        }

        // Hole-in-One check!
        let dist_to_pin_yds = (x - hole.pin_x).hypot(y - hole.pin_y);
        let horiz_speed = vx.hypot(vy);
        if (z - ground_z).abs() <= 0.38 && dist_to_pin_yds <= 0.68 && horiz_speed < 12.5 {
            x = hole.pin_x;
            y = hole.pin_y;
            z = terrain_height(hole, x, y);
            hole_in_one = true;
            trajectory.push(TrajectoryPoint {
                t,
                x,
                y,
                z,
                event: TrajectoryEvent::HoleInOne,
            });
            break;
        }

        // Stop condition when rolling has come to rest
        if rolling && horiz_speed < 0.15 {
            trajectory.push(TrajectoryPoint {
                t,
                x,
                y,
                z: ground_z,
                event: TrajectoryEvent::Stop,
            });
            break;
        }

        // Record sampled point every 2 steps (0.04s) or on any special event
        if step % 2 == 0 || step_event != TrajectoryEvent::None {
            trajectory.push(TrajectoryPoint {
                t,
                x,
                y,
                z,
                event: step_event,
            });
        }
    }

    let final_surface = if hole_in_one {
        "cup"
    } else if in_water {
        "water"
    } else {
        classify_surface(hole, x, y)
    };

    let raw_dist_ft = (x - hole.pin_x).hypot(y - hole.pin_y) * 3.0;
    let distance_ft = if hole_in_one {
        0.0
    } else if in_water {
        120.0
    } else {
        (raw_dist_ft * 10.0).round() / 10.0
    };

    let points = if hole_in_one {
        150
    } else if in_water {
        0
    } else {
        (100.0 * (-distance_ft / 48.0).exp())
            .round()
            .clamp(5.0, 100.0) as i32
    };

    let duration_sec = trajectory.last().map(|p| p.t).unwrap_or(1.5).max(0.8);

    GolfShotRecord {
        player_id: player.id.clone(),
        player_name: player.name.clone(),
        player_initials: player.initials.clone(),
        player_color: player.color.clone(),
        hole_number: hole.hole_number,
        power,
        aim,
        landing_x: (x * 100.0).round() / 100.0,
        landing_y: (y * 100.0).round() / 100.0,
        distance_ft,
        points,
        in_water,
        in_bunker,
        hole_in_one,
        timed_out,
        surface: final_surface.to_string(),
        duration_sec,
        trajectory,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_shot_and_calibrated_pin_power() {
        let mut hole = generate_hole(1, 424242);
        hole.wind_x = 0.0;
        hole.wind_y = 0.0;
        hole.trees.clear();
        hole.hills.clear();
        hole.green_elevation = 0.0;

        let player = GolfPlayerMeta {
            id: "p1".into(),
            name: "Alex".into(),
            initials: "ALX".into(),
            color: "#38f9ff".into(),
        };

        let s1 = simulate_shot(&hole, &player, 0.80, 0.0, false);
        let s2 = simulate_shot(&hole, &player, 0.80, 0.0, false);

        assert_eq!(s1.distance_ft, s2.distance_ft);
        assert_eq!(s1.points, s2.points);
        assert_eq!(s1.trajectory.len(), s2.trajectory.len());
        assert!(
            s1.distance_ft <= 12.0,
            "Expected calm-wind 80% shot to land near pin, got {} ft (surface={})",
            s1.distance_ft,
            s1.surface
        );
    }

    #[test]
    fn pin_mark_reaches_the_pin_on_real_terrain() {
        let player = GolfPlayerMeta {
            id: "p1".into(),
            name: "Alex".into(),
            initials: "ALX".into(),
            color: "#38f9ff".into(),
        };
        let mut distances: Vec<f64> = (0..200u64)
            .map(|seed| {
                let mut hole = generate_hole(1, seed * 7919 + 13);
                hole.wind_x = 0.0;
                hole.wind_y = 0.0;
                simulate_shot(&hole, &player, hole.pin_power, 0.0, false).distance_ft
            })
            .collect();
        distances.sort_by(f64::total_cmp);
        assert!(distances[100] <= 6.0, "median calm miss was {} ft", distances[100]);
    }
}
