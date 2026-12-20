'use client'

import { useRef, useState, type ChangeEvent } from 'react'
import { Aperture, ArrowDownToLine, AudioLines, Check, ChevronDown, Clapperboard, Expand, FileVideo2, Film, Gauge, Link2, Maximize2, Minus, MoreHorizontal, Pause, Play, Plus, Settings2, SlidersHorizontal, Sparkles, Upload, Volume2, WandSparkles, X } from 'lucide-react'

type Clip = { name: string; src: string; local: boolean }

const initialAdjustments = { brightness: 100, contrast: 100, saturation: 100 }

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return '00:00'
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`
}

export default function Page() {
  const videoRef = useRef<HTMLVideoElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [clip, setClip] = useState<Clip | null>(null)
  const [url, setUrl] = useState('')
  const [message, setMessage] = useState('')
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [adjustments, setAdjustments] = useState(initialAdjustments)
  const [muted, setMuted] = useState(false)
  const [activeTab, setActiveTab] = useState<'picture' | 'audio'>('picture')
  const [sourceInfo, setSourceInfo] = useState<{width:number;height:number;fps:number;duration:number}|null>(null)
  const [outputResolution, setOutputResolution] = useState('source')
  const [exportFormat, setExportFormat] = useState<'mp4' | 'original'>('mp4')
  const [interpolation, setInterpolation] = useState(false)
  const [targetFps, setTargetFps] = useState(60)
  const [processing, setProcessing] = useState(false)
  const workerUrl = process.env.NEXT_PUBLIC_VIDLIFT_WORKER_URL?.replace(/\/$/, '')

  const filter = `brightness(${adjustments.brightness}%) contrast(${adjustments.contrast}%) saturate(${adjustments.saturation}%)`

  function loadFile(file?: File) {
    if (!file) return
    if (!file.type.startsWith('video/')) {
      setMessage('Choose a video file to open in the studio.')
      return
    }
    if (clip?.local) URL.revokeObjectURL(clip.src)
    setClip({ name: file.name, src: URL.createObjectURL(file), local: true })
    setMessage('')
    setTime(0)
  }

  function loadLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    let parsed: URL
    try {
      parsed = new URL(url.trim())
    } catch {
      setMessage('Enter a valid direct video file URL, such as an MP4 or WebM link.')
      return
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      setMessage('Only secure HTTP or HTTPS media links are supported.')
      return
    }
    if (clip?.local) URL.revokeObjectURL(clip.src)
    const linkedClip = { name: decodeURIComponent(parsed.pathname.split('/').pop() || 'Linked video'), src: parsed.toString(), local: false }
    setClip(linkedClip)
    setSourceInfo(null)
    setMessage('Video link added. Checking source details…')
    setTime(0)
    if (workerUrl) {
      fetch(`${workerUrl}/probe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: linkedClip.src }) })
        .then(async (response) => {
          if (!response.ok) throw new Error(await response.text())
          return response.json()
        })
        .then((info) => {
          setSourceInfo({ width: info.width, height: info.height, fps: info.fps, duration: info.duration })
          setMessage(`Source detected: ${info.width}×${info.height} at ${info.fps} FPS.`)
        })
        .catch(() => setMessage('Link loaded. Source details are unavailable until the VidLift worker is configured.'))
    } else {
      setMessage('Link added. Configure the VidLift worker to inspect, convert and enhance remote videos.')
    }
  }

  async function exportVideo() {
    if (!clip) {
      setMessage('Add a video before downloading it.')
      return
    }
    setProcessing(true)
    setMessage(exportFormat === 'mp4' ? 'Preparing MP4 export…' : 'Preparing original download…')
    try {
      let blob: Blob
      let filename: string

      if (exportFormat === 'mp4') {
        if (!workerUrl) throw new Error('MP4 conversion needs the VidLift worker. Configure NEXT_PUBLIC_VIDLIFT_WORKER_URL and redeploy.')
        const options = {
          resolution: outputResolution,
          interpolate: interpolation,
          fps: targetFps,
          brightness: adjustments.brightness,
          contrast: adjustments.contrast,
          saturation: adjustments.saturation
        }
        let response: Response
        if (clip.local) {
          const fileResponse = await fetch(clip.src)
          if (!fileResponse.ok) throw new Error('Unable to read the selected video file.')
          const fileBlob = await fileResponse.blob()
          const query = new URLSearchParams(Object.entries(options).map(([key, value]) => [key, String(value)]))
          response = await fetch(`${workerUrl}/process-upload?${query.toString()}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(clip.name) },
            body: fileBlob
          })
        } else {
          response = await fetch(`${workerUrl}/process`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: clip.src, ...options })
          })
        }
        if (!response.ok) throw new Error((await response.text()) || 'MP4 processing failed.')
        blob = await response.blob()
        filename = `${clip.name.replace(/\.[^.]+$/, '')}-vidlift.mp4`
      } else {
        if (clip.local) {
          const response = await fetch(clip.src)
          if (!response.ok) throw new Error('Unable to read the selected video file.')
          blob = await response.blob()
        } else {
          const response = await fetch(clip.src)
          if (!response.ok) throw new Error(`The source returned HTTP ${response.status}.`)
          blob = await response.blob()
        }
        filename = clip.name || 'vidlift-original-video'
      }

      const objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
      setMessage(exportFormat === 'mp4' ? 'MP4 export downloaded.' : 'Original video download started.')
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Download failed.'
      setMessage(`${reason} The source may block browser access (CORS), or the worker may need configuration.`)
    } finally {
      setProcessing(false)
    }
  }

  function togglePlayback() {
    const video = videoRef.current
    if (!video) return
    if (video.paused) void video.play().catch(() => setMessage('This link could not be played. Try a direct media URL that allows browser playback, or upload a file.'))
    else video.pause()
  }

  function toggleFullscreen() {
    const video = videoRef.current
    if (!video) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void video.requestFullscreen?.()
  }

  function updateAdjustment(key: keyof typeof initialAdjustments, value: number) {
    setAdjustments((current) => ({ ...current, [key]: value }))
  }

  function importVideo(event: ChangeEvent<HTMLInputElement>) {
    loadFile(event.target.files?.[0])
    event.target.value = ''
  }

  return (
    <main className="studio-shell">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="VidLift home"><span className="brand-mark"><Aperture size={18} /></span><span>vidlift</span></a>
        <div className="topbar-center"><span className="project-dot" /> Untitled project <ChevronDown size={14} /></div>
        <div className="topbar-actions"><span className="save-state"><span className="save-dot" /> All changes saved</span><button className="export-button" onClick={exportVideo} disabled={!clip || processing}><ArrowDownToLine size={15} /> Download</button><button className="icon-button top-more" aria-label="More options"><MoreHorizontal size={19} /></button></div>
      </header>

      <div className="workspace">
        <aside className="tool-rail" aria-label="Editing tools">
          <button className="rail-item active" aria-label="Media"><Film size={19} /><span>Media</span></button>
          <button className="rail-item" aria-label="Adjustments" onClick={() => setActiveTab('picture')}><SlidersHorizontal size={19} /><span>Adjust</span></button>
          <button className="rail-item" aria-label="Audio tools" onClick={() => setActiveTab('audio')}><AudioLines size={19} /><span>Audio</span></button>
          <button className="rail-item" aria-label="AI tools" onClick={() => setActiveTab('audio')}><Sparkles size={19} /><span>AI tools</span></button>
          <div className="rail-spacer" /><button className="rail-item" aria-label="Settings"><Settings2 size={19} /><span>Settings</span></button>
        </aside>

        <section className="editor-main" aria-label="Video editor">
          <div className="media-import">
            <div className="import-heading"><div><span className="eyebrow">START CREATING</span><h1>Bring your footage to life.</h1><p>Drop a video in or paste a direct media link to get started.</p></div><button className="upload-button" onClick={() => fileRef.current?.click()}><Upload size={16} /> Upload video</button><input ref={fileRef} className="sr-only" type="file" accept="video/*" onChange={importVideo} aria-label="Choose a video file" /></div>
            <form className="url-form" onSubmit={loadLink}><Link2 size={17} /><input aria-label="Direct video URL" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="Paste a direct video file URL (including signed links)…" /><button type="submit">Open link <span>↗</span></button></form>
            <p className="import-note"><span className="note-mark">i</span> Direct video file URLs only (including signed URLs). Use footage you have permission to download and edit; platform pages and DRM-protected streams aren&apos;t supported.</p>
            {message && <p className="status-message" role="status">{message}</p>}
          </div>

          <div className="preview-area">
            <div className="preview-toolbar"><span className="section-label">PREVIEW</span><div className="preview-actions"><span className="resolution-label">{clip ? 'SOURCE' : '16:9'}</span><button className="icon-button" aria-label="Fullscreen preview" onClick={toggleFullscreen}><Maximize2 size={16} /></button></div></div>
            <div className={`video-stage ${clip ? 'has-video' : ''}`}>
              {clip ? <video ref={videoRef} src={clip.src} style={{ filter }} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)} onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} onError={() => setMessage('Unable to load this video. The host may block playback; try uploading the file instead.')} playsInline /> : <><img src="/studio-preview.png" alt="Cinematic coastal cycling scene, shown as the editor preview" /><div className="empty-overlay"><span className="preview-badge"><Clapperboard size={14} /> YOUR CANVAS</span><span className="play-orb"><Play size={22} fill="currentColor" /></span><span className="empty-caption">Your next great cut starts here.</span></div></>}
              <div className="stage-controls"><button className="icon-button stage-play" aria-label={playing ? 'Pause video' : 'Play video'} onClick={clip ? togglePlayback : () => fileRef.current?.click()}>{playing ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}</button><span className="timecode">{formatTime(time)} <span>/</span> {formatTime(duration)}</span><div className="stage-grow" /><button className="icon-button" aria-label={muted ? 'Unmute audio' : 'Mute audio'} onClick={() => { setMuted(!muted); if (videoRef.current) videoRef.current.muted = !muted }}><Volume2 size={16} /></button><button className="icon-button" aria-label="Fullscreen" onClick={toggleFullscreen}><Expand size={16} /></button></div>
            </div>
            <div className="timeline-head"><div className="timeline-title"><span className="section-label">TIMELINE</span><span className="timeline-duration">{formatTime(duration || 0)}</span></div><div className="timeline-tools"><button className="icon-button" aria-label="Zoom out"><Minus size={15} /></button><div className="zoom-track"><span /></div><button className="icon-button" aria-label="Zoom in"><Plus size={15} /></button><button className="icon-button" aria-label="Timeline options"><MoreHorizontal size={17} /></button></div></div>
            <div className="timeline"><div className="timeline-ruler"><span>00:00</span><span>00:15</span><span>00:30</span><span>00:45</span><span>01:00</span><span>01:15</span></div><div className="track-row"><span className="track-name"><FileVideo2 size={15} /> Video</span><div className="track-lane">{clip ? <div className="clip-block"><span className="clip-thumb" /><span className="clip-name">{clip.name}</span></div> : <button className="timeline-empty" onClick={() => fileRef.current?.click()}>Drop video here or <span>browse files</span></button>}</div></div><div className="track-row audio-row"><span className="track-name"><AudioLines size={15} /> Audio</span><div className="track-lane">{clip && <div className="audio-wave"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>}</div></div></div>
          </div>
          <footer className="bottom-status"><span><span className="online-dot" /> Ready</span><span>Local preview <span className="status-separator">·</span> Your files stay on this device</span></footer>
        </section>

        <aside className="inspector" aria-label="Editing controls">
          <div className="inspector-header"><div><span className="eyebrow">WORKSPACE</span><h2>Inspector</h2></div><button className="icon-button" aria-label="Collapse inspector"><ChevronDown size={16} /></button></div>
          <div className="tab-bar" role="tablist"><button className={activeTab === 'picture' ? 'selected' : ''} role="tab" aria-selected={activeTab === 'picture'} onClick={() => setActiveTab('picture')}><SlidersHorizontal size={15} /> Picture</button><button className={activeTab === 'audio' ? 'selected' : ''} role="tab" aria-selected={activeTab === 'audio'} onClick={() => setActiveTab('audio')}><AudioLines size={15} /> Audio</button></div>
          {activeTab === 'picture' ? <div className="inspector-content"><div className="control-section"><div className="control-heading"><span>Basic adjustments</span><button className="text-button" onClick={() => setAdjustments(initialAdjustments)}>Reset</button></div>{([['Brightness', 'brightness'], ['Contrast', 'contrast'], ['Saturation', 'saturation']] as const).map(([label, key]) => <label className="slider-control" key={key}><span className="slider-label">{label}<span>{adjustments[key]}%</span></span><input type="range" min="0" max="200" value={adjustments[key]} onChange={(event) => updateAdjustment(key, Number(event.target.value))} aria-label={label} /><span className="range-ends"><span>0</span><span>100</span><span>200</span></span></label>)}</div><div className="control-section speed-section"><div className="control-heading"><span>Playback speed</span><Gauge size={15} /></div><div className="speed-options">{[0.5, 0.75, 1, 1.25, 1.5, 2].map((value) => <button key={value} className={speed === value ? 'speed-active' : ''} onClick={() => { setSpeed(value); if (videoRef.current) videoRef.current.playbackRate = value }}>{value}×</button>)}</div></div><div className="enhance-card">
              <div className="enhance-icon"><WandSparkles size={17} /></div>
              <div><strong>Video enhancement</strong><p>Export at a supported resolution and optionally generate intermediate frames for smoother motion.</p></div>
              <span className="coming-soon">{workerUrl ? 'READY' : 'SETUP'}</span>
            </div>
            <div className="control-section">
              <div className="control-heading"><span>Download format</span></div>
              <select className="resolution-select" value={exportFormat} onChange={(event) => setExportFormat(event.target.value as 'mp4' | 'original')} aria-label="Download format">
                <option value="mp4">MP4 video (recommended)</option>
                <option value="original">Original file (unchanged)</option>
              </select>
              <p className="audio-intro">MP4 export applies the selected resolution, picture adjustments and frame interpolation. Original downloads the source file without changes.</p>
            </div>
            <div className="control-section">
              <div className="control-heading"><span>Output resolution</span></div>
              <select className="resolution-select" value={outputResolution} onChange={(event) => setOutputResolution(event.target.value)} aria-label="Output resolution">
                <option value="source">Original source resolution{sourceInfo ? ` (${sourceInfo.width}×${sourceInfo.height})` : ''}</option>
                <option value="720">720p</option><option value="1080">1080p</option><option value="1440">1440p (2K)</option><option value="2160">2160p (4K)</option>
              </select>
              <p className="audio-intro">Higher resolutions are available only when the source contains enough detail. Upscaling cannot restore missing detail.</p>
              <label className="interpolation-toggle"><input type="checkbox" checked={interpolation} onChange={(event) => setInterpolation(event.target.checked)} /> Enable frame interpolation</label>
              <label className="slider-control"><span className="slider-label">Target frame rate <span>{targetFps} FPS</span></span><input type="range" min="30" max="120" step="30" value={targetFps} onChange={(event) => setTargetFps(Number(event.target.value))} disabled={!interpolation} /><span className="range-ends"><span>30</span><span>60</span><span>90</span><span>120</span></span></label>
              <button className="reset-all" onClick={exportVideo} disabled={!clip || processing}>{processing ? 'Processing video…' : exportFormat === 'mp4' ? 'Export MP4' : 'Download original'}</button>
              {!workerUrl && <p className="import-note">The enhancement engine needs the separate VidLift worker. Browser-only preview cannot perform reliable 4K interpolation.</p>}
            </div><button className="reset-all" onClick={() => { setAdjustments(initialAdjustments); setSpeed(1); if (videoRef.current) videoRef.current.playbackRate = 1 }}>Reset all settings</button></div> : <div className="inspector-content"><div className="control-section"><div className="control-heading"><span>Speaker isolation</span><AudioLines size={15} /></div><p className="audio-intro">Separate voices in a conversation and keep only the speaker you need.</p><div className="speaker-placeholder"><div className="speaker-icon"><AudioLines size={19} /></div><strong>Detect speakers</strong><span>Analyze your audio to find individual voices.</span><button onClick={() => setMessage('Speaker detection and voice separation need a dedicated audio AI service; no audio is uploaded or analyzed in this preview.')}><Sparkles size={14} /> Detect speakers</button></div><div className="privacy-note"><Check size={14} /> Speaker separation is not active in this browser preview.</div></div><div className="control-section volume-section"><div className="control-heading"><span>Clip volume</span><span>{muted ? '0%' : '100%'}</span></div><button className={`mute-toggle ${muted ? 'is-muted' : ''}`} onClick={() => { setMuted(!muted); if (videoRef.current) videoRef.current.muted = !muted }}>{muted ? <Volume2 size={15} /> : <X size={15} />} {muted ? 'Unmute clip' : 'Mute entire clip'}</button></div></div>}
        </aside>
      </div>
      <span className="sr-only" aria-live="polite">{playing ? 'Video playing' : 'Video paused'}</span>
    </main>
  )
}

