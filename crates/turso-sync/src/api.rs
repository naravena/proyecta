//! Opt-in HTTPS transport. Never interprets a legacy database token as a session.
use hyper::{body::HttpBody, Body, Client, Method, Request, Uri};
use hyper_rustls::{HttpsConnector, HttpsConnectorBuilder};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use uuid::Uuid;

pub const MAX_SYNC_REQUEST_BYTES: usize = 64 * 1024;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ApiOperation {
    pub id: Uuid,
    pub action: String,
    pub entity_id: Uuid,
    pub base_version: u64,
    pub document: Value,
}

#[derive(Debug, PartialEq)]
pub enum ApiFailure {
    InvalidRequest,
    Network,
    Reauthorize,
    Forbidden,
    Conflict,
    Retry,
    Response,
}

pub struct ApiClient {
    client: Client<HttpsConnector<hyper::client::HttpConnector>>,
    base: String,
    session: Option<String>,
}
impl ApiClient {
    fn validate_base(base: &str) -> Result<(), ApiFailure> {
        let uri: Uri = base.parse().map_err(|_| ApiFailure::InvalidRequest)?;
        let authority = uri.authority().ok_or(ApiFailure::InvalidRequest)?;
        if uri.scheme_str() != Some("https")
            || authority.as_str().contains('@')
            || uri.host().is_none()
            || !matches!(uri.path(), "/v1" | "/functions/v1/proyecta/v1")
            || uri.query().is_some()
            || base.contains('#')
        {
            return Err(ApiFailure::InvalidRequest);
        }
        Ok(())
    }
    pub fn new_anonymous(base: &str) -> Result<Self, ApiFailure> {
        Self::validate_base(base)?;
        let connector = HttpsConnectorBuilder::new()
            .with_webpki_roots()
            .https_only()
            .enable_http1()
            .build();
        Ok(Self {
            client: Client::builder().build(connector),
            base: base.into(),
            session: None,
        })
    }
    pub fn new(base: &str, session: String) -> Result<Self, ApiFailure> {
        Self::validate_base(base)?;
        if session.len() != 64
            || !session
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
        {
            return Err(ApiFailure::InvalidRequest);
        }
        let connector = HttpsConnectorBuilder::new()
            .with_webpki_roots()
            .https_only()
            .enable_http1()
            .build();
        Ok(Self {
            client: Client::builder().build(connector),
            base: base.into(),
            session: Some(session),
        })
    }

    async fn request(&self, path: &str, body: Option<Value>) -> Result<Value, ApiFailure> {
        self.request_method(path, body, None, None).await
    }

    pub async fn catalog_song(&self, song: Uuid) -> Result<Value, ApiFailure> {
        self.request(&format!("/sync/catalog/{song}"), None).await
    }

    pub async fn catalog_variants(
        &self,
        song: Uuid,
        after: Option<Uuid>,
    ) -> Result<Value, ApiFailure> {
        let query = after.map(|id| format!("?after={id}")).unwrap_or_default();
        self.request(&format!("/sync/catalog/{song}/variants{query}"), None)
            .await
    }

