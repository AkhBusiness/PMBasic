//! Shows a picture as the background of the desktop.
use std::path::PathBuf;
use windows::{
    core::{Error, Result, HSTRING, PCWSTR},
    Win32::{
        Foundation::E_FAIL,
        System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_APARTMENTTHREADED},
        UI::Shell::{DesktopWallpaper, IDesktopWallpaper},
    },
};

pub fn set(file: PathBuf) -> Result<()> {
    std::thread::spawn(move || unsafe {
        let ready = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        // Without a screen named, it is for all of them.
        let done = CoCreateInstance::<_, IDesktopWallpaper>(&DesktopWallpaper, None, CLSCTX_ALL).and_then(|desktop| desktop.SetWallpaper(PCWSTR::null(), &HSTRING::from(file.as_path())));
        if ready {
            CoUninitialize();
        }
        done
    })
    .join()
    .unwrap_or_else(|_| Err(Error::from(E_FAIL)))
}
