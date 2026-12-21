use crate::protocol::{
    ScatterAnswerView, ScatterCategoryReview, ScatterPhase, ScatterStandingView,
    ScattergoriesStateSnapshot, ThemeId,
};
use rand::seq::SliceRandom;
use rand::Rng;
use std::collections::{HashMap, HashSet};

const TOTAL_ROUNDS: u8 = 3;
const CATEGORIES_PER_ROUND: usize = 6;
const ANSWER_DURATION_MS: u64 = 60_000;
const REVIEW_DURATION_MS: u64 = 35_000;

const GAME_LETTERS: &[char] = &[
    'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'R', 'S', 'T',
    'W',
];

const CORE_CATEGORIES: &[&str] = &[
    "Excuse for being late to standup",
    "Thing you'd find in a breakroom",
    "Terrible startup name",
    "Something on a coworker's desk",
    "Movie title that describes Q4",
    "Corporate buzzword you secretly hate",
    "Snack you'd hide from coworkers",
    "80s song, movie, or pop-culture icon",
    "Reason your camera is turned off",
    "Thing you definitely shouldn't Reply-All",
    "Item in a chaotic junk drawer",
    "Fictional boss or workplace villain",
    "Hobby people brag about on Slack",
    "Food that smells wild in the microwave",
    "Something you pretend to understand",
    "Award you'd give a coworker",
    "Gift that screams 'bought at the airport'",
    "Place you'd rather be right now",
];

fn seasonal_categories(theme: ThemeId) -> &'static [&'static str] {
    match theme {
        ThemeId::Winter => &[
            "Winter gear or cold-weather essential",
            "Reason to stay inside under a blanket",
            "Hot drink or cozy comfort food",
            "Thing that freezes faster than your laptop",
            "Winter sport or snow-day activity",
            "Song or movie set in the snow",
        ],
        ThemeId::StPatricks => &[
            "Something unmistakably green",
            "Lucky charm or superstition",
            "Irish food, drink, or landmark",
            "Thing you'd spend a pot of gold on",
            "Reason someone pinched you",
            "Rainbow-colored item",
        ],
        ThemeId::Summer => &[
            "Beach bag essential",
            "Summer vacation destination",
            "Cookout or BBQ staple",
            "Reason to take a Summer Friday",
            "Outdoor sport or lawn game",
            "Ice-cold drink or frozen treat",
        ],
        ThemeId::Autumn => &[
            "Fall flavor or cozy comfort food",
            "Autumn clothing or sweater-weather item",
            "Thing you see on a crisp October walk",
            "Thanksgiving dish or side",
            "Cozy weekend activity",
            "Reason to love sweater weather",
        ],
        ThemeId::Halloween => &[
            "Last-minute Halloween costume",
            "Classic monster, villain, or spooky icon",
            "Top-tier trick-or-treat candy",
            "Something genuinely scarier than a ghost (at work)",
            "Spooky movie or haunted location",
            "Item in a mad scientist's lab",
        ],
        ThemeId::Holiday84 => &[
            "White Elephant gift everyone fights over",
            "Holiday movie, song, or character",
            "Festive treat or party drink",
            "Item on a wish list",
            "Holiday decoration or tradition",
            "Excuse to skip the office karaoke",
        ],
        ThemeId::Farewell => &[
            "Best advice for a next chapter",
            "Memorable team moment or inside joke",
            "Celebration food or party drink",
            "Bucket-list travel destination",
            "Dream retirement or OOO activity",
            "Thing a legend leaves behind",
        ],
        ThemeId::Synthwave => &[
            "Classic 1980s arcade game or toy",
            "Neon or retro-futuristic object",
            "80s band, movie, or TV show",
            "High-tech gadget from the future",
            "Road-trip snack or playlist banger",
            "Action-hero catchphrase",
        ],
    }
}

