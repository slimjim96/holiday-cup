use crate::protocol::{
    ApplesPhase, ApplesStandingView, ApplesStateSnapshot, ApplesSubmissionView, GreenPromptCard,
    RedAnswerCard, ThemeId,
};
use rand::seq::SliceRandom;
use rand::Rng;
use std::collections::{HashMap, HashSet};

const TOTAL_ROUNDS: u8 = 6;
const HAND_SIZE: usize = 6;
const SUBMIT_DURATION_MS: u64 = 35_000;
const JUDGE_DURATION_MS: u64 = 30_000;
const BOT_JUDGE_DELAY_MS: u64 = 3_500;
const RESULT_DURATION_MS: u64 = 7_500;

const CORE_GREEN_CARDS: &[(&str, &str)] = &[
    ("SUSPICIOUSLY CORPORATE", "synergistic • leveraged • circled-back"),
    ("DEFINITELY RE-GIFTED", "unopened • mysterious • passed along twice"),
    ("PASSIVE-AGGRESSIVE", "per my last email • just checking in"),
    ("PEAK 1984", "neon • cassette-ready • aggressively retro"),
    ("CHAOTIC GOOD", "unhinged • weirdly helpful • somehow works"),
    ("SHOULD HAVE BEEN AN EMAIL", "dragged out • unnecessary • could've waited"),
    ("MAIN CHARACTER ENERGY", "dramatic • unforgettable • stealing the spotlight"),
    ("LOW-KEY GENIUS", "clever • underrated • unexpectedly brilliant"),
    ("MILDLY CURSED", "unsettling • questionable • slightly haunted"),
    ("CERTIFIED CLASSIC", "timeless • iconic • beloved by legends"),
    ("BOLD CAREER MOVE", "risky • fearless • HR is typing..."),
    ("SURPRISINGLY WHOLESOME", "heartwarming • pure • good vibes only"),
    ("PURE ADRENALINE", "intense • high-stakes • zero chill"),
    ("OVERHYPED", "flashy • loud • mostly buzzwords"),
    ("INSTANT MORALE BOOST", "joyful • cheering • Friday afternoon energy"),
    ("MYSTERIOUSLY MISSING", "vanished • borrowed forever • check the breakroom"),
];

fn seasonal_green_cards(theme: ThemeId) -> &'static [(&'static str, &'static str)] {
    match theme {
        ThemeId::Winter => &[
            ("ICE COLD", "frosty • brisk • colder than Conference Room B"),
            ("COZY & FROST-PROOF", "warm • blanket-ready • peak hibernation"),
            ("SNOW-DAY WORTHY", "magical • cancel the morning meeting"),
        ],
        ThemeId::StPatricks => &[
            ("SUSPICIOUSLY LUCKY", "charmed • four-leaf energy • beat the odds"),
            ("WORTH A POT OF GOLD", "priceless • legendary • pure treasure"),
            ("AGGRESSIVELY GREEN", "vibrant • emerald • zero chance of getting pinched"),
        ],
        ThemeId::Summer => &[
            ("SUMMER FRIDAY ENERGY", "breezy • logged off early • sunglasses on"),
            ("TOO HOT TO HANDLE", "scorching • tropical • SPF 100 required"),
            ("VACATION-APPROVED", "relaxed • out-of-office • beach-ready"),
        ],
        ThemeId::Autumn => &[
            ("PEAK SWEATER WEATHER", "crisp • golden • cozy autumn perfection"),
            ("PUMPKIN-SPICED TO THE MAX", "festive • cinnamon-loaded • unapologetically fall"),
            ("HARVEST LEGEND", "warm • abundant • campfire certified"),
        ],
        ThemeId::Halloween => &[
            ("GENUINELY HAUNTED", "spooky • eerie • definitely cursed"),
            ("TOP-TIER COSTUME MATERIAL", "iconic • creative • wins the office contest"),
            ("SCARIER THAN A 5 PM SLACK", "terrifying • spine-chilling • goosebumps"),
        ],
        ThemeId::Holiday84 => &[
            ("WHITE ELEPHANT STEAL", "coveted • fought over • instant holiday drama"),
            ("NICE-LIST MATERIAL", "festive • generous • sleigh-approved"),
            ("HOLLY-JOLLY CHAOS", "tinsel-covered • cheerful • overly caffeinated"),
        ],
        ThemeId::Farewell => &[
            ("HALL OF FAME LEGENDARY", "unforgettable • iconic • deserves a statue"),
            ("NEXT-CHAPTER READY", "bright • adventurous • onwards & upwards"),
            ("INSTANT INSIDE JOKE", "classic • only the team gets it"),
        ],
        ThemeId::Synthwave => &[
            ("MAXIMUM SYNTHWAVE", "laser-grid • chrome • sunset approved"),
            ("ARCADE HIGH-SCORE WORTHY", "elite • 3-letter initials • insert coin"),
            ("TOTALLY RADICAL", "bodacious • electric • straight out of '84"),
        ],
    }
}

