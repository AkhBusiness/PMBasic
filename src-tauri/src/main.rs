#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod convert;
mod details;
mod heif;
mod preview;
mod recycle;
mod rename;

use convert::{Summary, Wanted};
use percent_encoding::percent_decode_str;
use pmm_common::settings::Settings;
use preview::Previews;
use serde::Serialize;
use std::{
    fs,
    io::{self, Write},
    os::windows::fs::MetadataExt,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    http::Response,
    ipc::{InvokeBody, Request},
    AppHandle, Emitter, Manager, State, WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;
use windows::{
    core::{w, PCWSTR},
    Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL},
};

struct Shared {
    settings: Settings,
    previews: Previews,
    unsaved: AtomicBool,
    stop: AtomicBool,
}

#[derive(Serialize)]
struct Entry {
    name: String,
    path: PathBuf,
    /// When it was last changed, in the units of Windows. The page needs it to be a text, because it is too long for a number there.
    changed: String,
    /// In bytes.
    size: u64,
}

#[derive(Serialize)]
struct Listing {
    path: PathBuf,
    parent: Option<PathBuf>,
    folders: Vec<Entry>,
    pictures: Vec<Entry>,
}

const KNOWN: [&str; 14] = ["jpg", "jpeg", "jfif", "png", "webp", "gif", "bmp", "tif", "tiff", "heic", "heif", "hif", "avif", "ico"];

fn is_picture(file: &Path) -> bool {
    file.extension().and_then(|e| e.to_str()).is_some_and(|e| KNOWN.contains(&e.to_ascii_lowercase().as_str()))
}

fn list(folder: &Path) -> io::Result<Listing> {
    const HIDDEN_OR_SYSTEM: u32 = 0x2 | 0x4;
    let (mut folders, mut pictures) = (Vec::new(), Vec::new());
    for entry in fs::read_dir(folder)?.flatten() {
        let path = entry.path();
        let Ok(about) = entry.metadata() else { continue };
        if about.file_attributes() & HIDDEN_OR_SYSTEM != 0 {
            continue;
        }
        // A link counts as what it leads to.
        let is_dir = if about.is_symlink() { path.is_dir() } else { about.is_dir() };
        let item = Entry { name: entry.file_name().to_string_lossy().into_owned(), path, changed: about.last_write_time().to_string(), size: about.file_size() };
        if is_dir {
            folders.push(item);
        } else if is_picture(&item.path) {
            pictures.push(item);
        }
    }
    Ok(Listing { path: folder.into(), parent: folder.parent().map(Into::into), folders, pictures })
}

/// Lists a folder, or without one, the folder of last time.
#[tauri::command(async)]
fn open(folder: Option<PathBuf>, app: AppHandle, shared: State<Shared>) -> Result<Listing, &'static str> {
    let folder = folder
        .or_else(|| shared.settings.get("folder").map(PathBuf::from).filter(|f| f.is_dir()))
        .or_else(|| app.path().picture_dir().ok())
        .unwrap_or_default();
    let listing = list(&folder).map_err(|e| match e.kind() {
        io::ErrorKind::PermissionDenied => "PMBasic may not open this folder.",
        io::ErrorKind::NotFound => "The folder was deleted or moved.",
        _ => "This folder could not be opened.",
    })?;
    // Lets the page show the pictures of this folder.
    app.asset_protocol_scope().allow_directory(&folder, false).map_err(|_| "This folder could not be opened.")?;
    // If this fails, the app only opens in another folder next time.
    let _ = shared.settings.set("folder", &folder.to_string_lossy());
    Ok(listing)
}

#[tauri::command(async)]
fn choose_folder(now: Option<PathBuf>, window: tauri::WebviewWindow) -> Option<PathBuf> {
    let mut dialog = window.app_handle().dialog().file().set_parent(&window);
    if let Some(now) = now {
        dialog = dialog.set_directory(now);
    }
    dialog.blocking_pick_folder()?.into_path().ok()
}

#[tauri::command]
fn language(shared: State<Shared>) -> Option<String> {
    shared.settings.get("language")
}

#[tauri::command]
fn set_language(value: String, shared: State<Shared>) -> Result<(), &'static str> {
    shared.settings.set("language", &value).map_err(|_| "Could not save the setting.")
}

