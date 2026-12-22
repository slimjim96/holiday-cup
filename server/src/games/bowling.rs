use crate::protocol::{
    BowlingBallPoint, BowlingFrameBox, BowlingPhase, BowlingPinOutcome, BowlingPlayerSheet,
    BowlingRollRecord, BowlingStateSnapshot,
};
use std::collections::HashMap;
use std::f64::consts::PI;

pub const LANE_HALF_W: f64 = 1.75; // 42 inches = 3.5 ft total width
const GUTTER_CENTER_X: f64 = 2.08;
const PIT_Y: f64 = 66.0;
const PIT_HALF_W: f64 = 2.15;
const BALL_RADIUS: f64 = 0.35;
const PIN_RADIUS: f64 = 0.20;
/// How far a flying pin reaches when the ball arrives at the ideal speed. It decides how often a
/// good hit carries, so it sets the strike rate more than anything else here.
const PIN_REACH: f64 = 0.30;
const IDEAL_POWER: f64 = 0.76; // middle of the green zone on the speed meter
/// Twice the real 4.3, because a pin tips over instead of soaking up the whole hit. Lower values
/// make the ball veer off instead of driving through the rack.
const BALL_TO_PIN_MASS: f64 = 9.0;
const BALL_BOUNCE: f64 = 0.6;
const PIN_BOUNCE: f64 = 0.75;
const TOPPLE_SPEED: f64 = 2.0; // a slower brush leaves the next pin standing
const DECK_START_Y: f64 = 58.6;
const DECK_SLICES: usize = 6; // pins cover half a foot per step, so contacts need finer steps

const AIM_TIMEOUT_MS: u64 = 35_000;
const ROLL_PAUSE_MS: u64 = 2_600;
const FRAME_SUMMARY_MS: u64 = 6_000;

/// Authentic 10-pin triangle positions in feet (Pin 1 at 60ft, 12-inch spacing).
pub const PIN_POSITIONS: [(u8, f64, f64); 10] = [
    (1, 0.0, 60.0),
    (2, -0.5, 60.866),
    (3, 0.5, 60.866),
    (4, -1.0, 61.732),
    (5, 0.0, 61.732),
    (6, 1.0, 61.732),
    (7, -1.5, 62.598),
    (8, -0.5, 62.598),
    (9, 0.5, 62.598),
    (10, 1.5, 62.598),
];

#[derive(Debug, Clone)]
pub struct BowlingPlayerMeta {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
}

#[derive(Debug, Clone)]
struct FrameRolls {
    rolls: Vec<u8>,
    complete: bool,
}

impl FrameRolls {
    fn new() -> Self {
        Self {
            rolls: Vec::new(),
            complete: false,
        }
    }
}

#[derive(Debug, Clone)]
pub struct BowlingMatch {
    pub total_frames: u8,
    pub current_frame: u8, // 1..=10
    pub roll_in_frame: u8, // 1, 2, or 3
    pub standing_pins: Vec<u8>,
    pub phase: BowlingPhase,
    pub turn_order: Vec<String>,
    pub current_turn_index: usize,
    pub phase_ends_at_ms: Option<u64>,
    pub last_roll: Option<BowlingRollRecord>,
    pub players: HashMap<String, BowlingPlayerMeta>,
    frames_by_player: HashMap<String, Vec<FrameRolls>>,
    pub cup_awarded: bool,
    bumpers: bool,
}

impl BowlingMatch {
    pub fn new(players: Vec<BowlingPlayerMeta>, bumpers: bool, now_ms: u64) -> Self {
        let turn_order: Vec<String> = players.iter().map(|p| p.id.clone()).collect();
        let mut player_map = HashMap::new();
        let mut frames_by_player = HashMap::new();
        for p in players {
            frames_by_player.insert(p.id.clone(), (0..10).map(|_| FrameRolls::new()).collect());
            player_map.insert(p.id.clone(), p);
        }

        Self {
            total_frames: 10,
            current_frame: 1,
            roll_in_frame: 1,
            standing_pins: (1..=10).collect(),
            phase: BowlingPhase::Aiming,
            turn_order,
            current_turn_index: 0,
            phase_ends_at_ms: Some(now_ms + AIM_TIMEOUT_MS),
            last_roll: None,
            players: player_map,
            frames_by_player,
            cup_awarded: false,
            bumpers,
        }
    }

