# Deck for Android

Native Android companion app (`Kotlin` + `Jetpack Compose` + `Media3/ExoPlayer` + Jellyfin FFmpeg audio decoder) designed for **locked 60–120+ FPS** scrolling and playback.

## Features
- **Account Linking & E2EE Cloud Sync**: Compatible byte-for-byte with Desktop Deck's Supabase vault (`scrypt` + `gzip` + `AES-256-GCM`). Supports Email + Password, 6-digit Email OTP, Google OAuth, and quick JSON setup paste.
- **PC Library Streaming & Resumable Offline Downloads**: Auto-discovers your Desktop Deck PCs on Wi-Fi (UDP `41973`) or Tailscale via synced `deck_lan_peers_v1`, streams directly with HTTP `206` seeking and `X-Deck-Token` + `X-Deck-Account` auth, plays `.mkv`/HEVC/AC3/EAC3/DTS with embedded & sidecar subtitles, and downloads episodes in a background Foreground Service with `.part` + `If-Range` resume.
- **Synced Collections & Resume**: Home Continue Watching, TV & PC Libraries (with TVMaze posters), Saved Library, Play Queue, Favorites, Watch Later, Playlists, Watch History, and two-way resume/watched sync.

## Installing the APK on your phone
1. Copy `android/release/Deck-Android-v1.3.38.apk` to your Android phone (USB, Quick Share, Drive, etc.).
2. Tap the `.apk` file on your phone and allow "Install unknown apps" for your file manager if prompted.
3. Open **Deck** → **Sync** tab:
   - Enter your Supabase **Project URL** & **Anon Key** (or paste `{"url":"...","anonKey":"..."}`).
   - Sign in with your account (Email/Password, OTP, or Google).
   - Enter your Desktop Deck **Sync Passphrase** → tap **Unlock & Sync**.
4. Open the **TV & PCs** tab while Deck is open on your PC (same Wi-Fi or Tailscale) to stream or download any episode or movie.
