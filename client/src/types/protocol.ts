export type GameKind = 'golf' | 'bowling' | 'racing' | 'texas_holdem';

export type ThemeId = 'holiday84' | 'synthwave' | 'farewell';

export type MemberRole = 'player' | 'spectator';

export type RoomPhase = 'lobby' | 'in_game';

export interface MemberView {
  id: string;
  name: string;
  initials: string;
  color: string;
  hat_style: string;
  skin_tone: string;
  role: MemberRole;
  is_host: boolean;
  connected: boolean;
  cup_points: number;
}

export interface RoomConfig {
  company_name: string;
  event_name: string;
  theme: ThemeId;
  selected_game: GameKind;
  golf_holes: number;
}

export interface RoomSnapshot {
  room_code: string;
  config: RoomConfig;
  phase: RoomPhase;
  max_players: number;
  members: MemberView[];
  golf: GolfStateSnapshot | null;
  bowling: BowlingStateSnapshot | null;
  racing: RacingStateSnapshot | null;
  poker: PokerStateSnapshot | null;
}

// ============================================================
// Golf Protocol Types
// ============================================================

export type GolfPhase =
  | 'aiming'
  | 'shot_in_flight'
  | 'shot_summary'
  | 'hole_summary'
  | 'match_complete';

export type HazardKind = 'water' | 'bunker';

export interface EllipseHazard {
  kind: HazardKind;
  x: number;
  y: number;
  rx: number;
  ry: number;
  rotation: number;
}

export interface TreeObstacle {
  x: number;
  y: number;
  radius: number;
  height: number;
}

export interface TerrainHill {
  x: number;
  y: number;
  radius_x: number;
  radius_y: number;
  height: number;
}

export interface GolfHole {
  hole_number: number;
  seed: number;
  name: string;
  club_name: string;
  max_club_distance_yds: number;
  pin_x: number;
  pin_y: number;
  green_x: number;
  green_y: number;
  green_rx: number;
  green_ry: number;
  fairway_width: number;
  wind_x: number;
  wind_y: number;
  hazards: EllipseHazard[];
  trees: TreeObstacle[];
  hills: TerrainHill[];
  green_elevation: number;
}

export type TrajectoryEvent =
  | 'none'
  | 'launch'
  | 'bounce'
  | 'bunker'
  | 'water'
  | 'tree'
  | 'hole_in_one'
  | 'stop';

export interface TrajectoryPoint {
  t: number;
  x: number;
  y: number;
  z: number;
  event: TrajectoryEvent;
}

export interface GolfShotRecord {
  player_id: string;
  player_name: string;
  player_initials: string;
  player_color: string;
  hole_number: number;
  power: number;
  aim: number;
  landing_x: number;
  landing_y: number;
  distance_ft: number;
  points: number;
  in_water: boolean;
  in_bunker: boolean;
  hole_in_one: boolean;
  timed_out: boolean;
  surface: string;
  duration_sec: number;
  trajectory: TrajectoryPoint[];
}

export interface GolfPlayerStanding {
  player_id: string;
  player_name: string;
  player_initials: string;
  player_color: string;
  total_points: number;
  total_distance_ft: number;
  holes_played: number;
  hole_in_ones: number;
  current_hole_distance_ft: number | null;
  current_hole_points: number | null;
  current_hole_in_water: boolean;
  current_hole_hio: boolean;
}

export interface GolfStateSnapshot {
  total_holes: number;
  current_hole_index: number;
  hole: GolfHole;
  phase: GolfPhase;
  turn_order: string[];
  current_turn_index: number;
  active_player_id: string | null;
  phase_ends_at_ms: number | null;
  server_now_ms: number;
  current_hole_shots: GolfShotRecord[];
  last_shot: GolfShotRecord | null;
  standings: GolfPlayerStanding[];
}

// ============================================================
// Bowling Protocol Types
// ============================================================

export type BowlingPhase =
  | 'aiming'
  | 'ball_rolling'
  | 'roll_pause'
  | 'frame_summary'
  | 'match_complete';

export interface BowlingBallPoint {
  t: number;
  x: number;
  y: number;
  spin_angle: number;
  in_gutter: boolean;
}

export interface BowlingPinOutcome {
  pin_id: number;
  start_standing: boolean;
  knocked: boolean;
  knock_time: number;
  start_x: number;
  start_y: number;
  end_x: number;
  end_y: number;
  fall_angle: number;
}

export interface BowlingRollRecord {
  player_id: string;
  player_name: string;
  player_initials: string;
  player_color: string;
  frame_number: number;
  roll_in_frame: number;
  lane_x: number;
  power: number;
  spin: number;
  pins_knocked: number;
  pins_remaining: number[];
  is_strike: boolean;
  is_spare: boolean;
  is_gutter: boolean;
  is_split: boolean;
  timed_out: boolean;
  duration_sec: number;
  impact_time: number | null;
  trajectory: BowlingBallPoint[];
  pin_outcomes: BowlingPinOutcome[];
}

export interface BowlingFrameBox {
  frame_number: number;
  rolls: number[];
  display_rolls: string[];
  cumulative_score: number | null;
  is_complete: boolean;
}

