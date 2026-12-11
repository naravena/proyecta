//! Local credential vault. The unlock phrase never leaves the device.
use argon2::Argon2;
use chacha20poly1305::{
    aead::{rand_core::RngCore, Aead, KeyInit, OsRng},
    XChaCha20Poly1305,
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;
use zeroize::{Zeroize, Zeroizing};

const FAILURE: &str =
    "No se pudo abrir el almacén seguro; comprueba la clave local y conserva el archivo";
const MAGIC: &[u8] = b"PROYECTA-VAULT-1\0";

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: Uuid,
    pub base: String,
    pub user_id: Uuid,
    pub workspace_id: Uuid,
    #[serde(default)]
    pub workspace_name: String,
    pub display_name: String,
    pub session: String,
    #[serde(default)]
    pub bands: Vec<serde_json::Value>,
}
impl Drop for Profile {
    fn drop(&mut self) {
        self.session.zeroize();
    }
}

pub struct Vault {
    path: PathBuf,
    key: Zeroizing<[u8; 32]>,
    salt: [u8; 16],
    pub profiles: Vec<Profile>,
}
impl Vault {
    pub fn open(path: &Path, phrase: Zeroizing<String>) -> Result<Self, String> {
        // A short numeric PIN is not sufficient encryption for a portable vault.
        if phrase.chars().count() < 12 {
            return Err("Usa una clave local de al menos 12 caracteres".into());
        }
        let bytes = match fs::read(path) {
            Ok(bytes) => Some(bytes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => return Err(FAILURE.into()),
        };
        let mut salt = [0; 16];
        if let Some(raw) = &bytes {
            if raw.len() < MAGIC.len() + 16 + 24 + 16
                || raw.len() > 1024 * 1024
                || !raw.starts_with(MAGIC)
            {
                return Err(FAILURE.into());
            }
            salt.copy_from_slice(&raw[MAGIC.len()..MAGIC.len() + 16]);
        } else {
            OsRng.fill_bytes(&mut salt);
        }
        let mut key = Zeroizing::new([0; 32]);
        Argon2::default()
            .hash_password_into(phrase.as_bytes(), &salt, key.as_mut())
            .map_err(|_| FAILURE)?;
        let profiles = if let Some(raw) = bytes {
            let offset = MAGIC.len() + 16;
            let plain = Zeroizing::new(
                XChaCha20Poly1305::new_from_slice(key.as_ref())
                    .map_err(|_| FAILURE)?
                    .decrypt(raw[offset..offset + 24].into(), &raw[offset + 24..])
                    .map_err(|_| FAILURE)?,
            );
            serde_json::from_slice(&plain).map_err(|_| FAILURE)?
        } else {
            Vec::new()
        };
        Ok(Self {
            path: path.into(),
            key,
            salt,
            profiles,
        })
    }
    pub fn save(&self) -> Result<(), String> {
        let plain = Zeroizing::new(serde_json::to_vec(&self.profiles).map_err(|_| FAILURE)?);
        let mut nonce = [0; 24];
        OsRng.fill_bytes(&mut nonce);
        let cipher = XChaCha20Poly1305::new_from_slice(self.key.as_ref())
            .map_err(|_| FAILURE)?
            .encrypt((&nonce).into(), plain.as_slice())
            .map_err(|_| FAILURE)?;
        let mut raw = Vec::from(MAGIC);
        raw.extend(self.salt);
        raw.extend(nonce);
        raw.extend(cipher);
        let pending = self
            .path
            .with_extension(format!("{}.pending", Uuid::new_v4()));
        use std::io::Write;
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&pending)
            .map_err(|_| FAILURE)?;
        file.write_all(&raw)
            .and_then(|()| file.sync_all())
            .map_err(|_| FAILURE)?;
        drop(file);
        fs::rename(pending, &self.path).map_err(|_| FAILURE.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn vault_reopens_and_rejects_wrong_phrase_and_tampering_without_exposing_session() {
        let root = std::env::temp_dir().join(format!("vault-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let path = root.join("profiles.vault");
        let phrase = "local synthetic unlock phrase";
        let mut vault = Vault::open(&path, Zeroizing::new(phrase.into())).unwrap();
        vault.profiles.push(Profile {
            id: Uuid::new_v4(),
            base: "https://synthetic.test/v1".into(),
            user_id: Uuid::new_v4(),
            workspace_id: Uuid::new_v4(),
            workspace_name: "Synthetic".into(),
            display_name: "Synthetic".into(),
            session: "SECRET_SENTINEL".into(),
            bands: vec![],
        });
        vault.save().unwrap();
        vault.save().unwrap();
        let bytes = fs::read(&path).unwrap();
        assert!(!bytes.windows(15).any(|s| s == b"SECRET_SENTINEL"));
        assert_eq!(
            Vault::open(&path, Zeroizing::new(phrase.into()))
                .unwrap()
                .profiles
                .len(),
            1
        );
        assert!(Vault::open(&path, Zeroizing::new("wrong synthetic phrase".into())).is_err());
        let mut corrupt = bytes;
        *corrupt.last_mut().unwrap() ^= 1;
        fs::write(&path, corrupt).unwrap();
        assert!(Vault::open(&path, Zeroizing::new(phrase.into())).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
