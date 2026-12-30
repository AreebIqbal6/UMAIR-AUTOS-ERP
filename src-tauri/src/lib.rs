use std::io::Write;
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::Duration;

const MAX_RECEIPT_LINES: usize = 250;
const MAX_LINE_CHARS: usize = 128;

fn is_allowed_lan_printer_ip(ip: &Ipv4Addr) -> bool {
    ip.is_loopback() || ip.is_private()
}

fn sanitize_receipt_line(line: &str) -> String {
    line.chars()
        .filter(|ch| {
            let code = *ch as u32;
            code >= 0x20 && code != 0x7F
        })
        .take(MAX_LINE_CHARS)
        .collect()
}

#[tauri::command]
fn print_receipt_tcp(ip: String, port: u16, lines: Vec<String>) -> Result<(), String> {
    let parsed_ip: Ipv4Addr = ip
        .trim()
        .parse()
        .map_err(|_| "Invalid printer IPv4 address".to_string())?;

    if !is_allowed_lan_printer_ip(&parsed_ip) {
        return Err(
            "Printer IP must be a private local-network or loopback address (e.g. 192.168.1.100)."
                .to_string(),
        );
    }

    if port == 0 {
        return Err("Printer TCP port must be between 1 and 65535.".to_string());
    }

    if lines.len() > MAX_RECEIPT_LINES {
        return Err(format!(
            "Receipt exceeds maximum allowed line count ({MAX_RECEIPT_LINES})."
        ));
    }

    let mut payload: Vec<u8> = Vec::with_capacity(lines.len() * 48 + 32);
    // ESC @ — Initialize printer
    payload.extend_from_slice(&[0x1B, 0x40]);
    for line in &lines {
        let clean = sanitize_receipt_line(line);
        payload.extend_from_slice(clean.as_bytes());
        payload.push(0x0A);
    }
    // Feed 3 lines + partial cut (GS V 66 0)
    payload.extend_from_slice(&[0x0A, 0x0A, 0x0A, 0x1D, 0x56, 0x42, 0x00]);

    let addr = SocketAddr::from((parsed_ip, port));
    let timeout = Duration::from_secs(5);
    let mut stream = TcpStream::connect_timeout(&addr, timeout)
        .map_err(|e| format!("Could not connect to printer at {addr}: {e}"))?;
    stream
        .set_write_timeout(Some(timeout))
        .map_err(|e| format!("Failed to configure printer timeout: {e}"))?;
    stream
        .write_all(&payload)
        .map_err(|e| format!("Failed to send receipt to printer: {e}"))?;
    stream
        .flush()
        .map_err(|e| format!("Failed to flush printer buffer: {e}"))?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![print_receipt_tcp]);

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .run(tauri::generate_context!())
        .expect("error while running Umair Autos ERP desktop application");
}