const CORE_RED_CARDS: &[(&str, &str)] = &[
    ("A 4:58 PM Friday Calendar Invite", "Subject: Quick sync (no agenda)"),
    ("Reply-All Apology Chain", "Please remove me from this thread."),
    ("Unlabeled Breakroom Tupperware", "Dated sometime in 2021."),
    ("Complimentary Branded Stress Ball", "Foam slowly turning into confetti."),
    ("Mandatory Fun Pizza Party", "Two lukewarm pepperoni slices per person."),
    ("Accidentally Unmuted Mic", "Everyone heard you sigh."),
    ("'Let's Take This Offline'", "Translated: never speak of this again."),
    ("Screen Sharing the Wrong Tab", "Hope you liked my online shopping cart."),
    ("The One Functioning Office Printer", "Treats toner like fine caviar."),
    ("A 47-Slide Deck With No TL;DR", "Slide 38 is just a bigger pie chart."),
    ("Freezing Cold Conference Room", "Bring a parka in July."),
    ("A Really Nice Pen You Stole", "Technically it's a long-term loan."),
    ("Out-of-Office Auto-Reply", "Limited access to email (zero access)."),
    ("Two-Minute Meeting That Lasts an Hour", "'Just one more quick thing...'"),
    ("Company Hoodie You Actually Love", "Softest fleece in human history."),
    ("Microwaving Fish at Noon", "An unforgivable breakroom felony."),
    ("A Slack Message That Just Says 'Hey'", "Followed by 6 minutes of '...' typing."),
    ("Mystery LinkedIn Connection Request", "We share zero mutuals and live on different continents."),
    ("An Overly Enthusiastic Coffee Mug", "World's Okayest Spreadsheet Wizard."),
    ("Standing Desk Never Used Standing", "A very expensive regular desk."),
    ("1984 Arcade High Score", "Forever held by 'AAA'."),
    ("VHS Tape You Forgot to Rewind", "Be kind, please rewind."),
    ("Neon Windbreaker Jacket", "Audible from three hallways away."),
    ("A Perfectly Timed GIF Reaction", "Worth a thousand status updates."),
    ("Three-Day Weekend", "The undisputed peak of civilization."),
    ("Finding $20 in a Winter Coat", "Tax-free joy."),
    ("A Cat Walking Across the Keyboard", "Best coworker on the Zoom call."),
    ("Endless Wi-Fi Spinning Wheel", "Buffering your whole presentation."),
    ("The Last Glazed Donut Cut Into Quarters", "Nobody wants to take the final piece."),
    ("Password Expiring in 24 Hours", "Needs 14 symbols and a haiku."),
    ("A Legendary Typo in an All-Hands", "Immortalized in screenshots forever."),
    ("Acoustic Guitar Guy at a Campfire", "Anyway, here's Wonderwall."),
    ("Karaoke Duet Nobody Asked For", "98% passion, 2% pitch."),
    ("Airport Duty-Free Toblerone", "Weaponized geometric chocolate."),
    ("A Very Dramatic Squirrel", "Holds eye contact while stealing a fry."),
    ("Parallel Parking on the First Try", "Nobody saw it, yet you feel invincible."),
    ("Forgotten Gym Membership", "Monthly charitable donation to fitness."),
    ("Binge-Watching Until 2 AM", "'Just one more episode.'"),
    ("Oversized Sunglasses Indoors", "Pure mystery."),
    ("Winning an Argument in the Shower", "Undefeated since 1999."),
    ("Freshly Popped Bubble Wrap", "Superior to all known therapy."),
    ("Dad Joke That Lands in Dead Silence", "One lone cough in the back row."),
    ("Instant Ramen Upgrade With an Egg", "Basically Michelin-star cuisine."),
    ("A Spreadsheet With 94 Tabs", "Do not touch cell D14 or society collapses."),
    ("Unnecessarily Intense Ping-Pong Match", "Breakroom Olympics."),
    ("A Perfectly Flipped Pancake", "Peak domestic triumph."),
    ("Tangled Earbuds From 2008", "Defies modern knot theory."),
    ("Getting Promoted to 'Tech Support' for Family", "Did you try turning it off and on?"),
    ("A Secret Desk Snack Stash", "Guarded like Fort Knox."),
    ("Unexpected Cancelled Meeting", "Sweet, glorious 30 minutes of freedom."),
];