/// Writes "name.jpg", or "name 2.jpg" when that is taken. Never replaces a file.
fn write_new(folder: &Path, name: &str, end: &str, bytes: &[u8]) -> io::Result<PathBuf> {
    for n in 1.. {
        let number = if n == 1 { String::new() } else { format!(" {n}") };
        let path = folder.join(format!("{name}{number}.{end}"));
        let mut file = match fs::File::create_new(&path) {
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
            other => other?,
        };
        if let Err(e) = file.write_all(bytes) {
            // Half a picture is of no use.
            drop(file);
            let _ = fs::remove_file(&path);
            return Err(e);
        }
        return Ok(path);
    }
    unreachable!()
}

#[tauri::command(async)]
fn save(request: Request, app: AppHandle) -> Result<PathBuf, &'static str> {
    const FAILED: &str = "The picture could not be saved.";
    let header = |name| request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or(FAILED);
    let original = PathBuf::from(percent_decode_str(header("original")?).decode_utf8_lossy().into_owned());
    let end = header("end")?;
    let InvokeBody::Raw(bytes) = request.body() else { return Err(FAILED) };
    if !["jpg", "png", "webp"].contains(&end) || !is_picture(&original) || !app.asset_protocol_scope().is_allowed(&original) {
        return Err(FAILED);
    }
    let name = original.file_stem().unwrap_or_default().to_string_lossy();
    let folder = original.parent().ok_or(FAILED)?;
    // One edited picture goes next to the original, and many into a folder of their own.
    let made = if request.headers().contains_key("together") {
        let folder = folder.join("Edited");
        fs::create_dir_all(&folder).and_then(|()| write_new(&folder, &name, end, bytes))
    } else {
        write_new(folder, &format!("{name} - edited"), end, bytes)
    };
    made.map_err(|e| match e.kind() {
        io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => "PMBasic may not save in this folder.",
        io::ErrorKind::StorageFull => "The disk is full.",
        io::ErrorKind::NotFound => "The folder was deleted or moved.",
        _ => FAILED,
    })
}

/// Converts pictures of the open folder. The page hears "progress" after each one.
#[tauri::command(async)]
fn convert(files: Vec<PathBuf>, wanted: Wanted, folder: PathBuf, app: AppHandle, shared: State<Shared>) -> Result<Summary, &'static str> {
    if !files.iter().all(|f| is_picture(f) && app.asset_protocol_scope().is_allowed(f)) {
        return Err("This picture could not be converted.");
    }
    fs::create_dir_all(&folder).map_err(|_| "PMBasic may not save in this folder.")?;
    shared.stop.store(false, Ordering::Relaxed);
    Ok(convert::all(&files, &wanted, &folder, &shared.stop, |done| {
        let _ = app.emit("progress", done);
    }))
}

/// Gives pictures of the open folder new names, all or none. Returns their new paths.
#[tauri::command(async)]
fn rename_files(files: Vec<(PathBuf, String)>, app: AppHandle) -> Result<Vec<PathBuf>, &'static str> {
    const FAILED: &str = "The pictures could not be renamed. All names are as before.";
    let pairs: Vec<_> = files.into_iter().map(|(from, name)| { let to = from.with_file_name(&name); (from, to, name) }).collect();
    if !pairs.iter().all(|(from, to, name)| rename::allowed(name) && is_picture(from) && is_picture(to) && app.asset_protocol_scope().is_allowed(from)) {
        return Err(FAILED);
    }
    let pairs: Vec<_> = pairs.into_iter().map(|(from, to, _)| (from, to)).collect();
    rename::all(&pairs).map_err(|e| match (e.kind(), e.raw_os_error()) {
        (io::ErrorKind::AlreadyExists, _) => "There is already a file with one of these names.",
        // Open in another program.
        (_, Some(32 | 33)) => "One of the pictures is in use by another program. All names are as before.",
        (io::ErrorKind::PermissionDenied, _) => "PMBasic may not rename files in this folder.",
        _ => FAILED,
    })?;
    Ok(pairs.into_iter().map(|(_, to)| to).collect())
}

/// Moves pictures of the open folder to the Recycle Bin. Returns those that could not go there.
#[tauri::command(async)]
fn recycle(files: Vec<PathBuf>, app: AppHandle) -> Vec<PathBuf> {
    let (mine, mut left): (Vec<_>, Vec<_>) = files.into_iter().partition(|f| is_picture(f) && app.asset_protocol_scope().is_allowed(f));
    left.extend(recycle::all(mine));
    left
}

/// The camera and the date of a photo of the open folder.
#[tauri::command(async)]
fn details(file: PathBuf, app: AppHandle) -> details::Details {
    let allowed = is_picture(&file) && app.asset_protocol_scope().is_allowed(&file);
    if allowed { fs::read(&file).map(|bytes| details::of(&bytes)).unwrap_or_default() } else { Default::default() }
}

