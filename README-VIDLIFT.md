# VidLift

VidLift is a Next.js video editor with direct video URL import and a separate FFmpeg worker for source inspection, resolution-aware MP4 export, picture adjustments and frame interpolation.

## Frontend (Vercel)
1. Push this project to GitHub and import/update it in Vercel.
2. Add `NEXT_PUBLIC_VIDLIFT_WORKER_URL` with the HTTPS base URL of your deployed worker.
3. Redeploy.

Without the worker, browser-only direct downloads work only when the media host permits cross-origin fetch (CORS). The worker is needed for reliable server-assisted processing and interpolation.

## Processing worker
See `vidlift-worker/README.md` and deploy `vidlift-worker/Dockerfile` as a long-running Docker service.

## Resolution behavior
The selector offers Original, 720p, 1080p, 1440p and 2160p (4K). These are maximum output heights, not artificial quality guarantees. The worker caps the selected output at the source height, so a 1080p source will not be falsely advertised as native 4K. Original preserves source height.

## Interpolation
Enable Frame Interpolation and choose 30–120 FPS. The worker uses FFmpeg's `minterpolate` motion-compensated filter when target FPS is higher than source FPS. This is computationally expensive and can create artifacts; a GPU-backed worker is recommended for long 4K clips.

Only process direct media files you own or have permission to download. Platform pages, DRM-protected streams and access-control bypass are not supported.

## Download format options
The editor now offers two export choices:
- **MP4 video**: transcodes either a direct remote video URL or a locally uploaded video through the worker to H.264/AAC MP4. The selected resolution, picture adjustments and optional frame interpolation are applied.
- **Original file**: downloads the source unchanged. Browser CORS rules may prevent original remote-file downloads; use MP4 export through the worker for server-assisted processing.

The worker exposes `POST /process-upload` for local uploads. It accepts raw `application/octet-stream` video bytes and query parameters `resolution`, `interpolate`, `fps`, `brightness`, `contrast`, and `saturation`. The upload is streamed to temporary disk storage and checked against `MAX_DOWNLOAD_BYTES` before processing.