fn seasonal_red_cards(theme: ThemeId) -> &'static [(&'static str, &'static str)] {
    match theme {
        ThemeId::Winter => &[
            ("Scraping Frost With a Credit Card", "Desperate times."),
            ("Hot Cocoa With Too Many Marshmallows", "Zero regrets."),
            ("Slipping on Invisible Black Ice", "Improvised interpretive dance."),
            ("Space Heater Under the Desk", "Tripping the circuit breaker since 2019."),
        ],
        ThemeId::StPatricks => &[
            ("Suspiciously Green Bagel", "Tastes normal, looks radioactive."),
            ("Forgetting to Wear Green", "Living dangerously."),
            ("Finding a Four-Leaf Clover", "Time to buy a lottery ticket."),
            ("Shamrock Shake Season", "Minty neon legend."),
        ],
        ThemeId::Summer => &[
            ("Sunburn in the Shape of Sunglasses", "Instant raccoon chic."),
            ("Sand in Places Sand Shouldn't Be", "Follows you home until November."),
            ("Cannonball Into an Ice-Cold Pool", "Maximum splash radius."),
            ("Melting Popsicle Speedrun", "Sticky hands guaranteed."),
        ],
        ThemeId::Autumn => &[
            ("Stepping on the Crunchiest Leaf", "Pure primal satisfaction."),
            ("Pumpkin Spice Literally Everything", "Even the motor oil?"),
            ("Flannel Shirt Season", "Cozy level: 1000."),
            ("Apple Cider Donut Coma", "Worth every crumb."),
        ],
        ThemeId::Halloween => &[
            ("Full-Size Candy Bar House", "Neighborhood legends."),
            ("Wearing a Hoodie & Calling It a Costume", "'I'm a tired developer.'"),
            ("Motion-Activated Plastic Skeleton", "Gets you every single time."),
            ("Eating All the Candy Before Oct 31", "Quality assurance testing."),
        ],
        ThemeId::Holiday84 => &[
            ("Light-Up Ugly Holiday Sweater", "Visible from low Earth orbit."),
            ("A Single Tangled Strand of Fairy Lights", "One bulb out, all hope lost."),
            ("Re-Gifted Scented Candle", "Now on its fourth household."),
            ("Office Secret Santa Coffee Mug", "A timeless December classic."),
        ],
        ThemeId::Farewell => &[
            ("Giant Farewell Card Signed by 40 People", "Half just wrote 'Good luck!'"),
            ("Unforgettable Team Offsite Story", "What happens at offsite stays at offsite."),
            ("Golden Coffee Mug Trophy", "Certified workplace legend."),
            ("Turning In the Company Laptop", "Sweet sound of closing 87 tabs."),
        ],
        ThemeId::Synthwave => &[
            ("DeLorean Time Machine", "Where we're going, we don't need slides."),
            ("Glow-in-the-Dark Roller Skates", "Peak Friday night."),
            ("Keytar Solo at Full Volume", "Unstoppable 80s energy."),
            ("Laser-Grid Sunset Poster", "Scientifically proven cool."),
        ],
    }
}

