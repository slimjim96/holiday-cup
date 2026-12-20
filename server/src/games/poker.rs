use crate::protocol::{
    Card, PokerActionKind, PokerPhase, PokerSeatView, PokerStateSnapshot, PokerWinnerView, Suit,
};
use rand::seq::SliceRandom;
use std::collections::HashMap;

const STARTING_CHIPS: i32 = 1_000;
const MAX_HANDS: u8 = 10;
const TURN_TIMEOUT_MS: u64 = 28_000;
const SHOWDOWN_PAUSE_MS: u64 = 7_500;
const BOT_THINK_MS: u64 = 850;

const PLACEMENT_CUP_POINTS: &[i32] = &[150, 120, 100, 85, 70, 60, 50, 40, 35, 30, 25, 20];

#[derive(Debug, Clone)]
pub struct PokerPlayerMeta {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
    pub is_bot: bool,
}

#[derive(Debug, Clone)]
struct SeatRuntime {
    seat_index: u8,
    meta: PokerPlayerMeta,
    chips: i32,
    current_bet: i32,
    total_committed: i32,
    folded: bool,
    all_in: bool,
    busted: bool,
    acted_this_street: bool,
    last_action: Option<String>,
    hole_cards: Option<[Card; 2]>,
}

#[derive(Debug, Clone)]
pub struct PokerMatch {
    pub hand_number: u8,
    pub max_hands: u8,
    pub phase: PokerPhase,
    pub dealer_idx: usize,
    pub sb_idx: usize,
    pub bb_idx: usize,
    pub active_idx: Option<usize>,
    pub pot: i32,
    pub current_bet: i32,
    pub min_raise: i32,
    pub deck: Vec<Card>,
    pub community_cards: Vec<Card>,
    seats: Vec<SeatRuntime>,
    pub phase_ends_at_ms: Option<u64>,
    pub bot_act_at_ms: Option<u64>,
    pub action_log: Vec<String>,
    pub winners: Vec<PokerWinnerView>,
    pub cup_awarded: bool,
}

impl PokerMatch {
    pub fn new(mut players: Vec<PokerPlayerMeta>, now_ms: u64) -> Self {
        // If only 1 human player starts poker, seat 3 retro 80s AI bots so they can play a real 4-handed table!
        if players.len() == 1 {
            let bots = [
                ("bot_miami", "MIAMI BOT", "MIA", "#ff3da6"),
                ("bot_synth", "SYNTH CPU", "SYN", "#ffd93d"),
                ("bot_laser", "LASER AI", "LSR", "#4dff88"),
            ];
            for (id, name, init, col) in bots {
                players.push(PokerPlayerMeta {
                    id: id.to_string(),
                    name: name.to_string(),
                    initials: init.to_string(),
                    color: col.to_string(),
                    is_bot: true,
                });
            }
        }

        let seats: Vec<SeatRuntime> = players
            .into_iter()
            .take(12)
            .enumerate()
            .map(|(i, meta)| SeatRuntime {
                seat_index: i as u8,
                meta,
                chips: STARTING_CHIPS,
                current_bet: 0,
                total_committed: 0,
                folded: false,
                all_in: false,
                busted: false,
                acted_this_street: false,
                last_action: None,
                hole_cards: None,
            })
            .collect();

        let mut match_state = Self {
            hand_number: 0,
            max_hands: MAX_HANDS,
            phase: PokerPhase::PreFlop,
            dealer_idx: seats.len().saturating_sub(1),
            sb_idx: 0,
            bb_idx: 0,
            active_idx: None,
            pot: 0,
            current_bet: 0,
            min_raise: 20,
            deck: Vec::new(),
            community_cards: Vec::new(),
            seats,
            phase_ends_at_ms: None,
            bot_act_at_ms: None,
            action_log: Vec::new(),
            winners: Vec::new(),
            cup_awarded: false,
        };

        match_state.start_next_hand(now_ms);
        match_state
    }

    pub fn blinds_for_hand(hand_number: u8) -> (i32, i32) {
        match hand_number {
            0..=4 => (10, 20),
            5..=7 => (20, 40),
            _ => (40, 80),
        }
    }

    fn push_log(&mut self, msg: impl Into<String>) {
        self.action_log.push(msg.into());
        if self.action_log.len() > 8 {
            self.action_log.remove(0);
        }
    }

    fn active_non_busted_indices(&self) -> Vec<usize> {
        self.seats
            .iter()
            .enumerate()
            .filter(|(_, s)| !s.busted && s.chips > 0)
            .map(|(i, _)| i)
            .collect()
    }

