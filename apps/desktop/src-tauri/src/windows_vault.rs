use std::{fs, io::Write, path::Path};

use serde::Deserialize;
use serde_json::{json, Value};
use tauri::{State, WebviewWindow};
use uuid::Uuid;
use windows_sys::Win32::{
    Foundation::LocalFree,
    Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    },
};
use zeroize::{Zeroize, Zeroizing};

use super::AppStore;

const FAILURE: &str = "Windows no pudo proteger o abrir la clave local con esta cuenta";
const CREDENTIAL_FILE: &str = "profiles.windows-key";

fn protect(input: &[u8], encrypt: bool) -> Result<Zeroizing<Vec<u8>>, String> {
    let source = CRYPT_INTEGER_BLOB {
        cbData: input.len().try_into().map_err(|_| FAILURE)?,
        pbData: input.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    let result = unsafe {
        // With no machine flag, the blob is bound to the current Windows user.
        if encrypt {
            CryptProtectData(
                &source,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &source,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
    };
    if result == 0 || output.pbData.is_null() {
        return Err(FAILURE.into());
    }
    // DPAPI owns this buffer until LocalFree. Copy and clear its contents first.
    let bytes = unsafe { std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize) };
    let copy = Zeroizing::new(bytes.to_vec());
    bytes.zeroize();
    unsafe { LocalFree(output.pbData.cast()) };
    Ok(copy)
}

fn save_wrapped(path: &Path, wrapped: &[u8]) -> Result<(), String> {
    let pending = path.with_extension(format!("{}.pending", Uuid::new_v4()));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&pending)
        .map_err(|_| FAILURE)?;
    let result = file.write_all(wrapped).and_then(|()| file.sync_all());
    drop(file);
    if result.and_then(|()| fs::rename(&pending, path)).is_err() {
        let _ = fs::remove_file(pending);
        return Err(FAILURE.into());
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub(super) enum Request {
    Status,
    Unlock,
    Remember { phrase: String },
    Create,
}

#[tauri::command]
pub(super) fn windows_vault(
    window: WebviewWindow,
    store: State<'_, AppStore>,
    request: Request,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Operación exclusiva del operador".into());
    }
    let root = store.assets_dir.parent().ok_or(FAILURE)?;
    let path = root.join(CREDENTIAL_FILE);
    let mut collaboration = store
        .collaboration
        .lock()
        .map_err(|_| "Almacén bloqueado")?;
    match request {
        Request::Status => {}
        Request::Unlock => {
            let wrapped = fs::read(&path).map_err(|_| FAILURE)?;
            let phrase = protect(&wrapped, false)?;
            let phrase = std::str::from_utf8(&phrase).map_err(|_| FAILURE)?;
            collaboration.unlock(phrase.to_owned())?;
        }
        Request::Remember { phrase } => {
            let phrase = Zeroizing::new(phrase);
            let wrapped = protect(phrase.as_bytes(), true)?;
            collaboration.unlock(phrase.to_string())?;
            save_wrapped(&path, &wrapped)?;
        }
        Request::Create => {
            if root
                .join("profiles.vault")
                .try_exists()
                .map_err(|_| FAILURE)?
                || path.try_exists().map_err(|_| FAILURE)?
            {
                return Err("Ya hay un almacén local. Desbloquéalo sin sustituir sus datos".into());
            }
            let phrase = Zeroizing::new(Uuid::new_v4().simple().to_string());
            let wrapped = protect(phrase.as_bytes(), true)?;
            save_wrapped(&path, &wrapped)?;
            if let Err(error) = collaboration.unlock(phrase.to_string()) {
                let _ = fs::remove_file(&path);
                return Err(error);
            }
        }
    }
    Ok(json!({
        "remembered": path.is_file(),
        "hasVault": root.join("profiles.vault").is_file()
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_remembering_preserves_the_original_portable_vault() {
        use proyecta_songbook_store::profiles::{Profile, Vault};

        let root = std::env::temp_dir().join(format!("proyecta-vault-test-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let credential = root.join(CREDENTIAL_FILE);
        let vault_path = root.join("profiles.vault");
        let phrase = Zeroizing::new("synthetic original vault phrase".to_owned());
        let mut vault = Vault::open(&vault_path, phrase.clone()).unwrap();
        let profile_id = Uuid::new_v4();
        vault.profiles.push(Profile {
            id: profile_id,
            base: "https://synthetic.invalid/v1".into(),
            user_id: Uuid::new_v4(),
            workspace_id: Uuid::new_v4(),
            workspace_name: "Synthetic church".into(),
            display_name: "Synthetic profile".into(),
            session: "test-session-never-sent".into(),
            bands: Vec::new(),
        });
        vault.save().unwrap();
        drop(vault);
        let backup = fs::read(&vault_path).unwrap();
        save_wrapped(&credential, &protect(phrase.as_bytes(), true).unwrap()).unwrap();
        let unlocked = protect(&fs::read(&credential).unwrap(), false).unwrap();
        let unlocked = Zeroizing::new(std::str::from_utf8(&unlocked).unwrap().to_owned());
        let restored = Vault::open(&vault_path, unlocked).unwrap();
        assert_eq!(restored.profiles[0].id, profile_id);
        assert_eq!(fs::read(&vault_path).unwrap(), backup);
        fs::remove_file(credential).unwrap();
        fs::remove_file(vault_path).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    fn windows_protection_does_not_store_plaintext_and_rejects_tampering() {
        let synthetic = b"synthetic vault phrase for Windows";
        let mut wrapped = protect(synthetic, true).unwrap();
        assert!(!wrapped
            .windows(synthetic.len())
            .any(|part| part == synthetic));
        assert_eq!(&*protect(&wrapped, false).unwrap(), synthetic);
        wrapped[0] ^= 0x80;
        assert!(protect(&wrapped, false).is_err());
    }
}