#[derive(Debug, Clone)]
pub struct ApplesPlayerMeta {
    pub id: String,
    pub name: String,
    pub initials: String,
    pub color: String,
    pub is_bot: bool,
}

#[derive(Debug, Clone)]
struct SubmittedEntry {
    submission_id: String,
    player_id: String,
    card: RedAnswerCard,
}

#[derive(Debug, Clone)]
pub struct ApplesMatch {
    pub total_rounds: u8,
    pub round_number: u8,
    pub phase: ApplesPhase,
    pub phase_ends_at_ms: Option<u64>,
    pub players: Vec<ApplesPlayerMeta>,
    pub judge_index: usize,
    pub green_deck: Vec<GreenPromptCard>,
    pub red_deck: Vec<RedAnswerCard>,
    pub current_green: GreenPromptCard,
    pub hands: HashMap<String, Vec<RedAnswerCard>>,
    submissions: Vec<SubmittedEntry>,
    pub winner_submission_id: Option<String>,
    /// voter_id -> submission_id
    pub audience_votes: HashMap<String, String>,
    pub green_cards_won: HashMap<String, u8>,
    pub total_points: HashMap<String, i32>,
    pub cup_awarded: bool,
}

impl ApplesMatch {
    pub fn new(theme: ThemeId, mut players: Vec<ApplesPlayerMeta>, now_ms: u64) -> Self {
        // Ensure at least 4 seats (auto-fill witty bots for solo / 2-player rooms!)
        let bot_roster = [
            ("bot_apple", "APPLE BOT", "APL", "#ff4fd8"),
            ("bot_quip", "QUIP CPU", "QUP", "#ffc940"),
            ("bot_synth", "SYNTH AI", "SYN", "#4df5a5"),
        ];
        let mut bi = 0;
        while players.len() < 4 && bi < bot_roster.len() {
            let (id, name, init, col) = bot_roster[bi];
            players.push(ApplesPlayerMeta {
                id: id.to_string(),
                name: name.to_string(),
                initials: init.to_string(),
                color: col.to_string(),
                is_bot: true,
            });
            bi += 1;
        }

        let mut rng = rand::thread_rng();

        // Build shuffled green prompt deck (seasonal first blended with core)
        let mut green_raw: Vec<(&str, &str)> = Vec::new();
        green_raw.extend_from_slice(seasonal_green_cards(theme));
        green_raw.extend_from_slice(CORE_GREEN_CARDS);
        let mut green_deck: Vec<GreenPromptCard> = green_raw
            .into_iter()
            .enumerate()
            .map(|(i, (title, subtitle))| GreenPromptCard {
                id: (i + 1) as u32,
                title: title.to_string(),
                subtitle: subtitle.to_string(),
            })
            .collect();
        green_deck.shuffle(&mut rng);

        // Build shuffled red answer deck
        let mut red_raw: Vec<(&str, &str)> = Vec::new();
        red_raw.extend_from_slice(seasonal_red_cards(theme));
        red_raw.extend_from_slice(CORE_RED_CARDS);
        let mut red_deck: Vec<RedAnswerCard> = red_raw
            .into_iter()
            .enumerate()
            .map(|(i, (title, flavor))| RedAnswerCard {
                id: (i + 100) as u32,
                title: title.to_string(),
                flavor: flavor.to_string(),
            })
            .collect();
        red_deck.shuffle(&mut rng);

        let mut hands = HashMap::new();
        let mut green_cards_won = HashMap::new();
        let mut total_points = HashMap::new();
        for p in &players {
            let mut hand = Vec::with_capacity(HAND_SIZE);
            for _ in 0..HAND_SIZE {
                if let Some(c) = red_deck.pop() {
                    hand.push(c);
                }
            }
            hands.insert(p.id.clone(), hand);
            green_cards_won.insert(p.id.clone(), 0);
            total_points.insert(p.id.clone(), 0);
        }

        let initial_green = green_deck.pop().unwrap_or(GreenPromptCard {
            id: 1,
            title: "PEAK 1984".into(),
            subtitle: "neon • cassette-ready".into(),
        });

        let mut m = Self {
            total_rounds: TOTAL_ROUNDS,
            round_number: 0,
            phase: ApplesPhase::Submitting,
            phase_ends_at_ms: None,
            players,
            judge_index: 0,
            green_deck,
            red_deck,
            current_green: initial_green,
            hands,
            submissions: Vec::new(),
            winner_submission_id: None,
            audience_votes: HashMap::new(),
            green_cards_won,
            total_points,
            cup_awarded: false,
        };
        m.start_round(now_ms, true);
        m
    }

