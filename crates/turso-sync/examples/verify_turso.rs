use proyecta_turso_sync::{Cloud, CloudConfig};
#[tokio::main]
async fn main() {
    let url = std::env::var("TURSO_DATABASE_URL").expect("TURSO_DATABASE_URL");
    let token = std::env::var("TURSO_AUTH_TOKEN").expect("TURSO_AUTH_TOKEN");
    let cloud = Cloud::connect(CloudConfig {
        url,
        token,
        workspace_id: String::new(),
        device_id: uuid::Uuid::new_v4().to_string(),
        write_enabled: false,
    })
    .await
    .expect("Conexión de lectura con Turso");
    let songs = cloud.songs().await.expect("Descarga del cancionero");
    let active = songs.iter().filter(|s| !s.deleted).count();
    assert!(songs.len() >= 87, "Se esperaban las 87 canciones iniciales");
    println!("Conexión Rust con Turso verificada: {active} canciones activas. No se han realizado escrituras.");
}