    pub fn active_player_id(&self) -> Option<&str> {
        if matches!(
            self.phase,
            BowlingPhase::Aiming | BowlingPhase::BallRolling | BowlingPhase::RollPause
        ) {
            self.turn_order.get(self.current_turn_index).map(|s| s.as_str())
        } else {
            None
        }
    }

    pub fn submit_roll(
        &mut self,
        player_id: &str,
        lane_x: f64,
        power: f64,
        spin: f64,
        timed_out: bool,
        now_ms: u64,
    ) -> Result<(), String> {
        if self.phase != BowlingPhase::Aiming {
            return Err("Not currently accepting a roll.".into());
        }
        let expected = self
            .turn_order
            .get(self.current_turn_index)
            .ok_or_else(|| "No active bowler.".to_string())?;
        if expected != player_id {
            return Err("It is not your turn to bowl.".into());
        }

        let meta = self
            .players
            .get(player_id)
            .cloned()
            .unwrap_or_else(|| BowlingPlayerMeta {
                id: player_id.to_string(),
                name: "Bowler".to_string(),
                initials: "BWL".to_string(),
                color: "#38f9ff".to_string(),
            });

        let clamped_lane_x = lane_x.clamp(-1.0, 1.0);
        let clamped_power = power.clamp(0.08, 1.0);
        let clamped_spin = spin.clamp(-1.0, 1.0);

        let record = simulate_roll(
            &meta,
            self.current_frame,
            self.roll_in_frame,
            &self.standing_pins,
            clamped_lane_x,
            clamped_power,
            clamped_spin,
            timed_out,
            self.bumpers,
        );

        // Apply roll result to player's frame sheet
        let frame_idx = (self.current_frame - 1) as usize;
        if let Some(frames) = self.frames_by_player.get_mut(player_id) {
            if let Some(fr) = frames.get_mut(frame_idx) {
                fr.rolls.push(record.pins_knocked);
                fr.complete = is_frame_complete(self.current_frame, &fr.rolls);
            }
        }

        let roll_ms = ((record.duration_sec * 1000.0).ceil() as u64).clamp(1600, 5200) + 750;
        self.standing_pins = record.pins_remaining.clone();
        self.last_roll = Some(record);
        self.phase = BowlingPhase::BallRolling;
        self.phase_ends_at_ms = Some(now_ms + roll_ms);
        Ok(())
    }

    pub fn tick(&mut self, now_ms: u64) -> bool {
        let Some(ends_at) = self.phase_ends_at_ms else {
            return false;
        };
        if now_ms < ends_at {
            return false;
        }

        match self.phase {
            BowlingPhase::Aiming => {
                if let Some(pid) = self.turn_order.get(self.current_turn_index).cloned() {
                    let _ = self.submit_roll(&pid, 0.0, 0.55, 0.0, true, now_ms);
                    return true;
                }
                false
            }
            BowlingPhase::BallRolling => {
                self.finish_ball_roll(now_ms);
                true
            }
            BowlingPhase::RollPause => {
                // Begin next roll within the same player's frame
                self.phase = BowlingPhase::Aiming;
                self.phase_ends_at_ms = Some(now_ms + AIM_TIMEOUT_MS);
                true
            }
            BowlingPhase::FrameSummary => {
                self.advance_after_frame_summary(now_ms);
                true
            }
            BowlingPhase::MatchComplete => false,
        }
    }

    pub fn manual_advance(&mut self, now_ms: u64) -> bool {
        match self.phase {
            BowlingPhase::RollPause => {
                self.phase = BowlingPhase::Aiming;
                self.phase_ends_at_ms = Some(now_ms + AIM_TIMEOUT_MS);
                true
            }
            BowlingPhase::FrameSummary => {
                self.advance_after_frame_summary(now_ms);
                true
            }
            _ => false,
        }
    }

    fn finish_ball_roll(&mut self, now_ms: u64) {
        let Some(pid) = self.turn_order.get(self.current_turn_index).cloned() else {
            return;
        };
        let frame_idx = (self.current_frame - 1) as usize;
        let frame_complete = self
            .frames_by_player
            .get(&pid)
            .and_then(|fs| fs.get(frame_idx))
            .map(|f| f.complete)
            .unwrap_or(true);

        if frame_complete {
            // Frame finished for this bowler -> display All-Bowlers 10-frame scoreboard!
            self.phase = BowlingPhase::FrameSummary;
            self.phase_ends_at_ms = Some(now_ms + FRAME_SUMMARY_MS);
        } else {
            // More roll(s) left in this bowler's frame (e.g. spare attempt or 10th-frame bonus ball)
            self.roll_in_frame += 1;
            // In frame 10, if all pins were cleared (strike or spare), reset rack to all 10!
            if self.standing_pins.is_empty() {
                self.standing_pins = (1..=10).collect();
            }
            self.phase = BowlingPhase::RollPause;
            self.phase_ends_at_ms = Some(now_ms + ROLL_PAUSE_MS);
        }
    }