    pub fn judge_id(&self) -> String {
        self.players[self.judge_index % self.players.len()]
            .id
            .clone()
    }

    fn start_round(&mut self, now_ms: u64, first_round: bool) {
        self.round_number += 1;
        if !first_round {
            self.judge_index = (self.judge_index + 1) % self.players.len();
            if let Some(next_g) = self.green_deck.pop() {
                self.current_green = next_g;
            }
        }
        self.phase = ApplesPhase::Submitting;
        self.phase_ends_at_ms = Some(now_ms + SUBMIT_DURATION_MS);
        self.submissions.clear();
        self.winner_submission_id = None;
        self.audience_votes.clear();

        // Top up every player's private hand back to 6 cards
        for p in &self.players {
            let hand = self.hands.entry(p.id.clone()).or_default();
            while hand.len() < HAND_SIZE {
                if let Some(card) = self.red_deck.pop() {
                    hand.push(card);
                } else {
                    break;
                }
            }
        }

        // Bots submit their funniest red card immediately
        let judge = self.judge_id();
        let mut rng = rand::thread_rng();
        let bot_ids: Vec<String> = self
            .players
            .iter()
            .filter(|p| p.is_bot && p.id != judge)
            .map(|p| p.id.clone())
            .collect();
        for bid in bot_ids {
            if let Some(hand) = self.hands.get_mut(&bid) {
                if !hand.is_empty() {
                    let pick = rng.gen_range(0..hand.len());
                    let card = hand.remove(pick);
                    self.submissions.push(SubmittedEntry {
                        submission_id: format!("sub_{}_{}", self.round_number, card.id),
                        player_id: bid,
                        card,
                    });
                }
            }
        }

        // If all non-judges happen to be bots (e.g. solo human is Judge!), move straight to Judging!
        let non_judge_count = self.players.len().saturating_sub(1);
        if self.submissions.len() >= non_judge_count {
            self.enter_judging(now_ms);
        }
    }

    pub fn submit_card(
        &mut self,
        player_id: &str,
        card_id: u32,
        now_ms: u64,
    ) -> Result<(), String> {
        if self.phase != ApplesPhase::Submitting {
            return Err("Not currently accepting card submissions.".into());
        }
        if player_id == self.judge_id() {
            return Err("You are the Judge this round — wait for cards to flip!".into());
        }
        if self.submissions.iter().any(|s| s.player_id == player_id) {
            return Err("You already played a card this round.".into());
        }
        let Some(hand) = self.hands.get_mut(player_id) else {
            return Err("You are spectating this table.".into());
        };
        let Some(pos) = hand.iter().position(|c| c.id == card_id) else {
            return Err("That card is not in your hand.".into());
        };
        let card = hand.remove(pos);
        self.submissions.push(SubmittedEntry {
            submission_id: format!("sub_{}_{}", self.round_number, card.id),
            player_id: player_id.to_string(),
            card,
        });

        let non_judge_count = self.players.len().saturating_sub(1);
        if self.submissions.len() >= non_judge_count {
            self.enter_judging(now_ms);
        }
        Ok(())
    }

