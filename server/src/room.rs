use crate::games::apples::{ApplesMatch, ApplesPlayerMeta};
use crate::games::bowling::{BowlingMatch, BowlingPlayerMeta};
use crate::games::golf::{GolfMatch, GolfPlayerMeta};
use crate::games::poker::{PokerMatch, PokerPlayerMeta};
use crate::games::racing::{RacingMatch, RacingPlayerMeta};
use crate::games::scattergories::{ScatterPlayerMeta, ScattergoriesMatch};
use crate::protocol::{
    ApplesPhase, BowlingPhase, GameKind, GolfPhase, MemberRole, MemberView, PokerPhase,
    RacingPhase, RoomConfig, RoomPhase, RoomSnapshot, ScatterPhase, ServerMessage, ThemeId,
    MAX_ROOM_PLAYERS,
};
use rand::Rng;
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::mpsc;

const AVATAR_COLORS: &[&str] = &[
    "#38f9ff", // Neon Cyan
    "#ff3da6", // Synth Magenta
    "#ffd93d", // Arcade Gold
    "#4dff88", // Laser Green
    "#ff7b3d", // Sunset Orange
    "#b86bff", // Electric Violet
    "#ff4d6d", // Cherry Neon
    "#5ce1e6", // Frost Ice
    "#caff70", // Lime Glow
    "#ff9ef5", // Bubblegum
    "#66b3ff", // Cobalt
    "#ffb84d", // Amber
];

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn make_initials(name: &str) -> String {
    let cleaned: Vec<char> = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_uppercase())
        .collect();
    if cleaned.is_empty() {
        return "PLY".to_string();
    }
    cleaned.into_iter().take(3).collect()
}

const SKIN_TONES: &[&str] = &["#f6d1b8", "#e5b28f", "#c78c62", "#8d5a3b"];
const HAT_STYLES: &[&str] = &["cap", "visor", "beanie", "none"];

#[derive(Debug)]
pub struct Member {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
    pub hat_style: String,
    pub skin_tone: String,
    pub role: MemberRole,
    pub is_host: bool,
    pub connected: bool,
    pub cup_points: i32,
    pub tx: mpsc::UnboundedSender<ServerMessage>,
}

impl Member {
    fn view(&self) -> MemberView {
        MemberView {
            id: self.id.clone(),
            name: self.name.clone(),
            initials: self.initials.clone(),
            color: self.color.clone(),
            hat_style: self.hat_style.clone(),
            skin_tone: self.skin_tone.clone(),
            role: self.role,
            is_host: self.is_host,
            connected: self.connected,
            cup_points: self.cup_points,
        }
    }
}

pub struct Room {
    pub code: String,
    pub config: RoomConfig,
    pub phase: RoomPhase,
    pub members: Vec<Member>,
    pub golf: Option<GolfMatch>,
    pub bowling: Option<BowlingMatch>,
    pub racing: Option<RacingMatch>,
    pub poker: Option<PokerMatch>,
    pub scattergories: Option<ScattergoriesMatch>,
    pub apples: Option<ApplesMatch>,
    pub color_cursor: usize,
    pub last_activity_ms: u64,
}

impl Room {
    pub fn new(code: String, config: RoomConfig) -> Self {
        Self {
            code,
            config,
            phase: RoomPhase::Lobby,
            members: Vec::new(),
            golf: None,
            bowling: None,
            racing: None,
            poker: None,
            scattergories: None,
            apples: None,
            color_cursor: 0,
            last_activity_ms: now_ms(),
        }
    }

    pub fn active_player_count(&self) -> usize {
        self.members
            .iter()
            .filter(|m| m.connected && m.role == MemberRole::Player)
            .count()
    }

    pub fn max_players_for_selected_game(&self) -> usize {
        self.config.selected_game.max_players()
    }

