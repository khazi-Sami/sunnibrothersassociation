"use client";

import { useEffect, useRef, useState } from "react";
import { isValidYouTubeVideoId, normalizeYouTubeWatchUrl } from "@/lib/education/videoLinks";

type Player = { destroy: () => void; getCurrentTime: () => number };
type YouTubeWindow = Window & { YT?: { Player: new (element: HTMLElement, options: object) => Player }; onYouTubeIframeAPIReady?: () => void };
let apiPromise: Promise<void> | undefined;
function loadApi(): Promise<void> {
  const win = window as YouTubeWindow;
  if (win.YT?.Player) return Promise.resolve();
  if (!apiPromise) {
    apiPromise = new Promise<void>((resolve, reject) => {
      const previous = win.onYouTubeIframeAPIReady;
      const timeout = window.setTimeout(() => { script.remove(); reject(new Error("YouTube API timed out")); }, 15000);
      win.onYouTubeIframeAPIReady = () => { window.clearTimeout(timeout); previous?.(); resolve(); };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => { window.clearTimeout(timeout); script.remove(); reject(new Error("YouTube player could not load.")); };
      document.head.appendChild(script);
    }).catch((error) => { apiPromise = undefined; throw error; });
  }
  return apiPromise;
}

const messages: Record<number, string> = {
  2: "The video link is invalid. Ask your teacher to check it.",
  5: "Your browser could not play this video. Try again or open it on YouTube.",
  100: "This video is unavailable or private. Ask your teacher to check its visibility.",
  101: "The video owner does not allow playback on other websites. Open it on YouTube.",
  150: "The video owner does not allow playback on other websites. Open it on YouTube.",
  153: "YouTube could not identify this website. Check browser privacy or referrer settings, then try again.",
};

export default function YouTubePlayer({ videoId, title }: { videoId: string; title: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playbackState, setPlaybackState] = useState(-1);
  const [playbackTime, setPlaybackTime] = useState(0);
  useEffect(() => {
    let disposed = false;
    let player: Player | undefined;
    let progressTimer: number | undefined;
    // Reset the external player status whenever its video or retry attempt changes.
    /* eslint-disable react-hooks/set-state-in-effect */
    setLoading(true); setError(null); setPlaybackState(-1); setPlaybackTime(0);
    if (!isValidYouTubeVideoId(videoId)) { setLoading(false); setError(messages[2]); return; }
    /* eslint-enable react-hooks/set-state-in-effect */
    const timeout = window.setTimeout(() => { if (!disposed) { setLoading(false); setError("The player took too long to load. Retry or open the video on YouTube."); } }, 15000);
    loadApi().then(() => {
      if (disposed || !container.current) return;
      const target = document.createElement("div");
      container.current.replaceChildren(target);
      player = new (window as YouTubeWindow).YT!.Player(target, {
        videoId,
        playerVars: { origin: window.location.origin, playsinline: 1, rel: 0 },
        events: {
          onReady: (event: { target: { getIframe: () => HTMLIFrameElement } }) => {
            window.clearTimeout(timeout);
            if (disposed) return;
            const iframe = event.target.getIframe();
            iframe.title = title;
            iframe.setAttribute("allow", "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");
            iframe.setAttribute("allowfullscreen", "");
            iframe.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
            setLoading(false);
          },
          onStateChange: (event: { data: number; target: Player }) => {
            if (disposed) return;
            setPlaybackState(event.data);
            window.clearInterval(progressTimer);
            if (event.data === 1) {
              setError(null);
              setPlaybackTime(event.target.getCurrentTime());
              progressTimer = window.setInterval(() => setPlaybackTime(event.target.getCurrentTime()), 1000);
            }
          },
          onError: (event: { data: number }) => { window.clearTimeout(timeout); if (!disposed) { setLoading(false); setError(messages[event.data] ?? "Playback failed. Retry or open this video on YouTube."); } },
        },
      });
    }).catch(() => { window.clearTimeout(timeout); if (!disposed) { setLoading(false); setError("YouTube player could not load. Check your connection and retry."); } });
    return () => { disposed = true; window.clearTimeout(timeout); window.clearInterval(progressTimer); player?.destroy(); };
  }, [videoId, title, attempt]);
  return <div data-youtube-state={playbackState} data-youtube-time={playbackTime}>
    <div style={{ position: "relative", width: "100%", aspectRatio: "16 / 9", background: "#0f172a", overflow: "hidden", borderRadius: 18 }}>
      <div ref={container} />
      {loading && <p role="status" style={{ position: "absolute", inset: 0, color: "white", display: "grid", placeItems: "center" }}>Loading YouTube player…</p>}
    </div>
    {error && <p role="alert">{error}</p>}
    {error && <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry playback</button>}{" "}
    {isValidYouTubeVideoId(videoId) && <a href={normalizeYouTubeWatchUrl(videoId)} target="_blank" rel="noopener noreferrer">Open on YouTube</a>}
  </div>;
}