    fn enter_judging(&mut self, now_ms: u64) {
        // Auto-play a random card for any non-judge who timed out
        let judge = self.judge_id();
        let submitted_ids: HashSet<String> =
            self.submissions.iter().map(|s| s.player_id.clone()).collect();
        let missing: Vec<String> = self
            .players
            .iter()
            .filter(|p| p.id != judge && !submitted_ids.contains(&p.id))
            .map(|p| p.id.clone())
            .collect();
        for pid in missing {
            if let Some(hand) = self.hands.get_mut(&pid) {
                if !hand.is_empty() {
                    let card = hand.remove(0);
                    self.submissions.push(SubmittedEntry {
                        submission_id: format!("sub_{}_{}", self.round_number, card.id),
                        player_id: pid,
                        card,
                    });
                }
            }
        }

        // Shuffle anonymously so Judge cannot guess author by position
        let mut rng = rand::thread_rng();
        self.submissions.shuffle(&mut rng);
        self.phase = ApplesPhase::Judging;

        let judge_is_bot = self.players[self.judge_index % self.players.len()].is_bot;
        self.phase_ends_at_ms = Some(
            now_ms
                + if judge_is_bot {
                    BOT_JUDGE_DELAY_MS
                } else {
                    JUDGE_DURATION_MS
                },
        );
    }

    pub fn pick_winner(
        &mut self,
        requester_id: &str,
        submission_id: &str,
        now_ms: u64,
    ) -> Result<(), String> {
        if self.phase != ApplesPhase::Judging {
            return Err("Not currently in the Judging phase.".into());
        }
        if requester_id != self.judge_id() {
            return Err("Only this round's Judge can pick the winning card.".into());
        }
        self.finalize_winner(submission_id, now_ms)
    }

    pub fn audience_vote(&mut self, voter_id: &str, submission_id: &str) -> Result<(), String> {
        if self.phase != ApplesPhase::Judging {
            return Err("Audience voting is only open while judging.".into());
        }
        if !self
            .submissions
            .iter()
            .any(|s| s.submission_id == submission_id)
        {
            return Err("Invalid submission.".into());
        }
        // Prevent voting for your own card
        if self
            .submissions
            .iter()
            .any(|s| s.submission_id == submission_id && s.player_id == voter_id)
        {
            return Err("Vote for a coworker's card instead of your own!".into());
        }
        self.audience_votes
            .insert(voter_id.to_string(), submission_id.to_string());
        Ok(())
    }

    fn finalize_winner(&mut self, submission_id: &str, now_ms: u64) -> Result<(), String> {
        let Some(entry) = self
            .submissions
            .iter()
            .find(|s| s.submission_id == submission_id)
            .cloned()
        else {
            return Err("Submission not found.".into());
        };

        self.winner_submission_id = Some(entry.submission_id.clone());
        *self.green_cards_won.entry(entry.player_id.clone()).or_insert(0) += 1;
        *self.total_points.entry(entry.player_id.clone()).or_insert(0) += 150;

        // Award +25 bonus to Audience Favorite (if any votes cast)
        if let Some(fav_id) = self.audience_favorite_submission_id() {
            if let Some(fav_entry) = self.submissions.iter().find(|s| s.submission_id == fav_id) {
                *self.total_points.entry(fav_entry.player_id.clone()).or_insert(0) += 25;
            }
        }

        self.phase = ApplesPhase::RoundResult;
        self.phase_ends_at_ms = Some(now_ms + RESULT_DURATION_MS);
        Ok(())
    }