    pub fn add_member(
        &mut self,
        id: String,
        name: String,
        requested_role: MemberRole,
        tx: mpsc::UnboundedSender<ServerMessage>,
    ) -> MemberRole {
        let is_first = self.members.is_empty();
        let trimmed = name.trim();
        let display_name = if trimmed.is_empty() {
            format!("Player {}", self.members.len() + 1)
        } else {
            trimmed.chars().take(20).collect()
        };

        // If joining mid-game or room player slots are full, default to Spectator gracefully
        let actual_role = if self.phase == RoomPhase::InGame {
            MemberRole::Spectator
        } else if requested_role == MemberRole::Player
            && self.active_player_count() >= self.max_players_for_selected_game().min(MAX_ROOM_PLAYERS)
        {
            MemberRole::Spectator
        } else {
            requested_role
        };

        let color = AVATAR_COLORS[self.color_cursor % AVATAR_COLORS.len()].to_string();
        let hat_style = HAT_STYLES[self.color_cursor % HAT_STYLES.len()].to_string();
        let skin_tone = SKIN_TONES[self.color_cursor % SKIN_TONES.len()].to_string();
        self.color_cursor += 1;

        self.members.push(Member {
            id,
            initials: make_initials(&display_name),
            name: display_name,
            color,
            hat_style,
            skin_tone,
            role: actual_role,
            is_host: is_first,
            connected: true,
            cup_points: 0,
            tx,
        });
        self.last_activity_ms = now_ms();
        actual_role
    }

    pub fn remove_member(&mut self, member_id: &str) {
        let was_host = self
            .members
            .iter()
            .find(|m| m.id == member_id)
            .map(|m| m.is_host)
            .unwrap_or(false);

        self.members.retain(|m| m.id != member_id);

        if was_host {
            if let Some(next_host) = self.members.first_mut() {
                next_host.is_host = true;
            }
        }

        if let Some(golf) = &mut self.golf {
            golf.remove_or_skip_player(member_id, now_ms());
        }
        if let Some(bowling) = &mut self.bowling {
            bowling.remove_or_skip_player(member_id, now_ms());
        }
        if let Some(poker) = &mut self.poker {
            poker.handle_disconnect(member_id, now_ms());
        }
        self.last_activity_ms = now_ms();
    }

    pub fn is_host(&self, member_id: &str) -> bool {
        self.members
            .iter()
            .any(|m| m.id == member_id && m.is_host)
    }

    pub fn toggle_role(&mut self, member_id: &str, new_role: MemberRole) -> Result<(), String> {
        if self.phase != RoomPhase::Lobby {
            return Err("Wait until the current round returns to the lobby to switch roles.".into());
        }
        if new_role == MemberRole::Player {
            let currently_player = self
                .members
                .iter()
                .any(|m| m.id == member_id && m.role == MemberRole::Player);
            if !currently_player
                && self.active_player_count() >= self.max_players_for_selected_game()
            {
                return Err(format!(
                    "Player roster is full ({} max for this game). You can still spectate!",
                    self.max_players_for_selected_game()
                ));
            }
        }
        if let Some(m) = self.members.iter_mut().find(|m| m.id == member_id) {
            m.role = new_role;
            self.last_activity_ms = now_ms();
            Ok(())
        } else {
            Err("Member not found.".into())
        }
    }

    pub fn update_appearance(
        &mut self,
        member_id: &str,
        color: Option<String>,
        hat_style: Option<String>,
        skin_tone: Option<String>,
    ) {
        if let Some(m) = self.members.iter_mut().find(|m| m.id == member_id) {
            if let Some(c) = color {
                if AVATAR_COLORS.contains(&c.as_str()) {
                    m.color = c;
                }
            }
            if let Some(h) = hat_style {
                if HAT_STYLES.contains(&h.as_str()) {
                    m.hat_style = h;
                }
            }
            if let Some(s) = skin_tone {
                if SKIN_TONES.contains(&s.as_str()) {
                    m.skin_tone = s;
                }
            }
            self.last_activity_ms = now_ms();
        }
    }