    fn advance_after_frame_summary(&mut self, now_ms: u64) {
        if self.current_turn_index + 1 < self.turn_order.len() {
            self.current_turn_index += 1;
            self.roll_in_frame = 1;
            self.standing_pins = (1..=10).collect();
            self.phase = BowlingPhase::Aiming;
            self.phase_ends_at_ms = Some(now_ms + AIM_TIMEOUT_MS);
        } else if self.current_frame < self.total_frames {
            self.current_frame += 1;
            self.current_turn_index = 0;
            self.roll_in_frame = 1;
            self.standing_pins = (1..=10).collect();
            self.phase = BowlingPhase::Aiming;
            self.phase_ends_at_ms = Some(now_ms + AIM_TIMEOUT_MS);
        } else {
            self.phase = BowlingPhase::MatchComplete;
            self.phase_ends_at_ms = None;
        }
    }

    pub fn remove_or_skip_player(&mut self, player_id: &str, now_ms: u64) -> bool {
        if self.phase == BowlingPhase::MatchComplete {
            return false;
        }
        if self.phase == BowlingPhase::Aiming
            && self
                .turn_order
                .get(self.current_turn_index)
                .map(|id| id == player_id)
                .unwrap_or(false)
        {
            let _ = self.submit_roll(player_id, 0.0, 0.5, 0.0, true, now_ms);
            return true;
        }
        false
    }

    pub fn compute_sheets(&self) -> Vec<BowlingPlayerSheet> {
        let mut sheets: Vec<BowlingPlayerSheet> = self
            .turn_order
            .iter()
            .filter_map(|pid| self.players.get(pid))
            .map(|p| {
                let raw_frames = self
                    .frames_by_player
                    .get(&p.id)
                    .cloned()
                    .unwrap_or_else(|| (0..10).map(|_| FrameRolls::new()).collect());
                score_player_sheet(p, &raw_frames)
            })
            .collect();

        sheets.sort_by(|a, b| {
            b.total_score
                .cmp(&a.total_score)
                .then_with(|| b.strikes.cmp(&a.strikes))
                .then_with(|| a.player_name.cmp(&b.player_name))
        });
        sheets
    }

    pub fn snapshot(&self, now_ms: u64) -> BowlingStateSnapshot {
        BowlingStateSnapshot {
            total_frames: self.total_frames,
            current_frame: self.current_frame,
            roll_in_frame: self.roll_in_frame,
            standing_pins: self.standing_pins.clone(),
            phase: self.phase,
            turn_order: self.turn_order.clone(),
            current_turn_index: self.current_turn_index,
            active_player_id: self.active_player_id().map(|s| s.to_string()),
            phase_ends_at_ms: self.phase_ends_at_ms,
            server_now_ms: now_ms,
            last_roll: self.last_roll.clone(),
            sheets: self.compute_sheets(),
            bumpers: self.bumpers,
        }
    }
}

fn is_frame_complete(frame_number: u8, rolls: &[u8]) -> bool {
    if frame_number < 10 {
        if rolls.is_empty() {
            return false;
        }
        if rolls[0] == 10 {
            return true; // Strike ends frames 1-9 immediately
        }
        rolls.len() >= 2
    } else {
        // 10th Frame rules:
        // - Strike on roll 1 -> 3 rolls total
        // - Spare on rolls 1+2 -> 3 rolls total
        // - Open on rolls 1+2 -> 2 rolls total
        if rolls.len() < 2 {
            return false;
        }
        if rolls.len() >= 3 {
            return true;
        }
        let r1 = rolls[0];
        let r2 = rolls[1];
        !(r1 == 10 || r1 + r2 == 10)
    }
}