    fn next_eligible_from(&self, start: usize, pred: impl Fn(&SeatRuntime) -> bool) -> Option<usize> {
        let n = self.seats.len();
        if n == 0 {
            return None;
        }
        for step in 1..=n {
            let idx = (start + step) % n;
            if pred(&self.seats[idx]) {
                return Some(idx);
            }
        }
        None
    }

    pub fn start_next_hand(&mut self, now_ms: u64) {
        // Mark anyone at 0 chips as busted
        for s in &mut self.seats {
            if s.chips <= 0 {
                s.busted = true;
            }
        }

        let alive = self.active_non_busted_indices();
        if alive.len() < 2 || self.hand_number >= self.max_hands {
            self.phase = PokerPhase::MatchComplete;
            self.active_idx = None;
            self.phase_ends_at_ms = None;
            self.bot_act_at_ms = None;
            return;
        }

        self.hand_number += 1;
        let (sb, bb) = Self::blinds_for_hand(self.hand_number);

        // Rotate dealer button clockwise to next alive player
        self.dealer_idx = self
            .next_eligible_from(self.dealer_idx, |s| !s.busted && s.chips > 0)
            .unwrap_or(alive[0]);

        // Heads-up rule: Dealer is Small Blind, other player is Big Blind
        if alive.len() == 2 {
            self.sb_idx = self.dealer_idx;
            self.bb_idx = self
                .next_eligible_from(self.sb_idx, |s| !s.busted && s.chips > 0)
                .unwrap_or(alive[1]);
        } else {
            self.sb_idx = self
                .next_eligible_from(self.dealer_idx, |s| !s.busted && s.chips > 0)
                .unwrap_or(alive[0]);
            self.bb_idx = self
                .next_eligible_from(self.sb_idx, |s| !s.busted && s.chips > 0)
                .unwrap_or(alive[1]);
        }

        // Fresh shuffled 52-card deck
        let mut deck = fresh_deck();
        deck.shuffle(&mut rand::thread_rng());
        self.deck = deck;
        self.community_cards.clear();
        self.winners.clear();
        self.pot = 0;
        self.current_bet = 0;
        self.min_raise = bb;
        self.phase = PokerPhase::PreFlop;

        for s in &mut self.seats {
            s.current_bet = 0;
            s.total_committed = 0;
            s.folded = s.busted;
            s.all_in = false;
            s.acted_this_street = false;
            s.last_action = None;
            if !s.busted {
                let c1 = self.deck.pop();
                let c2 = self.deck.pop();
                s.hole_cards = match (c1, c2) {
                    (Some(a), Some(b)) => Some([a, b]),
                    _ => None,
                };
            } else {
                s.hole_cards = None;
            }
        }

        // Post Small Blind & Big Blind
        let sb_paid = self.post_chips(self.sb_idx, sb);
        self.seats[self.sb_idx].last_action = Some(format!("SB ${}", sb_paid));
        let bb_paid = self.post_chips(self.bb_idx, bb);
        self.seats[self.bb_idx].last_action = Some(format!("BB ${}", bb_paid));
        self.current_bet = sb_paid.max(bb_paid);

        self.push_log(format!(
            "Hand #{}/{} dealt • Blinds ${}/${}",
            self.hand_number, self.max_hands, sb, bb
        ));

        // First to act pre-flop is left of Big Blind
        let first_actor = self.next_eligible_from(self.bb_idx, |s| !s.folded && !s.all_in);
        self.set_active_actor(first_actor, now_ms);

        // Edge case: if blinds put everyone all-in, run out the board immediately
        if self.can_anyone_still_bet() {
            return;
        }
        self.run_out_to_showdown(now_ms);
    }

    fn post_chips(&mut self, idx: usize, amount: i32) -> i32 {
        let s = &mut self.seats[idx];
        let paid = amount.min(s.chips).max(0);
        s.chips -= paid;
        s.current_bet += paid;
        s.total_committed += paid;
        if s.chips == 0 {
            s.all_in = true;
        }
        self.pot += paid;
        paid
    }

    fn set_active_actor(&mut self, idx: Option<usize>, now_ms: u64) {
        self.active_idx = idx;
        if let Some(i) = idx {
            if self.seats[i].meta.is_bot {
                self.bot_act_at_ms = Some(now_ms + BOT_THINK_MS);
                self.phase_ends_at_ms = Some(now_ms + TURN_TIMEOUT_MS);
            } else {
                self.bot_act_at_ms = None;
                self.phase_ends_at_ms = Some(now_ms + TURN_TIMEOUT_MS);
            }
        } else {
            self.bot_act_at_ms = None;
            self.phase_ends_at_ms = None;
        }
    }

    fn non_folded_count(&self) -> usize {
        self.seats.iter().filter(|s| !s.folded && !s.busted).count()
    }

