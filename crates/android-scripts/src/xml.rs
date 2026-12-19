use std::collections::HashSet;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UiNode {
    pub package: String,
    pub text: String,
    pub content_desc: String,
    pub focused: String,
    pub bounds: String,
    pub class_name: String,
}

impl UiNode {
    pub fn label(&self) -> &str {
        if !self.text.is_empty() {
            &self.text
        } else if !self.content_desc.is_empty() {
            &self.content_desc
        } else {
            ""
        }
    }
}

pub fn extract_hierarchy_xml(raw: &str) -> Option<&str> {
    let start = raw.find("<?xml")?;
    let end_rel = raw[start..].find("</hierarchy>")?;
    Some(&raw[start..start + end_rel + "</hierarchy>".len()])
}

pub fn parse_uiautomator_nodes(raw: &str) -> Result<Vec<UiNode>, String> {
    let xml = extract_hierarchy_xml(raw)
        .ok_or_else(|| "No se pudo leer el árbol de accesibilidad".to_string())?;
    let mut nodes = Vec::new();
    parse_xml_impl(xml, Some(&mut nodes))?;
    Ok(nodes)
}

pub fn validate_xml(xml: &str) -> Result<(), String> {
    parse_xml_impl(xml, None)
}

fn parse_xml_impl(input: &str, mut out_nodes: Option<&mut Vec<UiNode>>) -> Result<(), String> {
    let s = input.strip_prefix('\u{feff}').unwrap_or(input);
    let bytes = s.as_bytes();
    let mut pos = 0usize;
    let mut stack: Vec<String> = Vec::new();
    let mut root_seen = false;
    let mut root_closed = false;

    while pos < bytes.len() {
        if bytes[pos] == b'<' {
            if s[pos..].starts_with("<!--") {
                let end = s[pos + 4..]
                    .find("-->")
                    .ok_or_else(|| "Comentario XML sin cerrar".to_string())?;
                if s[pos + 4..pos + 4 + end].contains("--") {
                    return Err("Comentario XML inválido ('--')".to_string());
                }
                pos = pos + 4 + end + 3;
            } else if s[pos..].starts_with("<![CDATA[") {
                if stack.is_empty() {
                    return Err("CDATA fuera de elemento raíz".to_string());
                }
                let end = s[pos + 9..]
                    .find("]]>")
                    .ok_or_else(|| "Sección CDATA sin cerrar".to_string())?;
                pos = pos + 9 + end + 3;
            } else if s[pos..].starts_with("<?") {
                let end = s[pos + 2..]
                    .find("?>")
                    .ok_or_else(|| "Instrucción de procesamiento XML sin cerrar".to_string())?;
                pos = pos + 2 + end + 2;
            } else if s[pos..].starts_with("<!DOCTYPE") {
                if root_seen {
                    return Err("DOCTYPE después del elemento raíz".to_string());
                }
                pos = skip_doctype(s, pos)?;
            } else if s[pos..].starts_with("</") {
                pos += 2;
                let name = read_name(s, &mut pos)?;
                skip_ws(bytes, &mut pos);
                if pos >= bytes.len() || bytes[pos] != b'>' {
                    return Err(format!("Etiqueta de cierre mal formada: </{name}"));
                }
                pos += 1;
                match stack.pop() {
                    Some(open) if open == name => {}
                    Some(open) => {
                        return Err(format!(
                            "Etiqueta de cierre </{name}> no coincide con <{open}>"
                        ));
                    }
                    None => return Err(format!("Etiqueta de cierre inesperada </{name}>")),
                }
                if stack.is_empty() {
                    root_closed = true;
                }
            } else {
                if root_closed {
                    return Err("Contenido fuera del elemento raíz XML".to_string());
                }
                root_seen = true;
                pos += 1;
                let name = read_name(s, &mut pos)?;
                let mut seen_attrs = HashSet::new();
                let mut node = (name == "node").then(UiNode::default);
                let mut self_closing = false;

                loop {
                    let ws_before = skip_ws(bytes, &mut pos);
                    if pos >= bytes.len() {
                        return Err(format!("Etiqueta <{name}> sin cerrar"));
                    }
                    if s[pos..].starts_with("/>") {
                        self_closing = true;
                        pos += 2;
                        break;
                    }
                    if bytes[pos] == b'>' {
                        pos += 1;
                        break;
                    }
                    if !ws_before {
                        return Err(format!("Falta espacio entre atributos en <{name}>"));
                    }
                    let attr_name = read_name(s, &mut pos)?;
                    if !seen_attrs.insert(attr_name.to_string()) {
                        return Err(format!("Atributo duplicado '{attr_name}' en <{name}>"));
                    }
                    skip_ws(bytes, &mut pos);
                    if pos >= bytes.len() || bytes[pos] != b'=' {
                        return Err(format!("Falta '=' tras atributo '{attr_name}'"));
                    }
                    pos += 1;
                    skip_ws(bytes, &mut pos);
                    if pos >= bytes.len() || (bytes[pos] != b'"' && bytes[pos] != b'\'') {
                        return Err(format!("Valor de atributo '{attr_name}' sin comillas"));
                    }
                    let quote = bytes[pos];
                    pos += 1;
                    let val_start = pos;
                    while pos < bytes.len() && bytes[pos] != quote {
                        if bytes[pos] == b'<' {
                            return Err(format!(
                                "Carácter '<' no permitido dentro del atributo '{attr_name}'"
                            ));
                        }
                        pos += 1;
                    }
                    if pos >= bytes.len() {
                        return Err(format!("Atributo '{attr_name}' sin comilla de cierre"));
                    }
                    let raw_val = &s[val_start..pos];
                    let decoded = decode_entities(raw_val)?;
                    if let Some(ref mut ui) = node {
                        match attr_name {
                            "package" => ui.package = decoded,
                            "text" => ui.text = decoded,
                            "content-desc" => ui.content_desc = decoded,
                            "focused" => ui.focused = decoded,
                            "bounds" => ui.bounds = decoded,
                            "class" => ui.class_name = decoded,
                            _ => {}
                        }
                    }
                    pos += 1;
                }

                if let (Some(nodes), Some(ui)) = (out_nodes.as_deref_mut(), node) {
                    nodes.push(ui);
                }

                if self_closing {
                    if stack.is_empty() {
                        root_closed = true;
                    }
                } else {
                    stack.push(name.to_string());
                }
            }
        } else {
            let next_lt = s[pos..].find('<').map(|i| pos + i).unwrap_or(bytes.len());
            let text_chunk = &s[pos..next_lt];
            if stack.is_empty() {
                if !text_chunk.trim().is_empty() {
                    return Err("Texto fuera del elemento raíz XML".to_string());
                }
            } else {
                if text_chunk.contains("]]>") {
                    return Err("Secuencia ']]>' no permitida en texto XML".to_string());
                }
                validate_text_entities(text_chunk)?;
            }
            pos = next_lt;
        }
    }

    if !root_seen {
        return Err("Documento XML vacío".to_string());
    }
    if !stack.is_empty() {
        return Err(format!("Etiquetas XML sin cerrar: {}", stack.join(", ")));
    }
    Ok(())
}