    fn audience_favorite_submission_id(&self) -> Option<String> {
        let mut counts: HashMap<&str, usize> = HashMap::new();
        for sub_id in self.audience_votes.values() {
            *counts.entry(sub_id.as_str()).or_insert(0) += 1;
        }
        counts
            .into_iter()
            .max_by_key(|(_, c)| *c)
            .filter(|(_, c)| *c > 0)
            .map(|(id, _)| id.to_string())
    }

    pub fn advance(&mut self, now_ms: u64) {
        match self.phase {
            ApplesPhase::Submitting => self.enter_judging(now_ms),
            ApplesPhase::Judging => {
                if let Some(first) = self.submissions.first().cloned() {
                    let _ = self.finalize_winner(&first.submission_id, now_ms);
                }
            }
            ApplesPhase::RoundResult => {
                if self.round_number < self.total_rounds {
                    self.start_round(now_ms, false);
                } else {
                    self.phase = ApplesPhase::MatchComplete;
                    self.phase_ends_at_ms = None;
                }
            }
            ApplesPhase::MatchComplete => {}
        }
    }

    pub fn tick(&mut self, now_ms: u64) -> bool {
        let Some(end) = self.phase_ends_at_ms else {
            return false;
        };
        if now_ms < end {
            return false;
        }
        if self.phase == ApplesPhase::Judging {
            let mut rng = rand::thread_rng();
            if let Some(pick) = self.submissions.choose(&mut rng).cloned() {
                let _ = self.finalize_winner(&pick.submission_id, now_ms);
                return true;
            }
        }
        self.advance(now_ms);
        true
    }

    pub fn cup_awards(&self) -> Vec<(String, i32)> {
        self.players
            .iter()
            .filter(|p| !p.is_bot)
            .map(|p| {
                let pts = self.total_points.get(&p.id).copied().unwrap_or(0);
                (p.id.clone(), (pts / 2).max(25))
            })
            .collect()
    }