    fn can_anyone_still_bet(&self) -> bool {
        let actors: Vec<&SeatRuntime> = self
            .seats
            .iter()
            .filter(|s| !s.folded && !s.busted && !s.all_in)
            .collect();
        if actors.len() >= 2 {
            return true;
        }
        // Single non-all-in player still needs to act if they haven't matched current_bet yet
        actors
            .first()
            .map(|s| s.current_bet < self.current_bet)
            .unwrap_or(false)
    }

    pub fn handle_action(
        &mut self,
        player_id: &str,
        action: PokerActionKind,
        now_ms: u64,
    ) -> Result<(), String> {
        if matches!(self.phase, PokerPhase::Showdown | PokerPhase::MatchComplete) {
            return Err("Hand is not currently taking bets.".into());
        }
        let Some(act_idx) = self.active_idx else {
            return Err("No active seat.".into());
        };
        if self.seats[act_idx].meta.id != player_id {
            return Err("It is not your turn to act.".into());
        }

        let name = self.seats[act_idx].meta.name.clone();
        let to_call = (self.current_bet - self.seats[act_idx].current_bet).max(0);

        match action {
            PokerActionKind::Fold => {
                self.seats[act_idx].folded = true;
                self.seats[act_idx].acted_this_street = true;
                self.seats[act_idx].last_action = Some("FOLD".into());
                self.push_log(format!("{} folds", name));
            }
            PokerActionKind::Check => {
                if to_call > 0 {
                    return Err(format!("Cannot check — ${} to call.", to_call));
                }
                self.seats[act_idx].acted_this_street = true;
                self.seats[act_idx].last_action = Some("CHECK".into());
                self.push_log(format!("{} checks", name));
            }
            PokerActionKind::Call => {
                let paid = self.post_chips(act_idx, to_call);
                self.seats[act_idx].acted_this_street = true;
                let tag = if self.seats[act_idx].all_in {
                    format!("ALL-IN ${}", paid)
                } else if paid == 0 {
                    "CHECK".into()
                } else {
                    format!("CALL ${}", paid)
                };
                self.seats[act_idx].last_action = Some(tag.clone());
                self.push_log(format!("{} {}", name, tag.to_lowercase()));
            }
            PokerActionKind::Raise { total_bet } => {
                let cur_seat_bet = self.seats[act_idx].current_bet;
                let max_possible = cur_seat_bet + self.seats[act_idx].chips;
                let min_target = (self.current_bet + self.min_raise).min(max_possible);
                let target = total_bet.clamp(min_target, max_possible);
                let delta = (target - cur_seat_bet).max(0);
                if delta == 0 {
                    return Err("Raise amount must exceed current bet.".into());
                }
                let prev_bet = self.current_bet;
                self.post_chips(act_idx, delta);
                let new_seat_bet = self.seats[act_idx].current_bet;
                if new_seat_bet > self.current_bet {
                    let raise_by = new_seat_bet - prev_bet;
                    if raise_by > self.min_raise {
                        self.min_raise = raise_by;
                    }
                    self.current_bet = new_seat_bet;
                    // Re-open action for all other active non-all-in seats
                    for (i, s) in self.seats.iter_mut().enumerate() {
                        if i != act_idx && !s.folded && !s.all_in {
                            s.acted_this_street = false;
                        }
                    }
                }
                self.seats[act_idx].acted_this_street = true;
                let tag = if self.seats[act_idx].all_in {
                    format!("ALL-IN ${}", new_seat_bet)
                } else if prev_bet == 0 {
                    format!("BET ${}", new_seat_bet)
                } else {
                    format!("RAISE ${}", new_seat_bet)
                };
                self.seats[act_idx].last_action = Some(tag.clone());
                self.push_log(format!("{} {}", name, tag.to_lowercase()));
            }
            PokerActionKind::AllIn => {
                let all_chips = self.seats[act_idx].chips;
                let target = self.seats[act_idx].current_bet + all_chips;
                let prev_bet = self.current_bet;
                self.post_chips(act_idx, all_chips);
                if target > self.current_bet {
                    let raise_by = target - prev_bet;
                    if raise_by > self.min_raise {
                        self.min_raise = raise_by;
                    }
                    self.current_bet = target;
                    for (i, s) in self.seats.iter_mut().enumerate() {
                        if i != act_idx && !s.folded && !s.all_in {
                            s.acted_this_street = false;
                        }
                    }
                }
                self.seats[act_idx].acted_this_street = true;
                self.seats[act_idx].last_action = Some(format!("ALL-IN ${}", target));
                self.push_log(format!("{} goes ALL-IN (${})!", name, target));
            }
        }

        self.advance_turn_or_street(act_idx, now_ms);
        Ok(())
    }

