mod games;
mod protocol;
mod room;

use crate::protocol::{ClientMessage, MemberRole, ServerMessage};
use crate::room::{now_ms, RoomManager};
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    response::IntoResponse,
    routing::get,
    Json, Router,
};
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::sync::{mpsc, watch, Mutex};
use tower_http::{
    cors::CorsLayer,
    services::{ServeDir, ServeFile},
};
use tracing::{info, warn};
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    rooms: Arc<Mutex<RoomManager>>,
    shutdown: watch::Receiver<bool>,
}

#[derive(Serialize)]
struct HealthResponse {
    status: &'static str,
    active_rooms: usize,
    active_connections: usize,
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "holiday_cup_server=info,tower_http=info".into()),
        )
        .init();

    let (shutdown_tx, shutdown_rx) = watch::channel(false);

    let state = AppState {
        rooms: Arc::new(Mutex::new(RoomManager::new())),
        shutdown: shutdown_rx.clone(),
    };

    // Background 80ms (~12.5 Hz) tick loop for smooth real-time Racing sync + Golf/Bowling timers
    let tick_rooms = state.rooms.clone();
    let mut tick_shutdown = shutdown_rx.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_millis(80));
        loop {
            tokio::select! {
                _ = tick_shutdown.changed() => break,
                _ = interval.tick() => {
                    let mut mgr = tick_rooms.lock().await;
                    mgr.tick_all();
                }
            }
        }
    });

    let static_dir = std::env::var("STATIC_DIR").unwrap_or_else(|_| "../client/dist".to_string());
    let static_path = PathBuf::from(&static_dir);
    let index_file = static_path.join("index.html");

    let mut app = Router::new()
        .route("/api/health", get(health_handler))
        .route("/ws", get(ws_handler))
        .layer(CorsLayer::permissive())
        .with_state(state);

    if static_path.exists() {
        info!("Serving static frontend from {}", static_path.display());
        let serve = ServeDir::new(&static_path).not_found_service(ServeFile::new(index_file));
        app = app.fallback_service(serve);
    } else {
        info!(
            "Static frontend directory '{}' not found (dev mode: run Vite dev server).",
            static_path.display()
        );
    }

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|p| p.parse().ok())
        .unwrap_or(8080);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    info!("Holiday Cup server listening on http://{}", addr);

    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(err) => {
            eprintln!("Failed to bind to http://{}: {}", addr, err);
            eprintln!("Tip: stop any existing server on port {} or run with PORT=8081 cargo run", port);
            std::process::exit(1);
        }
    };

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal(shutdown_tx))
        .await
        .expect("Server crashed");
}

async fn shutdown_signal(shutdown_tx: watch::Sender<bool>) {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    info!("Shutting down Holiday Cup server and closing active connections...");
    let _ = shutdown_tx.send(true);
}

async fn health_handler(State(state): State<AppState>) -> Json<HealthResponse> {
    let mgr = state.rooms.lock().await;
    let active_connections = mgr.rooms.values().map(|r| r.members.len()).sum();
    Json(HealthResponse {
        status: "ok",
        active_rooms: mgr.rooms.len(),
        active_connections,
    })
}

async fn ws_handler(ws: WebSocketUpgrade, State(state): State<AppState>) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state))
}

