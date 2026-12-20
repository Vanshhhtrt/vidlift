# VidLift processing worker

This separate Node/FFmpeg service enables server-assisted direct URL downloads, source probing, resolution-aware MP4 export and motion interpolation. It does not support platform pages or DRM bypass.

## Deploy

Deploy this folder as a Docker service on a host that supports long-running containers and sufficient CPU/RAM/disk (for example, a private VPS or container host). Build using `vidlift-worker/Dockerfile`.

Set:
- `ALLOWED_ORIGIN` to your exact VidLift Vercel origin, e.g. `https://your-project.vercel.app`
- `MAX_DOWNLOAD_BYTES` (default 2,000,000,000)
- `MAX_VIDEO_SECONDS` (default 3600)
- `PORT` (provided by most hosts)

Then set the Vercel project environment variable:
`NEXT_PUBLIC_VIDLIFT_WORKER_URL=https://YOUR-WORKER-HOST`

Redeploy Vercel.

## API
- `GET /health`
- `POST /probe` JSON `{ "url": "https://public-host/video.mp4" }`
- `POST /process` JSON `{ "url": "...", "resolution": "source|720|1080|1440|2160", "interpolate": true, "fps": 60, "brightness": 100, "contrast": 100, "saturation": 100 }`

`minterpolate` requires an FFmpeg build with that filter. This Docker image uses Debian's FFmpeg package; check with `ffmpeg -filters | grep minterpolate` if the worker reports an unavailable filter.

## Important operational notes
- Only process videos you own or have permission to download.
- The worker rejects private/local IP destinations and validates redirect targets to reduce SSRF risk.
- Put the service behind HTTPS. Restrict `ALLOWED_ORIGIN` to the exact frontend origin.
- This is a synchronous first implementation. Long 4K/interpolation jobs can take minutes and may exceed some host proxy timeouts. For production, move jobs to a queue and object storage.
- Resolution options are ceilings, not promises. The worker will not upscale beyond the source height; it preserves original resolution with `source`. A 1080p source therefore exports at up to 1080p, not native 4K.
- Frame interpolation can create visual artifacts and is CPU intensive. 4K interpolation is best run on a GPU-backed worker.

## MP4 export from local uploads
`POST /process-upload?resolution=source&interpolate=true&fps=120&brightness=100&contrast=100&saturation=100`

Send the selected local video file as the raw request body with `Content-Type: application/octet-stream`. The worker streams it to temporary storage, enforces `MAX_DOWNLOAD_BYTES`, and returns an H.264/AAC MP4 attachment. This is used by the editor's **MP4 video** export option. The **Original file** option downloads without transcoding and remains subject to browser CORS for remote URLs.