    fn advance_turn_or_street(&mut self, last_idx: usize, now_ms: u64) {
        // 1. Everyone else folded -> last remaining player wins the pot immediately!
        if self.non_folded_count() <= 1 {
            if let Some(winner_idx) = self.seats.iter().position(|s| !s.folded && !s.busted) {
                let won = self.pot;
                self.seats[winner_idx].chips += won;
                let w_name = self.seats[winner_idx].meta.name.clone();
                let w_id = self.seats[winner_idx].meta.id.clone();
                self.winners = vec![PokerWinnerView {
                    player_id: w_id,
                    player_name: w_name.clone(),
                    amount_won: won,
                    hand_label: "UNCONTESTED POT".into(),
                }];
                self.push_log(format!("{} wins ${} (everyone folded)", w_name, won));
            }
            self.phase = PokerPhase::Showdown;
            self.active_idx = None;
            self.bot_act_at_ms = None;
            self.phase_ends_at_ms = Some(now_ms + SHOWDOWN_PAUSE_MS);
            return;
        }

        // 2. Check if another seat still needs to act on this betting street
        let next_actor = self.next_eligible_from(last_idx, |s| {
            !s.folded && !s.busted && !s.all_in && (!s.acted_this_street || s.current_bet < self.current_bet)
        });

        if let Some(next_i) = next_actor {
            self.set_active_actor(Some(next_i), now_ms);
            return;
        }

        // 3. Betting street complete -> deal next street or resolve Showdown
        if !self.can_anyone_still_bet() {
            self.run_out_to_showdown(now_ms);
            return;
        }

        self.deal_next_street(now_ms);
    }

    fn deal_next_street(&mut self, now_ms: u64) {
        let (_, bb) = Self::blinds_for_hand(self.hand_number);
        for s in &mut self.seats {
            s.current_bet = 0;
            s.acted_this_street = false;
            if !s.folded && !s.all_in && !s.busted {
                s.last_action = None;
            }
        }
        self.current_bet = 0;
        self.min_raise = bb;

        match self.phase {
            PokerPhase::PreFlop => {
                self.phase = PokerPhase::Flop;
                for _ in 0..3 {
                    if let Some(c) = self.deck.pop() {
                        self.community_cards.push(c);
                    }
                }
                self.push_log("Flop dealt");
            }
            PokerPhase::Flop => {
                self.phase = PokerPhase::Turn;
                if let Some(c) = self.deck.pop() {
                    self.community_cards.push(c);
                }
                self.push_log("Turn dealt");
            }
            PokerPhase::Turn => {
                self.phase = PokerPhase::River;
                if let Some(c) = self.deck.pop() {
                    self.community_cards.push(c);
                }
                self.push_log("River dealt");
            }
            PokerPhase::River => {
                self.resolve_showdown(now_ms);
                return;
            }
            _ => return,
        }

        let first_actor = self.next_eligible_from(self.dealer_idx, |s| !s.folded && !s.busted && !s.all_in);
        self.set_active_actor(first_actor, now_ms);
    }

    fn run_out_to_showdown(&mut self, now_ms: u64) {
        while self.community_cards.len() < 5 {
            if let Some(c) = self.deck.pop() {
                self.community_cards.push(c);
            } else {
                break;
            }
        }
        self.resolve_showdown(now_ms);
    }

