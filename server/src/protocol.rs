use serde::{Deserialize, Serialize};

/// Maximum active players per room (global cap for crisp performance).
pub const MAX_ROOM_PLAYERS: usize = 12;
/// Maximum active players specifically for Racing (Pole Position).
pub const MAX_RACING_PLAYERS: usize = 8;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GameKind {
    Golf,
    Bowling,
    Racing,
    TexasHoldem,
    Scattergories,
    ApplesToApples,
}

impl GameKind {
    pub fn max_players(self) -> usize {
        match self {
            GameKind::Racing => MAX_RACING_PLAYERS,
            GameKind::Golf
            | GameKind::Bowling
            | GameKind::TexasHoldem
            | GameKind::Scattergories
            | GameKind::ApplesToApples => MAX_ROOM_PLAYERS,
        }
    }

    pub fn is_implemented(self) -> bool {
        matches!(
            self,
            GameKind::Golf
                | GameKind::Bowling
                | GameKind::Racing
                | GameKind::TexasHoldem
                | GameKind::Scattergories
                | GameKind::ApplesToApples
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemeId {
    Synthwave,
    Winter,
    StPatricks,
    Summer,
    Autumn,
    Halloween,
    Holiday84,
    Farewell,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MemberRole {
    Player,
    Spectator,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemberView {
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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomConfig {
    pub company_name: String,
    pub event_name: String,
    pub theme: ThemeId,
    pub selected_game: GameKind,
    pub golf_holes: u8, // 3, 6, or 9
    pub bowling_bumpers: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RoomPhase {
    Lobby,
    InGame,
    Podium,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RoomSnapshot {
    pub room_code: String,
    pub config: RoomConfig,
    pub phase: RoomPhase,
    pub max_players: usize,
    pub members: Vec<MemberView>,
    pub golf: Option<GolfStateSnapshot>,
    pub bowling: Option<BowlingStateSnapshot>,
    pub racing: Option<RacingStateSnapshot>,
    pub poker: Option<PokerStateSnapshot>,
    pub scattergories: Option<ScattergoriesStateSnapshot>,
    pub apples: Option<ApplesStateSnapshot>,
}

// ============================================================
// Golf (Closest-to-the-Pin, Round-Robin, Deterministic)
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GolfPhase {
    Aiming,
    ShotInFlight,
    ShotSummary,
    HoleSummary,
    MatchComplete,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HazardKind {
    Water,
    Bunker,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EllipseHazard {
    pub kind: HazardKind,
    pub x: f64,
    pub y: f64,
    pub rx: f64,
    pub ry: f64,
    pub rotation: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TreeObstacle {
    pub x: f64,
    pub y: f64,
    pub radius: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TerrainHill {
    pub x: f64,
    pub y: f64,
    pub radius_x: f64,
    pub radius_y: f64,
    pub height: f64, // positive = hill mound, negative = valley/swale
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GolfHole {
    pub hole_number: u8,
    pub seed: u64,
    pub name: String,
    pub club_name: String,
    /// Optimal carry+roll power target (0.0..1.0) for calm wind
    pub max_club_distance_yds: f64,
    pub pin_x: f64,
    pub pin_y: f64,
    pub green_x: f64,
    pub green_y: f64,
    pub green_rx: f64,
    pub green_ry: f64,
    pub fairway_width: f64,
    pub wind_x: f64, // mph (+right, -left)
    pub wind_y: f64, // mph (+tailwind, -headwind)
    pub hazards: Vec<EllipseHazard>,
    pub trees: Vec<TreeObstacle>,
    pub hills: Vec<TerrainHill>,
    pub green_elevation: f64,
    /// Meter power (0.0..=1.0) that reaches the pin in calm air on this terrain.
    pub pin_power: f64,
    /// How far the wind moves that shot, in feet (+right, -left).
    pub wind_push_right_ft: f64,
    /// How far the wind moves that shot, in feet (+past the pin, -short of it).
    pub wind_push_long_ft: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrajectoryEvent {
    None,
    Launch,
    Bounce,
    Bunker,
    Water,
    Tree,
    HoleInOne,
    Stop,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrajectoryPoint {
    pub t: f64,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub event: TrajectoryEvent,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GolfShotRecord {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub hole_number: u8,
    pub power: f64,
    pub aim: f64,
    pub landing_x: f64,
    pub landing_y: f64,
    pub distance_ft: f64,
    pub points: i32,
    pub in_water: bool,
    pub in_bunker: bool,
    pub hole_in_one: bool,
    pub timed_out: bool,
    pub surface: String,
    pub duration_sec: f64,
    pub trajectory: Vec<TrajectoryPoint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GolfPlayerStanding {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub total_points: i32,
    pub total_distance_ft: f64,
    pub holes_played: u8,
    pub hole_in_ones: u8,
    pub current_hole_distance_ft: Option<f64>,
    pub current_hole_points: Option<i32>,
    pub current_hole_in_water: bool,
    pub current_hole_hio: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GolfStateSnapshot {
    pub total_holes: u8,
    pub current_hole_index: usize, // 0-based
    pub hole: GolfHole,
    pub phase: GolfPhase,
    pub turn_order: Vec<String>,
    pub current_turn_index: usize,
    pub active_player_id: Option<String>,
    pub phase_ends_at_ms: Option<u64>,
    pub server_now_ms: u64,
    pub current_hole_shots: Vec<GolfShotRecord>,
    pub last_shot: Option<GolfShotRecord>,
    pub standings: Vec<GolfPlayerStanding>,
}

// ============================================================
// Bowling (Classic 10-Frame, Round-Robin, Deterministic)
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BowlingPhase {
    Aiming,
    BallRolling,
    RollPause,
    FrameSummary,
    MatchComplete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BowlingBallPoint {
    pub t: f64,
    pub x: f64, // feet (-1.75..1.75 lane, +/-2.05 gutter)
    pub y: f64, // feet (0 foul line .. 64 pin deck)
    pub spin_angle: f64,
    pub in_gutter: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BowlingPinOutcome {
    pub pin_id: u8, // 1..=10
    pub start_standing: bool,
    pub knocked: bool,
    pub knock_time: f64,
    pub start_x: f64,
    pub start_y: f64,
    pub end_x: f64,
    pub end_y: f64,
    pub fall_angle: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BowlingRollRecord {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub frame_number: u8, // 1..=10
    pub roll_in_frame: u8, // 1, 2, or 3 (frame 10)
    pub lane_x: f64,      // -1.0..=1.0
    pub power: f64,       // 0.0..=1.0
    pub spin: f64,        // -1.0..=1.0
    pub pins_knocked: u8,
    pub pins_remaining: Vec<u8>,
    pub is_strike: bool,
    pub is_spare: bool,
    pub is_gutter: bool,
    pub is_split: bool,
    pub timed_out: bool,
    pub duration_sec: f64,
    pub impact_time: Option<f64>,
    pub trajectory: Vec<BowlingBallPoint>,
    pub pin_outcomes: Vec<BowlingPinOutcome>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BowlingFrameBox {
    pub frame_number: u8, // 1..=10
    pub rolls: Vec<u8>,
    pub display_rolls: Vec<String>, // e.g. ["X"], ["7", "/"], ["X", "9", "/"]
    pub cumulative_score: Option<i32>,
    pub is_complete: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BowlingPlayerSheet {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub frames: Vec<BowlingFrameBox>,
    pub total_score: i32,
    pub strikes: u8,
    pub spares: u8,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BowlingStateSnapshot {
    pub total_frames: u8,
    pub current_frame: u8, // 1..=10
    pub roll_in_frame: u8, // 1, 2, or 3
    pub standing_pins: Vec<u8>, // 1..=10 currently standing before next roll
    pub phase: BowlingPhase,
    pub turn_order: Vec<String>,
    pub current_turn_index: usize,
    pub active_player_id: Option<String>,
    pub phase_ends_at_ms: Option<u64>,
    pub server_now_ms: u64,
    pub last_roll: Option<BowlingRollRecord>,
    pub sheets: Vec<BowlingPlayerSheet>,
    pub bumpers: bool,
}

// ============================================================
// Racing (Pole Position GP — Up to 8 Racers + Spectate)
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RacingPhase {
    Countdown,
    Racing,
    RaceComplete,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrackObjectKind {
    TurboPad,
    OilSlick,
    Barrier,
    TrafficCar,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackSegmentDef {
    pub start_z: f64,
    pub end_z: f64,
    pub curve: f64, // -1.0 (left) .. +1.0 (right)
    pub hill: f64,  // -1.0 (down) .. +1.0 (up)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrackObjectDef {
    pub id: u32,
    pub kind: TrackObjectKind,
    pub z: f64,      // position along single lap (0..lap_length)
    pub lane_x: f64, // -0.78..+0.78 road width fraction
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RacingTrack {
    pub seed: u64,
    pub name: String,
    pub lap_length: f64,
    pub total_laps: u8,
    pub segments: Vec<TrackSegmentDef>,
    pub objects: Vec<TrackObjectDef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RacerStateView {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub grid_slot: u8,
    pub progress: f64, // total distance traveled (0..lap_length * total_laps)
    pub lane_x: f64,   // -1.2..+1.2
    pub speed: f64,    // 0..240 mph display units
    pub lap: u8,       // 1..=total_laps
    pub boosting: bool,
    pub spinning: bool,
    pub finished: bool,
    pub finish_time_ms: Option<u64>,
    pub cup_points_awarded: i32,
    pub is_bot: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RacingStateSnapshot {
    pub track: RacingTrack,
    pub phase: RacingPhase,
    pub started_at_ms: u64,
    pub phase_ends_at_ms: Option<u64>,
    pub server_now_ms: u64,
    pub racers: Vec<RacerStateView>, // sorted live by race rank (1st -> last)
}

// ============================================================
// Texas Hold'em (Miami Hold'em — Server-Authoritative, Up to 12)
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PokerPhase {
    PreFlop,
    Flop,
    Turn,
    River,
    Showdown,
    MatchComplete,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Suit {
    Spades,
    Hearts,
    Diamonds,
    Clubs,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Card {
    pub rank: u8, // 2..=14 (11=J, 12=Q, 13=K, 14=A)
    pub suit: Suit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PokerSeatView {
    pub seat_index: u8,
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub is_bot: bool,
    pub chips: i32,
    pub current_bet: i32,
    pub total_committed: i32,
    pub folded: bool,
    pub all_in: bool,
    pub busted: bool,
    pub is_dealer: bool,
    pub is_sb: bool,
    pub is_bb: bool,
    pub is_active: bool,
    pub last_action: Option<String>,
    /// Populated ONLY for the seat's own owner OR at Showdown for non-folded seats.
    pub hole_cards: Option<[Card; 2]>,
    pub hand_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PokerWinnerView {
    pub player_id: String,
    pub player_name: String,
    pub amount_won: i32,
    pub hand_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PokerStateSnapshot {
    pub hand_number: u8,
    pub max_hands: u8,
    pub small_blind: i32,
    pub big_blind: i32,
    pub phase: PokerPhase,
    pub pot: i32,
    pub current_bet: i32,
    pub min_raise: i32,
    pub community_cards: Vec<Card>,
    pub seats: Vec<PokerSeatView>,
    pub active_player_id: Option<String>,
    pub phase_ends_at_ms: Option<u64>,
    pub server_now_ms: u64,
    pub action_log: Vec<String>,
    pub winners: Vec<PokerWinnerView>,
    pub my_best_hand: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum PokerActionKind {
    Fold,
    Check,
    Call,
    Raise { total_bet: i32 },
    AllIn,
}

// ============================================================
// Scatterblitz '84 (Scattergories-style Party Game)
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScatterPhase {
    Answering,
    Review,
    MatchComplete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScatterAnswerView {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub text: String,
    pub valid_letter: bool,
    pub is_duplicate: bool,
    pub is_alliteration: bool,
    pub overruled: bool,
    pub objection_count: usize,
    pub objection_threshold: usize,
    pub my_objected: bool,
    pub points: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScatterCategoryReview {
    pub category_index: usize,
    pub category: String,
    pub answers: Vec<ScatterAnswerView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScatterStandingView {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub is_bot: bool,
    pub round_points: i32,
    pub total_points: i32,
    pub submitted_current_round: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScattergoriesStateSnapshot {
    pub round_number: u8,
    pub total_rounds: u8,
    pub letter: String,
    pub categories: Vec<String>,
    pub phase: ScatterPhase,
    pub phase_ends_at_ms: Option<u64>,
    pub server_now_ms: u64,
    pub my_answers: Vec<String>,
    pub my_submitted: bool,
    pub review: Vec<ScatterCategoryReview>,
    pub standings: Vec<ScatterStandingView>,
}

// ============================================================
// Apples to Arcade (Apples-to-Apples Party Game)
// ============================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApplesPhase {
    Submitting,
    Judging,
    RoundResult,
    MatchComplete,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GreenPromptCard {
    pub id: u32,
    pub title: String,
    pub subtitle: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RedAnswerCard {
    pub id: u32,
    pub title: String,
    pub flavor: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplesSubmissionView {
    pub submission_id: String,
    pub card: RedAnswerCard,
    /// Hidden (None) during Judging so Judge chooses anonymously; revealed in RoundResult!
    pub player_id: Option<String>,
    pub player_name: Option<String>,
    pub player_initials: Option<String>,
    pub player_color: Option<String>,
    pub is_winner: bool,
    pub audience_votes: usize,
    pub is_audience_favorite: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplesStandingView {
    pub player_id: String,
    pub player_name: String,
    pub player_initials: String,
    pub player_color: String,
    pub is_bot: bool,
    pub is_judge: bool,
    pub submitted: bool,
    pub green_cards_won: u8,
    pub total_points: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApplesStateSnapshot {
    pub round_number: u8,
    pub total_rounds: u8,
    pub phase: ApplesPhase,
    pub judge_id: String,
    pub judge_name: String,
    pub green_card: GreenPromptCard,
    pub phase_ends_at_ms: Option<u64>,
    pub server_now_ms: u64,
    pub my_hand: Vec<RedAnswerCard>,
    pub my_submitted_card_id: Option<u32>,
    pub my_audience_vote_id: Option<String>,
    pub submissions: Vec<ApplesSubmissionView>,
    pub winner_name: Option<String>,
    pub winner_card_title: Option<String>,
    pub standings: Vec<ApplesStandingView>,
}

// ============================================================
// WebSocket Messages (Client -> Server & Server -> Client)
// ============================================================

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientMessage {
    CreateRoom {
        player_name: String,
        company_name: String,
        event_name: String,
        theme: ThemeId,
        golf_holes: Option<u8>,
    },
    JoinRoom {
        room_code: String,
        player_name: String,
        role: MemberRole,
    },
    LeaveRoom,
    ToggleRole {
        role: MemberRole,
    },
    UpdateAppearance {
        color: Option<String>,
        hat_style: Option<String>,
        skin_tone: Option<String>,
    },
    UpdateConfig {
        theme: Option<ThemeId>,
        selected_game: Option<GameKind>,
        golf_holes: Option<u8>,
        bowling_bumpers: Option<bool>,
        company_name: Option<String>,
        event_name: Option<String>,
    },
    StartGame,
    ReturnToLobby,
    ShowPodium,
    GolfSubmitShot {
        power: f64, // 0.0..=1.0
        aim: f64,   // -1.0..=1.0
    },
    GolfAdvance,
    BowlingSubmitRoll {
        lane_x: f64, // -1.0..=1.0
        power: f64,  // 0.0..=1.0
        spin: f64,   // -1.0..=1.0
    },
    BowlingAdvance,
    RacingUpdate {
        progress: f64,
        lane_x: f64,
        speed: f64,
        boosting: bool,
        spinning: bool,
    },
    PokerAction {
        #[serde(flatten)]
        kind: PokerActionKind,
    },
    PokerNextHand,
    ScatterSubmitAnswers {
        answers: Vec<String>,
    },
    ScatterToggleObjection {
        category_index: usize,
        target_player_id: String,
    },
    ScatterAdvance,
    ApplesSubmitCard {
        card_id: u32,
    },
    ApplesPickWinner {
        submission_id: String,
    },
    ApplesAudienceVote {
        submission_id: String,
    },
    ApplesAdvance,
    Ping,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerMessage {
    Welcome {
        member_id: String,
        room: RoomSnapshot,
    },
    RoomState {
        room: RoomSnapshot,
    },
    Notice {
        message: String,
    },
    Error {
        message: String,
    },
    Pong {
        server_now_ms: u64,
    },
}