    pub fn start_game(&mut self, requester_id: &str) -> Result<(), String> {
        if !self.is_host(requester_id) {
            return Err("Only the room host can start the game.".into());
        }
        if !self.config.selected_game.is_implemented() {
            return Err("That arcade cabinet is scheduled for the next phase — try Golf or Bowling!".into());
        }

        self.award_cup_points_if_needed();

        let active_members: Vec<&Member> = self
            .members
            .iter()
            .filter(|m| m.connected && m.role == MemberRole::Player)
            .collect();

        if active_members.is_empty() {
            return Err("At least 1 active player is required to start.".into());
        }

        let now = now_ms();
        self.golf = None;
        self.bowling = None;
        self.racing = None;
        self.poker = None;
        self.scattergories = None;
        self.apples = None;

        match self.config.selected_game {
            GameKind::Golf => {
                let players: Vec<GolfPlayerMeta> = active_members
                    .iter()
                    .map(|m| GolfPlayerMeta {
                        id: m.id.clone(),
                        name: m.name.clone(),
                        initials: m.initials.clone(),
                        color: m.color.clone(),
                    })
                    .collect();
                let seed: u64 = rand::thread_rng().r#gen();
                self.golf = Some(GolfMatch::new(self.config.golf_holes, seed, players, now));
            }
            GameKind::Bowling => {
                let players: Vec<BowlingPlayerMeta> = active_members
                    .iter()
                    .map(|m| BowlingPlayerMeta {
                        id: m.id.clone(),
                        name: m.name.clone(),
                        initials: m.initials.clone(),
                        color: m.color.clone(),
                    })
                    .collect();
                self.bowling = Some(BowlingMatch::new(players, self.config.bowling_bumpers, now));
            }
            GameKind::Racing => {
                // Enforce 8-racer cap for crisp racing performance; extra players spectate live
                let players: Vec<RacingPlayerMeta> = active_members
                    .iter()
                    .take(GameKind::Racing.max_players())
                    .map(|m| RacingPlayerMeta {
                        id: m.id.clone(),
                        name: m.name.clone(),
                        initials: m.initials.clone(),
                        color: m.color.clone(),
                    })
                    .collect();
                let seed: u64 = rand::thread_rng().r#gen();
                self.racing = Some(RacingMatch::new(seed, players, now));
            }
            GameKind::TexasHoldem => {
                let players: Vec<PokerPlayerMeta> = active_members
                    .iter()
                    .map(|m| PokerPlayerMeta {
                        id: m.id.clone(),
                        name: m.name.clone(),
                        initials: m.initials.clone(),
                        color: m.color.clone(),
                        is_bot: false,
                    })
                    .collect();
                self.poker = Some(PokerMatch::new(players, now));
            }
            GameKind::Scattergories => {
                let players: Vec<ScatterPlayerMeta> = active_members
                    .iter()
                    .map(|m| ScatterPlayerMeta {
                        id: m.id.clone(),
                        name: m.name.clone(),
                        initials: m.initials.clone(),
                        color: m.color.clone(),
                        is_bot: false,
                    })
                    .collect();
                self.scattergories = Some(ScattergoriesMatch::new(self.config.theme, players, now));
            }
            GameKind::ApplesToApples => {
                let players: Vec<ApplesPlayerMeta> = active_members
                    .iter()
                    .map(|m| ApplesPlayerMeta {
                        id: m.id.clone(),
                        name: m.name.clone(),
                        initials: m.initials.clone(),
                        color: m.color.clone(),
                        is_bot: false,
                    })
                    .collect();
                self.apples = Some(ApplesMatch::new(self.config.theme, players, now));
            }
        }

        self.phase = RoomPhase::InGame;
        self.last_activity_ms = now;
        Ok(())
    }

    pub fn return_to_lobby(&mut self, requester_id: &str) -> Result<(), String> {
        if !self.is_host(requester_id) {
            return Err("Only the room host can return to the lobby.".into());
        }
        self.award_cup_points_if_needed();
        self.golf = None;
        self.bowling = None;
        self.racing = None;
        self.poker = None;
        self.scattergories = None;
        self.apples = None;
        self.phase = RoomPhase::Lobby;
        self.last_activity_ms = now_ms();
        Ok(())
    }