    fn resolve_showdown(&mut self, now_ms: u64) {
        self.phase = PokerPhase::Showdown;
        self.active_idx = None;
        self.bot_act_at_ms = None;

        // Evaluate every non-folded contender's best 5-card hand
        let mut hand_scores: HashMap<usize, EvaluatedHand> = HashMap::new();
        for (idx, s) in self.seats.iter().enumerate() {
            if !s.folded && !s.busted {
                if let Some(hole) = s.hole_cards {
                    let mut seven = Vec::with_capacity(7);
                    seven.extend_from_slice(&hole);
                    seven.extend_from_slice(&self.community_cards);
                    hand_scores.insert(idx, evaluate_best_hand(&seven));
                }
            }
        }

        // Layered main + side pot distribution
        let mut levels: Vec<i32> = self
            .seats
            .iter()
            .filter(|s| s.total_committed > 0)
            .map(|s| s.total_committed)
            .collect();
        levels.sort_unstable();
        levels.dedup();

        let mut payouts: HashMap<usize, i32> = HashMap::new();
        let mut prev_level = 0i32;

        for level in levels {
            let slice = level - prev_level;
            if slice <= 0 {
                continue;
            }
            let mut layer_pot = 0i32;
            let mut eligible = Vec::new();
            for (idx, s) in self.seats.iter().enumerate() {
                if s.total_committed > prev_level {
                    let contrib = (s.total_committed - prev_level).min(slice);
                    layer_pot += contrib;
                    if !s.folded && !s.busted && s.total_committed >= level {
                        eligible.push(idx);
                    }
                }
            }
            prev_level = level;

            if layer_pot <= 0 || eligible.is_empty() {
                continue;
            }

            let best_rank = eligible
                .iter()
                .filter_map(|i| hand_scores.get(i).map(|h| h.rank_key))
                .max();
            let Some(best_key) = best_rank else { continue };

            let layer_winners: Vec<usize> = eligible
                .into_iter()
                .filter(|i| hand_scores.get(i).map(|h| h.rank_key == best_key).unwrap_or(false))
                .collect();

            let share = layer_pot / (layer_winners.len() as i32);
            let mut remainder = layer_pot % (layer_winners.len() as i32);
            for w_idx in layer_winners {
                let extra = if remainder > 0 {
                    remainder -= 1;
                    1
                } else {
                    0
                };
                *payouts.entry(w_idx).or_insert(0) += share + extra;
            }
        }

        let mut winner_views = Vec::new();
        let mut sorted_payouts: Vec<(usize, i32)> = payouts.into_iter().collect();
        sorted_payouts.sort_by(|a, b| b.1.cmp(&a.1));

        for (w_idx, amount) in sorted_payouts {
            self.seats[w_idx].chips += amount;
            let label = hand_scores
                .get(&w_idx)
                .map(|h| h.label.clone())
                .unwrap_or_else(|| "HIGH CARD".into());
            let name = self.seats[w_idx].meta.name.clone();
            let pid = self.seats[w_idx].meta.id.clone();
            self.push_log(format!("{} wins ${} with {}", name, amount, label));
            winner_views.push(PokerWinnerView {
                player_id: pid,
                player_name: name,
                amount_won: amount,
                hand_label: label,
            });
        }

        self.winners = winner_views;
        self.phase_ends_at_ms = Some(now_ms + SHOWDOWN_PAUSE_MS);
    }

    pub fn tick(&mut self, now_ms: u64) -> bool {
        if self.phase == PokerPhase::MatchComplete {
            return false;
        }

        // Handle AI bot thinking timer
        if let (Some(act_idx), Some(bot_at)) = (self.active_idx, self.bot_act_at_ms) {
            if now_ms >= bot_at && self.seats[act_idx].meta.is_bot {
                let bot_id = self.seats[act_idx].meta.id.clone();
                let bot_action = self.choose_bot_action(act_idx);
                let _ = self.handle_action(&bot_id, bot_action, now_ms);
                return true;
            }
        }

        // Handle turn timeout or Showdown -> Next Hand transition
        if let Some(ends_at) = self.phase_ends_at_ms {
            if now_ms >= ends_at {
                match self.phase {
                    PokerPhase::Showdown => {
                        self.start_next_hand(now_ms);
                        return true;
                    }
                    _ => {
                        if let Some(act_idx) = self.active_idx {
                            let pid = self.seats[act_idx].meta.id.clone();
                            let to_call = (self.current_bet - self.seats[act_idx].current_bet).max(0);
                            let auto = if to_call == 0 {
                                PokerActionKind::Check
                            } else {
                                PokerActionKind::Fold
                            };
                            let _ = self.handle_action(&pid, auto, now_ms);
                            return true;
                        }
                    }
                }
            }
        }

        false
    }

    pub fn manual_next_hand(&mut self, now_ms: u64) -> bool {
        if self.phase == PokerPhase::Showdown {
            self.start_next_hand(now_ms);
            return true;
        }
        false
    }

    pub fn handle_disconnect(&mut self, player_id: &str, now_ms: u64) -> bool {
        if let Some(act_idx) = self.active_idx {
            if self.seats[act_idx].meta.id == player_id {
                let _ = self.handle_action(player_id, PokerActionKind::Fold, now_ms);
                return true;
            }
        }
        false
    }