    pub fn snapshot_for(&self, viewer_id: &str, now_ms: u64) -> ApplesStateSnapshot {
        let judge = &self.players[self.judge_index % self.players.len()];
        let reveal_authors =
            self.phase == ApplesPhase::RoundResult || self.phase == ApplesPhase::MatchComplete;
        let fav_sub = self.audience_favorite_submission_id();

        let submissions: Vec<ApplesSubmissionView> = if self.phase == ApplesPhase::Submitting {
            Vec::new()
        } else {
            self.submissions
                .iter()
                .map(|sub| {
                    let author = self.players.iter().find(|p| p.id == sub.player_id);
                    let votes = self
                        .audience_votes
                        .values()
                        .filter(|v| v.as_str() == sub.submission_id)
                        .count();
                    ApplesSubmissionView {
                        submission_id: sub.submission_id.clone(),
                        card: sub.card.clone(),
                        player_id: if reveal_authors {
                            Some(sub.player_id.clone())
                        } else {
                            None
                        },
                        player_name: if reveal_authors {
                            author.map(|a| a.name.clone())
                        } else {
                            None
                        },
                        player_initials: if reveal_authors {
                            author.map(|a| a.initials.clone())
                        } else {
                            None
                        },
                        player_color: if reveal_authors {
                            author.map(|a| a.color.clone())
                        } else {
                            None
                        },
                        is_winner: self.winner_submission_id.as_deref()
                            == Some(sub.submission_id.as_str()),
                        audience_votes: votes,
                        is_audience_favorite: fav_sub.as_deref()
                            == Some(sub.submission_id.as_str()),
                    }
                })
                .collect()
        };

        let winner_entry = self.winner_submission_id.as_ref().and_then(|wid| {
            self.submissions
                .iter()
                .find(|s| &s.submission_id == wid)
        });
        let winner_name = winner_entry.and_then(|e| {
            self.players
                .iter()
                .find(|p| p.id == e.player_id)
                .map(|p| p.name.clone())
        });
        let winner_card_title = winner_entry.map(|e| e.card.title.clone());

        let mut standings: Vec<ApplesStandingView> = self
            .players
            .iter()
            .map(|p| ApplesStandingView {
                player_id: p.id.clone(),
                player_name: p.name.clone(),
                player_initials: p.initials.clone(),
                player_color: p.color.clone(),
                is_bot: p.is_bot,
                is_judge: p.id == judge.id,
                submitted: self.submissions.iter().any(|s| s.player_id == p.id),
                green_cards_won: self.green_cards_won.get(&p.id).copied().unwrap_or(0),
                total_points: self.total_points.get(&p.id).copied().unwrap_or(0),
            })
            .collect();
        standings.sort_by(|a, b| {
            b.total_points
                .cmp(&a.total_points)
                .then_with(|| a.player_name.cmp(&b.player_name))
        });

        let my_hand = self.hands.get(viewer_id).cloned().unwrap_or_default();
        let my_submitted_card_id = self
            .submissions
            .iter()
            .find(|s| s.player_id == viewer_id)
            .map(|s| s.card.id);

        ApplesStateSnapshot {
            round_number: self.round_number,
            total_rounds: self.total_rounds,
            phase: self.phase,
            judge_id: judge.id.clone(),
            judge_name: judge.name.clone(),
            green_card: self.current_green.clone(),
            phase_ends_at_ms: self.phase_ends_at_ms,
            server_now_ms: now_ms,
            my_hand,
            my_submitted_card_id,
            my_audience_vote_id: self.audience_votes.get(viewer_id).cloned(),
            submissions,
            winner_name,
            winner_card_title,
            standings,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apples_private_hands_and_anonymous_judging() {
        let players = vec![
            ApplesPlayerMeta {
                id: "p1".into(),
                name: "Alice".into(),
                initials: "ALI".into(),
                color: "#36e8ff".into(),
                is_bot: false,
            },
            ApplesPlayerMeta {
                id: "p2".into(),
                name: "Bob".into(),
                initials: "BOB".into(),
                color: "#ff4fd8".into(),
                is_bot: false,
            },
            ApplesPlayerMeta {
                id: "p3".into(),
                name: "Cara".into(),
                initials: "CAR".into(),
                color: "#ffc940".into(),
                is_bot: false,
            },
        ];
        let mut game = ApplesMatch::new(ThemeId::Holiday84, players, 1000);
        // Auto-filled 1 bot to make 4 seats
        assert_eq!(game.players.len(), 4);
        assert_eq!(game.judge_id(), "p1");

        // Spectators see empty hand; players see 6 private cards
        assert!(game.snapshot_for("spectator", 1000).my_hand.is_empty());
        let bob_hand = game.snapshot_for("p2", 1000).my_hand;
        assert_eq!(bob_hand.len(), 6);
        let cara_hand = game.snapshot_for("p3", 1000).my_hand;
        assert_eq!(cara_hand.len(), 6);

        // Bob and Cara submit -> enters Judging with anonymous submissions!
        game.submit_card("p2", bob_hand[0].id, 1100).unwrap();
        game.submit_card("p3", cara_hand[0].id, 1200).unwrap();
        assert_eq!(game.phase, ApplesPhase::Judging);

        let judge_view = game.snapshot_for("p1", 1250);
        assert_eq!(judge_view.submissions.len(), 3);
        assert!(judge_view.submissions.iter().all(|s| s.player_id.is_none()));

        // Judge picks first card -> reveals authors & awards 150 pts!
        let picked_id = judge_view.submissions[0].submission_id.clone();
        game.pick_winner("p1", &picked_id, 1300).unwrap();
        assert_eq!(game.phase, ApplesPhase::RoundResult);
        let result_view = game.snapshot_for("p1", 1350);
        assert!(result_view.submissions.iter().all(|s| s.player_name.is_some()));
        assert!(result_view.winner_name.is_some());
    }
}
