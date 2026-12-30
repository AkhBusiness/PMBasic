//! Small previews, made by Windows. It keeps them, so a folder opens fast the second time.
//! HEIC and AVIF are made here, because not every Windows can read them.
use crate::heif;
use image::RgbaImage;
use std::{
    ffi::c_void,
    mem::size_of,
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex},
    thread,
};
use windows::{
    core::{Result, HSTRING},
    Win32::{
        Foundation::{E_FAIL, SIZE},
        Graphics::Gdi::{
            DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP,
        },
        System::Com::{CoInitializeEx, COINIT_MULTITHREADED},
        UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_THUMBNAILONLY},
    },
};

const SIDE: i32 = 320;

type Answer = Box<dyn FnOnce(Option<Vec<u8>>) + Send>;

#[derive(Default)]
struct Waiting {
    jobs: Mutex<Vec<(PathBuf, Answer)>>,
    more: Condvar,
}

pub struct Previews(Arc<Waiting>);

impl Previews {
    pub fn new() -> Self {
        let waiting = Arc::new(Waiting::default());
        for _ in 0..4 {
            let waiting = waiting.clone();
            thread::spawn(move || {
                let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
                loop {
                    let mut jobs = waiting.jobs.lock().unwrap();
                    // The newest first: that is what is on the screen after scrolling.
                    let (file, answer) = loop {
                        match jobs.pop() {
                            Some(job) => break job,
                            None => jobs = waiting.more.wait(jobs).unwrap(),
                        }
                    };
                    drop(jobs);
                    answer(own(&file).or_else(|| make(&file).ok()));
                }
            });
        }
        Self(waiting)
    }

    pub fn ask(&self, file: PathBuf, answer: Answer) {
        self.0.jobs.lock().unwrap().push((file, answer));
        self.0.more.notify_one();
    }
}

fn own(file: &Path) -> Option<Vec<u8>> {
    file.extension().and_then(|e| e.to_str()).filter(|e| heif::is_ending(e))?;
    heif::preview(&std::fs::read(file).ok()?, SIDE as u32).map(bmp_of)
}

/// The preview as a BMP file.
fn make(file: &Path) -> Result<Vec<u8>> {
    unsafe {
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(file), None)?;
        let bitmap = item.GetImage(SIZE { cx: SIDE, cy: SIDE }, SIIGBF_THUMBNAILONLY)?;
        let pixels = read(bitmap);
        let _ = DeleteObject(bitmap.into());
        let (width, height, mut pixels) = pixels.ok_or(E_FAIL)?;
        fix_alpha(&mut pixels);
        Ok(bmp(width, height, &pixels))
    }
}

/// Width, height, and the pixels from the top row down: blue, green, red, alpha.
unsafe fn read(bitmap: HBITMAP) -> Option<(i32, i32, Vec<u8>)> {
    let mut about = BITMAP::default();
    let size = size_of::<BITMAP>() as i32;
    if GetObjectW(bitmap.into(), size, Some(&mut about as *mut _ as *mut c_void)) == 0 {
        return None;
    }
    let (width, height) = (about.bmWidth, about.bmHeight.abs());
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -height,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let screen = GetDC(None);
    let rows = GetDIBits(screen, bitmap, 0, height as u32, Some(pixels.as_mut_ptr() as *mut c_void), &mut info, DIB_RGB_COLORS);
    ReleaseDC(None, screen);
    (rows == height).then_some((width, height, pixels))
}

/// Windows multiplies the colors by the alpha, and leaves the alpha at 0 when a picture has none.
fn fix_alpha(pixels: &mut [u8]) {
    let none = pixels.chunks_exact(4).all(|p| p[3] == 0);
    for p in pixels.chunks_exact_mut(4) {
        match p[3] {
            _ if none => p[3] = 255,
            0 | 255 => {}
            a => {
                for c in &mut p[..3] {
                    *c = (*c as u32 * 255 / a as u32).min(255) as u8;
                }
            }
        }
    }
}

pub fn bmp_of(mut picture: RgbaImage) -> Vec<u8> {
    picture.pixels_mut().for_each(|p| p.0.swap(0, 2));
    bmp(picture.width() as i32, picture.height() as i32, &picture)
}

fn bmp(width: i32, height: i32, pixels: &[u8]) -> Vec<u8> {
    const HEADERS: u32 = 14 + 108;
    let mut out = Vec::with_capacity(HEADERS as usize + pixels.len());
    out.extend(b"BM");
    for n in [HEADERS + pixels.len() as u32, 0, HEADERS] {
        out.extend(n.to_le_bytes());
    }
    // BITMAPV4HEADER, the oldest one with alpha.
    out.extend(108u32.to_le_bytes());
    out.extend(width.to_le_bytes());
    out.extend((-height).to_le_bytes());
    out.extend(1u16.to_le_bytes());
    out.extend(32u16.to_le_bytes());
    for n in [3, pixels.len() as u32, 0, 0, 0, 0, 0x00ff_0000, 0x0000_ff00, 0x0000_00ff, 0xff00_0000, 0x7352_4742] {
        out.extend(n.to_le_bytes());
    }
    out.resize(HEADERS as usize, 0);
    out.extend(pixels);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn colors_get_their_alpha_back() {
        let mut half = [64, 0, 128, 128, 0, 0, 0, 0];
        fix_alpha(&mut half);
        assert_eq!(half, [127, 0, 255, 128, 0, 0, 0, 0]);
        let mut none = [1, 2, 3, 0];
        fix_alpha(&mut none);
        assert_eq!(none, [1, 2, 3, 255]);
    }

    #[test]
    fn bmp_starts_its_pixels_after_the_headers() {
        let made = bmp(1, 1, &[1, 2, 3, 4]);
        assert_eq!(made.len(), 126);
        assert_eq!(made[10..14], 122u32.to_le_bytes());
        assert_eq!(made[122..], [1, 2, 3, 4]);
    }
}