    fn choose_bot_action(&self, idx: usize) -> PokerActionKind {
        let s = &self.seats[idx];
        let to_call = (self.current_bet - s.current_bet).max(0);
        let (_, bb) = Self::blinds_for_hand(self.hand_number);

        // Estimate hand strength (0..100)
        let strength: i32 = if let Some(hole) = s.hole_cards {
            if self.community_cards.is_empty() {
                let r1 = hole[0].rank as i32;
                let r2 = hole[1].rank as i32;
                let pair = r1 == r2;
                let suited = hole[0].suit == hole[1].suit;
                let high = r1.max(r2);
                let gap = (r1 - r2).abs();
                let mut sc = (r1 + r2) * 2;
                if pair {
                    sc += 34 + high;
                }
                if suited {
                    sc += 7;
                }
                if gap <= 2 {
                    sc += 5;
                }
                sc.clamp(10, 98)
            } else {
                let mut cards = Vec::with_capacity(7);
                cards.extend_from_slice(&hole);
                cards.extend_from_slice(&self.community_cards);
                let eval = evaluate_best_hand(&cards);
                match eval.category {
                    0 => 22 + (hole[0].rank.max(hole[1].rank) as i32),
                    1 => 54 + (eval.rank_key.1 as i32),
                    2 => 74,
                    3 => 84,
                    _ => 95,
                }
            }
        } else {
            25
        };

        // Deterministic slight personality per seat + hand
        let flair = ((self.hand_number as i32 * 17 + idx as i32 * 31) % 15) - 7;
        let score = strength + flair;

        if to_call == 0 {
            if score >= 70 && s.chips > bb * 2 {
                PokerActionKind::Raise {
                    total_bet: (self.current_bet + bb * 2).min(s.current_bet + s.chips),
                }
            } else {
                PokerActionKind::Check
            }
        } else {
            let pot_ratio = (to_call * 100) / (self.pot.max(bb));
            if score >= 82 && self.current_bet < bb * 6 && s.chips > to_call + bb {
                PokerActionKind::Raise {
                    total_bet: (self.current_bet + self.min_raise.max(bb * 2))
                        .min(s.current_bet + s.chips),
                }
            } else if score >= 42 || (to_call <= bb && score >= 28) || (pot_ratio <= 35 && score >= 36) {
                PokerActionKind::Call
            } else {
                PokerActionKind::Fold
            }
        }
    }

    pub fn cup_awards(&self) -> Vec<(String, i32)> {
        let mut ranked: Vec<&SeatRuntime> = self.seats.iter().filter(|s| !s.meta.is_bot).collect();
        ranked.sort_by(|a, b| b.chips.cmp(&a.chips));
        ranked
            .into_iter()
            .enumerate()
            .map(|(i, s)| {
                let pts = PLACEMENT_CUP_POINTS.get(i).copied().unwrap_or(20);
                (s.meta.id.clone(), pts)
            })
            .collect()
    }

    /// Produces a privacy-safe snapshot for `viewer_id`:
    /// only `viewer_id`'s own hole cards are shown mid-hand; all non-folded hands reveal at Showdown.
    pub fn snapshot_for(&self, viewer_id: &str, now_ms: u64) -> PokerStateSnapshot {
        let (sb, bb) = Self::blinds_for_hand(self.hand_number);
        let reveal_all = matches!(self.phase, PokerPhase::Showdown | PokerPhase::MatchComplete);

        let mut my_best_hand: Option<String> = None;

        let seats = self
            .seats
            .iter()
            .enumerate()
            .map(|(idx, s)| {
                let is_owner = s.meta.id == viewer_id;
                let show_cards = is_owner || (reveal_all && !s.folded && !s.busted);
                let visible_hole = if show_cards { s.hole_cards } else { None };

                let hand_label = if let Some(hole) = visible_hole {
                    let mut all_cards = Vec::with_capacity(7);
                    all_cards.extend_from_slice(&hole);
                    all_cards.extend_from_slice(&self.community_cards);
                    let eval = evaluate_best_hand(&all_cards);
                    if is_owner && !s.folded {
                        my_best_hand = Some(eval.label.clone());
                    }
                    if reveal_all && !s.folded {
                        Some(eval.label)
                    } else {
                        None
                    }
                } else {
                    None
                };

                PokerSeatView {
                    seat_index: s.seat_index,
                    player_id: s.meta.id.clone(),
                    player_name: s.meta.name.clone(),
                    player_initials: s.meta.initials.clone(),
                    player_color: s.meta.color.clone(),
                    is_bot: s.meta.is_bot,
                    chips: s.chips,
                    current_bet: s.current_bet,
                    total_committed: s.total_committed,
                    folded: s.folded,
                    all_in: s.all_in,
                    busted: s.busted,
                    is_dealer: idx == self.dealer_idx,
                    is_sb: idx == self.sb_idx,
                    is_bb: idx == self.bb_idx,
                    is_active: self.active_idx == Some(idx),
                    last_action: s.last_action.clone(),
                    hole_cards: visible_hole,
                    hand_label,
                }
            })
            .collect();

        PokerStateSnapshot {
            hand_number: self.hand_number,
            max_hands: self.max_hands,
            small_blind: sb,
            big_blind: bb,
            phase: self.phase,
            pot: self.pot,
            current_bet: self.current_bet,
            min_raise: self.min_raise,
            community_cards: self.community_cards.clone(),
            seats,
            active_player_id: self.active_idx.map(|i| self.seats[i].meta.id.clone()),
            phase_ends_at_ms: self.phase_ends_at_ms,
            server_now_ms: now_ms,
            action_log: self.action_log.clone(),
            winners: self.winners.clone(),
            my_best_hand,
        }
    }
}