fn score_player_sheet(meta: &BowlingPlayerMeta, raw_frames: &[FrameRolls]) -> BowlingPlayerSheet {
    // Flatten all rolls in order to resolve classic strike/spare lookahead bonuses
    let mut flat_rolls: Vec<u8> = Vec::with_capacity(21);
    let mut frame_start_idx: Vec<usize> = Vec::with_capacity(10);
    for fr in raw_frames {
        frame_start_idx.push(flat_rolls.len());
        flat_rolls.extend_from_slice(&fr.rolls);
    }

    let mut running = 0i32;
    let mut boxes = Vec::with_capacity(10);
    let mut strikes = 0u8;
    let mut spares = 0u8;

    for (idx, fr) in raw_frames.iter().enumerate() {
        let frame_num = (idx + 1) as u8;
        let start = frame_start_idx[idx];
        let display_rolls = format_frame_rolls(frame_num, &fr.rolls);

        if frame_num < 10 {
            if fr.rolls.first() == Some(&10) {
                strikes += 1;
            } else if fr.rolls.len() >= 2 && fr.rolls[0] + fr.rolls[1] == 10 {
                spares += 1;
            }
        } else {
            for (ri, &pins) in fr.rolls.iter().enumerate() {
                if ri == 0 && pins == 10 {
                    strikes += 1;
                } else if ri == 1 {
                    if fr.rolls[0] == 10 && pins == 10 {
                        strikes += 1;
                    } else if fr.rolls[0] < 10 && fr.rolls[0] + pins == 10 {
                        spares += 1;
                    }
                } else if ri == 2 {
                    if pins == 10 && (fr.rolls[1] == 10 || fr.rolls[0] + fr.rolls[1] == 10) {
                        strikes += 1;
                    } else if fr.rolls[0] == 10
                        && fr.rolls[1] < 10
                        && fr.rolls[1] + pins == 10
                    {
                        spares += 1;
                    }
                }
            }
        }

        let cumulative_score = if !fr.complete {
            None
        } else if frame_num < 10 {
            if fr.rolls[0] == 10 {
                // Strike: needs next 2 rolls
                if start + 2 < flat_rolls.len() {
                    running += 10 + flat_rolls[start + 1] as i32 + flat_rolls[start + 2] as i32;
                    Some(running)
                } else {
                    None
                }
            } else if fr.rolls[0] + fr.rolls[1] == 10 {
                // Spare: needs next 1 roll
                if start + 2 < flat_rolls.len() {
                    running += 10 + flat_rolls[start + 2] as i32;
                    Some(running)
                } else {
                    None
                }
            } else {
                running += fr.rolls[0] as i32 + fr.rolls[1] as i32;
                Some(running)
            }
        } else {
            let sum: i32 = fr.rolls.iter().map(|&r| r as i32).sum();
            running += sum;
            Some(running)
        };

        boxes.push(BowlingFrameBox {
            frame_number: frame_num,
            rolls: fr.rolls.clone(),
            display_rolls,
            cumulative_score,
            is_complete: fr.complete,
        });
    }

    // Total score reflects running resolved score plus any pending raw pinfall so leaderboard stays live
    let resolved_total = boxes
        .iter()
        .rev()
        .find_map(|b| b.cumulative_score)
        .unwrap_or(0);
    let pending_pins: i32 = raw_frames
        .iter()
        .enumerate()
        .filter(|(i, _)| boxes[*i].cumulative_score.is_none())
        .flat_map(|(_, f)| f.rolls.iter())
        .map(|&r| r as i32)
        .sum();

    BowlingPlayerSheet {
        player_id: meta.id.clone(),
        player_name: meta.name.clone(),
        player_initials: meta.initials.clone(),
        player_color: meta.color.clone(),
        frames: boxes,
        total_score: resolved_total + pending_pins,
        strikes,
        spares,
    }
}

fn format_roll_char(pins: u8) -> String {
    if pins == 0 {
        "-".to_string()
    } else if pins == 10 {
        "X".to_string()
    } else {
        pins.to_string()
    }
}

fn format_frame_rolls(frame_number: u8, rolls: &[u8]) -> Vec<String> {
    if frame_number < 10 {
        match rolls {
            [] => vec![],
            [10] => vec!["X".to_string()],
            [r1] => vec![format_roll_char(*r1)],
            [r1, r2, ..] => {
                if r1 + r2 == 10 {
                    vec![format_roll_char(*r1), "/".to_string()]
                } else {
                    vec![format_roll_char(*r1), format_roll_char(*r2)]
                }
            }
        }
    } else {
        let mut out = Vec::new();
        if let Some(&r1) = rolls.first() {
            out.push(format_roll_char(r1));
            if let Some(&r2) = rolls.get(1) {
                if r1 < 10 && r1 + r2 == 10 {
                    out.push("/".to_string());
                } else {
                    out.push(format_roll_char(r2));
                }
                if let Some(&r3) = rolls.get(2) {
                    if r1 == 10 && r2 < 10 && r2 + r3 == 10 {
                        out.push("/".to_string());
                    } else {
                        out.push(format_roll_char(r3));
                    }
                }
            }
        }
        out
    }
}