fn skip_doctype(s: &str, start: usize) -> Result<usize, String> {
    let bytes = s.as_bytes();
    let mut pos = start + "<!DOCTYPE".len();
    let mut bracket_depth = 0usize;
    let mut quote: Option<u8> = None;

    while pos < bytes.len() {
        let b = bytes[pos];
        if let Some(q) = quote {
            if b == q {
                quote = None;
            }
        } else {
            match b {
                b'"' | b'\'' => quote = Some(b),
                b'[' => bracket_depth += 1,
                b']' if bracket_depth > 0 => bracket_depth -= 1,
                b'>' if bracket_depth == 0 => return Ok(pos + 1),
                _ => {}
            }
        }
        pos += 1;
    }
    Err("DOCTYPE sin cerrar".to_string())
}

fn skip_ws(bytes: &[u8], pos: &mut usize) -> bool {
    let start = *pos;
    while *pos < bytes.len() && matches!(bytes[*pos], b' ' | b'\t' | b'\r' | b'\n') {
        *pos += 1;
    }
    *pos > start
}

fn is_name_start(c: char) -> bool {
    c == ':' || c == '_' || c.is_ascii_alphabetic() || (!c.is_ascii() && c.is_alphabetic())
}

fn is_name_char(c: char) -> bool {
    is_name_start(c) || c == '-' || c == '.' || c.is_ascii_digit()
}