    pub fn show_podium(&mut self, requester_id: &str) -> Result<(), String> {
        if !self.is_host(requester_id) {
            return Err("Only the room host can launch the Cup Podium ceremony.".into());
        }
        self.award_cup_points_if_needed();
        self.golf = None;
        self.bowling = None;
        self.racing = None;
        self.poker = None;
        self.scattergories = None;
        self.apples = None;
        self.phase = RoomPhase::Podium;
        self.last_activity_ms = now_ms();
        Ok(())
    }

    pub fn award_cup_points_if_needed(&mut self) {
        if let Some(golf) = &mut self.golf {
            if golf.phase == GolfPhase::MatchComplete && !golf.cup_awarded {
                let standings = golf.compute_standings();
                for s in standings {
                    if let Some(member) = self.members.iter_mut().find(|m| m.id == s.player_id) {
                        member.cup_points += s.total_points;
                    }
                }
                golf.cup_awarded = true;
            }
        }
        if let Some(bowling) = &mut self.bowling {
            if bowling.phase == BowlingPhase::MatchComplete && !bowling.cup_awarded {
                let sheets = bowling.compute_sheets();
                for s in sheets {
                    if let Some(member) = self.members.iter_mut().find(|m| m.id == s.player_id) {
                        member.cup_points += s.total_score;
                    }
                }
                bowling.cup_awarded = true;
            }
        }
        if let Some(racing) = &mut self.racing {
            if racing.phase == RacingPhase::RaceComplete && !racing.cup_awarded {
                let racers = racing.sorted_racers();
                for r in racers {
                    if let Some(member) = self.members.iter_mut().find(|m| m.id == r.player_id) {
                        member.cup_points += r.cup_points_awarded;
                    }
                }
                racing.cup_awarded = true;
            }
        }
        if let Some(poker) = &mut self.poker {
            if poker.phase == PokerPhase::MatchComplete && !poker.cup_awarded {
                let awards = poker.cup_awards();
                for (pid, pts) in awards {
                    if let Some(member) = self.members.iter_mut().find(|m| m.id == pid) {
                        member.cup_points += pts;
                    }
                }
                poker.cup_awarded = true;
            }
        }
        if let Some(sc) = &mut self.scattergories {
            if sc.phase == ScatterPhase::MatchComplete && !sc.cup_awarded {
                let awards = sc.cup_awards();
                for (pid, pts) in awards {
                    if let Some(member) = self.members.iter_mut().find(|m| m.id == pid) {
                        member.cup_points += pts;
                    }
                }
                sc.cup_awarded = true;
            }
        }
        if let Some(ap) = &mut self.apples {
            if ap.phase == ApplesPhase::MatchComplete && !ap.cup_awarded {
                let awards = ap.cup_awards();
                for (pid, pts) in awards {
                    if let Some(member) = self.members.iter_mut().find(|m| m.id == pid) {
                        member.cup_points += pts;
                    }
                }
                ap.cup_awarded = true;
            }
        }
    }

    pub fn snapshot_for(&self, viewer_id: &str) -> RoomSnapshot {
        let now = now_ms();
        let mut members: Vec<MemberView> = self.members.iter().map(|m| m.view()).collect();
        members.sort_by(|a, b| {
            b.cup_points
                .cmp(&a.cup_points)
                .then_with(|| a.name.cmp(&b.name))
        });

        RoomSnapshot {
            room_code: self.code.clone(),
            config: self.config.clone(),
            phase: self.phase,
            max_players: self.max_players_for_selected_game(),
            members,
            golf: self.golf.as_ref().map(|g| g.snapshot(now)),
            bowling: self.bowling.as_ref().map(|b| b.snapshot(now)),
            racing: self.racing.as_ref().map(|r| r.snapshot(now)),
            poker: self.poker.as_ref().map(|p| p.snapshot_for(viewer_id, now)),
            scattergories: self
                .scattergories
                .as_ref()
                .map(|s| s.snapshot_for(viewer_id, now)),
            apples: self.apples.as_ref().map(|a| a.snapshot_for(viewer_id, now)),
        }
    }