/// Curated witty bot answers keyed by starting letter so solo play works seamlessly!
fn bot_answer_for(letter: char, cat_idx: usize) -> String {
    match (letter, cat_idx % 4) {
        ('A', 0) => "Alarm apathy".into(),
        ('A', 1) => "Avocado toast".into(),
        ('A', 2) => "Agile Alpaca".into(),
        ('A', _) => "Arcade cabinet".into(),
        ('B', 0) => "Bad wifi".into(),
        ('B', 1) => "Burnt bagel".into(),
        ('B', 2) => "Blockchain Bakery".into(),
        ('B', _) => "Bluetooth speaker".into(),
        ('C', 0) => "Coffee crisis".into(),
        ('C', 1) => "Cold brew".into(),
        ('C', 2) => "Cloud Cactus".into(),
        ('C', _) => "Cassette tape".into(),
        ('D', 0) => "Dog ate my router".into(),
        ('D', 1) => "Donut box".into(),
        ('D', 2) => "Data Dolphin".into(),
        ('D', _) => "Desk succulent".into(),
        ('E', 0) => "Elevator stalled".into(),
        ('E', 1) => "Espresso shot".into(),
        ('E', 2) => "Enterprise Emu".into(),
        ('E', _) => "Ergonomic mouse".into(),
        ('F', 0) => "Forgot daylight savings".into(),
        ('F', 1) => "Free pizza".into(),
        ('F', 2) => "Frictionless Ferret".into(),
        ('F', _) => "Floppy disk".into(),
        ('G', 0) => "Gridlock traffic".into(),
        ('G', 1) => "Granola bar".into(),
        ('G', 2) => "Growth Gecko".into(),
        ('G', _) => "Game Boy".into(),
        ('H', 0) => "Haircut emergency".into(),
        ('H', 1) => "Hot cocoa".into(),
        ('H', 2) => "Hyper Hedgehog".into(),
        ('H', _) => "Headphones".into(),
        ('M', 0) => "Monday brain".into(),
        ('M', 1) => "Microwave popcorn".into(),
        ('M', 2) => "Metric Moose".into(),
        ('M', _) => "Mechanical keyboard".into(),
        ('P', 0) => "Printer rebellion".into(),
        ('P', 1) => "Pretzel bites".into(),
        ('P', 2) => "Pivot Penguin".into(),
        ('P', _) => "Post-it stack".into(),
        ('S', 0) => "Snooze sabotage".into(),
        ('S', 1) => "Seltzer can".into(),
        ('S', 2) => "Synergy Sloth".into(),
        ('S', _) => "Stress ball".into(),
        ('T', 0) => "Traffic jam".into(),
        ('T', 1) => "Tupperware mystery".into(),
        ('T', 2) => "Turbo Toucan".into(),
        ('T', _) => "Thermos mug".into(),
        (ch, 0) => format!("{}orkplace miracle", ch),
        (ch, 1) => format!("{}andy snack", ch),
        (ch, 2) => format!("{}enith Labs", ch),
        (ch, _) => format!("{}etro classic", ch),
    }
}

#[derive(Debug, Clone)]
pub struct ScatterPlayerMeta {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
    pub is_bot: bool,
}

#[derive(Debug, Clone)]
pub struct ScattergoriesMatch {
    pub total_rounds: u8,
    pub round_number: u8,
    pub theme: ThemeId,
    pub phase: ScatterPhase,
    pub phase_ends_at_ms: Option<u64>,
    pub letter: char,
    pub used_letters: Vec<char>,
    pub categories: Vec<String>,
    pub used_categories: HashSet<String>,
    pub players: Vec<ScatterPlayerMeta>,
    /// player_id -> 6 answers for current round
    pub current_answers: HashMap<String, Vec<String>>,
    pub submitted_players: HashSet<String>,
    /// (category_index, target_player_id) -> set of voter member_ids objecting
    pub objections: HashMap<(usize, String), HashSet<String>>,
    /// Total voters eligible (humans + spectators, min 1)
    pub total_points: HashMap<String, i32>,
    pub round_points_banked: bool,
    pub cup_awarded: bool,
}

impl ScattergoriesMatch {
    pub fn new(theme: ThemeId, mut players: Vec<ScatterPlayerMeta>, now_ms: u64) -> Self {
        // Add a witty bot if playing solo so players can test duplicate checks & objections!
        if players.len() == 1 {
            players.push(ScatterPlayerMeta {
                id: "bot_blitz".to_string(),
                name: "BLITZ BOT".to_string(),
                initials: "BLZ".to_string(),
                color: "#ff4fd8".to_string(),
                is_bot: true,
            });
        }

        let mut total_points = HashMap::new();
        for p in &players {
            total_points.insert(p.id.clone(), 0);
        }

        let mut m = Self {
            total_rounds: TOTAL_ROUNDS,
            round_number: 0,
            theme,
            phase: ScatterPhase::Answering,
            phase_ends_at_ms: None,
            letter: 'S',
            used_letters: Vec::new(),
            categories: Vec::new(),
            used_categories: HashSet::new(),
            players,
            current_answers: HashMap::new(),
            submitted_players: HashSet::new(),
            objections: HashMap::new(),
            total_points,
            round_points_banked: false,
            cup_awarded: false,
        };
        m.start_next_round(now_ms);
        m
    }