struct SimPin {
    pin_id: u8,
    start_standing: bool,
    standing: bool,
    knocked: bool,
    knock_time: f64,
    start_x: f64,
    start_y: f64,
    x: f64,
    y: f64,
    vx: f64,
    vy: f64,
    fall_angle: f64,
}

pub fn simulate_roll(
    player: &BowlingPlayerMeta,
    frame_number: u8,
    roll_in_frame: u8,
    standing_ids: &[u8],
    lane_x: f64,
    power: f64,
    spin: f64,
    timed_out: bool,
    bumpers: bool,
) -> BowlingRollRecord {
    let mut pins: Vec<SimPin> = PIN_POSITIONS
        .iter()
        .map(|&(id, px, py)| {
            let up = standing_ids.contains(&id);
            SimPin {
                pin_id: id,
                start_standing: up,
                standing: up,
                knocked: false,
                knock_time: 0.0,
                start_x: px,
                start_y: py,
                x: px,
                y: py,
                vx: 0.0,
                vy: 0.0,
                fall_angle: 0.0,
            }
        })
        .collect();

    let mut bx = lane_x * 1.48;
    let mut by = 0.0f64;
    let mut bvx = spin * 0.22; // slight initial drift matching spin
    let mut bvy = 20.5 + power * 13.5; // 20.5..34.0 ft/s (~14..23 mph)
    let mut spin_angle = 0.0f64;
    let mut in_gutter = false;
    let mut hook_left = 1.0f64; // a bumper scrubs most of the hook off the ball
    let mut impact_time: Option<f64> = None;
    let mut deck_mirrored: Option<bool> = None;

    // Too slow and the pins do not carry; too fast and they fly up over their neighbours
    let off_speed = (power - IDEAL_POWER) / 0.24;
    let pin_reach = PIN_RADIUS + PIN_REACH * (1.0 - 0.8 * off_speed * off_speed).max(0.45);

    let dt = 0.012f64;
    let max_steps = 360usize; // up to 4.32s

    let mut trajectory = Vec::with_capacity(110);
    trajectory.push(BowlingBallPoint {
        t: 0.0,
        x: bx,
        y: by,
        spin_angle,
        in_gutter,
    });

    let mut pin_settle_timer = 0.0f64;

    for step in 1..=max_steps {
        let t = step as f64 * dt;

        // 1. Update ball motion
        if by < PIT_Y {
            if !in_gutter {
                // Oil pattern: light skid for first 32 ft, then strong dry-backend hook!
                // Slightly stronger hook at medium speeds (more friction time on dry boards)
                let speed_hook_scale = (36.0 - bvy * 0.45).clamp(16.0, 28.0) / 22.0;
                let hook_accel = if by < 30.0 {
                    spin * 0.35 * speed_hook_scale
                } else if by < 59.5 {
                    spin * 3.10 * speed_hook_scale
                } else {
                    spin * 1.2
                };

                bvx += hook_accel * hook_left * dt;
                // Gentle lane friction on forward velocity
                bvy = (bvy - 0.55 * dt).max(12.0);
                bx += bvx * dt;
                by += bvy * dt;
                spin_angle += (bvy * 0.55 + spin.abs() * 8.0) * dt;

                let rail = LANE_HALF_W - BALL_RADIUS;
                if bumpers && bx.abs() > rail && bx * bvx > 0.0 && by < 59.4 {
                    bx = rail * bx.signum();
                    bvx *= -0.8;
                    hook_left *= 0.25;
                }

                // Gutter drop check before pin deck
                if bx.abs() > LANE_HALF_W && by < 59.4 {
                    in_gutter = true;
                    bx = if bx > 0.0 { GUTTER_CENTER_X } else { -GUTTER_CENTER_X };
                    bvx = 0.0;
                }
            } else {
                by += bvy * dt;
                spin_angle += bvy * 0.5 * dt;
            }
        } else {
            pin_settle_timer += dt;
        }

        // 2. Ball, pins and pin-to-pin chain reactions
        if by >= DECK_START_Y {
            // Same-instant contacts resolve in list order, so mirror it to treat both pockets alike
            let mirrored = *deck_mirrored.get_or_insert(bx < 0.0);
            let slice = dt / DECK_SLICES as f64;
            // The ball has already moved this step; replay that travel in slices
            let rolling = by < PIT_Y;
            let (mut sx, mut sy) = (bx - bvx * dt, by - bvy * dt);
            for i in 0..DECK_SLICES {
                let now = t - dt + slice * (i + 1) as f64;
                sx += bvx * slice;
                sy += bvy * slice;
                if !in_gutter
                    && sy <= 64.5
                    && strike_pins(&mut pins, mirrored, sx, sy, &mut bvx, &mut bvy, now)
                    && impact_time.is_none()
                {
                    impact_time = Some(now);
                }
                scatter_pins(&mut pins, mirrored, pin_reach, slice, now);
            }
            if rolling && !in_gutter {
                bx = sx;
                by = sy;
            }
            bx = bx.clamp(-PIT_HALF_W, PIT_HALF_W);
        }

        // Record trajectory every 2 steps (0.024s)
        if step % 2 == 0 || by >= PIT_Y {
            trajectory.push(BowlingBallPoint {
                t,
                x: (bx * 1000.0).round() / 1000.0,
                y: (by * 1000.0).round() / 1000.0,
                spin_angle: (spin_angle * 100.0).round() / 100.0,
                in_gutter,
            });
        }

        if by >= PIT_Y && pin_settle_timer >= 0.55 {
            break;
        }
    }

    let knocked_count = pins.iter().filter(|p| p.knocked).count() as u8;
    let remaining: Vec<u8> = pins
        .iter()
        .filter(|p| p.standing)
        .map(|p| p.pin_id)
        .collect();

    let started_with_full_rack = standing_ids.len() == 10;
    let is_strike = started_with_full_rack && knocked_count == 10;
    let is_spare = !started_with_full_rack && remaining.is_empty() && knocked_count > 0;
    let is_split = started_with_full_rack
        && !remaining.contains(&1)
        && remaining.len() >= 2
        && has_split_gap(&remaining);

    let duration_sec = trajectory.last().map(|p| p.t).unwrap_or(2.2).max(1.4);

    let pin_outcomes: Vec<BowlingPinOutcome> = pins
        .into_iter()
        .map(|p| BowlingPinOutcome {
            pin_id: p.pin_id,
            start_standing: p.start_standing,
            knocked: p.knocked,
            knock_time: (p.knock_time * 1000.0).round() / 1000.0,
            start_x: p.start_x,
            start_y: p.start_y,
            end_x: (p.x * 1000.0).round() / 1000.0,
            end_y: (p.y * 1000.0).round() / 1000.0,
            fall_angle: if p.knocked {
                (p.fall_angle * 100.0).round() / 100.0
            } else {
                PI * 0.5
            },
        })
        .collect();

    BowlingRollRecord {
        player_id: player.id.clone(),
        player_name: player.name.clone(),
        player_initials: player.initials.clone(),
        player_color: player.color.clone(),
        frame_number,
        roll_in_frame,
        lane_x,
        power,
        spin,
        pins_knocked: knocked_count,
        pins_remaining: remaining,
        is_strike,
        is_spare,
        is_gutter: in_gutter && knocked_count == 0,
        is_split,
        timed_out,
        duration_sec,
        impact_time,
        trajectory,
        pin_outcomes,
    }
}