    pub async fn singer_key(&self, song: Uuid, singer: Uuid) -> Result<Value, ApiFailure> {
        self.request(&format!("/sync/catalog/{song}/singers/{singer}/key"), None)
            .await
    }
    async fn request_method(
        &self,
        path: &str,
        body: Option<Value>,
        method: Option<Method>,
        operation: Option<Uuid>,
    ) -> Result<Value, ApiFailure> {
        self.request_with_bearer(path, body, method, operation, self.session.as_deref())
            .await
    }
    async fn request_with_bearer(
        &self,
        path: &str,
        body: Option<Value>,
        method: Option<Method>,
        operation: Option<Uuid>,
        bearer: Option<&str>,
    ) -> Result<Value, ApiFailure> {
        let encoded = body
            .as_ref()
            .map(serde_json::to_vec)
            .transpose()
            .map_err(|_| ApiFailure::InvalidRequest)?
            .unwrap_or_default();
        let limit = if path == "/sync/operations" {
            MAX_SYNC_REQUEST_BYTES
        } else {
            16 * 1024
        };
        if encoded.len() > limit {
            return Err(ApiFailure::InvalidRequest);
        }
        let mut builder = Request::builder()
            .method(method.unwrap_or(if body.is_some() {
                Method::POST
            } else {
                Method::GET
            }))
            .uri(format!("{}{path}", self.base))
            .header("Content-Type", "application/json");
        if let Some(bearer) = bearer {
            builder = builder.header("Authorization", format!("Bearer {bearer}"));
        }
        if let Some(operation) = operation {
            builder = builder.header("Idempotency-Key", operation.to_string());
        }
        let request = builder
            .body(Body::from(encoded))
            .map_err(|_| ApiFailure::InvalidRequest)?;
        // hyper does not follow redirects: the bearer cannot travel to another origin.
        tokio::time::timeout(Duration::from_secs(30), async {
            let mut response = self
                .client
                .request(request)
                .await
                .map_err(|_| ApiFailure::Network)?;
            match response.status().as_u16() {
                200 => (),
                401 => return Err(ApiFailure::Reauthorize),
                403 => return Err(ApiFailure::Forbidden),
                409 => return Err(ApiFailure::Conflict),
                429 | 502..=504 => return Err(ApiFailure::Retry),
                _ => return Err(ApiFailure::Response),
            }
            let mut data = Vec::new();
            while let Some(chunk) = response.body_mut().data().await {
                let chunk = chunk.map_err(|_| ApiFailure::Network)?;
                if data.len() + chunk.len() > 512 * 1024 {
                    return Err(ApiFailure::Response);
                }
                data.extend_from_slice(&chunk);
            }
            serde_json::from_slice(&data).map_err(|_| ApiFailure::Response)
        })
        .await
        .map_err(|_| ApiFailure::Network)?
    }

    pub async fn profile(&self) -> Result<Value, ApiFailure> {
        self.request("/profile", None).await
    }

    /// Invitation/device-link tokens are used only for this one-time exchange.
    pub async fn link(
        base: &str,
        token: &str,
        display_name: &str,
        device_label: &str,
    ) -> Result<Value, ApiFailure> {
        Self::link_with_session(base, token, display_name, device_label, None, None).await
    }

    pub async fn link_with_session(
        base: &str,
        token: &str,
        display_name: &str,
        device_label: &str,
        existing_session: Option<&str>,
        profile_id: Option<Uuid>,
    ) -> Result<Value, ApiFailure> {
        let client = match existing_session {
            Some(session) => Self::new(base, session.to_owned())?,
            None => Self::new_anonymous(base)?,
        };
        let mut payload = serde_json::json!({
            "token": token,
            "deviceLabel": device_label
        });
        if !display_name.is_empty() {
            payload["displayName"] = serde_json::json!(display_name);
        }
        if existing_session.is_some() {
            payload["linkExisting"] = serde_json::json!(true);
        }
        if let Some(id) = profile_id {
            payload["profileId"] = serde_json::json!(id);
        }
        client.request("/invitations/accept", Some(payload)).await
    }

    pub async fn invitation_profiles(base: &str, token: &str) -> Result<Value, ApiFailure> {
        Self::new_anonymous(base)?
            .request(
                "/invitations/profiles",
                Some(serde_json::json!({"token":token,"includeKind":true})),
            )
            .await
    }

    pub async fn create_member(&self, name: &str, operation: Uuid) -> Result<Value, ApiFailure> {
        self.request_method(
            "/members",
            Some(serde_json::json!({"displayName":name})),
            None,
            Some(operation),
        )
        .await
    }

    pub async fn create_workspace(
        base: &str,
        platform_token: &str,
        workspace_name: &str,
        display_name: &str,
        password: &str,
    ) -> Result<Value, ApiFailure> {
        if platform_token.len() < 43 {
            return Err(ApiFailure::InvalidRequest);
        }
        let client = Self::new_anonymous(base)?;
        client
            .request_with_bearer(
                "/workspaces",
                Some(serde_json::json!({
                    "workspaceName": workspace_name,
                    "displayName": display_name,
                    "password": password
                })),
                Some(Method::POST),
                None,
                Some(platform_token),
            )
            .await
    }

