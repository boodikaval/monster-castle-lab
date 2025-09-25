import express from "express";
import fetch from "node-fetch";

const router = express.Router();

// 5) Implement MiniMax Music Generation Endpoint
router.post("/music", async (req, res) => {
  const { prompt, referenceUrl = null, durationSec = 30, format = "wav" } = req.body;

  const r = await fetch(`${process.env.MINIMAX_API_HOST}/music/generate`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.MINIMAX_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ prompt, reference: referenceUrl, duration: durationSec, format })
  });

  if (!r.ok) {
    const err = await r.text();
    return res.status(r.status).json({ error: err || "MiniMax music error" });
  }

  res.setHeader("Content-Type", `audio/${format}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return res.status(200).send(buf);
});

export default router;



// 1) Video generation (text-to-video)
router.post("/video", async (req, res) => {
  const { prompt, firstFrameUrl, subjectRefUrl } = req.body;

  const r = await fetch(`${process.env.MINIMAX_API_HOST}/video/generate`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.MINIMAX_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      prompt,
      // Optional inputs commonly supported in T2V/I2V flows:
      first_frame_image: firstFrameUrl ?? null,
      subject_reference: subjectRefUrl ?? "",
      // You can include model/version or quality flags if your plan supports them
    })
  });

  // Typical responses: 200 OK, 401 Unauthorized, 404 Not Found, 406 Not Acceptable (credits), 500 Server Error
  const contentType = r.headers.get("content-type") || "";
  if (!r.ok) {
    const err = contentType.includes("application/json") ? await r.json() : await r.text();
    return res.status(r.status).json({ error: err || "MiniMax video error" });
  }

  // Some deployments return a job/result directly; others return a URL or binary.
  // If a job pattern is used, return jobId so client can poll your backend for status.
  const data = contentType.includes("application/json") ? await r.json() : await r.arrayBuffer();
  return res.status(200).send(data);
});



// 2) Text-to-Speech
router.post("/tts", async (req, res) => {
  const { text, voice = "mini_female_01", format = "mp3" } = req.body;

  const r = await fetch(`${process.env.MINIMAX_API_HOST}/speech/tts`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.MINIMAX_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ text, voice, format })
  });

  if (!r.ok) {
    const err = await r.text();
    return res.status(r.status).json({ error: err || "MiniMax TTS error" });
  }

  // Stream or buffer audio back to client
  res.setHeader("Content-Type", `audio/${format}`);
  const buf = Buffer.from(await r.arrayBuffer());
  return res.status(200).send(buf);
});



// 3) Image generation
router.post("/image", async (req, res) => {
  const { prompt, size = "1024x1024" } = req.body;

  const r = await fetch(`${process.env.MINIMAX_API_HOST}/image/generate`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${process.env.MINIMAX_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ prompt, size })
  });

  if (!r.ok) {
    const err = await r.text();
    return res.status(r.status).json({ error: err || "MiniMax image error" });
  }

  // Depending on API: return URL(s) or binary
  const ct = r.headers.get("content-type") || "";
  if (ct.includes("application/json")) {
    const json = await r.json();
    return res.json(json);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  res.setHeader("Content-Type", ct || "image/png");
  return res.send(buf);
});