fn rack_order(mirrored: bool) -> [usize; 10] {
    if mirrored {
        [0, 2, 1, 5, 4, 3, 9, 8, 7, 6]
    } else {
        [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]
    }
}

impl SimPin {
    fn knock(&mut self, vx: f64, vy: f64, now: f64) {
        self.standing = false;
        self.knocked = true;
        self.knock_time = now;
        self.vx = vx;
        self.vy = vy;
        self.fall_angle = vx.atan2(vy.max(0.5));
    }
}

/// Ball against standing pins. Pins leave along the line of contact and the ball gives up momentum.
fn strike_pins(
    pins: &mut [SimPin],
    mirrored: bool,
    ball_x: f64,
    ball_y: f64,
    ball_vx: &mut f64,
    ball_vy: &mut f64,
    now: f64,
) -> bool {
    let mut hit = false;
    for i in rack_order(mirrored) {
        let pin = &mut pins[i];
        let (dx, dy) = (pin.x - ball_x, pin.y - ball_y);
        let dist = dx.hypot(dy);
        if !pin.standing || dist >= BALL_RADIUS + PIN_RADIUS || dist < 1e-6 {
            continue;
        }
        let (nx, ny) = (dx / dist, dy / dist);
        let closing = *ball_vx * nx + *ball_vy * ny;
        if closing <= 0.0 {
            continue;
        }
        let ball_loss = (1.0 + BALL_BOUNCE) * closing / (1.0 + BALL_TO_PIN_MASS);
        let pin_speed = ball_loss * BALL_TO_PIN_MASS;
        pin.knock(nx * pin_speed, ny * pin_speed, now);
        *ball_vx -= nx * ball_loss;
        *ball_vy = (*ball_vy - ny * ball_loss).max(9.0);
        hit = true;
    }
    hit
}