async fn handle_socket(socket: WebSocket, state: AppState) {
    let member_id = Uuid::new_v4().to_string();
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<ServerMessage>();
    let mut shutdown_send = state.shutdown.clone();
    let mut shutdown_recv = state.shutdown.clone();

    let send_task = tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = shutdown_send.changed() => {
                    let _ = ws_sender.send(Message::Close(None)).await;
                    break;
                }
                maybe_msg = rx.recv() => {
                    let Some(msg) = maybe_msg else { break; };
                    if let Ok(json) = serde_json::to_string(&msg) {
                        if ws_sender.send(Message::Text(json.into())).await.is_err() {
                            break;
                        }
                    }
                }
            }
        }
    });

    let mut current_room_code: Option<String> = None;

    loop {
        let next_frame = tokio::select! {
            _ = shutdown_recv.changed() => break,
            frame = ws_receiver.next() => frame,
        };
        let Some(Ok(frame)) = next_frame else {
            break;
        };
        match frame {
            Message::Text(text) => {
                let parsed: Result<ClientMessage, _> = serde_json::from_str(&text);
                match parsed {
                    Ok(client_msg) => {
                        handle_client_message(
                            client_msg,
                            &member_id,
                            &tx,
                            &state,
                            &mut current_room_code,
                        )
                        .await;
                    }
                    Err(err) => {
                        warn!("Invalid client payload: {}", err);
                        let _ = tx.send(ServerMessage::Error {
                            message: format!("Invalid command: {}", err),
                        });
                    }
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    // Cleanup on disconnect
    if let Some(code) = current_room_code {
        let mut mgr = state.rooms.lock().await;
        if let Some(room) = mgr.rooms.get_mut(&code) {
            let departing_name = room
                .members
                .iter()
                .find(|m| m.id == member_id)
                .map(|m| m.name.clone());
            room.remove_member(&member_id);
            if let Some(name) = departing_name {
                room.broadcast_notice(format!("{} left the room.", name));
            }
            room.broadcast_state();
        }
    }

    send_task.abort();
}

async fn handle_client_message(
    msg: ClientMessage,
    member_id: &str,
    tx: &mpsc::UnboundedSender<ServerMessage>,
    state: &AppState,
    current_room_code: &mut Option<String>,
) {
    match msg {
        ClientMessage::Ping => {
            let _ = tx.send(ServerMessage::Pong {
                server_now_ms: now_ms(),
            });
        }

        ClientMessage::CreateRoom {
            player_name,
            company_name,
            event_name,
            theme,
            golf_holes,
        } => {
            let mut mgr = state.rooms.lock().await;
            leave_current_room(&mut mgr, member_id, current_room_code);

            let code = mgr.create_room(company_name, event_name, theme, golf_holes.unwrap_or(3));
            if let Some(room) = mgr.rooms.get_mut(&code) {
                room.add_member(member_id.to_string(), player_name, MemberRole::Player, tx.clone());
                let snapshot = room.snapshot_for(member_id);
                *current_room_code = Some(code);
                let _ = tx.send(ServerMessage::Welcome {
                    member_id: member_id.to_string(),
                    room: snapshot,
                });
            }
        }

        ClientMessage::JoinRoom {
            room_code,
            player_name,
            role,
        } => {
            let normalized = room_code.trim().to_ascii_uppercase();
            let mut mgr = state.rooms.lock().await;
            if !mgr.rooms.contains_key(&normalized) {
                let _ = tx.send(ServerMessage::Error {
                    message: format!("Room '{}' not found. Double-check the 5-letter code.", normalized),
                });
                return;
            }

            leave_current_room(&mut mgr, member_id, current_room_code);

            if let Some(room) = mgr.rooms.get_mut(&normalized) {
                let actual_role = room.add_member(
                    member_id.to_string(),
                    player_name.clone(),
                    role,
                    tx.clone(),
                );
                let snapshot = room.snapshot_for(member_id);
                *current_room_code = Some(normalized);
                let _ = tx.send(ServerMessage::Welcome {
                    member_id: member_id.to_string(),
                    room: snapshot,
                });
                if actual_role != role {
                    let _ = tx.send(ServerMessage::Notice {
                        message: "Joined as Spectator (game in progress or player roster full).".into(),
                    });
                }
                room.broadcast_notice(format!(
                    "{} joined as {}.",
                    player_name.trim(),
                    if actual_role == MemberRole::Player {
                        "Player"
                    } else {
                        "Spectator"
                    }
                ));
                room.broadcast_state();
            }
        }

        ClientMessage::LeaveRoom => {
            let mut mgr = state.rooms.lock().await;
            leave_current_room(&mut mgr, member_id, current_room_code);
        }

        ClientMessage::ToggleRole { role } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                match room.toggle_role(member_id, role) {
                    Ok(()) => room.broadcast_state(),
                    Err(e) => {
                        let _ = tx.send(ServerMessage::Error { message: e });
                    }
                }
            }
        }

        ClientMessage::UpdateAppearance {
            color,
            hat_style,
            skin_tone,
        } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                room.update_appearance(member_id, color, hat_style, skin_tone);
                room.broadcast_state();
            }
        }

        ClientMessage::UpdateConfig {
            theme,
            selected_game,
            golf_holes,
            bowling_bumpers,
            company_name,
            event_name,
        } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if !room.is_host(member_id) {
                    let _ = tx.send(ServerMessage::Error {
                        message: "Only the room host can update room settings.".into(),
                    });
                    return;
                }
                if let Some(t) = theme {
                    room.config.theme = t;
                }
                if let Some(g) = selected_game {
                    room.config.selected_game = g;
                }
                if let Some(h) = golf_holes {
                    if matches!(h, 3 | 6 | 9) {
                        room.config.golf_holes = h;
                    }
                }
                if let Some(b) = bowling_bumpers {
                    room.config.bowling_bumpers = b;
                }
                if let Some(c) = company_name {
                    if !c.trim().is_empty() {
                        room.config.company_name = c.trim().chars().take(32).collect();
                    }
                }
                if let Some(ev) = event_name {
                    if !ev.trim().is_empty() {
                        room.config.event_name = ev.trim().chars().take(36).collect();
                    }
                }
                room.broadcast_state();
            }
        }

        ClientMessage::StartGame => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                match room.start_game(member_id) {
                    Ok(()) => room.broadcast_state(),
                    Err(e) => {
                        let _ = tx.send(ServerMessage::Error { message: e });
                    }
                }
            }
        }

        ClientMessage::ReturnToLobby => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                match room.return_to_lobby(member_id) {
                    Ok(()) => room.broadcast_state(),
                    Err(e) => {
                        let _ = tx.send(ServerMessage::Error { message: e });
                    }
                }
            }
        }

        ClientMessage::ShowPodium => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                match room.show_podium(member_id) {
                    Ok(()) => room.broadcast_state(),
                    Err(e) => {
                        let _ = tx.send(ServerMessage::Error { message: e });
                    }
                }
            }
        }

        ClientMessage::GolfSubmitShot { power, aim } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(golf) = &mut room.golf {
                    match golf.submit_shot(member_id, power, aim, false, now_ms()) {
                        Ok(()) => room.broadcast_state(),
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::GolfAdvance => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                let can_advance = room.is_host(member_id)
                    || room
                        .golf
                        .as_ref()
                        .and_then(|g| g.last_shot.as_ref())
                        .map(|s| s.player_id == member_id)
                        .unwrap_or(false);
                if can_advance {
                    let changed = room
                        .golf
                        .as_mut()
                        .map(|g| g.manual_advance(now_ms()))
                        .unwrap_or(false);
                    if changed {
                        room.award_cup_points_if_needed();
                        room.broadcast_state();
                    }
                }
            }
        }

        ClientMessage::BowlingSubmitRoll {
            lane_x,
            power,
            spin,
        } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(bowling) = &mut room.bowling {
                    match bowling.submit_roll(member_id, lane_x, power, spin, false, now_ms()) {
                        Ok(()) => room.broadcast_state(),
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::BowlingAdvance => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                let can_advance = room.is_host(member_id)
                    || room
                        .bowling
                        .as_ref()
                        .and_then(|b| b.last_roll.as_ref())
                        .map(|r| r.player_id == member_id)
                        .unwrap_or(false);
                if can_advance {
                    let changed = room
                        .bowling
                        .as_mut()
                        .map(|b| b.manual_advance(now_ms()))
                        .unwrap_or(false);
                    if changed {
                        room.award_cup_points_if_needed();
                        room.broadcast_state();
                    }
                }
            }
        }

        ClientMessage::RacingUpdate {
            progress,
            lane_x,
            speed,
            boosting,
            spinning,
        } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(racing) = &mut room.racing {
                    let was_complete = racing.phase == crate::protocol::RacingPhase::RaceComplete;
                    racing.update_racer(
                        member_id,
                        progress,
                        lane_x,
                        speed,
                        boosting,
                        spinning,
                        now_ms(),
                    );
                    if !was_complete && racing.phase == crate::protocol::RacingPhase::RaceComplete {
                        room.award_cup_points_if_needed();
                        room.broadcast_state();
                    }
                }
            }
        }

        ClientMessage::PokerAction { kind } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(poker) = &mut room.poker {
                    match poker.handle_action(member_id, kind, now_ms()) {
                        Ok(()) => {
                            room.award_cup_points_if_needed();
                            room.broadcast_state();
                        }
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::PokerNextHand => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if room.is_host(member_id) {
                    let changed = room
                        .poker
                        .as_mut()
                        .map(|p| p.manual_next_hand(now_ms()))
                        .unwrap_or(false);
                    if changed {
                        room.award_cup_points_if_needed();
                        room.broadcast_state();
                    }
                }
            }
        }

        ClientMessage::ScatterSubmitAnswers { answers } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(sc) = &mut room.scattergories {
                    match sc.submit_answers(member_id, answers, now_ms()) {
                        Ok(()) => room.broadcast_state(),
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::ScatterToggleObjection {
            category_index,
            target_player_id,
        } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(sc) = &mut room.scattergories {
                    match sc.toggle_objection(member_id, category_index, &target_player_id) {
                        Ok(()) => room.broadcast_state(),
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::ScatterAdvance => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if room.is_host(member_id) {
                    if let Some(sc) = &mut room.scattergories {
                        sc.advance(now_ms());
                        room.award_cup_points_if_needed();
                        room.broadcast_state();
                    }
                }
            }
        }

        ClientMessage::ApplesSubmitCard { card_id } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(ap) = &mut room.apples {
                    match ap.submit_card(member_id, card_id, now_ms()) {
                        Ok(()) => room.broadcast_state(),
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::ApplesPickWinner { submission_id } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(ap) = &mut room.apples {
                    match ap.pick_winner(member_id, &submission_id, now_ms()) {
                        Ok(()) => {
                            room.award_cup_points_if_needed();
                            room.broadcast_state();
                        }
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::ApplesAudienceVote { submission_id } => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                if let Some(ap) = &mut room.apples {
                    match ap.audience_vote(member_id, &submission_id) {
                        Ok(()) => room.broadcast_state(),
                        Err(e) => {
                            let _ = tx.send(ServerMessage::Error { message: e });
                        }
                    }
                }
            }
        }

        ClientMessage::ApplesAdvance => {
            let Some(code) = current_room_code.as_ref() else {
                return;
            };
            let mut mgr = state.rooms.lock().await;
            if let Some(room) = mgr.rooms.get_mut(code) {
                let can_advance = room.is_host(member_id)
                    || room
                        .apples
                        .as_ref()
                        .map(|a| a.judge_id() == member_id)
                        .unwrap_or(false);
                if can_advance {
                    if let Some(ap) = &mut room.apples {
                        ap.advance(now_ms());
                        room.award_cup_points_if_needed();
                        room.broadcast_state();
                    }
                }
            }
        }
    }
}

fn leave_current_room(
    mgr: &mut RoomManager,
    member_id: &str,
    current_room_code: &mut Option<String>,
) {
    if let Some(prev_code) = current_room_code.take() {
        if let Some(room) = mgr.rooms.get_mut(&prev_code) {
            room.remove_member(member_id);
            room.broadcast_state();
        }
    }
}