fn fresh_deck() -> Vec<Card> {
    let suits = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
    let mut deck = Vec::with_capacity(52);
    for suit in suits {
        for rank in 2..=14 {
            deck.push(Card { rank, suit });
        }
    }
    deck
}

// ============================================================
// Complete 5-to-7 Card Texas Hold'em Hand Evaluator
// ============================================================

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvaluatedHand {
    pub category: u8, // 0=High..8=StraightFlush
    pub rank_key: (u8, u8, u8, u8, u8, u8),
    pub label: String,
}

fn rank_name_singular(r: u8) -> &'static str {
    match r {
        14 => "ACE",
        13 => "KING",
        12 => "QUEEN",
        11 => "JACK",
        10 => "10",
        9 => "9",
        8 => "8",
        7 => "7",
        6 => "6",
        5 => "5",
        4 => "4",
        3 => "3",
        _ => "2",
    }
}

fn rank_name_plural(r: u8) -> &'static str {
    match r {
        14 => "ACES",
        13 => "KINGS",
        12 => "QUEENS",
        11 => "JACKS",
        10 => "10s",
        9 => "9s",
        8 => "8s",
        7 => "7s",
        6 => "6s",
        5 => "5s",
        4 => "4s",
        3 => "3s",
        _ => "2s",
    }
}

pub fn evaluate_best_hand(cards: &[Card]) -> EvaluatedHand {
    if cards.len() < 5 {
        // Pre-flop 2-card helper label
        let mut sorted: Vec<u8> = cards.iter().map(|c| c.rank).collect();
        sorted.sort_unstable_by(|a, b| b.cmp(a));
        let r0 = sorted.first().copied().unwrap_or(2);
        let r1 = sorted.get(1).copied().unwrap_or(0);
        if r0 == r1 && r0 >= 2 {
            return EvaluatedHand {
                category: 1,
                rank_key: (1, r0, 0, 0, 0, 0),
                label: format!("POCKET {}", rank_name_plural(r0)),
            };
        }
        return EvaluatedHand {
            category: 0,
            rank_key: (0, r0, r1, 0, 0, 0),
            label: format!("{} HIGH", rank_name_singular(r0)),
        };
    }

    let n = cards.len();
    let mut best: Option<EvaluatedHand> = None;

    for a in 0..n {
        for b in (a + 1)..n {
            for c in (b + 1)..n {
                for d in (c + 1)..n {
                    for e in (d + 1)..n {
                        let five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
                        let eval = evaluate_five(&five);
                        if best.as_ref().map(|cur| eval.rank_key > cur.rank_key).unwrap_or(true) {
                            best = Some(eval);
                        }
                    }
                }
            }
        }
    }

    best.unwrap_or(EvaluatedHand {
        category: 0,
        rank_key: (0, 0, 0, 0, 0, 0),
        label: "HIGH CARD".into(),
    })
}