/// Moves fallen pins and lets them take out their neighbours, losing speed with each one they hit.
fn scatter_pins(pins: &mut [SimPin], mirrored: bool, reach: f64, dt: f64, now: f64) {
    let order = rack_order(mirrored);
    for i in order {
        if !pins[i].knocked || pins[i].vx.hypot(pins[i].vy) <= 0.15 {
            continue;
        }
        let drag = 1.0 - 4.4 * dt;
        let mover = &mut pins[i];
        // Clamp pins inside the pin pit boundaries
        mover.x = (mover.x + mover.vx * dt).clamp(-PIT_HALF_W, PIT_HALF_W);
        mover.y = (mover.y + mover.vy * dt).clamp(58.5, 65.8);
        mover.vx *= drag;
        mover.vy *= drag;
        for j in order {
            if j == i || !pins[j].standing {
                continue;
            }
            let (dx, dy) = (pins[j].x - pins[i].x, pins[j].y - pins[i].y);
            let dist = dx.hypot(dy);
            if dist >= reach || dist < 1e-6 {
                continue;
            }
            let (nx, ny) = (dx / dist, dy / dist);
            let closing = pins[i].vx * nx + pins[i].vy * ny;
            if closing < TOPPLE_SPEED {
                continue;
            }
            let passed_on = (1.0 + PIN_BOUNCE) * 0.5 * closing;
            pins[i].vx -= nx * passed_on;
            pins[i].vy -= ny * passed_on;
            pins[j].knock(nx * passed_on, ny * passed_on, now);
        }
    }
}