    fn start_next_round(&mut self, now_ms: u64) {
        self.round_number += 1;
        self.phase = ScatterPhase::Answering;
        self.phase_ends_at_ms = Some(now_ms + ANSWER_DURATION_MS);
        self.current_answers.clear();
        self.submitted_players.clear();
        self.objections.clear();
        self.round_points_banked = false;

        let mut rng = rand::thread_rng();
        let avail_letters: Vec<char> = GAME_LETTERS
            .iter()
            .copied()
            .filter(|c| !self.used_letters.contains(c))
            .collect();
        self.letter = *avail_letters
            .choose(&mut rng)
            .unwrap_or(&GAME_LETTERS[rng.gen_range(0..GAME_LETTERS.len())]);
        self.used_letters.push(self.letter);

        // Pick 2 seasonal + 4 core categories without repeating across rounds
        let mut chosen: Vec<String> = Vec::with_capacity(CATEGORIES_PER_ROUND);
        let mut seasonal: Vec<&str> = seasonal_categories(self.theme).to_vec();
        seasonal.shuffle(&mut rng);
        for cat in seasonal {
            if chosen.len() >= 2 {
                break;
            }
            if !self.used_categories.contains(cat) {
                self.used_categories.insert(cat.to_string());
                chosen.push(cat.to_string());
            }
        }

        let mut core: Vec<&str> = CORE_CATEGORIES.to_vec();
        core.shuffle(&mut rng);
        for cat in core {
            if chosen.len() >= CATEGORIES_PER_ROUND {
                break;
            }
            if !self.used_categories.contains(cat) {
                self.used_categories.insert(cat.to_string());
                chosen.push(cat.to_string());
            }
        }
        self.categories = chosen;

        // Pre-populate empty answer sheets (and witty bot answers)
        for p in &self.players {
            if p.is_bot {
                let bot_ans: Vec<String> = (0..self.categories.len())
                    .map(|idx| bot_answer_for(self.letter, idx))
                    .collect();
                self.current_answers.insert(p.id.clone(), bot_ans);
                self.submitted_players.insert(p.id.clone());
            } else {
                self.current_answers
                    .insert(p.id.clone(), vec![String::new(); self.categories.len()]);
            }
        }
    }

    pub fn submit_answers(
        &mut self,
        player_id: &str,
        answers: Vec<String>,
        now_ms: u64,
    ) -> Result<(), String> {
        if self.phase != ScatterPhase::Answering {
            return Err("Answer submission window is closed.".into());
        }
        if !self.players.iter().any(|p| p.id == player_id && !p.is_bot) {
            return Err("Only active players can submit answers.".into());
        }

        let mut cleaned = vec![String::new(); self.categories.len()];
        for (i, slot) in cleaned.iter_mut().enumerate() {
            if let Some(raw) = answers.get(i) {
                *slot = raw.trim().chars().take(48).collect();
            }
        }
        self.current_answers.insert(player_id.to_string(), cleaned);
        self.submitted_players.insert(player_id.to_string());

        // If every player has locked in, jump straight to live Review!
        if self.submitted_players.len() >= self.players.len() {
            self.enter_review(now_ms);
        }
        Ok(())
    }

    fn enter_review(&mut self, now_ms: u64) {
        self.phase = ScatterPhase::Review;
        self.phase_ends_at_ms = Some(now_ms + REVIEW_DURATION_MS);
    }

    pub fn toggle_objection(
        &mut self,
        voter_id: &str,
        category_index: usize,
        target_player_id: &str,
    ) -> Result<(), String> {
        if self.phase != ScatterPhase::Review {
            return Err("Objections are only open during the Review phase.".into());
        }
        if category_index >= self.categories.len() {
            return Err("Invalid category index.".into());
        }
        if voter_id == target_player_id {
            return Err("You cannot object to your own answer.".into());
        }
        let key = (category_index, target_player_id.to_string());
        let voters = self.objections.entry(key).or_default();
        if voters.contains(voter_id) {
            voters.remove(voter_id);
        } else {
            voters.insert(voter_id.to_string());
        }
        Ok(())
    }

    pub fn advance(&mut self, now_ms: u64) {
        match self.phase {
            ScatterPhase::Answering => self.enter_review(now_ms),
            ScatterPhase::Review => {
                self.bank_round_points();
                if self.round_number < self.total_rounds {
                    self.start_next_round(now_ms);
                } else {
                    self.phase = ScatterPhase::MatchComplete;
                    self.phase_ends_at_ms = None;
                }
            }
            ScatterPhase::MatchComplete => {}
        }
    }

