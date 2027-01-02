"use client";

import { useEffect, useRef, useState } from "react";

import { readTicketCode } from "@/lib/shop/tickets";
import { Notice } from "./common";

const LOOK_EVERY_MS = 200;
/** The same ticket held in front of the camera is read once, not five times a second. */
const SAME_CODE_MS = 4000;
const MAX_SIDE = 640;

/** The phone's back camera, reading ticket QR codes. Works on iPhones too, which have no built-in reader for web pages. */
export default function TicketScanner({ onCode }: { onCode: (raw: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { handler.current = onCode; }, [onCode]);

  useEffect(() => {
    let stopped = false;
    let timer = 0;
    let stream: MediaStream | null = null;
    let last = { code: "", at: 0 };

    (async () => {
      try {
        const [{ default: jsQR }, media] = await Promise.all([
          import("jsqr"),
          navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false }).then((m) => (stream = m)),
        ]);
        const el = video.current;
        if (stopped || !el) return media.getTracks().forEach((t) => t.stop());
        el.srcObject = media;
        await el.play();
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const look = () => {
          if (stopped || !ctx) return;
          if (el.videoWidth) {
            const scale = Math.min(1, MAX_SIDE / Math.max(el.videoWidth, el.videoHeight));
            canvas.width = Math.round(el.videoWidth * scale);
            canvas.height = Math.round(el.videoHeight * scale);
            ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
            const hit = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
            if (hit?.data) {
              const code = readTicketCode(hit.data) ?? hit.data;
              if (code !== last.code || Date.now() - last.at > SAME_CODE_MS) handler.current(hit.data);
              last = { code, at: Date.now() };
            }
          }
          timer = window.setTimeout(look, LOOK_EVERY_MS);
        };
        look();
      } catch {
        if (!stopped) setProblem("The camera didn't open. Allow camera access for this site in your browser, or type the code below.");
      }
    })();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (problem) return <Notice kind="error">{problem}</Notice>;
  return <video ref={video} className="aspect-square w-full rounded-2xl bg-black object-cover sm:mx-auto sm:max-w-sm" muted playsInline aria-label="Camera: hold a ticket's QR code in view" />;
}