fn has_split_gap(remaining: &[u8]) -> bool {
    let left_side = remaining.iter().any(|p| matches!(p, 2 | 4 | 7 | 8));
    let right_side = remaining.iter().any(|p| matches!(p, 3 | 6 | 9 | 10));
    left_side && right_side && !remaining.contains(&5)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Lane position and hook of a clean pocket hit at the ideal speed.
    const POCKET: (f64, f64) = (0.84, -0.4);

    fn test_player() -> BowlingPlayerMeta {
        BowlingPlayerMeta {
            id: "b1".into(),
            name: "Alex".into(),
            initials: "ALX".into(),
            color: "#38f9ff".into(),
        }
    }

    #[test]
    fn perfect_300_game_scoring() {
        let p = test_player();
        let mut frames: Vec<FrameRolls> = (0..9)
            .map(|_| FrameRolls {
                rolls: vec![10],
                complete: true,
            })
            .collect();
        frames.push(FrameRolls {
            rolls: vec![10, 10, 10],
            complete: true,
        });

        let sheet = score_player_sheet(&p, &frames);
        assert_eq!(sheet.total_score, 300);
        assert_eq!(sheet.strikes, 12);
        assert_eq!(sheet.frames[9].cumulative_score, Some(300));
        assert_eq!(sheet.frames[9].display_rolls, vec!["X", "X", "X"]);
    }

    #[test]
    fn all_spares_scoring() {
        let p = test_player();
        let mut frames: Vec<FrameRolls> = (0..9)
            .map(|_| FrameRolls {
                rolls: vec![5, 5],
                complete: true,
            })
            .collect();
        frames.push(FrameRolls {
            rolls: vec![5, 5, 5],
            complete: true,
        });

        let sheet = score_player_sheet(&p, &frames);
        assert_eq!(sheet.total_score, 150);
        assert_eq!(sheet.spares, 10);
        assert_eq!(sheet.frames[9].display_rolls, vec!["5", "/", "5"]);
    }

    fn pins_down(lane_x: f64, power: f64, spin: f64) -> u8 {
        let all_pins: Vec<u8> = (1..=10).collect();
        simulate_roll(&test_player(), 1, 1, &all_pins, lane_x, power, spin, false, true).pins_knocked
    }

    /// Share of strikes when each needle stops up to `slack` seconds early or late.
    fn strike_share(lane_x: f64, power: f64, spin: f64, slack: f64) -> f64 {
        let steps = 9;
        let mut strikes = 0;
        for i in 0..steps * steps * steps {
            let miss = |n: i32| (n as f64 / (steps - 1) as f64 * 2.0 - 1.0) * slack;
            let x = lane_x + miss(i % steps) * 2.96;
            let p = power + miss(i / steps % steps) * 1.64;
            let s = spin + miss(i / steps / steps) * 4.15;
            strikes += (pins_down(x.clamp(-1.0, 1.0), p.clamp(0.08, 1.0), s.clamp(-1.0, 1.0)) == 10) as i32;
        }
        strikes as f64 / (steps * steps * steps) as f64
    }

    #[test]
    fn strikes_have_to_be_earned() {
        // Dead centre hits the head pin square on and leaves something standing
        assert!((7..=9).contains(&pins_down(0.0, IDEAL_POWER, 0.0)));
        assert!(pins_down(0.0, 0.55, 0.0) < 10, "an idle bowler's throw must not strike");
        // Stopping every needle somewhere near the middle is no longer a strike machine
        assert!(strike_share(0.0, IDEAL_POWER, 0.0, 0.05) < 0.30);
        // A pocket hit at the right speed is, and at the wrong speed it stops carrying
        assert_eq!(pins_down(POCKET.0, IDEAL_POWER, POCKET.1), 10);
        let tight = strike_share(POCKET.0, IDEAL_POWER, POCKET.1, 0.008);
        assert!(tight > 0.45, "precise pocket shots should usually strike, got {tight}");
        assert!(strike_share(POCKET.0, 1.0, POCKET.1, 0.03) < 0.12);
    }

    #[test]
    fn ball_drives_through_the_rack() {
        let all_pins: Vec<u8> = (1..=10).collect();
        let roll = simulate_roll(&test_player(), 1, 1, &all_pins, POCKET.0, IDEAL_POWER, POCKET.1, false, true);
        let entry = roll.trajectory.iter().rfind(|t| t.y < 59.0).unwrap();
        let exit = roll.trajectory.last().unwrap();
        assert!((exit.x - entry.x).abs() < 1.0, "veered from {} to {}", entry.x, exit.x);
        for i in 0..200 {
            let (x, spin) = (i as f64 / 100.0 - 1.0, (i % 21) as f64 / 10.0 - 1.0);
            let roll = simulate_roll(&test_player(), 1, 1, &all_pins, x, 0.5, spin, false, true);
            assert!(roll.trajectory.iter().all(|t| t.x.abs() <= PIT_HALF_W));
        }
    }

    #[test]
    fn both_pockets_play_the_same() {
        for i in 0..200 {
            let (x, p, s) = (i as f64 / 200.0, 0.3 + (i % 8) as f64 * 0.1, (i % 21) as f64 / 10.0 - 1.0);
            assert_eq!(pins_down(x, p, s), pins_down(-x, p, -s), "x {x} p {p} s {s}");
        }
    }

    #[test]
    fn deterministic_pocket_hit_and_gutter() {
        let p = test_player();
        let all_pins: Vec<u8> = (1..=10).collect();

        // Strong pocket curve from right side hooking left into 1-3 pocket
        let r1 = simulate_roll(&p, 1, 1, &all_pins, 0.55, 0.85, -0.42, false, false);
        let r2 = simulate_roll(&p, 1, 1, &all_pins, 0.55, 0.85, -0.42, false, false);
        assert_eq!(r1.pins_knocked, r2.pins_knocked);
        assert_eq!(r1.trajectory.len(), r2.trajectory.len());
        assert!(
            r1.pins_knocked >= 8,
            "Expected strong pocket shot to knock at least 8 pins, knocked {}",
            r1.pins_knocked
        );

        // Extreme edge + outward spin goes into gutter
        let gutter = simulate_roll(&p, 1, 1, &all_pins, 0.95, 0.6, 0.8, false, false);
        assert!(gutter.is_gutter);
        assert_eq!(gutter.pins_knocked, 0);

        // The same throw stays on the lane with bumpers up
        let saved = simulate_roll(&p, 1, 1, &all_pins, 0.95, 0.6, 0.8, false, true);
        assert!(!saved.is_gutter);
        assert!(saved.trajectory.iter().all(|t| !t.in_gutter));
        assert!(saved.pins_knocked > 0);
    }
}