export interface BowlingPlayerSheet {
  player_id: string;
  player_name: string;
  player_initials: string;
  player_color: string;
  frames: BowlingFrameBox[];
  total_score: number;
  strikes: number;
  spares: number;
}

export interface BowlingStateSnapshot {
  total_frames: number;
  current_frame: number;
  roll_in_frame: number;
  standing_pins: number[];
  phase: BowlingPhase;
  turn_order: string[];
  current_turn_index: number;
  active_player_id: string | null;
  phase_ends_at_ms: number | null;
  server_now_ms: number;
  last_roll: BowlingRollRecord | null;
  sheets: BowlingPlayerSheet[];
}

// ============================================================
// Racing Protocol Types (Pole Position GP)
// ============================================================

export type RacingPhase = 'countdown' | 'racing' | 'race_complete';

export type TrackObjectKind = 'turbo_pad' | 'oil_slick' | 'barrier' | 'traffic_car';

export interface TrackSegmentDef {
  start_z: number;
  end_z: number;
  curve: number;
  hill: number;
}

export interface TrackObjectDef {
  id: number;
  kind: TrackObjectKind;
  z: number;
  lane_x: number;
}

export interface RacingTrack {
  seed: number;
  name: string;
  lap_length: number;
  total_laps: number;
  segments: TrackSegmentDef[];
  objects: TrackObjectDef[];
}

export interface RacerStateView {
  player_id: string;
  player_name: string;
  player_initials: string;
  player_color: string;
  grid_slot: number;
  progress: number;
  lane_x: number;
  speed: number;
  lap: number;
  boosting: boolean;
  spinning: boolean;
  finished: boolean;
  finish_time_ms: number | null;
  cup_points_awarded: number;
}

export interface RacingStateSnapshot {
  track: RacingTrack;
  phase: RacingPhase;
  started_at_ms: number;
  phase_ends_at_ms: number | null;
  server_now_ms: number;
  racers: RacerStateView[];
}

// ============================================================
// Texas Hold'em Protocol Types (Miami Hold'em)
// ============================================================

export type PokerPhase =
  | 'pre_flop'
  | 'flop'
  | 'turn'
  | 'river'
  | 'showdown'
  | 'match_complete';

export type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';

export interface Card {
  rank: number; // 2..14
  suit: Suit;
}

export interface PokerSeatView {
  seat_index: number;
  player_id: string;
  player_name: string;
  player_initials: string;
  player_color: string;
  is_bot: boolean;
  chips: number;
  current_bet: number;
  total_committed: number;
  folded: boolean;
  all_in: boolean;
  busted: boolean;
  is_dealer: boolean;
  is_sb: boolean;
  is_bb: boolean;
  is_active: boolean;
  last_action: string | null;
  hole_cards: [Card, Card] | null;
  hand_label: string | null;
}

export interface PokerWinnerView {
  player_id: string;
  player_name: string;
  amount_won: number;
  hand_label: string;
}

export interface PokerStateSnapshot {
  hand_number: number;
  max_hands: number;
  small_blind: number;
  big_blind: number;
  phase: PokerPhase;
  pot: number;
  current_bet: number;
  min_raise: number;
  community_cards: Card[];
  seats: PokerSeatView[];
  active_player_id: string | null;
  phase_ends_at_ms: number | null;
  server_now_ms: number;
  action_log: string[];
  winners: PokerWinnerView[];
  my_best_hand: string | null;
}

export type PokerActionPayload =
  | { action: 'fold' }
  | { action: 'check' }
  | { action: 'call' }
  | { action: 'raise'; total_bet: number }
  | { action: 'all_in' };

// ============================================================
// WebSocket Messages
// ============================================================

export type ClientMessage =
  | {
      type: 'create_room';
      player_name: string;
      company_name: string;
      event_name: string;
      theme: ThemeId;
      golf_holes?: number;
    }
  | {
      type: 'join_room';
      room_code: string;
      player_name: string;
      role: MemberRole;
    }
  | { type: 'leave_room' }
  | { type: 'toggle_role'; role: MemberRole }
  | {
      type: 'update_appearance';
      color?: string;
      hat_style?: string;
      skin_tone?: string;
    }
  | {
      type: 'update_config';
      theme?: ThemeId;
      selected_game?: GameKind;
      golf_holes?: number;
      company_name?: string;
      event_name?: string;
    }
  | { type: 'start_game' }
  | { type: 'return_to_lobby' }
  | { type: 'golf_submit_shot'; power: number; aim: number }
  | { type: 'golf_advance' }
  | { type: 'bowling_submit_roll'; lane_x: number; power: number; spin: number }
  | { type: 'bowling_advance' }
  | {
      type: 'racing_update';
      progress: number;
      lane_x: number;
      speed: number;
      boosting: boolean;
      spinning: boolean;
    }
  | ({ type: 'poker_action' } & PokerActionPayload)
  | { type: 'poker_next_hand' }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'welcome'; member_id: string; room: RoomSnapshot }
  | { type: 'room_state'; room: RoomSnapshot }
  | { type: 'notice'; message: string }
  | { type: 'error'; message: string }
  | { type: 'pong'; server_now_ms: number };
