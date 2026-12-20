import express from "express";
import cors from "cors";
import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import dns from "node:dns/promises";
import net from "node:net";
import { randomUUID } from "node:crypto";

const app = express();
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || "*", methods: ["POST","GET"], allowedHeaders:["Content-Type"] }));
app.use(express.json({limit:"20kb"}));
const PORT = process.env.PORT || 8080;
const MAX_BYTES = Number(process.env.MAX_DOWNLOAD_BYTES || 2_000_000_000);
const MAX_SECONDS = Number(process.env.MAX_VIDEO_SECONDS || 3600);

function isPrivate(ip) {
  if (net.isIPv4(ip)) {
    const [a,b] = ip.split(".").map(Number);
    return a===10 || a===127 || a===0 || a>=224 || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&b===168) || (a===100&&b>=64&&b<=127);
  }
  return ip==="::1" || ip==="::" || ip.toLowerCase().startsWith("fc") || ip.toLowerCase().startsWith("fd") || ip.toLowerCase().startsWith("fe80") || ip.startsWith("::ffff:127.");
}
async function validateUrl(raw) {
  const u = new URL(raw);
  if (!["http:","https:"].includes(u.protocol) || u.username || u.password) throw new Error("Only public HTTP/HTTPS video URLs are supported.");
  const host = u.hostname.toLowerCase();
  if (host==="localhost" || host.endsWith(".local")) throw new Error("Private network URLs are not allowed.");
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host,{all:true})).map(x=>x.address);
  if (!ips.length || ips.some(isPrivate)) throw new Error("Private or local network addresses are not allowed.");
  return u;
}
async function fetchPublic(raw) {
  let current=raw;
  for(let i=0;i<5;i++){
    await validateUrl(current);
    const res=await fetch(current,{redirect:"manual",signal:AbortSignal.timeout(30000)});
    if([301,302,303,307,308].includes(res.status)){
      const loc=res.headers.get("location"); if(!loc) throw new Error("Invalid redirect from media host.");
      current=new URL(loc,current).toString(); continue;
    }
    if(!res.ok) throw new Error(`Source returned HTTP ${res.status}.`);
    return res;
  }
  throw new Error("Too many redirects.");
}
function run(command,args,timeout=1000*60*60){
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{stdio:["ignore","pipe","pipe"]});
    let stdout="",stderr="";
    child.stdout.on("data",d=>stdout+=d.toString());
    child.stderr.on("data",d=>stderr+=d.toString());
    const timer=setTimeout(()=>child.kill("SIGKILL"),timeout);
    child.on("error",e=>{clearTimeout(timer);reject(e)});
    child.on("close",code=>{clearTimeout(timer);code===0?resolve({stdout,stderr}):reject(new Error(stderr.slice(-2500)||`${command} failed`))});
  });
}
async function retrieve(url,file){
  const response=await fetchPublic(url);
  const len=Number(response.headers.get("content-length")||0);
  if(len>MAX_BYTES) throw new Error("Video exceeds the configured maximum file size.");
  if(!response.body) throw new Error("Source did not return a readable video file.");
  const writer=await fs.open(file,"w"); let total=0;
  try{
    for await(const chunk of response.body){
      total+=chunk.length; if(total>MAX_BYTES) throw new Error("Video exceeds the configured maximum file size.");
      await writer.write(chunk);
    }
  } finally { await writer.close(); }
}
async function inspect(file){
  const {stdout}=await run("ffprobe",["-v","error","-select_streams","v:0","-show_entries","stream=width,height,r_frame_rate,duration:format=duration","-of","json",file],30000);
  const data=JSON.parse(stdout); const stream=data.streams?.[0]; if(!stream) throw new Error("No video stream was found.");
  const [n,d]=(stream.r_frame_rate||"0/1").split("/").map(Number);
  const fps=d?n/d:0; const duration=Number(stream.duration||data.format?.duration||0);
  if(duration>MAX_SECONDS) throw new Error("Video exceeds the configured maximum duration.");
  return {width:stream.width,height:stream.height,fps:Number(fps.toFixed(3)),duration};
}
app.get("/health",(_,res)=>res.json({ok:true,service:"VidLift processing worker"}));
app.post("/probe",async(req,res)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"vidlift-")); const file=path.join(dir,"source");
  try{ if(typeof req.body?.url!=="string") throw new Error("A video URL is required."); await retrieve(req.body.url,file); const info=await inspect(file); res.json(info); }
  catch(e){res.status(400).send(e.message||"Unable to inspect video.");}
  finally{await fs.rm(dir,{recursive:true,force:true});}
});
async function processVideo(input, output, options={}) {
  const {resolution="source",interpolate=false,fps=60,brightness=100,contrast=100,saturation=100}=options;
  const info=await inspect(input);
  const targetMap={"source":4320,"720":720,"1080":1080,"1440":1440,"2160":2160};
  if(!(resolution in targetMap)) throw new Error("Unsupported output resolution.");
  // Original means preserve the source dimensions; named sizes are maximum heights.
  const outHeight=resolution==="source"?info.height:Math.min(targetMap[resolution],info.height);
  const requestedFps=Math.min(120,Math.max(24,Number(fps)||60));
  const outFps=interpolate && info.fps>0 ? Math.max(info.fps,requestedFps) : info.fps;
  if(outFps>120) throw new Error("Output frame rate cannot exceed 120 FPS.");
  const filters=[];
  if(outHeight!==info.height) filters.push(`scale=-2:${outHeight}:flags=lanczos`);
  const b=Math.min(2,Math.max(0,Number(brightness)||100))/100;
  const c=Math.min(2,Math.max(0,Number(contrast)||100))/100;
  const sat=Math.min(2,Math.max(0,Number(saturation)||100))/100;
  if(b!==1||c!==1||sat!==1) filters.push(`eq=brightness=${b-1}:contrast=${c}:saturation=${sat}`);
  if(interpolate && info.fps>0 && outFps>info.fps) filters.push(`minterpolate=fps=${outFps}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1`);
  const args=["-y","-i",input,"-map","0:v:0","-map","0:a?"];
  if(filters.length) args.push("-vf",filters.join(","));
  args.push("-c:v","libx264","-preset","medium","-crf","18","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart","-f","mp4",output);
  await run("ffmpeg",args,1000*60*60*3);
  return info;
}
function sendMp4(res, output, dir) {
  res.setHeader("Content-Type","video/mp4");
  res.setHeader("Content-Disposition",'attachment; filename="vidlift-export.mp4"');
  res.setHeader("Cache-Control","no-store");
  res.sendFile(output,async err=>{await fs.rm(dir,{recursive:true,force:true}); if(err&&!res.headersSent)res.status(500).end("Unable to send processed video.");});
}
app.post("/process",async(req,res)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"vidlift-"));
  const input=path.join(dir,"source"); const output=path.join(dir,"vidlift-export.mp4");
  try{
    if(typeof req.body?.url!=="string") throw new Error("A video URL is required.");
    await retrieve(req.body.url,input);
    await processVideo(input,output,req.body);
    sendMp4(res,output,dir);
  }catch(e){await fs.rm(dir,{recursive:true,force:true}); if(!res.headersSent)res.status(400).send(e.message||"Video processing failed.");}
});
// Streams a user-selected local video upload to disk, then transcodes it to MP4.
// This endpoint accepts raw video bytes; it does not accept platform URLs.
app.post("/process-upload",async(req,res)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"vidlift-"));
  const input=path.join(dir,"source-upload"); const output=path.join(dir,"vidlift-export.mp4");
  try{
    let total=0;
    const writer=await fs.open(input,"w");
    try {
      for await (const chunk of req) {
        total+=chunk.length;
        if(total>MAX_BYTES) throw new Error("Uploaded video exceeds the configured maximum file size.");
        await writer.write(chunk);
      }
    } finally { await writer.close(); }
    if(total===0) throw new Error("No video data was uploaded.");
    const options=req.query||{};
    options.interpolate=String(options.interpolate)==="true";
    await processVideo(input,output,options);
    sendMp4(res,output,dir);
  }catch(e){await fs.rm(dir,{recursive:true,force:true}); if(!res.headersSent)res.status(400).send(e.message||"Uploaded video processing failed.");}
});

app.listen(PORT,()=>console.log(`VidLift worker listening on ${PORT}`));