fn read_name<'a>(s: &'a str, pos: &mut usize) -> Result<&'a str, String> {
    let rest = &s[*pos..];
    let mut chars = rest.char_indices();
    match chars.next() {
        Some((_, c)) if is_name_start(c) => {}
        _ => return Err("Nombre XML inválido o ausente".to_string()),
    }
    let mut end = rest.len();
    for (idx, c) in chars {
        if !is_name_char(c) {
            end = idx;
            break;
        }
    }
    let name = &rest[..end];
    *pos += end;
    Ok(name)
}

fn validate_text_entities(raw: &str) -> Result<(), String> {
    let _ = decode_entities(raw)?;
    Ok(())
}

pub fn decode_entities(raw: &str) -> Result<String, String> {
    if !raw.contains('&') {
        return Ok(raw.to_string());
    }
    let mut out = String::with_capacity(raw.len());
    let mut rest = raw;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after_amp = &rest[amp + 1..];
        let semi = after_amp
            .find(';')
            .ok_or_else(|| "Referencia XML '&' sin ';'".to_string())?;
        let entity = &after_amp[..semi];
        match entity {
            "amp" => out.push('&'),
            "lt" => out.push('<'),
            "gt" => out.push('>'),
            "quot" => out.push('"'),
            "apos" => out.push('\''),
            _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                let hex = &entity[2..];
                if hex.is_empty() {
                    return Err("Referencia numérica hexadecimal XML vacía".to_string());
                }
                let code = u32::from_str_radix(hex, 16)
                    .map_err(|_| format!("Referencia hexadecimal XML inválida: &{entity};"))?;
                let ch = char::from_u32(code)
                    .ok_or_else(|| format!("Código Unicode inválido: &{entity};"))?;
                out.push(ch);
            }
            _ if entity.starts_with('#') => {
                let dec = &entity[1..];
                if dec.is_empty() {
                    return Err("Referencia numérica decimal XML vacía".to_string());
                }
                let code = dec
                    .parse::<u32>()
                    .map_err(|_| format!("Referencia decimal XML inválida: &{entity};"))?;
                let ch = char::from_u32(code)
                    .ok_or_else(|| format!("Código Unicode inválido: &{entity};"))?;
                out.push(ch);
            }
            _ => return Err(format!("Entidad XML desconocida: &{entity};")),
        }
        rest = &after_amp[semi + 1..];
    }
    out.push_str(rest);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_uiautomator_nodes_and_entities() {
        let raw = r#"UI hierchary dumped to: /dev/tty
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>
<hierarchy rotation="0">
  <node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="es.proyecta.ensayo.preview" content-desc="" focused="false" bounds="[0,0][1080,2400]">
    <node index="0" text="Una luz en el camino &amp; más" class="android.widget.Button" package="es.proyecta.ensayo.preview" content-desc="Desc &#10;" focused="true" bounds="[10,20][110,220]" />
  </node>
</hierarchy>
"#;
        let nodes = parse_uiautomator_nodes(raw).unwrap();
        assert_eq!(nodes.len(), 2);
        assert_eq!(nodes[0].class_name, "android.widget.FrameLayout");
        assert_eq!(nodes[1].text, "Una luz en el camino & más");
        assert_eq!(nodes[1].content_desc, "Desc \n");
        assert_eq!(nodes[1].focused, "true");
        assert_eq!(nodes[1].bounds, "[10,20][110,220]");
        assert_eq!(nodes[1].label(), "Una luz en el camino & más");
    }

    #[test]
    fn validates_well_formed_and_rejects_broken_manifest() {
        let valid = r#"<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.CAMERA" />
    <application android:allowBackup="false">
        <activity android:exported="true">
            <intent-filter>
                <data android:scheme="http" />
            </intent-filter>
        </activity>
    </application>
</manifest>"#;
        assert!(validate_xml(valid).is_ok());

        let unclosed = "<manifest><application></manifest>";
        assert!(validate_xml(unclosed).is_err());

        let dup_attr = r#"<manifest><application android:a="1" android:a="2" /></manifest>"#;
        assert!(validate_xml(dup_attr).is_err());
    }
}