fn evaluate_five(cards: &[Card; 5]) -> EvaluatedHand {
    let is_flush = cards.iter().all(|c| c.suit == cards[0].suit);
    let mut ranks = [cards[0].rank, cards[1].rank, cards[2].rank, cards[3].rank, cards[4].rank];
    ranks.sort_unstable_by(|a, b| b.cmp(a));

    let mut counts = [0u8; 15];
    for &r in &ranks {
        counts[r as usize] += 1;
    }

    // Check straight (including A-5-4-3-2 wheel)
    let is_unique = ranks[0] != ranks[1]
        && ranks[1] != ranks[2]
        && ranks[2] != ranks[3]
        && ranks[3] != ranks[4];
    let straight_high = if is_unique && ranks[0] - ranks[4] == 4 {
        Some(ranks[0])
    } else if is_unique && ranks == [14, 5, 4, 3, 2] {
        Some(5)
    } else {
        None
    };

    if is_flush {
        if let Some(sh) = straight_high {
            let label = if sh == 14 {
                "ROYAL FLUSH!".to_string()
            } else {
                format!("STRAIGHT FLUSH ({} HIGH)", rank_name_singular(sh))
            };
            return EvaluatedHand {
                category: 8,
                rank_key: (8, sh, 0, 0, 0, 0),
                label,
            };
        }
    }

    // Group (count, rank) descending by count then rank
    let mut groups: Vec<(u8, u8)> = (2u8..=14)
        .filter(|&r| counts[r as usize] > 0)
        .map(|r| (counts[r as usize], r))
        .collect();
    groups.sort_unstable_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    match groups[0].0 {
        4 => {
            let quad = groups[0].1;
            let kicker = groups[1].1;
            EvaluatedHand {
                category: 7,
                rank_key: (7, quad, kicker, 0, 0, 0),
                label: format!("FOUR OF A KIND ({})", rank_name_plural(quad)),
            }
        }
        3 if groups.len() >= 2 && groups[1].0 == 2 => {
            let trips = groups[0].1;
            let pair = groups[1].1;
            EvaluatedHand {
                category: 6,
                rank_key: (6, trips, pair, 0, 0, 0),
                label: format!(
                    "FULL HOUSE ({} FULL OF {})",
                    rank_name_plural(trips),
                    rank_name_plural(pair)
                ),
            }
        }
        _ if is_flush => EvaluatedHand {
            category: 5,
            rank_key: (5, ranks[0], ranks[1], ranks[2], ranks[3], ranks[4]),
            label: format!("FLUSH ({} HIGH)", rank_name_singular(ranks[0])),
        },
        _ if straight_high.is_some() => {
            let sh = straight_high.unwrap();
            EvaluatedHand {
                category: 4,
                rank_key: (4, sh, 0, 0, 0, 0),
                label: format!("STRAIGHT ({} HIGH)", rank_name_singular(sh)),
            }
        }
        3 => {
            let trips = groups[0].1;
            let k1 = groups[1].1;
            let k2 = groups[2].1;
            EvaluatedHand {
                category: 3,
                rank_key: (3, trips, k1, k2, 0, 0),
                label: format!("THREE OF A KIND ({})", rank_name_plural(trips)),
            }
        }
        2 if groups.len() >= 2 && groups[1].0 == 2 => {
            let hi = groups[0].1;
            let lo = groups[1].1;
            let k = groups[2].1;
            EvaluatedHand {
                category: 2,
                rank_key: (2, hi, lo, k, 0, 0),
                label: format!("TWO PAIR ({} & {})", rank_name_plural(hi), rank_name_plural(lo)),
            }
        }
        2 => {
            let pair = groups[0].1;
            let k1 = groups[1].1;
            let k2 = groups[2].1;
            let k3 = groups[3].1;
            EvaluatedHand {
                category: 1,
                rank_key: (1, pair, k1, k2, k3, 0),
                label: format!("PAIR OF {}", rank_name_plural(pair)),
            }
        }
        _ => EvaluatedHand {
            category: 0,
            rank_key: (0, ranks[0], ranks[1], ranks[2], ranks[3], ranks[4]),
            label: format!("{} HIGH", rank_name_singular(ranks[0])),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(rank: u8, suit: Suit) -> Card {
        Card { rank, suit }
    }

    #[test]
    fn hand_evaluator_ranks_correctly() {
        let royal = evaluate_best_hand(&[
            c(14, Suit::Spades),
            c(13, Suit::Spades),
            c(12, Suit::Spades),
            c(11, Suit::Spades),
            c(10, Suit::Spades),
            c(2, Suit::Clubs),
            c(3, Suit::Hearts),
        ]);
        assert_eq!(royal.category, 8);
        assert_eq!(royal.label, "ROYAL FLUSH!");

        let wheel = evaluate_best_hand(&[
            c(14, Suit::Hearts),
            c(2, Suit::Spades),
            c(3, Suit::Diamonds),
            c(4, Suit::Clubs),
            c(5, Suit::Hearts),
            c(13, Suit::Clubs),
            c(9, Suit::Spades),
        ]);
        assert_eq!(wheel.category, 4);
        assert_eq!(wheel.rank_key.1, 5);

        let fh = evaluate_best_hand(&[
            c(13, Suit::Hearts),
            c(13, Suit::Spades),
            c(13, Suit::Clubs),
            c(9, Suit::Diamonds),
            c(9, Suit::Hearts),
            c(2, Suit::Spades),
            c(4, Suit::Clubs),
        ]);
        assert_eq!(fh.category, 6);
        assert!(royal.rank_key > fh.rank_key);
        assert!(fh.rank_key > wheel.rank_key);
    }

    #[test]
    fn hole_cards_are_private_until_showdown() {
        let p1 = PokerPlayerMeta {
            id: "u1".into(),
            name: "Alex".into(),
            initials: "ALX".into(),
            color: "#38f9ff".into(),
            is_bot: false,
        };
        let p2 = PokerPlayerMeta {
            id: "u2".into(),
            name: "Jordan".into(),
            initials: "JRD".into(),
            color: "#ff3da6".into(),
            is_bot: false,
        };
        let m = PokerMatch::new(vec![p1, p2], 1000);
        let snap_u1 = m.snapshot_for("u1", 1000);
        let snap_spec = m.snapshot_for("spectator_99", 1000);

        assert!(snap_u1.seats[0].hole_cards.is_some());
        assert!(snap_u1.seats[1].hole_cards.is_none());
        assert!(snap_spec.seats[0].hole_cards.is_none());
        assert!(snap_spec.seats[1].hole_cards.is_none());
    }
}
