//! Synthetic offline product bridge. No production transport or credential is used.
use proyecta_songbook_store::{
    collaboration::{dispatch, Collaboration, Command},
    profiles::{Profile, Vault},
    SongbookStore,
};
use serde_json::{json, Value};
use std::{
    io::{self, BufRead},
    path::PathBuf,
    sync::Mutex,
};
use uuid::Uuid;
use zeroize::Zeroizing;
fn id(n: u8) -> Uuid {
    Uuid::parse_str(&format!("10000000-0000-4000-8000-{n:012}")).unwrap()
}
fn seed(root: &std::path::Path) -> Result<(), String> {
    let mut vault = Vault::open(
        &root.join("profiles.vault"),
        Zeroizing::new("synthetic local phrase".into()),
    )?;
    if vault.profiles.is_empty() {
        vault.profiles.push(Profile{id:id(1),base:"https://unused.invalid/v1".into(),user_id:id(2),workspace_id:id(3),workspace_name:"Iglesia Sintética".into(),display_name:"Synthetic".into(),session:"a".repeat(64),bands:vec![json!({"id":id(4),"name":"Synthetic band","members":[{"userId":id(2),"displayName":"Synthetic"}]})]});
        vault.save()?;
    }
    let mut store = SongbookStore::open(&root.join(format!("api-{}.sqlite3", id(1))))?;
    let song = lumenstage_core::rehearsal::parse_chordpro(
        "{title: Oficial}\n{key: C}\n[C]Texto",
        "song.cho",
    )?;
    let event = json!({"id":id(5),"name":"Ensayo","kind":"rehearsal","startsAt":"2026-12-10T12:00:00Z","timezone":"Europe/Madrid","version":1,"participants":[{"userId":id(2),"displayName":"Synthetic","part":"Voz"}]});
    store.accept_api_page(&format!("{}:{}:{}",id(3),id(2),id(4)),&json!({"documents":[{"entityType":"song","document":{"id":song.id,"version":1,"revision":1,"deleted":false,"song":song}},{"entityType":"event","document":event}],"cursor":"synthetic","complete":true}),true)?;
    Ok(())
}
fn main() {
    let root = PathBuf::from(std::env::args().nth(1).expect("synthetic directory"));
    std::fs::create_dir_all(&root).unwrap();
    seed(&root).unwrap();
    let state = Mutex::new(Collaboration::new(root));
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .unwrap();
    for line in io::stdin().lock().lines() {
        let result = serde_json::from_str::<Value>(&line.unwrap())
            .map_err(|_| "Invalid synthetic request".into())
            .and_then(|mut request| {
                if request["action"] == "activate" {
                    request["foreground"] = json!(false);
                }
                let command: Command =
                    serde_json::from_value(request).map_err(|_| "Invalid product command")?;
                runtime.block_on(dispatch(&state, command))
            });
        println!(
            "{}",
            match result {
                Ok(result) => json!({"result":result}),
                Err(error) => json!({"error":error}),
            }
        );
    }
}