    pub async fn admin_login(
        base: &str,
        workspace_name: &str,
        display_name: Option<&str>,
        password: &str,
        device_label: &str,
    ) -> Result<Value, ApiFailure> {
        let client = Self::new_anonymous(base)?;
        let mut payload = serde_json::json!({
            "workspaceName": workspace_name,
            "password": password,
            "deviceLabel": device_label
        });
        if let Some(display) = display_name.map(str::trim).filter(|s| !s.is_empty()) {
            payload["displayName"] = serde_json::json!(display);
        }
        client.request("/admin/login", Some(payload)).await
    }

    pub async fn bands(&self) -> Result<Value, ApiFailure> {
        self.request("/bands", None).await
    }
    pub async fn account_login(
        base: &str,
        workspace: Uuid,
        user: Uuid,
        password: &str,
        label: &str,
    ) -> Result<Value, ApiFailure> {
        Self::new_anonymous(base)?
            .request(
                "/admin/login",
                Some(serde_json::json!({
                    "workspaceId":workspace,"userId":user,"password":password,"deviceLabel":label
                })),
            )
            .await
    }
    pub async fn members(&self) -> Result<Value, ApiFailure> {
        self.request("/members", None).await
    }
    pub async fn create_band(&self, name: String, operation: Uuid) -> Result<Value, ApiFailure> {
        self.request_method(
            "/bands",
            Some(serde_json::json!({"name": name})),
            None,
            Some(operation),
        )
        .await
    }
    pub async fn add_band_member(&self, band: Uuid, user: Uuid) -> Result<Value, ApiFailure> {
        self.request(
            &format!("/bands/{band}/members"),
            Some(serde_json::json!({"userId": user})),
        )
        .await
    }
    pub async fn set_band_member_role(
        &self,
        band: Uuid,
        user: Uuid,
        role: &str,
        expected_version: u64,
    ) -> Result<Value, ApiFailure> {
        self.request_method(
            &format!("/bands/{band}/members/{user}"),
            Some(serde_json::json!({"role": role, "expectedVersion": expected_version})),
            Some(Method::PATCH),
            None,
        )
        .await
    }
    pub async fn update_member(
        &self,
        user: Uuid,
        display_name: Option<&str>,
        role: Option<&str>,
        expected_version: u64,
    ) -> Result<Value, ApiFailure> {
        let mut body = serde_json::Map::new();
        body.insert(
            "expectedVersion".into(),
            serde_json::json!(expected_version),
        );
        if let Some(name) = display_name {
            let clean = name.trim();
            if clean.is_empty() {
                return Err(ApiFailure::InvalidRequest);
            }
            body.insert("displayName".into(), serde_json::json!(clean));
        }
        if let Some(role) = role {
            body.insert("role".into(), serde_json::json!(role));
        }
        if display_name.is_none() && role.is_none() {
            return Err(ApiFailure::InvalidRequest);
        }
        self.request_method(
            &format!("/members/{user}"),
            Some(Value::Object(body)),
            Some(Method::PATCH),
            None,
        )
        .await
    }
    pub async fn set_member_role(
        &self,
        user: Uuid,
        role: &str,
        expected_version: u64,
    ) -> Result<Value, ApiFailure> {
        self.update_member(user, None, Some(role), expected_version)
            .await
    }
    pub async fn delete_member(&self, user: Uuid) -> Result<Value, ApiFailure> {
        self.request_method(
            &format!("/members/{user}"),
            None,
            Some(Method::DELETE),
            None,
        )
        .await
    }
    pub async fn remove_band_member(&self, band: Uuid, user: Uuid) -> Result<Value, ApiFailure> {
        self.request_method(
            &format!("/bands/{band}/members/{user}"),
            None,
            Some(Method::DELETE),
            None,
        )
        .await
    }
    pub async fn reinforce(&self, password: String) -> Result<Value, ApiFailure> {
        self.request(
            "/admin/reinforce",
            Some(serde_json::json!({"password":password})),
        )
        .await
    }
    pub async fn change_admin_password(&self, password: &str) -> Result<Value, ApiFailure> {
        self.request_method(
            "/admin/password",
            Some(serde_json::json!({"password": password})),
            Some(Method::PUT),
            None,
        )
        .await
    }

    pub async fn recovery_codes(&self) -> Result<Value, ApiFailure> {
        self.request("/recovery/codes", Some(serde_json::json!({})))
            .await
    }