#[tauri::command]
fn full_screen(on: bool, window: tauri::WebviewWindow) -> Result<(), &'static str> {
    window.set_fullscreen(on).map_err(|_| "Full screen did not work.")
}

#[tauri::command]
fn stop(shared: State<Shared>) {
    shared.stop.store(true, Ordering::Relaxed);
}

#[tauri::command]
fn unsaved(value: bool, shared: State<Shared>) {
    shared.unsaved.store(value, Ordering::Relaxed);
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Opens the download page in the browser.
#[tauri::command(async)]
fn open_release() -> Result<(), &'static str> {
    let page = w!("https://github.com/AkhBusiness/PMBasic/releases/latest");
    let answer = unsafe { ShellExecuteW(None, w!("open"), page, PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL) };
    // Windows says it this way: 32 or less is an error.
    if answer.0 as usize > 32 { Ok(()) } else { Err("Could not open the download page.") }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Shared { settings: Settings::new("PMBasic"), previews: Previews::new(), unsaved: AtomicBool::new(false), stop: AtomicBool::new(false) })
        .setup(|app| {
            // Made here and not by the config, because Paste needs the clipboard.
            let config = app.config().app.windows[0].clone();
            WebviewWindowBuilder::from_config(app.handle(), &config)?.enable_clipboard_access().build()?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.state::<Shared>().unsaved.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.emit("closing", ());
                }
            }
        })
        .register_asynchronous_uri_scheme_protocol("preview", |context, request, responder| {
            let file = percent_decode_str(request.uri().path().trim_start_matches('/')).decode_utf8_lossy().into_owned();
            let file = PathBuf::from(file);
            let app = context.app_handle();
            let allowed = is_picture(&file) && app.asset_protocol_scope().is_allowed(&file);
            let answer = move |made: Option<Vec<u8>>| {
                let status = if made.is_some() { 200 } else { 404 };
                let response = Response::builder().status(status).header("Content-Type", "image/bmp").header("Cache-Control", "no-store");
                if let Ok(response) = response.body(made.unwrap_or_default()) {
                    responder.respond(response);
                }
            };
            if allowed {
                app.state::<Shared>().previews.ask(file, Box::new(answer));
            } else {
                answer(None);
            }
        })
        // TIFF, HEIC and ICO for the page, which cannot open them itself, or not at their best size.
        // With "paper" at the end, any picture as it is needed for printing.
        .register_asynchronous_uri_scheme_protocol("opened", |context, request, responder| {
            let file = percent_decode_str(request.uri().path().trim_start_matches('/')).decode_utf8_lossy().into_owned();
            let file = PathBuf::from(file);
            let allowed = is_picture(&file) && context.app_handle().asset_protocol_scope().is_allowed(&file);
            let paper = request.uri().query().is_some_and(|q| q.starts_with("paper"));
            std::thread::spawn(move || {
                let made = match (allowed, paper) {
                    (false, _) => None,
                    (_, true) => convert::for_paper(&file),
                    _ => convert::for_page(&file),
                };
                let response = Response::builder()
                    .status(if made.is_some() { 200 } else { 404 })
                    .header("Content-Type", if paper { "image/jpeg" } else { "image/bmp" })
                    // Without this, an edited picture could not be saved.
                    .header("Access-Control-Allow-Origin", "*");
                if let Ok(response) = response.body(made.unwrap_or_default()) {
                    responder.respond(response);
                }
            });
        })
        .invoke_handler(tauri::generate_handler![open, choose_folder, language, set_language, save, convert, rename_files, recycle, details, full_screen, stop, unsaved, quit, version, open_release])
        .run(tauri::generate_context!())
        .expect("PMBasic could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saving_never_replaces_a_file() {
        let folder = std::env::temp_dir().join(format!("pmbasic-test-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let original = folder.join("a.b.jpg");
        fs::write(&original, "original").unwrap();
        let first = write_new(&folder, "a.b", "jpg", b"1").unwrap();
        let second = write_new(&folder, "a.b", "jpg", b"2").unwrap();
        assert_eq!(first.file_name().unwrap(), "a.b 2.jpg");
        assert_eq!(second.file_name().unwrap(), "a.b 3.jpg");
        assert_eq!((fs::read(&original).unwrap(), fs::read(&first).unwrap()), (b"original".to_vec(), b"1".to_vec()));
        fs::remove_dir_all(folder).unwrap();
    }
}