    pub fn broadcast_state(&self) {
        if self.poker.is_some() || self.scattergories.is_some() || self.apples.is_some() {
            // Per-viewer filtered snapshot so private hands, answers & votes stay scoped to each viewer!
            for member in &self.members {
                let msg = ServerMessage::RoomState {
                    room: self.snapshot_for(&member.id),
                };
                let _ = member.tx.send(msg);
            }
        } else {
            let msg = ServerMessage::RoomState {
                room: self.snapshot_for(""),
            };
            for member in &self.members {
                let _ = member.tx.send(msg.clone());
            }
        }
    }

    pub fn broadcast_notice(&self, text: impl Into<String>) {
        let msg = ServerMessage::Notice {
            message: text.into(),
        };
        for member in &self.members {
            let _ = member.tx.send(msg.clone());
        }
    }
}

pub struct RoomManager {
    pub rooms: HashMap<String, Room>,
}

impl RoomManager {
    pub fn new() -> Self {
        Self {
            rooms: HashMap::new(),
        }
    }

    pub fn generate_room_code(&self) -> String {
        const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        let mut rng = rand::thread_rng();
        loop {
            let code: String = (0..5)
                .map(|_| ALPHABET[rng.gen_range(0..ALPHABET.len())] as char)
                .collect();
            if !self.rooms.contains_key(&code) {
                return code;
            }
        }
    }

    pub fn create_room(
        &mut self,
        company_name: String,
        event_name: String,
        theme: ThemeId,
        golf_holes: u8,
    ) -> String {
        let code = self.generate_room_code();
        let clean_company = if company_name.trim().is_empty() {
            "ACME CORP".to_string()
        } else {
            company_name.trim().chars().take(32).collect()
        };
        let clean_event = if event_name.trim().is_empty() {
            "ARCADE CUP '84".to_string()
        } else {
            event_name.trim().chars().take(36).collect()
        };
        let holes = match golf_holes {
            3 | 6 | 9 => golf_holes,
            _ => 3,
        };

        let config = RoomConfig {
            company_name: clean_company,
            event_name: clean_event,
            theme,
            selected_game: GameKind::Golf,
            golf_holes: holes,
            bowling_bumpers: true,
        };
        self.rooms.insert(code.clone(), Room::new(code.clone(), config));
        code
    }

    pub fn tick_all(&mut self) {
        let now = now_ms();
        let mut empty_codes = Vec::new();
        for (code, room) in self.rooms.iter_mut() {
            if room.members.is_empty() && now.saturating_sub(room.last_activity_ms) > 120_000 {
                empty_codes.push(code.clone());
                continue;
            }
            let golf_changed = room.golf.as_mut().map(|g| g.tick(now)).unwrap_or(false);
            let bowl_changed = room.bowling.as_mut().map(|b| b.tick(now)).unwrap_or(false);
            let race_changed = room.racing.as_mut().map(|r| r.tick(now)).unwrap_or(false);
            let poker_changed = room.poker.as_mut().map(|p| p.tick(now)).unwrap_or(false);
            let sc_changed = room
                .scattergories
                .as_mut()
                .map(|s| s.tick(now))
                .unwrap_or(false);
            let ap_changed = room.apples.as_mut().map(|a| a.tick(now)).unwrap_or(false);
            if golf_changed
                || bowl_changed
                || race_changed
                || poker_changed
                || sc_changed
                || ap_changed
            {
                room.award_cup_points_if_needed();
                room.broadcast_state();
            }
        }
        for code in empty_codes {
            self.rooms.remove(&code);
        }
    }
}