    pub async fn recover_admin_code(
        base: &str,
        user: Uuid,
        code: &str,
        password: &str,
    ) -> Result<Value, ApiFailure> {
        let client = Self::new_anonymous(base)?;
        client
            .request(
                "/recovery/code",
                Some(serde_json::json!({"userId": user, "code": code, "password": password})),
            )
            .await
    }

    pub async fn recover_temporary(
        base: &str,
        user: Uuid,
        workspace: Uuid,
        temporary: &str,
        password: &str,
    ) -> Result<Value, ApiFailure> {
        Self::new_anonymous(base)?.request("/recovery/temporary", Some(serde_json::json!({"userId":user,"workspaceId":workspace,"temporaryPassword":temporary,"password":password}))).await
    }

    pub async fn sessions(&self) -> Result<Value, ApiFailure> {
        self.request("/sessions", None).await
    }
    pub async fn device_link(&self) -> Result<Value, ApiFailure> {
        self.request("/devices/link", Some(serde_json::json!({})))
            .await
    }
    pub async fn invite_member(&self, user: Uuid) -> Result<Value, ApiFailure> {
        self.request("/invitations", Some(serde_json::json!({"userId":user})))
            .await
    }
    pub async fn offer_succession(&self, user: Uuid) -> Result<Value, ApiFailure> {
        self.request("/admin/transfer", Some(serde_json::json!({"userId":user})))
            .await
    }

    pub async fn accept_succession(
        &self,
        token: &str,
        password: &str,
    ) -> Result<Value, ApiFailure> {
        self.request(
            "/admin/transfer/accept",
            Some(serde_json::json!({"token":token,"password":password})),
        )
        .await
    }
    pub async fn revoke_invitation(&self, invitation: &str) -> Result<Value, ApiFailure> {
        if invitation.len() != 64 || !invitation.bytes().all(|c| c.is_ascii_hexdigit()) {
            return Err(ApiFailure::InvalidRequest);
        }
        self.request_method(
            &format!("/invitations/{invitation}"),
            None,
            Some(Method::DELETE),
            None,
        )
        .await
    }
    pub async fn revoke(&self, device: Option<Uuid>) -> Result<Value, ApiFailure> {
        self.request_method(
            &format!(
                "/sessions/{}",
                device.map(|id| id.to_string()).unwrap_or("current".into())
            ),
            None,
            Some(Method::DELETE),
            None,
        )
        .await
    }

    pub async fn push(&self, operations: &[ApiOperation]) -> Result<Value, ApiFailure> {
        if operations.is_empty() || operations.len() > 20 {
            return Err(ApiFailure::InvalidRequest);
        }
        self.request(
            "/sync/operations",
            Some(serde_json::json!({"operations": operations})),
        )
        .await
    }

    pub async fn pull(
        &self,
        band: Option<Uuid>,
        cursor: Option<&str>,
        snapshot: bool,
    ) -> Result<Value, ApiFailure> {
        // Cursor alphabet is fixed by the signed server encoding; percent-encode
        // only its base64 punctuation instead of accepting arbitrary URI input.
        let mut path = if snapshot {
            "/sync/snapshot?"
        } else {
            "/sync/changes?"
        }
        .to_owned();
        if let Some(band) = band {
            path.push_str(&format!("bandId={band}&"));
        }
        if let Some(cursor) = cursor {
            if cursor.len() > 4096
                || !cursor
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"+/=.".contains(&b))
            {
                return Err(ApiFailure::InvalidRequest);
            }
            path.push_str("cursor=");
            path.push_str(
                &cursor
                    .replace('+', "%2B")
                    .replace('/', "%2F")
                    .replace('=', "%3D"),
            );
        }
        self.request(&path, None).await
    }

    pub fn build_history_path(params: &[(&str, &str)]) -> Result<String, ApiFailure> {
        const ALLOWED: [&str; 14] = [
            "scope",
            "bandId",
            "songId",
            "singerPersonId",
            "participantPersonId",
            "instrument",
            "eventId",
            "eventKind",
            "key",
            "status",
            "from",
            "to",
            "after",
            "limit",
        ];
        let mut query = String::from("/sync/history");
        let mut first = true;
        for &(k, v) in params {
            if !ALLOWED.contains(&k) || v.len() > 256 {
                return Err(ApiFailure::InvalidRequest);
            }
            if v.trim().is_empty() {
                continue;
            }
            query.push(if first { '?' } else { '&' });
            first = false;
            query.push_str(k);
            query.push('=');
            for b in v.as_bytes() {
                if b.is_ascii_alphanumeric() || b"-_.~".contains(b) {
                    query.push(*b as char);
                } else {
                    query.push_str(&format!("%{b:02X}"));
                }
            }
        }
        Ok(query)
    }

    pub async fn history(&self, params: &[(&str, &str)]) -> Result<Value, ApiFailure> {
        let path = Self::build_history_path(params)?;
        self.request(&path, None).await
    }
}