    pub fn tick(&mut self, now_ms: u64) -> bool {
        let Some(end) = self.phase_ends_at_ms else {
            return false;
        };
        if now_ms < end {
            return false;
        }
        self.advance(now_ms);
        true
    }

    fn objection_threshold(&self) -> usize {
        let human_count = self.players.iter().filter(|p| !p.is_bot).count();
        if human_count <= 2 {
            1
        } else {
            (human_count / 2).max(2)
        }
    }

    fn evaluate_review(&self, viewer_id: &str) -> (Vec<ScatterCategoryReview>, HashMap<String, i32>) {
        let threshold = self.objection_threshold();
        let mut round_totals: HashMap<String, i32> = HashMap::new();
        for p in &self.players {
            round_totals.insert(p.id.clone(), 0);
        }

        let mut reviews = Vec::with_capacity(self.categories.len());

        for (cat_idx, cat_name) in self.categories.iter().enumerate() {
            // Count normalized valid answers across players to detect duplicates
            let mut norm_counts: HashMap<String, usize> = HashMap::new();
            for p in &self.players {
                let text = self
                    .current_answers
                    .get(&p.id)
                    .and_then(|v| v.get(cat_idx))
                    .map(|s| s.as_str())
                    .unwrap_or("");
                let (valid, norm, _) = check_answer(text, self.letter);
                if valid && !norm.is_empty() {
                    *norm_counts.entry(norm).or_insert(0) += 1;
                }
            }

            let mut answers = Vec::with_capacity(self.players.len());
            for p in &self.players {
                let text = self
                    .current_answers
                    .get(&p.id)
                    .and_then(|v| v.get(cat_idx))
                    .cloned()
                    .unwrap_or_default();
                let (valid_letter, norm, is_allit) = check_answer(&text, self.letter);
                let is_duplicate =
                    valid_letter && norm_counts.get(&norm).copied().unwrap_or(0) > 1;
                let obj_set = self.objections.get(&(cat_idx, p.id.clone()));
                let objection_count = obj_set.map(|s| s.len()).unwrap_or(0);
                let my_objected = obj_set.map(|s| s.contains(viewer_id)).unwrap_or(false);
                let overruled = objection_count >= threshold;

                let points = if valid_letter && !is_duplicate && !overruled {
                    if is_allit {
                        150
                    } else {
                        100
                    }
                } else {
                    0
                };

                *round_totals.entry(p.id.clone()).or_insert(0) += points;
                answers.push(ScatterAnswerView {
                    player_id: p.id.clone(),
                    player_name: p.name.clone(),
                    player_initials: p.initials.clone(),
                    player_color: p.color.clone(),
                    text,
                    valid_letter,
                    is_duplicate,
                    is_alliteration: valid_letter && is_allit,
                    overruled,
                    objection_count,
                    objection_threshold: threshold,
                    my_objected,
                    points,
                });
            }

            reviews.push(ScatterCategoryReview {
                category_index: cat_idx,
                category: cat_name.clone(),
                answers,
            });
        }

        (reviews, round_totals)
    }

    fn bank_round_points(&mut self) {
        if self.round_points_banked {
            return;
        }
        let (_, round_totals) = self.evaluate_review("");
        for (pid, pts) in round_totals {
            *self.total_points.entry(pid).or_insert(0) += pts;
        }
        self.round_points_banked = true;
    }

    pub fn cup_awards(&self) -> Vec<(String, i32)> {
        self.players
            .iter()
            .filter(|p| !p.is_bot)
            .map(|p| {
                let pts = self.total_points.get(&p.id).copied().unwrap_or(0);
                // Convert round score smoothly into balanced Cup points (~50..300)
                (p.id.clone(), (pts / 6).max(20))
            })
            .collect()
    }