/// Network boundary checks, not a second musical engine.
pub fn validate_song(value: &Value) -> Result<lumenstage_core::Song, ApiFailure> {
    let fail = || ApiFailure::InvalidRequest;
    let obj = value.as_object().ok_or_else(fail)?;
    let fields = [
        "id",
        "title",
        "author",
        "slides",
        "chords",
        "artist",
        "key",
        "bpm",
        "timeSignature",
        "notes",
        "sourceId",
        "sourceFormat",
        "sourceMetadata",
    ];
    if obj.keys().any(|k| !fields.contains(&k.as_str())) {
        return Err(fail());
    }
    let song: lumenstage_core::Song = serde_json::from_value(value.clone()).map_err(|_| fail())?;
    let network_id = |id: Uuid| {
        (1..=8).contains(&id.get_version_num()) && id.get_variant() == uuid::Variant::RFC4122
    };
    if !network_id(song.id)
        || song.title.encode_utf16().count() > 1000
        || song.slides.len() > 200
        || song.bpm.is_some_and(|b| !b.is_finite() || b <= 0.0)
    {
        return Err(fail());
    }
    let mut ids = std::collections::HashSet::new();
    for (slide, raw) in song
        .slides
        .iter()
        .zip(value["slides"].as_array().ok_or_else(fail)?)
    {
        let raw = raw.as_object().ok_or_else(fail)?;
        if !network_id(slide.id)
            || !ids.insert(slide.id)
            || raw
                .keys()
                .any(|k| !["id", "body", "imagePath", "label", "chordsBody"].contains(&k.as_str()))
        {
            return Err(fail());
        }
    }
    lumenstage_core::validate_music_content(&song.title, &song.slides).map_err(|_| fail())?;
    Ok(song)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transport_rejects_insecure_urls_credentials_and_query_injection() {
        let secret = "a".repeat(64);
        for url in [
            "http://api.test/v1",
            "https://user:pass@api.test/v1",
            "https://api.test/v1?x=y",
            "https://api.test/v1#x",
            "https://api.test/",
        ] {
            assert!(ApiClient::new(url, secret.clone()).is_err());
        }
        assert!(ApiClient::new("https://api.test/v1", "legacy-token".into()).is_err());
        assert!(ApiClient::new("https://api.test/v1", secret.clone()).is_ok());
        assert!(
            ApiClient::new("https://api.test/functions/v1/proyecta/v1", secret.clone()).is_ok()
        );
        assert!(ApiClient::new("https://api.test/functions/v1/other/v1", secret).is_err());
    }
    #[test]
    fn history_query_builder_enforces_whitelist_and_encodes_values() {
        let built = ApiClient::build_history_path(&[
            ("scope", "band"),
            ("bandId", "11111111-1111-4111-8111-111111111111"),
            ("instrument", "Voz soprano"),
            (
                "after",
                "2026-12-20T10:00:00Z|22222222-2222-4222-8222-222222222222",
            ),
        ])
        .unwrap();
        assert!(built.starts_with("/sync/history?scope=band&bandId="));
        assert!(built.contains("instrument=Voz%20soprano"));
        assert!(built.contains("%7C"));
        assert!(ApiClient::build_history_path(&[("evil", "1")]).is_err());
    }
    #[test]
    fn shared_song_fixtures_match_typescript() {
        let fixtures: Value =
            serde_json::from_str(include_str!("../../../contracts/fixtures/songs.json")).unwrap();
        for f in fixtures.as_array().unwrap() {
            assert_eq!(
                validate_song(&f["song"]).is_ok(),
                f["valid"].as_bool().unwrap(),
                "{}",
                f["name"]
            );
        }
    }
}