    pub fn snapshot_for(&self, viewer_id: &str, now_ms: u64) -> ScattergoriesStateSnapshot {
        let (review, live_round_totals) = if self.phase == ScatterPhase::Review
            || self.phase == ScatterPhase::MatchComplete
        {
            self.evaluate_review(viewer_id)
        } else {
            (Vec::new(), HashMap::new())
        };

        let mut standings: Vec<ScatterStandingView> = self
            .players
            .iter()
            .map(|p| {
                let banked = self.total_points.get(&p.id).copied().unwrap_or(0);
                let live_round = if self.phase == ScatterPhase::Review && !self.round_points_banked
                {
                    live_round_totals.get(&p.id).copied().unwrap_or(0)
                } else {
                    0
                };
                ScatterStandingView {
                    player_id: p.id.clone(),
                    player_name: p.name.clone(),
                    player_initials: p.initials.clone(),
                    player_color: p.color.clone(),
                    is_bot: p.is_bot,
                    round_points: live_round,
                    total_points: banked + live_round,
                    submitted_current_round: self.submitted_players.contains(&p.id),
                }
            })
            .collect();

        standings.sort_by(|a, b| {
            b.total_points
                .cmp(&a.total_points)
                .then_with(|| a.player_name.cmp(&b.player_name))
        });

        let my_answers = self
            .current_answers
            .get(viewer_id)
            .cloned()
            .unwrap_or_else(|| vec![String::new(); self.categories.len()]);

        ScattergoriesStateSnapshot {
            round_number: self.round_number,
            total_rounds: self.total_rounds,
            letter: self.letter.to_string(),
            categories: self.categories.clone(),
            phase: self.phase,
            phase_ends_at_ms: self.phase_ends_at_ms,
            server_now_ms: now_ms,
            my_answers,
            my_submitted: self.submitted_players.contains(viewer_id),
            review,
            standings,
        }
    }
}

/// Validates an answer against the round's starting letter, ignoring leading articles ("a ", "an ", "the ").
/// Returns (is_valid, normalized_key, is_alliteration).
fn check_answer(raw: &str, target: char) -> (bool, String, bool) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (false, String::new(), false);
    }

    let lower = trimmed.to_ascii_lowercase();
    let stripped = lower
        .strip_prefix("the ")
        .or_else(|| lower.strip_prefix("an "))
        .or_else(|| lower.strip_prefix("a "))
        .unwrap_or(&lower)
        .trim();

    let target_lower = target.to_ascii_lowercase();
    let words: Vec<String> = stripped
        .split_whitespace()
        .map(|w| {
            w.chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .collect::<String>()
        })
        .filter(|w| !w.is_empty())
        .collect();

    let Some(first_word) = words.first() else {
        return (false, String::new(), false);
    };
    let valid = first_word.starts_with(target_lower);
    let allit_count = words
        .iter()
        .filter(|w| w.len() >= 2 && w.starts_with(target_lower))
        .count();
    let norm = words.join(" ");
    (valid, norm, valid && allit_count >= 2)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scatter_scoring_handles_articles_duplicates_alliteration_and_objections() {
        let players = vec![
            ScatterPlayerMeta {
                id: "p1".into(),
                name: "Alice".into(),
                initials: "ALI".into(),
                color: "#36e8ff".into(),
                is_bot: false,
            },
            ScatterPlayerMeta {
                id: "p2".into(),
                name: "Bob".into(),
                initials: "BOB".into(),
                color: "#ff4fd8".into(),
                is_bot: false,
            },
        ];
        let mut game = ScattergoriesMatch::new(ThemeId::Synthwave, players, 1000);
        game.letter = 'B';

        game.submit_answers(
            "p1",
            vec![
                "The Banana".into(),
                "Budget Burrito".into(),
                "Apple".into(),
                "".into(),
                "".into(),
                "".into(),
            ],
            1200,
        )
        .unwrap();
        game.submit_answers(
            "p2",
            vec![
                "banana".into(),
                "Bagel".into(),
                "Bluetooth".into(),
                "".into(),
                "".into(),
                "".into(),
            ],
            1300,
        )
        .unwrap();

        assert_eq!(game.phase, ScatterPhase::Review);
        let snap = game.snapshot_for("p1", 1400);
        // Category 0: "The Banana" and "banana" duplicate -> both 0 pts
        assert!(snap.review[0].answers[0].is_duplicate);
        assert_eq!(snap.review[0].answers[0].points, 0);
        assert_eq!(snap.review[0].answers[1].points, 0);
        // Category 1: "Budget Burrito" gets 150 alliteration bonus; "Bagel" gets 100
        assert!(snap.review[1].answers[0].is_alliteration);
        assert_eq!(snap.review[1].answers[0].points, 150);
        assert_eq!(snap.review[1].answers[1].points, 100);
        // Category 2: "Apple" invalid for B -> 0 pts
        assert!(!snap.review[2].answers[0].valid_letter);
        assert_eq!(snap.review[2].answers[0].points, 0);

        // Objecting to Bob's "Bagel" overrules it in a 2-player room
        game.toggle_objection("p1", 1, "p2").unwrap();
        let snap2 = game.snapshot_for("p1", 1500);
        assert!(snap2.review[1].answers[1].overruled);
        assert_eq!(snap2.review[1].answers[1].points, 0);
    }
}
